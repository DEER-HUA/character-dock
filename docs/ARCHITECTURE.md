# Character Dock 架构说明

更新时间：2026-10-02

## 总体目标

Character Dock 是一个桌面软件与 ESP32-S3 硬件底座配合的桌宠系统。单轴 RMT executor 的正反运动、加减速、UART 并发及 stop/restart 已按用户报告通过真机验收。桌面端到 yaw 实体电机的最小端到端联调仍待开展。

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
- 单轴 `stop -> ack` 与有限 restart 测试（已真机验证）
- 单轴 RMT STEP 执行层正反运动、加减速，以及 RMT 运动期间 UART/Protocol ping-pong 并发（已真机验证）

当前不实现：

- 正式 `motion_controller`、三轴联动与协议 motion 接入
- homing、传感器、TMC UART
- Wi-Fi / BLE
- OTA
- AI
- Electron 桌面端功能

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
    ├── safety_manager
    └── status_reporter
```

## 模块职责

### app_main

位置：`main/app_main.c`

职责：

- 打印启动日志。
- 初始化基础模块。
- 启动一个独立电机测试任务执行 10 秒安全等待及最多 5 对正反动作；任务固定到 RMT 中断分配核，独占 executor，在短完成等待间隔检查 stop 通知并让出 CPU。
- 循环读取串口行。
- 将完整一行交给 `protocol`。
- 如果协议层生成响应，则交给 `serial_transport` 发送。

不应该在 `app_main.c` 中放 JSON 解析细节。

现有 UART/NDJSON/protocol 只由 `app_main` 调用。protocol 用注册回调接受 stop 并通知电机任务，不依赖 GPIO/RMT，不直接发送串口数据。电机任务的等待不阻塞串口处理；测试结束后任务阻塞待命，使 stop 目标句柄始终有效。根据用户报告，UART/RMT 并发及 stop/restart 均已真机通过。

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
- 识别 `ping`。
- 生成 `pong` 响应字符串。
- 校验冻结 stop 请求，通过上层注册的接受回调通知执行任务，生成冻结 stop ack。

不应该直接调用串口发送函数。协议层当前只生成响应，具体通过什么通道发送由上层决定。

### motion_controller

位置：`components/motion_controller`

当前状态：仅有模块骨架，未实现运动控制。

未来职责：

- 接收已验证的运动命令。
- 管理 yaw / pitch / roll 三轴运动状态。
- 与具体底层驱动适配层协作。

### stepper_executor

位置：`components/stepper_executor`

每个实例独立持有 STEP/DIR/EN GPIO、非 DMA RMT TX channel、48-symbol memory、单笔事务及有限脉冲 profile 缓冲。上层传每脉冲周期（微秒），组件生成固定 10 us HIGH、余时 LOW 的 RMT symbol；完成回调通知等待任务，stop 停止当前事务并保持 STEP LOW。当前只实例化 yaw 的 GPIO4/5/6。未来三轴可各占一个 TX channel；pitch/roll 引脚、电机、同步与规划均未确定。

成功 stop 不改变 EN。停用 RMT 后，预装 STEP LOW 并用 `gpio_set_direction(..., GPIO_MODE_OUTPUT)` 切回软件 GPIO，再复位 encoder；新 start 前用 `rmt_tx_switch_gpio()` 恢复 RMT 路由。仅一笔事务，停用后无 PROGRESS 后继事务可重播，COMPLETE 描述符供下一笔新事务回收。用户报告真机验收确认原动作提前停止、STEP LOW、EN 保持励磁、约 5 秒后新的 80-pulse 事务正常且无旧 transaction 重放，最终 EN HIGH cleanup。该 harness 重启动作仅用于验收，不是协议 stop 的自动恢复语义；不做位置估算。

当前单轴 RMT executor 真机基线为 ESP-IDF v5.5.5、非 DMA、48-symbol memory、STEP HIGH 10 us、1/16 microstep、每方向 800 pulses（约 1/4 圈），200/400/200 accel/cruise/decel，160 -> 500 -> 160 pps。此基线及并发/stop 验收仅覆盖当前 yaw 测试硬件与测试条件，不代表负载、多轴、长期可靠性或闭环位置反馈已验证。

下一阶段为桌面端 -> Protocol V0.1 -> ESP32 -> yaw 单轴实体电机的最小端到端联调；AS5600/位置反馈不作为前置条件。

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
