# Character Dock Agent 交接规则

本文档给后续接手 Character Dock 项目的 Agent 使用。项目状态必须以仓库文件为准，不要只依赖聊天上下文。

## 当前稳定基线（2026-10-08）

- Git 根目录：`D:\Des_Pet`；本轮文档基线对应已验收代码 checkpoint `7ddc61e feat(firmware): add feedback-verified yaw closed loop v1`。本轮仅同步交接上下文，文档提交会成为后续 Git HEAD，其父级功能 checkpoint 仍为 `7ddc61e`。状态文档中更早的 HEAD 只代表对应历史 checkpoint。
- Protocol V0.1 与 V0.2 均 FROZEN；协议依据分别为 `docs/PROTOCOL_V0.1.md` 和 `docs/PROTOCOL_V0.2.md`，不得因实现需要擅自改 wire contract。
- Firmware Yaw Closed-loop V1：**SOFTWARE PASS / PRE_HARDWARE PASS / FEEDBACK-GATED COMPLETION HW PASS / BOUNDED CORRECTION HW PENDING**。`completed / position_valid=true` 要求 AS5600 fresh endpoint feedback verify 成功，不再仅凭 RMT pulses 完成。+15°：primary 133 pulses、measured 14.766°、error +0.234°、0 correction、completed/true；+45°：primary 400 pulses、measured 45.176°、error −0.176°、0 correction、completed/true。两次均自然落入 prototype success band；correction/reverify 硬件路径仍待验收，须在 Pre-PCB Freeze 前关闭。脉冲数是软件执行证据，不是独立仪器测得的电气边沿数。
- 启动为 EN HIGH、STEP LOW、controller UNREFERENCED。首次 accepted yaw motion 才 EN LOW，经过 provisional 100 ms settle 后提交 controller energized-session logical reference，再独立采集 feedback reference。首次 target=0 也须完成两个 reference 与 feedback verify，且不启动 primary STEP。Observer 保留独立 boot diagnostic reference，不等于 controller reference 或机械物理零位。
- AS5600 observer 仍只读采样；closed-loop controller 会消费其 snapshot 作 motion success 判定，因此反馈失败会影响 motion terminal。硬件 wrap 未验证，无产品级精度承诺；不使用 YC2 global scale correction；当前磁铁几何为 prototype，机械精修推迟至 PCB/3D 阶段。
- Desktop/Action Engine 当前可用动作仅 `look_left`、`look_center`、`stop`。匹配 ACK 仅表示 accepted；正常 motion Promise 仅在匹配合法 `motion_result` terminal 时结算，ACK 不表示完成。没有固定 motion completion timer、自动 +45°→0°序列或角色多步骤编排。
- 下一主线：Character Action Orchestration V1。只读架构审计已完成，结论 `ORCHESTRATION_V1_READY_FOR_IMPLEMENTATION`。实现方向为 main process 小型 `CharacterActionCoordinator`；单 active action，第二动作 reject，不 queue、不 replace；位置依赖步骤必须 `outcome === 'completed' && positionValid === true`。Stop ACK 不结算原 motion。当前窗口退出直接 disconnect，graceful Stop/shutdown 尚待实现。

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
6. `docs/PROTOCOL_V0.2.md`（当前桌面/固件生命周期依据；V0.1 仍冻结）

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
- 未经当前任务明确授权的 Electron 端修改
- 擅自扩展 motion 协议
- 擅自改 ESP-IDF 版本
- 擅自改 ESP32 target

## 当前固件边界

- 当前固件包含 ESP32-S3 UART/NDJSON、Protocol V0.1/V0.2、yaw motion/stop、nonblocking RMT stepper_executor、AS5600 read-only observer 与 Yaw Closed-loop V1。V0.2 motion terminal 的成功结果由 endpoint feedback verify 门控。
- 当前 session reference 是首次 accepted yaw motion 励磁 settle 后建立的 controller logical reference，并另行取得 feedback reference；它不等于 observer boot diagnostic reference 或机械物理零位。系统没有 VM sense，也不承诺产品级角度精度。
- Yaw Closed-loop V1 已在受限真机范围完成 +15° / +45° feedback-gated completion 验证；bounded correction/reverify 硬件路径仍 PENDING。不得把未触发的纠偏路径写成硬件 PASS 或 FAIL。
- B1/B2 raw NUL/CR framing 与严格 JSON lexical validation 已完成 15 项 host 软件测试、build/size/diff-check；物理 UART 上的输入边界仍需独立复验。
- 当前闭环仅 yaw 单轴。pitch/roll、三轴并发/sync、homing、TMC UART 和硬件 wrap-around 尚未实现或验证；EN 产品策略、VM sensing、故障注入、负载和长期可靠性仍有限制。
- 对外通信字段统一使用 `snake_case`。
- 串口 framing 使用 NDJSON：一条 JSON 一行，以 `\n` 结束。

