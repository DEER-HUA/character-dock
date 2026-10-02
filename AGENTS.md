# Character Dock Agent 交接规则

本文档给后续接手 Character Dock 项目的 Agent 使用。项目状态必须以仓库文件为准，不要只依赖聊天上下文。

## 项目位置

- 项目根目录：`D:\Des_Pet`
- 当前固件工程：`D:\Des_Pet\firmware\character-dock-firmware`
- 交接文档目录：`D:\Des_Pet\docs`

## 必读文档

每次开始工作前，先阅读：

1. `docs/PROJECT_STATUS.md`
2. `docs/ARCHITECTURE.md`
3. `docs/PROTOCOL_V0.1.md`
4. `docs/DECISIONS.md`
5. `docs/NEXT_TASKS.md`

## 工作规则

- 单次任务尽量小型化，完成一个可独立验收的小阶段后停止并汇报。
- 每完成一个可独立验收的小阶段，必须更新 `docs/PROJECT_STATUS.md` 和 `docs/NEXT_TASKS.md`。
- 涉及架构、协议、环境版本、硬件选择的决定，必须同步更新 `docs/DECISIONS.md`。
- 涉及通信协议字段、消息格式、分帧方式的变化，必须同步更新 `docs/PROTOCOL_V0.1.md`，并在修改前确认不会破坏既有约定。
- 修改固件代码后必须执行实际构建验证，至少运行 `idf.py build`；需要干净验证时运行 `idf.py fullclean` 后再 `idf.py build`。
- 如果发现会话即将结束、额度不足或无法继续，优先停止新增功能，立刻更新 `docs/PROJECT_STATUS.md` 和 `docs/NEXT_TASKS.md`。

## 当前禁止事项

除非用户明确进入对应阶段，否则不要实现：

- 步进电机控制
- GPIO 引脚绑定
- 具体驱动芯片适配
- Wi-Fi / BLE
- OTA
- AI 功能
- Electron 端修改
- 擅自扩展 motion 协议
- 擅自改 ESP-IDF 版本
- 擅自改 ESP32 target

## 当前固件边界

- 当前固件已包含 ESP32-S3 UART/NDJSON、`ping -> pong`、yaw-only Protocol V0.1 `motion -> ack` / `stop -> ack`、session-zero motion_controller 与 nonblocking RMT stepper_executor。
- 单轴 yaw 通过限定范围真实硬件验证：18 deg/s 下人工 session zero 的约 0°→+45°→0° open-loop 往返，以及运动中 stop；stop 后位置为 UNKNOWN。此状态不代表编码器闭环、精确绝对角度、全速度范围或完整产品控制器已验证。
- B1/B2 raw NUL/CR framing 与严格 JSON lexical validation 已完成 15 项 host 软件测试、build/size/diff-check；物理 UART 上的输入边界仍需独立复验。
- 当前仅 yaw 单轴。pitch/roll、三轴并发/sync、AS5600/homing、TMC UART、状态查询和完整错误响应尚未实现或验证。
- 对外通信字段统一使用 `snake_case`。
- 串口 framing 使用 NDJSON：一条 JSON 一行，以 `\n` 结束。

