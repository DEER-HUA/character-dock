# Character Dock APP 冻结决策

本文件只记录 APP 如何落实项目决策。硬件、坐标、协议和证据规则的权威定义分别在 [Root 决策](../../docs/CHARACTER_DOCK_DECISIONS.md)、冻结 Protocol 文档及 [Root 工程宪章](../../docs/CHARACTER_DOCK_ENGINEERING_RULES.md)。改变 Root 冻结事项必须先取得总工程授权。

## Coordinator ownership

- Main 中只有一个 `CharacterActionCoordinator` 负责角色动作 run。人工 Look 与显式 Demo 共用该所有权。
- 同时只允许一个 active run；第二个动作被拒绝，不排队、不替换、不隐式取消。
- runId、stepId 和 revision 用于约束异步回调归属。旧 run、旧步骤和过期快照不得推进或覆盖当前状态。
- 用户取消或 transport loss 后，Coordinator 不得继续 reaction 后步骤或自动回中。Reaction hold 是视觉节奏，不是硬件完成期限。

## Terminal 驱动及 ACK 边界

- motion ACK 只表示设备接受请求。正常 accepted motion 等待匹配原 `seq + motion_id` 的真实 `motion_result`；APP 不设置正常 motion 完成超时。
- 只有 `outcome === 'completed' && positionValid === true`，且当前 run 仍拥有步骤并未取消时，Coordinator 才可推进依赖位置的后续步骤。
- Stop ACK 是 Stop 请求的独立结果，不结算原 motion，也不证明实体停止。原 motion terminal 必须按原身份匹配。
- 缺少 terminal 的异常传输路径只能报告 unknown/unconfirmed；不得伪造 `stopped`、`completed` 或 `position_valid`。

## UNKNOWN 与 Link Loss

- Renderer 的按钮权限来自设备状态和 Coordinator 状态；Main/ActionEngine/SerialConsole 是动作安全判定路径，Renderer 文案不是安全控制器。
- `positionUncertain` 为真时，ActionEngine 和 SerialConsole 均不能接受绝对 yaw。Reconnect、Ping、Observer 读数、idle 或 APP 重启不能清除 UNKNOWN。
- transport close/error 会使通信能力和位置可信度失效，并取消未结束动作的后续步骤。未获 terminal 的已接受 motion 结果为 unknown，不能推断物理电机已停止。
- `SerialPort.isOpen === false` 不等于底层资源释放。closing/close_failed 资源必须保持可追踪 ownership；旧 port 的迟到事件不能更新新连接状态。

## Shutdown 边界

- Window close、before-quit 和主动 Disconnect 使用既有 Shutdown 机制；新动作先被冻结，必要 Stop 至多一次，随后独立等待原 motion terminal 与 transport cleanup。
- 既有 5000ms Stop/terminal 等待与 1000ms disconnect 预算只用于 Shutdown cleanup；不得把它们改成正常 motion completion timer。
- cleanup 的协议/transport confirmed 不表示物理停止已独立确认。ACK、terminal、cleanup 结算和现场物理观察是不同证据。

## Renderer 状态来源与表现

- Renderer 使用 Main 设备状态和 Coordinator 快照；不可根据连接、Ping、日志、稳定传感器显示或 CSS 动画推断位置可信。
- 状态订阅按 runId/revision 避免旧快照覆盖新状态；动作按钮权限通过既有 `characterControls` 判定。
- 用户方向文案与内部动作语义分开：内部 `looking-left` / `look_left` 对应角色自身左侧和 APP target +45°；面向用户的文案为“向右看”，屏幕 cue 向右。回中内部 `looking-center` / `look_center` 是 session reference 0°，用户文案为“回到正前方”。
- 视觉 cue 不承诺与屏幕绘制帧或电机物理运动同步。此处不定义机械绝对零点、真实方向电气符号或协议语义。
