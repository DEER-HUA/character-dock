# Character Dock 架构说明

更新时间：2026-10-07

## 总体目标

Character Dock 是一个桌面软件与 ESP32-S3 硬件底座配合的桌宠系统。稳定 HEAD `f85e8ec` 包含已验收的 Desktop Protocol V0.2 yaw 链路及只读 observer V1。Startup Reference V1 已通过软件验证及限定硬件 Gate SR-1；Yaw Characterization V2 已在励磁后 reference 上完成 YC2 数据采集。当前优先设计单轴 yaw 反馈控制链、Stop/Fault 与动作跟随；现有磁铁/AS5600 安装保持为功能开发样机。

## 三轴机械语义

- `yaw`：底部水平旋转关节，带动上方整个机构。
- `pitch`：中部前后倾关节。
- `roll`：上部左右倾关节。

协议 V0.1 中三轴角度是串联机构各关节相对设备零点的关节角，不是世界坐标系下最终手办姿态的 Euler angles。当前不做逆运动学、世界姿态解算或机构补偿。

## 当前边界

当前只实现：

- 固件启动日志
- 串口按行收发
- JSON 协议解析
- `ping -> pong`
- yaw-only V0.2 `motion -> ack -> motion_result`、整数绝对 step target；lazy-arm reference 已通过 SR-1限定真机验证
- 单轴 `stop -> ack` 与有限 restart 测试（已真机验证）
- 单轴 RMT STEP 执行层正反运动、加减速，以及 RMT 运动期间 UART/Protocol ping-pong 并发（已真机验证）
- AS5600 yaw read-only observer V1：独立低优先级采样任务，不参与 motion 控制；Gate A/B/C/D 已按限定条件真机验证

当前不实现：

- 三轴联动、pitch/roll 与完整闭环控制器
- homing、pitch/roll encoder、TMC UART；AS5600 yaw read-only observer V1 已实现，未形成闭环
- Wi-Fi / BLE
- OTA
- AI
- 完整桌宠动作系统（桌面端已有受限 Look Left / Look Center / Stop，不在本轮修改）

## 仓库目录

当前采用单仓库 monorepo：

```text
D:\Des_Pet
├── AGENTS.md
├── app
├── docs
├── firmware
└── hardware
```

## 固件目录

当前固件工程：

`D:\Des_Pet\firmware\character-dock-firmware`

核心结构：

```text
firmware/character-dock-firmware
├── CMakeLists.txt
├── sdkconfig
├── main
│   ├── CMakeLists.txt
│   └── app_main.c
└── components
    ├── serial_transport
    ├── protocol
    ├── motion_controller
    ├── stepper_executor
    ├── yaw_observer
    ├── safety_manager
    └── status_reporter
```

## 模块职责

### app_main

位置：`main/app_main.c`

职责：

- 打印启动日志。
- 初始化基础模块。
- 初始化小型 yaw motion_controller，保持 EN HIGH / STEP LOW，注册 motion/stop 接受回调；正常启动不执行自动测试运动。
- 循环读取串口行。
- 将完整一行交给 `protocol`。
- 如果协议层生成响应，则交给 `serial_transport` 发送。

不应该在 `app_main.c` 中放 JSON 解析细节。

UART/NDJSON/protocol 只由 app_main 调用。protocol 完整验证 motion 后调用接受回调，将单笔 yaw 请求交给固定在 RMT 初始化核的 worker；stop 使用任务通知。worker 独占 executor，通过 wait 完成机制更新整数位置。protocol 不等待运动完成。历史 UART/RMT 并发/stop harness 已真机验证；当前 yaw motion 路径也已按限定范围真机验证：18 deg/s、人工 session zero、0°→约+45°→0°以及运动中 stop。位置是开环估计；截断后 UNKNOWN。

### serial_transport

位置：`components/serial_transport`

职责：

- 初始化串口。
- 从串口读取字节。
- 按 `\n` 组装成一行消息。
- 对外发送一行，并自动追加 `\n`。
- 限制输入缓冲区长度，防止无限增长。

不应该理解 JSON 字段，也不应该判断 `ping`、`motion` 等协议类型。

### protocol

位置：`components/protocol`

职责：

- 解析一行 JSON。
- 校验当前阶段必需字段。
- 完整校验冻结 motion 的 yaw-only 输入（包括可选 duration_ms 预算），在全部校验通过后调用接受回调；pitch/roll/未知轴使用 unsupported_axis。
- 识别 `ping`。
- 生成 `pong` 响应字符串。
- 校验冻结 stop 请求，通过上层注册的接受回调通知执行任务，生成冻结 stop ack。

不应该直接调用串口发送函数。协议层当前只生成响应，具体通过什么通道发送由上层决定。

### motion_controller

位置：`components/motion_controller`

当前状态：yaw-only vertical slice 已完成限定范围真实硬件验证；Startup Reference V1 已通过 119 项 host tests、ESP-IDF build 与 SR-1；YC2 characterization 数据采集通过。

启动 EN HIGH / STEP LOW，reference UNREFERENCED、position_valid=false；current_steps=0 仅初值，不声明 boot 自由位置为受控零位。首次 accepted motion（包括 target=0）ACK 后由唯一 worker 执行 EN LOW 和逐 tick 可取消的 100 ms settle，再在 `s_lock` / generation 下 commit REFERENCED、current_steps=0。reference enum 与 PENDING/RUNNING/CLEANUP/IDLE transaction phase 独立；settle 时 transaction 为 RUNNING，但尚未授权 STEP。100 ms 是 prototype provisional 值，不是物理稳定判定。

reference commit 后，0 pulse 请求直接唯一 completed；非零请求另经同一锁内 STEP authorization 才调用 executor。`round(target_deg * 3200 / 360)` 计算 absolute steps，delta 基于励磁后 logical zero 或后续 current_steps，pps 来自 speed_dps。正常完成后才提交 target，EN 保持 LOW；已 REFERENCED 的 zero-delta 不重复 settle。

Stop 在 reference commit 前获胜会取消 commit/STEP并置 UNKNOWN_LOCKED、stopped/false；commit 后但 STEP authorization 前获胜保留 REFERENCED、stopped/true且不发 STEP；授权后保持原保守 UNKNOWN_LOCKED、stopped/false。成功 Stop 保持 EN；UNKNOWN 拒绝零/非零 absolute motion，只有新 boot 初始化重置。timeout/fault 仍先 EN HIGH isolation 并锁存 FAULT。所有 GPIO/RMT、等待、日志及 TX 在 controller 锁外；Stop/timeout 使用既有原子 ownership claim。

V0.2 使用已有 busy、position_unknown、unrepresentable_motion、device_fault 拒绝，不改 wire/ACK/唯一终态。没有 VM sense，reference/position_valid 仅在外部持续供电前提下是 open-loop 内部可用性；不含编码器验证、无失步或机械精度保证，运行中 VM 掉电/恢复未解决。

SR-1 实测：boot diagnostic RAW=3913/yaw=0°；首次 target=0 稳定端点 A 为 RAW=3908/yaw=+0.44°（励磁相关 observer 位移）；同 session 首次 +45°稳定端点 B 为 RAW=3403/yaw=+44.82°。A→B 为−505 RAW counts / +44.384766° canonical，controller delta=400 steps。该观测说明本次 +45°相对励磁后 controller reference 执行；不是产品精度或校准结果。无示波器，0 STEP 由生产软件路径确认。SR-1没有测试 Stop 硬件边界。

Yaw Characterization V2（Energized Reference）基于 committed `f85e8ec`，同一 boot/session、VM-GND 实测 24V、18 dps；先用首次 target=0 建立 energized controller reference R（RAW=3439，observer diagnostic yaw=-2.55°），随后完成 A/B 两轮各 0→15→30→45→30→15→0。boot RAW=3410 到 R 约 29 counts 是励磁相关位移，方向/大小不固定，不作为 calibration 数据。12 个 endpoint 的数据和两种拟合口径见 `PROJECT_STATUS.md`；结论是 YC2_DATA_PASS、重复性约 0–1 count，误差呈位置/方向相关结构。没有据此冻结比例补偿，当前磁铁与 AS5600 几何保持不变，精修推迟到 PCB 和 3D 产品结构阶段。该结果是样机表征，不是产品精度或校准验收。

后续完整控制器职责：

- 接收已验证的运动命令。
- 管理 yaw / pitch / roll 三轴运动状态。
- 与具体底层驱动适配层协作。

### stepper_executor

位置：`components/stepper_executor`

每个实例独立持有 STEP/DIR/EN GPIO、非 DMA RMT TX channel、48-symbol memory、单笔事务及有限脉冲 profile 缓冲。上层传每脉冲周期（微秒），组件生成固定 10 us HIGH、余时 LOW 的 RMT symbol；完成回调通知等待任务，stop 停止当前事务并保持 STEP LOW。当前只实例化 yaw 的 GPIO4/5/6。未来三轴可各占一个 TX channel；pitch/roll 引脚、电机、同步与规划均未确定。

成功 stop 不改变 EN。停用 RMT 后，预装 STEP LOW 并用 `gpio_set_direction(..., GPIO_MODE_OUTPUT)` 切回软件 GPIO，再复位 encoder；新 start 前用 `rmt_tx_switch_gpio()` 恢复 RMT 路由。仅一笔事务，停用后无 PROGRESS 后继事务可重播，COMPLETE 描述符供下一笔新事务回收。用户报告真机验收确认原动作提前停止、STEP LOW、EN 保持励磁、约 5 秒后新的 80-pulse 事务正常且无旧 transaction 重放，最终 EN HIGH cleanup。该 harness 重启动作仅用于验收，不是协议 stop 的自动恢复语义；不做位置估算。

当前单轴 RMT executor 真机基线为 ESP-IDF v5.5.5、非 DMA、48-symbol memory、STEP HIGH 10 us、1/16 microstep、每方向 800 pulses（约 1/4 圈），200/400/200 accel/cruise/decel，160 -> 500 -> 160 pps。此基线及并发/stop 验收仅覆盖当前 yaw 测试硬件与测试条件，不代表负载、多轴、长期可靠性或闭环位置反馈已验证。

### yaw_observer

位置：`components/yaw_observer`

当前状态：AS5600 yaw read-only observer V1。使用 GPIO8/9、100 kHz I2C master 读取 AS5600 0x36；独立低优先级任务定期采样，通过 snapshot 提供读数。首个有效样本建立 observer-only session reference，canonical yaw 从约 0°开始。坐标方向为 positive yaw 时 RAW 减少、canonical yaw 增加。

传感器读数、日志或失败状态均不调用 motion_controller、stepper_executor 或 protocol，也不改变 target、Stop 语义或 `position_valid`。采样无效/中断后，恢复时重新锚定；`continuity_valid=false`，不补算或推断采样缺口中的运动。该 reference 不是 controller zero、homing 或机械绝对零位。

Gate A/B/C/D 已按当前硬件与限定场景通过；修复后的 Gate D 在同 session 两次 0°↔+45°端点读数重复。YC2 使用励磁后 reference 完成两轮角度矩阵；observer 保持 READ-ONLY。硬件 wrap-around、角度校准、闭环、homing、pitch/roll encoder、负载与长期可靠性仍未验证。

本轮 observer 源码和 reference 语义未修改：controller reference commit 不通知其 re-anchor，boot diagnostic zero 与励磁后 controller logical zero 可以不同。observer 仍可观测首次 EN alignment shift，但不参与成功裁决。

稳定版本已有 Desktop V0.2 motion/Stop E2E、generation race 修复、拒绝码与整体 watchdog。Startup Reference V1 的 SR-1 与 YC2 数据采集均已通过；reference 阶段 Stop 的硬件边界仍需另行验证。下一阶段为 Yaw Closed-loop Architecture V1，优先跑通反馈链、有限修正和安全语义，不追求产品级角度精度。EN 产品级 hold/release、真实故障隔离、VM 检测、多轴/负载/长期可靠性仍待解决或验证。pitch/roll、三轴并发/sync、AS5600 hardware wrap、homing 与闭环未验证。

### safety_manager

位置：`components/safety_manager`

当前状态：仅有模块骨架，未实现安全逻辑。

未来职责：

- 管理急停。
- 管理限位/回零相关安全策略。
- 管理运动范围限制。
- 在异常情况下阻止危险动作。

### status_reporter

位置：`components/status_reporter`

当前状态：最小初始化骨架。

未来职责：

- 生成设备状态。
- 为桌面端提供状态查询数据。

## 当前数据流

```text
电脑串口工具
  ↓ 一行 NDJSON，以 \n 结束
serial_transport_read_line()
  ↓ 完整字符串
app_main.c
  ↓ 调用
protocol_build_response()
  ↓ 如需响应，返回 JSON 字符串
app_main.c
  ↓ 调用
serial_transport_write_line()
  ↓ 自动追加 \n
电脑串口工具
```
