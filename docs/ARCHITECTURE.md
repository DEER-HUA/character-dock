# Character Dock 架构说明

更新时间：2026-10-08

## 总体目标

Character Dock 是一个桌面软件与 ESP32-S3 硬件底座配合的桌宠系统。本轮文档基线对应最新已验收代码 checkpoint `7ddc61e feat(firmware): add feedback-verified yaw closed loop v1`。Yaw Closed-loop V1 已提交；状态为 **SOFTWARE PASS / PRE_HARDWARE PASS / FEEDBACK-GATED COMPLETION HW PASS / BOUNDED CORRECTION HW PENDING**。文档同步提交会成为新的 Git HEAD，产品代码功能基线仍为 `7ddc61e`。更早的 `eff8c38` 是 YC2 历史 checkpoint。磁铁/AS5600 安装仍是功能开发样机。

## Yaw Closed-loop V1（稳定 checkpoint `7ddc61e`）

- 调用链：冻结Protocol V0.2 → motion_controller单worker → finite RMT primary → cache反馈验证 → 有限纠偏/reverify → 唯一terminal。APP和协议wire不变；无PID或YC2 scale correction。
- yaw_observer只读采样/发布，不调用controller。snapshot追加现有累计状态的canonical_yaw_counts，复用sample_counter；原方向、unwrap、采样任务、boot diagnostic reference不变。
- yaw_feedback为纯数据层，无I2C/GPIO/RMT/task。snapshot复制并释放observer锁后才进入controller锁；等待窗口yield，s_lock内无TX/log/等待/硬件cleanup。
- lazy-arm的100ms settle和controller logical reference之后捕获barrier S，丢弃首个新sample S+1，使用S+2起的新鲜稳定窗口中位数建立独立feedback zero。observer不re-anchor；feedback reference session内不重建。
- feedback reference/verify在integer unwrapped count域进行，候选样本age≤150ms、3个不同序号和递增时间、跨度≥100ms、P-P≤2 counts，窗口最长500ms。RAW wrap不直接用RAW median处理；硬件wrap仍NOT VERIFIED。
- 首次0不启动STEP；已有reference的zero-delta也必须verify。primary和每次correction完整reap后更新signed actuator ledger并捕获新barrier，不能仅因RMT完成就提交current_steps/terminal。
- current_steps最终verified success才更新nominal target；ledger记录完整reap的实际signed脉冲，截断不估算，UNKNOWN时仅诊断。correction用理论3200 pulses/rev，不补比例，最多3次、18 pulses/次、44总计、最多一次反向；成功带0.5°及触发0.6°均为prototype候选值。
- 单事务generation之外有独立burst序号和executor ticket；同核单worker独占executor，queue depth=1，完整reap后才下一burst。保留官方ISR完成顺序约束，不承诺多owner/跨core/排队后的隔离仍成立。
- Stop依据sticky STEP授权、reference完整性和未STEP时最近verified位置健康裁决；曾STEP则stopped/false，reference不全也false，健康未STEP可true。成功Stop保持EN。feedback失败→UNKNOWN_LOCKED/failed-device_fault且不hard-latch；硬件cleanup故障/timeout走既有EN HIGH isolation。一个ACK起算total deadline覆盖全部阶段，不续期。
- deadline推进统一由controller的`yaw_advance_locked`裁决：调用方持有`s_lock`，验证generation/ownership、锁内读取`esp_timer_get_time()`；`now>=s_deadline_us`当场claim timeout/CLEANUP，未过期才允许arm、controller/feedback reference commit、endpoint verify、primary/correction burst授权、后续phase推进及completion claim+nominal target提交。锁外初步检查仅用于调度，不能替代锁内裁决。timeout owner随后在锁外做EN isolation和唯一终态；Stop已先绑定的既有优先语义不变。完整burst reap保留实际ledger记录，但后续verify phase仍须裁决deadline。
- 软件证据：194/194 host tests、ESP-IDF v5.5.5 build、diff-check PASS；bin277,216 bytes。新增25项使用虚拟clock覆盖deadline竞态与边界。P1 atomic deadline blocker已关闭；未做校准或精度承诺。
- 硬件证据：CL1_HW1_PASS与CL1_HW2_NEEDS_REVIEW。两次新session首次target=0均建立controller及feedback reference并verified completed/true（feedback_zero_count分别25、3）。同session +15°：primary 133 pulses，measured 14.766°、error +0.234°、无correction、completed/true、nominal current_steps=133；+45°：primary 400 pulses，measured 45.176°、error -0.176°、无correction、completed/true、nominal current_steps=400。证明AS5600 fresh feedback参与成功完成判定，不再以RMT结束作为completed条件。两次primary均自然进入±0.5° prototype success band，因此bounded correction/reverify已有host覆盖但真机仍PENDING；不降低阈值、不加scale/offset、不随机重复碰运气。
- 这不是产品最终完成或角度精度验收。prototype阈值仍待产品阶段定值；无VM sense；hardware wrap仍NOT VERIFIED；磁铁/AS5600几何精修推迟至PCB+3D阶段。无YC2 scale correction。
- 后文标明为历史的 checkpoint 中，“observer不影响position_valid”和“RMT完成即可completed”只描述当时版本。当前 observer 本身仍只读采样，但 controller 会消费其 snapshot；fresh endpoint feedback verify 才能支持成功 terminal，反馈失败可以使 accepted motion 失败并令位置无效。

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
- AS5600 yaw read-only observer V1：独立低优先级采样任务，本身不作控制裁决；Gate A/B/C/D 已按限定条件真机验证
- 单轴Yaw Closed-loop V1：controller消费observer cache进行端点验证及有限纠偏；feedback-gated completion已真机通过，bounded correction硬件仍PENDING

当前不实现：

- 三轴联动、pitch/roll 闭环与多轴完整控制器（当前仅 yaw 实现反馈门控）
- homing、pitch/roll encoder、TMC UART；yaw端点闭环feedback completion已真机验证，correction硬件仍待触发验收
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

UART/NDJSON/protocol 只由 app_main 调用。protocol 完整验证 motion 后调用接受回调，将单笔 yaw 请求交给固定在 RMT 初始化核的 worker；stop 使用任务通知。protocol 不等待运动完成。当前成功 terminal 需在 primary 执行后完成 AS5600 fresh endpoint feedback verify；单轴 yaw 的 +15° 与 +45°反馈门控完成已通过限定真机验证。controller energized-session logical reference 与独立 feedback reference 不等于物理绝对零点；无 VM sense，不能保证掉电检测或产品角度精度。更早的 open-loop / 人工参考线动作记录是历史验收范围。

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

reference commit 后，首次 target=0 的请求不产生 STEP，但仍须完成独立 feedback reference 与 endpoint verify 才能唯一 completed；不能因零 pulse 直接完成。非零请求另经同一锁内 STEP authorization 才调用 executor。`round(target_deg * 3200 / 360)` 计算 absolute steps，delta 基于励磁后 logical reference 或后续 verified current_steps，pps 来自 speed_dps。只有最终 feedback-verified success 才提交 nominal target，EN 保持 LOW；已 REFERENCED 的 zero-delta 仍须 verify，不重复 settle。

Stop 在 reference commit 前获胜会取消 commit/STEP并置 UNKNOWN_LOCKED、stopped/false；commit 后但 STEP authorization 前获胜保留 REFERENCED、stopped/true且不发 STEP；授权后保持原保守 UNKNOWN_LOCKED、stopped/false。成功 Stop 保持 EN；UNKNOWN 拒绝零/非零 absolute motion，只有新 boot 初始化重置。timeout/fault 仍先 EN HIGH isolation 并锁存 FAULT。所有 GPIO/RMT、等待、日志及 TX 在 controller 锁外；Stop/timeout 使用既有原子 ownership claim。

V0.2 使用已有 busy、position_unknown、unrepresentable_motion、device_fault 拒绝，不改 wire/ACK/唯一终态。当前 `completed / position_valid=true` 还要求 controller 的 AS5600 fresh endpoint feedback verify 成功。没有 VM sense；session reference 与 position_valid 不等于机械绝对位置或产品级精度保证，运行中 VM 掉电/恢复仍无法检测。传感器 wrap-around、homing、负载与长期可靠性仍未验证。

SR-1 实测：boot diagnostic RAW=3913/yaw=0°；首次 target=0 稳定端点 A 为 RAW=3908/yaw=+0.44°（励磁相关 observer 位移）；同 session 首次 +45°稳定端点 B 为 RAW=3403/yaw=+44.82°。A→B 为−505 RAW counts / +44.384766° canonical，controller delta=400 steps。该观测说明本次 +45°相对励磁后 controller reference 执行；不是产品精度或校准结果。无示波器，0 STEP 由生产软件路径确认。SR-1没有测试 Stop 硬件边界。

Yaw Characterization V2（Energized Reference）基于 committed `f85e8ec`，同一 boot/session、VM-GND 实测 24V、18 dps；先用首次 target=0 建立 energized controller reference R（RAW=3439，observer diagnostic yaw=-2.55°），随后完成 A/B 两轮各 0→15→30→45→30→15→0。boot RAW=3410 到 R 约 29 counts 是励磁相关位移，方向/大小不固定，不作为 calibration 数据。12 个 endpoint 的数据和两种拟合口径见 `PROJECT_STATUS.md`；结论是 YC2_DATA_PASS、重复性约 0–1 count，误差呈位置/方向相关结构。没有据此冻结比例补偿，当前磁铁与 AS5600 几何保持不变，精修推迟到 PCB 和 3D 产品结构阶段。该结果是样机表征，不是产品精度或校准验收。

未来扩展到多轴时的控制器职责：

- 接收已验证的运动命令。
- 管理 yaw / pitch / roll 三轴运动状态。
- 与具体底层驱动适配层协作。

### stepper_executor

位置：`components/stepper_executor`

每个实例独立持有 STEP/DIR/EN GPIO、非 DMA RMT TX channel、48-symbol memory、单笔事务及有限脉冲 profile 缓冲。上层传每脉冲周期（微秒），组件生成固定 10 us HIGH、余时 LOW 的 RMT symbol；完成回调通知等待任务，stop 停止当前事务并保持 STEP LOW。当前只实例化 yaw 的 GPIO4/5/6。未来三轴可各占一个 TX channel；pitch/roll 引脚、电机、同步与规划均未确定。

成功 stop 不改变 EN。停用 RMT 后，预装 STEP LOW 并用 `gpio_set_direction(..., GPIO_MODE_OUTPUT)` 切回软件 GPIO，再复位 encoder；新 start 前用 `rmt_tx_switch_gpio()` 恢复 RMT 路由。仅一笔事务，停用后无 PROGRESS 后继事务可重播，COMPLETE 描述符供下一笔新事务回收。用户报告真机验收确认原动作提前停止、STEP LOW、EN 保持励磁、约 5 秒后新的 80-pulse 事务正常且无旧 transaction 重放，最终 EN HIGH cleanup。该 harness 重启动作仅用于验收，不是协议 stop 的自动恢复语义；不做位置估算。

单轴 RMT executor 的已验收测试基线为 ESP-IDF v5.5.5、非 DMA、48-symbol memory、STEP HIGH 10 us、1/16 microstep、每方向 800 pulses（约 1/4 圈），200/400/200 accel/cruise/decel，160 -> 500 -> 160 pps。它描述底层 executor 测试，不单独构成闭环位置证据；当前 yaw motion 成功另由上层 feedback verify 门控。该基线及并发/stop 验收仅覆盖测试硬件和条件，不代表负载、多轴或长期可靠性已验证。

### yaw_observer

位置：`components/yaw_observer`

当前状态：AS5600 yaw read-only observer V1。使用 GPIO8/9、100 kHz I2C master 读取 AS5600 0x36；独立低优先级任务定期采样，通过 snapshot 提供读数。首个有效样本建立 observer-only session reference，canonical yaw 从约 0°开始。坐标方向为 positive yaw 时 RAW 减少、canonical yaw 增加。

observer 自身只采样和发布 snapshot，不调用 motion_controller、stepper_executor 或 protocol。closed-loop motion_controller 会读取 snapshot 并用其健康状态与 endpoint 值判断已接受 motion 的结果；因此采样无效、陈旧或 continuity 丢失可能导致该 motion failed/position invalid。observer 恢复采样时会重锚并标记 `continuity_valid=false`，不补算采样缺口运动。observer diagnostic reference 不是 controller reference、homing 或机械绝对零位。

Gate A/B/C/D 已按各自历史范围通过；修复后的 Gate D 在同 session 两次 0°↔+45°端点读数重复。YC2 使用励磁后 reference 完成两轮角度矩阵。observer 保持 READ-ONLY sampler，但当前 yaw controller 消费 snapshot 做 feedback-gated completion。硬件 wrap-around、角度校准、homing、pitch/roll encoder、负载与长期可靠性仍未验证；correction/reverify 硬件仍 PENDING。

observer 与 controller reference 独立：controller reference commit 不通知 observer re-anchor，boot diagnostic zero 与励磁后 controller logical reference 可以不同。observer 不拥有成功裁决；motion_controller 会读取其 snapshot 并完成 feedback verify。

稳定版本已有 Desktop V0.2 motion/Stop E2E、generation race 修复、拒绝码与整体 watchdog。Startup Reference V1 的 SR-1、YC2 数据采集及 Closed-loop V1 feedback-gated completion 硬件验收均已通过；bounded correction 硬件仍待验收。下一主线为 **Character Action Orchestration V1**：只读设计已完成，建议在 Electron main 新增小型 `CharacterActionCoordinator`，位置依赖 step 只在 `completed && position_valid=true` 后推进。现有 Action Engine 只有 `look_left`、`look_center`、`stop`，尚无自动角色 sequence。EN 产品级 hold/release、真实故障注入、VM 检测、多轴/负载/长期可靠性仍待解决或验证；pitch/roll、三轴并发/sync、AS5600 hardware wrap 与 homing 仍未验证；不承诺产品级角度精度。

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
