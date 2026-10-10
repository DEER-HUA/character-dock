# Character Dock 项目状态

更新时间：2026-10-09

> **历史记录文档**：本文保留各阶段的状态快照和验收记录。当前工程判断以 `CHARACTER_DOCK_PROJECT_STATE.md`、`CHARACTER_DOCK_DECISIONS.md`、`CHARACTER_DOCK_NEXT_TASKS.md`、`CHARACTER_DOCK_ENGINEERING_RULES.md` 和 `CHARACTER_DOCK_HANDOVER.md` 为准；若本文与这些 `CHARACTER_DOCK_*` 文档冲突，以后者作为当前状态依据。历史记录不表示在当前 HEAD 重新验证。

## 当前交付：CHAR_DIRECTION_VISUAL_ALIGNMENT_V1（等待总工程审核）

- 基线 `2b9454498f40ef52a87b13753dc025f3134ecc8a` 为已提交推送的位置恢复 UX checkpoint；总工程已确认 CHAR_POSITION_RECOVERY_UX_PRODUCT_PASS，其真实 Stop/Link Loss 最终 UI 仍待后续正常联调人工验收。
- 用户已冻结角色自身视角：面对用户时角色左 = 用户右，Look Left +45° 和历史正 yaw 用户视角右转一致。Renderer looking-left 箭头改为向右、translateX(+16px)，状态名及 looking-center 原有符号/translateX(0) 保持；添加普通中文方向说明。没有改变动作、速度、时序或权限。
- 新增 7 项测试执行真实 App TSX 渲染、检查生产 CSS 及 ActionEngine 映射，覆盖 +45°/0°、状态名、右箭头/右移、回中位置、reaction/terminal、UNKNOWN 锁定和无 render-time IPC。原 250 项测试未修改；APP 257/257、typecheck/build/diff-check PASS。
- 离线 Electron 无 COM、USB 拔出、24V OFF：实际观察到中文方向说明、禁用按钮、空闲预览，未见溢出/异常布局，正常关闭。截图位于 `C:/Users/deerhua/.codex/attachments/char-direction-visual-alignment-v1/`。没有现有离线动态预览入口；looking-left 动态箭头/位移及 looking-center 动态回中未人工验收，仅有自动化证据，没有伪造设备 terminal。
- Firmware、Protocol、ActionEngine、Coordinator、SerialConsole、Shutdown、IPC、preload、安全锁定、预算及位置恢复机制无 diff。结论 CHAR_DIRECTION_VISUAL_ALIGNMENT_READY_FOR_REVIEW，未暂存/commit/push。实体位置仍 UNKNOWN，其它硬件 PENDING/NEEDS_REVIEW 不变；等待总工程审核。

## 当前交付：CHAR_POSITION_RECOVERY_UX_V1（等待总工程审核）

- 基线 HEAD：`e7aa5f62fac6b029b9fbcbf960403b1a6af4b016`。本轮仅修改 Renderer、增加对应界面测试与本节交接文档；没有提交或推送。
- 新增“设备与运动状态”区，分别显示连接、运动控制权限、位置参考及最近运动结果。首次默认状态不声明参考可信；UNKNOWN 显示明确停用原因，并展开五步独立恢复说明。角色动作显示中文完成/取消/失败状态。没有恢复、自动回中、校准、重试或绕过锁定的按钮。
- 状态及按钮权限继续来自现有 DeviceState、Coordinator 快照和 characterControls。连接/Ping/Observer/idle 不作为参考恢复依据；Stop ACK 不作为原 motion terminal 或物理停止依据。Main 安全决策、Firmware、Protocol、SerialConsole、Coordinator Core、ActionEngine、Shutdown 全部未改。
- 新增 9 项测试渲染实际生产 TSX，并用 production SerialConsole/ActionEngine/Coordinator 驱动 Stop、断线、重连/Ping、未决 motion、真实 completed/true 和 failed/false。原 241 项测试保持不变；APP 250/250 PASS，typecheck/build/diff-check PASS。
- 真实 Electron 仅在用户声明的 USB 拔出、24V OFF 条件下检查，无 COM 连接、无 motion。观察到未连接、无可信参考宣称、禁用动作、完整可展开恢复说明；默认窗口、最大化及放大字体下未见重叠或遮挡。未取得较窄窗口的独立截图，不声称该尺寸已人工验收。截图存于 `C:/Users/deerhua/.codex/attachments/char-position-recovery-ux-v1/`。窗口正常退出，cleanup 为 idle/no_stop_required，开发进程 exit 0。
- Stop 后 UNKNOWN、Link Loss 后 UNKNOWN、重连仍锁定、等待 terminal、可信/失败状态只有自动化证据，未在真机界面补测。恢复说明不执行恢复操作，也不是机械绝对零点校准。
- 结论：**CHAR_POSITION_RECOVERY_UX_READY_FOR_REVIEW**。当前实体仍 UNKNOWN，USB 拔出、24V OFF、APP 已关闭；其它硬件 PENDING / Active Window Close NEEDS_REVIEW 不变。停止等待总工程审核。

## 当前 checkpoint：CHAR_LINK_LOSS 软件 PASS 与首次 A 场景有限 Hardware PASS

- 本次 checkpoint 的父基线为 `f62337e3924e11e64be855bffd777edd59f59363`。提交前已核对 main、七个获准文件的冻结 SHA-256 全部匹配。Link Loss 软件阶段已获总工程审核通过：34/34 专项、241/241 APP、typecheck/build/diff-check PASS，原 207 项测试文件不变。本轮只更新三份文档并执行软件回归、显式七文件提交与推送；不修改生产代码或测试，不重复硬件实验。新提交身份以 Git HEAD 和 checkpoint 交付报告为准。
- **CHAR_LINK_LOSS_A_IDLE_USB_DISCONNECT_PASS**：依据总工程本次交接的现场及终端证据记录。用户确认 24V OFF、底座始终静止；COM7 Connect 成功，Ping/Pong seq=1 匹配，device=character_dock、protocol_version=0.2；可见 AS5600 MD=1、ML=0、MH=0、continuity=1。
- 用户只拔 USB 一次；APP 立即报告 Transport lost，位置 UNKNOWN、绝对 yaw 禁用，无自动 motion 观察。用户正常关闭 Electron，Shutdown freeze/finish 各一次；active_motion=false、stop=no_stop_required、original_terminal=not_required、disconnect=done、completion=confirmed、confirmation_scope=protocol_and_transport_only。终端返回 PowerShell 提示符；USB 未重新插入，APP 已关闭，24V 保持 OFF。
- **PASS 范围仅限 24V OFF、无运动时，USB 拔除导致通信中断并预计同时使 ESP32 失去供电的组合事件**。控制器是否失电未作独立电气测量；不声明纯通信断线、ESP32 持续运行时断线、运动中断线、物理停止机制或机械位置恢复 PASS。cleanup confirmed 仅表示协议与 transport 范围，不是物理停止验证。
- **当前位置仍 UNKNOWN**；没有执行位置恢复，下一次绝对 yaw 前仍需独立授权。此前 CHAR_E2E_1D_ACTIVE_WINDOW_CLOSE 保持 NEEDS_REVIEW；Link Loss 其它故障分支、持续供电下的纯通信断线、运动中断线、异常反馈、correction 其它异常/边界、DOWNLOAD 根因、AS5600 wrap/multi-turn 仍 PENDING。不得由本次有限 PASS 扩大硬件结论。

## 历史软件阶段：CHAR_LINK_LOSS 风险摘要修复（当时等待最终审核，现已通过）

- 稳定 HEAD 保持 `f62337e3924e11e64be855bffd777edd59f59363`，所有既有未提交修改保留。总工程批准一次冻结例外，仅修复 CharacterShutdown 的 physicalStopUnconfirmed 风险判定和直接对应日志；未解除 Shutdown 其它冻结边界。
- hadMotion 和 stopRequired 原判定不变。通过已有 DeviceState.motion 的 terminal/unknown 记录判定 priorMotionUnknown；最终运动风险为此前 unknown 或原有活动 motion 未确认风险。串口真实关闭成功不能清除此风险。普通无 motion 断线正常清理不产生 unknown motion 风险；历史 completed 不被改写，也不因当前位置 UNKNOWN 自动变成未知运动。
- start/original_motion/finish 日志保留此前 unknown 的真实 seq/motion_id，原 terminal 记 not_confirmed、action_result=unknown、position_valid=not_exposed、physical_stop=unconfirmed；成功 transport cleanup 仍可 disconnect=done，但风险摘要 completion=provisional、physicalStopUnconfirmed=true。该标记表示没有停止确认，不断言电机仍在运动，不伪造 firmware terminal 或物理安全证据。
- 上轮失败回归已独立复验修复前 FAIL、修复后 PASS。加强现有测试，未新增重复测试：accepted/unknown 后关闭成功、关闭失败、1000 ms timeout、普通 idle loss、真实 completed 历史、重复事件、旧 port/新连接、日志与返回摘要一致性。Link Loss **34/34 PASS**；APP **241/241 PASS**，无失败/跳过/取消；原 207 项测试文件未修改。typecheck/build/diff-check 与新增文件 whitespace/末尾换行 PASS。
- 本轮生产代码仅修改 CharacterShutdown 的风险读取/条件和对应日志；SerialConsole ownership 修复与 Main 接线保留，未再修改。cancel/Stop/ACK/terminal、5000/1000 ms 预算、transport cleanup、Connect epoch、exit 及正常 accepted motion 等真实 terminal 的语义不变；Coordinator Core、ActionEngine、Firmware 和冻结 Protocol 无 diff。
- 结论 **CHAR_LINK_LOSS_SOFTWARE_READY_FOR_FINAL_REVIEW**，不是最终批准。当前实体位置 UNKNOWN；24V OFF、APP 关闭沿用现场状态，本轮未运行 Electron、连接 COM 或操作硬件。Active Window Close 完整协议证据仍 NEEDS_REVIEW，断线/异常反馈硬件、correction 其它分支、DOWNLOAD 根因及 wrap/multi-turn 仍 PENDING。停止等待总工程最终审核。

## 历史软件阶段：CHAR_LINK_LOSS ownership 修复（当时 BLOCKED，后续授权及结果见上节）

- 稳定 HEAD 仍为 `f62337e3924e11e64be855bffd777edd59f59363`，本轮不提交。上一轮 229 项软件测试虽然通过，最终代码审核发现串口 `closing=true` 时 `isOpen=false` 导致重复 error 提前释放 ownership，审核 FAIL；不能沿用上一轮 READY 作为批准。
- 先将 FakePort 改为实际 SerialPort 的关键生命周期行为：closing 时 getter 为 false，关闭失败调用 callback 且不发 close。首批 8 项回归在修复前出现 4 FAIL、3 因未结算等待而取消、1 PASS，直接复现第二次 error 丢失 portPath、Shutdown 错误跳过清理及 callback 成功但无 close 事件的悬挂。
- 最小修复仅在 SerialConsole 内增加 per-port resource 状态（unopened/open/closing/close_failed/closed）。连接不可用与资源已释放分离：error 同步撤销通信和可信度，已打开/正在关闭/关闭失败的 port 仍保留 ownership 与 portPath。成功 close callback 或 closing 已清除的真实 close 事件才确认已打开资源释放；isOpen=false 不能单独确认。重复 error 不重试失败关闭、不重复调用 close。
- error、Disconnect、Shutdown 共享同一 per-port close Promise。失败拒绝并保留资源，显式 Disconnect 可重试；缺少 callback/event 时继续跟踪等待，由既有 1000 ms Shutdown disconnect 预算报告 timeout/blocked/physicalStopUnconfirmed=true，不伪造清理完成。已结束 fallback 不被迟到成功或失败改写；临时 close/error 监听器在结算时移除，旧对象事件不影响新连接。
- 首批 11 项生命周期修复回归和原 22 项断连回归均通过。继续核对物理风险报告时新增第 12 项回归失败：accepted motion 因断线已结算 unknown，cleanup 开始时 motionPending=false/phase=terminal；随后真实关闭成功，冻结 Shutdown 的 hadMotion=false 导致 physicalStopUnconfirmed=false。不是资源提前释放，但仍不能满足本轮风险报告要求。当前 Link Loss **33 PASS / 1 FAIL**，APP **240 PASS / 1 FAIL**（总 241，原 207 项文件未修改）；typecheck/build/diff-check PASS。保留失败测试，不标记 READY。
- **停止条件已触发**：最小修复需在冻结 CharacterShutdown 的摘要判断中读取已有 DeviceState.motion.result 的此前 unknown 风险，并纳入 physicalStopUnconfirmed 与日志，不改变 cancel/Stop/预算/exit/ownership；不需要新协议或 transport 状态接口。按本轮总工程指令未修改冻结 Shutdown，等待授权，结论 **CHAR_LINK_LOSS_OWNERSHIP_FIX_BLOCKED**。
- 物理边界不变：串口关闭成功只证明 transport 资源清理，不能确认固件接受的运动停止；SerialConsole 的 motion unknown 及位置 UNKNOWN 不被清理、重连或 Ping 改写。当前失败回归明确证明 Shutdown report 尚有上述缺口，不能当作物理确认。Main 原接线保留；Coordinator Core、ActionEngine、Shutdown、Connect epoch 规则、5000/1000 ms 预算、Firmware 与冻结 Protocol 未改。现场仍沿用 24V OFF、APP 关闭、实体 UNKNOWN；本轮未连接硬件或执行运动，下一步仅等待总工程决定。

## 历史软件交付：CHAR_LINK_LOSS_SOFTWARE_GATE_1（最终审核 FAIL，已进入上述修复）

- 基线为 `f62337e3924e11e64be855bffd777edd59f59363`（Shutdown Observability checkpoint）；当时交付结论 CHAR_LINK_LOSS_SOFTWARE_READY_FOR_REVIEW，随后总工程审核因 ownership blocker 判 FAIL，修复与最新结果见上节。
- 故障注入发现并最小修复两处 APP 缺口：idle/reaction hold 中意外断线未失效 position trust；Main 未同步取消 hold，重连可能让旧 timer 继续序列。SerialConsole 在实际 close/error 时先失效连接与可信度，再结算未决请求；失效 port 的迟到数据不再进入协议分发。Main 复用现有 Coordinator.cancel('transport_lost')，取消 future steps，未改 Coordinator Core/ActionEngine。
- 未收到真实 terminal 的 motion 结算为 `unknown / disconnected`，不伪造 stopped/completed 或 position_valid；reaction hold 取消为 `canceled`，保留此前真实 completed/true terminal，但当前 DeviceState 位置 UNKNOWN。已完整结算的历史 Demo completed 不被改写，当前位置仍失效。重连/Ping 只恢复连接及协议能力，不恢复位置可信度；不自动回中/重试。
- 新增 22 项确定性测试执行 production Main 接线 → IPC → Coordinator → ActionEngine → SerialConsole，并验证 Renderer controls/快照语义；仅替换 Electron 宿主、serial port 和时钟。覆盖 ACK 前/后断线、hold、回中、terminal/close 竞态、旧/新 port、重连、重复 loss、独立 Stop ACK、pending Stop/Ping 与正常 motion 无完成计时器。APP **229/229 PASS**，原 207 项测试未修改；typecheck、build、diff-check PASS。
- **软件与物理边界**：transport loss 仅证明链路失效。已被固件接收的 motion 仍可能继续；日志明确 `physical motor stop unconfirmed (accepted motion may continue)`。本轮未连接 ESP32、未启动 Electron、未操作电机，不是断线硬件 PASS。5000/1000 ms shutdown 预算、Connect epoch、ACK/terminal 归属、Firmware 与冻结 Protocol 不变。
- 现场状态沿用此前确认：24V OFF、APP 关闭、实体位置 UNKNOWN。Active Window Close 完整协议证据仍 NEEDS_REVIEW；断线/异常反馈硬件、其它 correction 分支、DOWNLOAD 根因及 AS5600 wrap/multi-turn 仍 PENDING。

## 当前验收状态：Orchestration V1 与 Character Action E2E

- 硬件验收与文档修正当时基线：`b16be731f36bb89ab1769095b8e2e32066939b08`；Shutdown observability 已 checkpoint 于 `f62337e3924e11e64be855bffd777edd59f59363`。下列硬件验收范围不因本轮软件故障注入而扩大。
- **Software PASS（已验收范围）**：Orchestration Core、IPC/Renderer、Graceful Shutdown 与 pending Connect 修复已通过各自软件审计；Shutdown Observability checkpoint 的 APP 207/207、typecheck、build、diff-check PASS。Link Loss 软件阶段已获总工程审核通过，专项 34/34、APP 241/241 PASS。No-COM Electron GUI PASS；软件结果不代表硬件安全 PASS。
- **Hardware PASS — CHAR_E2E_1B_GATE_B**：APP × ESP32 完整 Look Demo 真机验证通过：本 boot 初始化 0° → +45° → reaction → 回中 0°。三笔 yaw 均收到匹配 terminal `completed / position_valid=true`。用户确认方向、动作平顺和视觉表现正常。
- **Hardware PASS — 正反向正常 correction/reverify**：+45° 初始误差 +0.879°，执行 +8 pulses，reverify 误差 +0.088°，`completed/true`；回中 0° 初始误差 −0.879°，执行 −8 pulses，reverify 误差 0°，`completed/true`。这证明本次两个正常纠偏分支；不代表超限、失败及所有 correction 分支均已验证。
- **Hardware + Software PASS — Active Stop 核心**：运动中手动 Stop 后，Stop ACK 与原 motion terminal 分离；原 motion 为 `stopped / position_valid=false`。用户确认实体停止、未发 Demo 后续回中 yaw；APP 位置 UNKNOWN 并禁用绝对 yaw。Coordinator/UI 状态只读审计通过。用户当时未观察 Demo 最终状态文字，不能声称亲眼看到该文字。
- **Hardware PASS — UNKNOWN 位置恢复（历史验收，不表示当前位置可信）**：完全断电后，用户将机构调整至认可的机械正前方；USB 冷启动后 Observer 建立新启动参考，首次 Look Center 得到 `completed / position_valid=true`，feedback reference 成功建立、verify error=0。用户确认无异常旋转或振动。此流程不是机械绝对零点校准。
- **Partial / NEEDS_REVIEW — CHAR_E2E_1D_ACTIVE_WINDOW_CLOSE**：用户确认窗口关闭时实体仍运动，关闭后及时停止、未观察到回中，Electron 正常退出并安全关闭 24V。但当次没有原始 Stop TX/ACK 完整证据、原 motion `stopped/false` terminal 或 Coordinator 最终快照。后续日志增强只服务未来验收，不能追认历史消息；窗口关闭完整真机协议证据仍待补。
- **当前物理位置 UNKNOWN**：上述位置恢复 PASS 之后，Active Window Close 测试又使实体在运动中途停止。因此当前位置重新视为 UNKNOWN。当前 24V OFF、APP 关闭；重新建立固件 reference 并由用户确认安全恢复前，不发送绝对 yaw。
- **PENDING**：Active Window Close 完整协议证据；correction 超限/失败等其它分支；除上述空闲 USB 拔除组合事件外的其它断线及异常反馈场景；偶发 DOWNLOAD 启动模式根因；AS5600 wrap/multi-turn。不要将软件清理完成或 Electron 退出写成物理停止确认。
- Shutdown 可观测性增强复用 Main logger 与已有 SerialConsole 协议日志，记录实际 trigger、motion identity、独立 StopResult、匹配 terminal、Coordinator 终态与预算结果。Stop ACK 不替代原 terminal；fallback 记录 `unconfirmed`。`confirmed` 的日志范围仅为协议与 transport，不是独立物理停止测量。

## 历史工作区：Character Action Orchestration V1 最终软件 checkpoint

- 稳定功能基线为 `105ed77563645ea3a2af43ea2598631431595b90`。本次保留既有未提交的 Orchestration V1 实现、测试和文档；软件集成最终结论为 **ORCHESTRATION V1 SOFTWARE INTEGRATION PASS**。
- Orchestration Core：**PRE-INTEGRATION PASS**；P1 reentrant notification blocker CLOSED。Integration Gate 1：**PRE-SHUTDOWN PASS**。Integration Gate 2：**PRE-ELECTRON PASS**；P1 pending Connect resurrection blocker CLOSED。
- APP 软件回归此前及本轮确认 **197/197 PASS**；typecheck、build、diff check 均 PASS。无 COM Electron GUI：**ORCH_GUI_NOCOM_1_PASS**。用户确认界面正常、无白屏、串口状态正常、没有自动角色动作，并手动关闭窗口。退出检查确认 Electron Main/Renderer 无残留、无退出递归，shutdown 仅记录一次 freeze 和 finish；`npm run dev` exit code 0，watcher 退出，5173 端口释放。
- 当前能力包括单一 Main `CharacterActionCoordinator`、人工 Look ownership、显式 Look Demo、visual cue 与 hardware request logical same-start、仅在 `completed && positionValid === true` 后继续位置依赖步骤、provisional 500 ms reaction hold、Stop ACK 与原 motion terminal 分离、取消后禁止 future steps、graceful shutdown，以及 provisional 5000/1000 ms 退出预算。Pending Connect epoch 失效及迟到 open 隔离已完成。
- GUI Gate 仅为无设备软件验收，不是硬件 PASS。APP + ESP32 角色动作 E2E、真实运动中的 Stop/Cancel、真实运动中的窗口关闭、断线/异常场景硬件行为、correction/reverify 硬件分支仍 **PENDING**；hardware wrap **NOT VERIFIED**。软件 shutdown 不证明物理电机停止。Protocol V0.2 与既有 feedback-verified Firmware V1 未改。
- 下一主线：**APP × ESP32 Character Action E2E Gate**。按独立硬件安全步骤验收；不把无 COM GUI 结果扩写为硬件证据。
## 历史工作区阶段：INTEGRATION GATE 1 — IPC + RENDERER（当前进度以上节为准）

- 开发基线仍为 `105ed77563645ea3a2af43ea2598631431595b90`，未 commit/push。Core narrow re-audit 结论 **ORCH_CORE_PRE_INTEGRATION_PASS**，P1 reentrant notification blocker closed。本轮 Gate 1 结论 **ORCH_INTEGRATION_1_READY_FOR_REVIEW**，等待总工程审核，不代表 Orchestration V1 整体完成或真机通过。
- Main 仅创建一个 Coordinator，复用现有 ActionEngine/SerialConsole。人工 `performAction(look_left/look_center)` 均经 `startLook()`；Look Demo 仅由按钮显式触发 `startDemo()`，启动、Connect、Ping 不发动作。Core、ActionEngine 映射与 SerialConsole 未修改；单 ownership 覆盖 active/reaction/cancel，无 queue/replace。
- 薄 Main IPC 适配器在 active action 上调用 `cancel()`，通过订阅立即返回独立 StopResult（ACK/rejected/unknown），原 motion terminal 与 Stop 都结算后 Core 才释放 ownership。hold 或 pre-motion 取消无需 wire Stop，返回本地结构化 `rejected/no_stop_required`，UI 显示取消已提交、无需 Stop；不伪造 accepted 或物理停止。
- Preload 新增 typed `startCharacterDemo/getCharacterState/subscribeCharacterState`；Renderer 先订阅再取 snapshot，按 `runId + revision` 过滤旧/重复更新，卸载时 unsubscribe 并忽略迟到 snapshot。简单符号、方向、CSS transition 与状态文字区分 idle/looking-left/reaction/looking-center/canceling/terminal outcome；不以动画时长判硬件完成，只承诺同一 logical action start。
- 软件验证：新增 integration tests **29/29 PASS**；APP 全套 **144/144 PASS**（原57 + Core58 + Integration29），typecheck/build/diff-check PASS。测试覆盖真实 Main IPC adapter → Coordinator → ActionEngine → SerialConsole → fake transport、production preload、Renderer 订阅/controls/visual helpers。未运行真实 Electron 或完整 React DOM/屏幕自动化；Main 单实例和 React 接线另有静态断言，此为测试边界。
- Protocol V0.1/V0.2、Firmware、SerialConsole、ActionEngine、window close/before-quit/app quit/disconnect cleanup 无修改。**Graceful shutdown 与 bounded fallback 尚未实现，Gate 1 软件通过不能批准真实 COM/24V 联调**；下一阶段为 Gate 2，需单独授权实现与验收。未运行 APP、未开真实 COM、未操作 24V/flash。

## 历史工作区阶段：CORE SOFTWARE GATE（由上述 Gate 1 记录更新当前状态）

- 开发基线为 `105ed77563645ea3a2af43ea2598631431595b90`；核心实现仍未提交。Pre-Integration 只读审计发现通知期间再入 start 的 P1；现按冻结方案完成最小软件修复，结论 **ORCH_CORE_P1_FIX_READY_FOR_REAUDIT**，等待总工程再审，不代表整体集成或真机验收完成。
- 新增纯 main `CharacterActionCoordinator` 与小型共享类型。复用未修改的 ActionEngine 映射；`startDemo()` 仅由调用者触发 `look_left → completed/true → reaction cue → provisional 500 ms hold → look_center → completed/true`。`startLook()` 为人工 Look 预留同一 ownership 入口；第二 start 明确拒绝，无 queue/replace。
- 状态为 idle/active/canceling/terminal，含 runId、run 内递增 revision、step identity、当前 motion 与独立 Stop result。取消立即禁止 future step，未决 motion 至多发送一次 Stop；Stop ACK 不结算原 motion，也不修改位置可信度。两个未决请求均结算后才释放 run，避免旧 Stop 跨入下一 run；reaction hold 取消无需 Stop，已排队旧 timer 仍验证 ownership/cancel。
- P1 修复：`start()` 在任何 run 创建、副作用之前以 `notifying || active` 拒绝启动，复用本地结构化 `rejected/coordinator_busy`；不消耗 runId/revision、不排队或隐式重试。通知期间同步 cancel 保持有效，通知队列、listener 异常隔离及 finally 恢复逻辑未改动。
- 软件验证：`character-action-coordinator.test.mjs` **58/58 PASS**，APP 全套 **115/115 PASS**（原 57 + Coordinator 58），typecheck/build/diff-check PASS。初始核心验证为51/108项；本轮新增7项、调整3项，覆盖 P1 A～E 与 stopped terminal 先于 Stop Promise（true/false）。A/D 在修复前确定性失败、修复后通过；production Coordinator/ActionEngine/SerialConsole 配合 fake port，断言 perform、JSON writes 和状态无副作用，无真实 sleep。
- 本轮未接入 main IPC、preload、Renderer、窗口退出、app quit 或 graceful shutdown；Coordinator 只由 host tests 调用。未运行 APP、未开真实 COM、未做 motor/24V 操作，Firmware 与冻结协议未修改。下一步先审核核心，再进入 Integration Gate（必须解决 graceful shutdown 与有界 fallback）。

## 历史代码基线快照：Yaw Closed-loop V1（checkpoint `7ddc61e`）

- 本轮文档基线对应已验收代码 checkpoint：`7ddc61e feat(firmware): add feedback-verified yaw closed loop v1`；Yaw Closed-loop V1 已提交。`eff8c38` 是 YC2 历史 checkpoint，不是当前代码基线。本次 cleanup 仅提交上下文文档，Git HEAD 将前进至该文档提交、父级功能 checkpoint 仍为 `7ddc61e`。本次开始时 tracked files clean，另有两个既有 `.vscode/` 目录 untracked。环境为 ESP-IDF v5.5.5、esp32s3、16MB Flash，未新增第三方依赖。
- Protocol V0.1 与 V0.2 均 FROZEN；本 checkpoint 没有修改协议文件或 wire contract。Firmware Yaw Closed-loop V1 状态为 **SOFTWARE PASS / PRE_HARDWARE PASS / FEEDBACK-GATED COMPLETION HW PASS / BOUNDED CORRECTION HW PENDING**。
- 成功 `completed / position_valid=true` 要求 finite primary（若需要则 correction）后通过 AS5600 fresh endpoint feedback verify；RMT pulses 执行完本身不再代表 motion 成功。observer 仍只读采样，但 controller 会消费 observer snapshot，反馈故障可改变 accepted motion 的终态。
- Hardware evidence：同一测试范围内 +15° 使用 primary 133 pulses（软件执行证据），feedback measured=14.766°、error=+0.234°、0 correction，completed/true；+45° primary 400 pulses（软件执行证据），measured=45.176°、error=−0.176°、0 correction，completed/true。两次均自然进入 prototype success band。correction/reverify 硬件路径没有真实触发，仍 PENDING（不是 FAIL 或 PASS）；Pre-PCB Freeze 前关闭。
- Startup/reference：boot 时 EN HIGH、STEP LOW、controller UNREFERENCED。首次 accepted yaw motion 才 EN LOW，经过 provisional 100 ms settle 后提交 controller energized-session logical reference，再独立取得 feedback reference。首次 target=0 同样须验证两个 reference，但不启动 primary STEP；observer boot diagnostic reference 继续独立存在，不等于 controller logical reference 或机械物理零位。
- 尚未完成/验证：bounded correction/reverify 真机路径、hardware wrap-around、homing、VM sense、产品级角度精度、pitch/roll、三轴、负载及长期可靠性；B1/B2 raw NUL/CR/512-byte 边界仍需物理 UART 复验。无 YC2 global scale correction；磁铁几何仍为 prototype，精修推迟到 PCB/3D 阶段。
- Desktop / Action Engine：当前真实动作只有 `look_left`、`look_center`、`stop`。动作 Promise 等匹配合法 `motion_result` terminal；ACK 仅表示 accepted。没有自动 +45°→0° sequence、happy/feeding/idle/turn sequence 或固定 motion-completion timer。
- 下一主线：**Character Action Orchestration V1**。只读架构审计已完成，结论 `ORCHESTRATION_V1_READY_FOR_IMPLEMENTATION`；建议在 main 新增小型 `CharacterActionCoordinator`，单 active action、第二动作 reject、无 queue/replace。任何位置依赖下一 step 必须满足 `outcome === 'completed' && positionValid === true`。当前窗口退出仍直接 disconnect，graceful Stop/shutdown 尚待实现。
- 已实现：finite RMT primary → fresh/stable endpoint verify → 必要时 bounded correction → fresh/stable reverify → 唯一 `motion_result`。不做连续 PID 或 YC2 比例补偿；APP 和冻结 Protocol V0.1/V0.2 文件、字段、枚举均未修改。
- `yaw_feedback` 只消费 observer cached snapshot，不访问 I2C/GPIO/RMT、不创建任务。observer 仍 READ-ONLY，方向、unwrap、采样及 boot diagnostic reference 未变；仅追加来自现有累计状态的 signed unwrapped count。复用既有单调 `sample_counter`，不重复增加序号。
- controller reference commit 后、任何 STEP 前捕获 barrier S；丢弃 S+1，候选窗口从 S+2 开始。feedback zero 为稳定窗口 integer unwrapped count 中位数，与 observer boot diagnostic zero 隔离，session 内不自动重建。
- prototype provisional 规则：sample age ≤150 ms；3 个不同序号且时间递增的样本、跨度 ≥100 ms、P-P ≤2 counts；每阶段等待 ≤500 ms。窗口在 unwrapped count 域计算，重复 cache 不计数。
- 首次 target=0 仍 enable → provisional 100 ms settle→controller reference→feedback reference→0 STEP→verified completed；若零步数验证失败，不改为首次纠偏运动。已有 reference 的 zero-delta 必须 verify，可对漂移做有限修正。
- correction 采用理论 `round(error_deg×3200/360)`，不使用 YC2 scale。成功带 ≤0.5°，触发 >0.6°，中间带允许一次额外窗口；单 burst ≤18 pulses、总计 ≤44、最多3 bursts、最少2 pulses、最多一次方向反转；未进入成功带时改善需 ≥2 counts。速度不超过请求或候选9 dps；不能表示则拒绝，不暗中提速。以上不是产品精度或最终参数。
- `current_steps` 只在最终 verified success 提交 nominal target；独立 `actuator_step_ledger` 记录已完整完成/reap 的 signed primary/correction pulses。截断 burst 不估算剩余或已发数量；UNKNOWN 时 ledger 仅供诊断。
- Stop ACK 与 wire contract 不变。feedback reference 未完成、或本 transaction 曾授权任何 STEP 时 Stop →stopped/false、UNKNOWN_LOCKED；完整 reference 下未授权 STEP 且最近 verified 位置仍健康时可 stopped/true。成功 Stop 保持 EN；不自动 reference、home 或 release。completion/Stop/timeout 仍由同一 generation/ownership 裁决。
- 普通 feedback failure →failed/device_fault/false、UNKNOWN_LOCKED，保留内部细分原因，不锁存 executor hard FAULT；executor/GPIO/RMT 或 cleanup failure 则走既有 hard FAULT / EN HIGH isolation。总 deadline 从 ACK 成功开始一次性计算，覆盖 settle、reference、primary、所有窗口与 correction，不随 burst 续期；RMT 完成本身不能越过 verify 或 deadline。
- pre-hardware audit 的 P1 deadline race 已完成软件修复：`yaw_advance_locked` 在同一 `s_lock` 内验证 generation/ownership、读取 monotonic now 并裁决状态推进；`now >= absolute_deadline` 当场提交 timeout/CLEANUP ownership，禁止 reference、STEP/burst 授权、phase advance 或 verified completion。worker 在锁外执行既有 EN HIGH isolation，唯一 failed/execution_timeout/false；Stop 已先绑定时仍由 Stop 获胜。锁外 preliminary check 不再构成推进授权。
- 软件验证：**194/194 host tests PASS**（原169项及新增25项确定性 deadline regression）；`idf.py build` **PASS / Project build complete.**，bin `0x43ae0` = **277,216 bytes**（270.72 KiB），1 MiB app partition 约74%空闲；`git diff --check` PASS。测试调用 production helper/worker/executor，以 host clock、sensor 和硬件 shim 注入时序。新增覆盖 completion、primary、correction #1/#2、controller reference commit 的锁前跨 deadline，以及9类推进点的 exact boundary / deadline前1 us与 timeout后 late worker无副作用。
- 状态：**SOFTWARE PASS / PRE_HARDWARE PASS / FEEDBACK-GATED COMPLETION HW PASS / BOUNDED CORRECTION HW PENDING**。P1 atomic deadline blocker CLOSED。APP和Protocol V0.1/V0.2保持不变。
- CL1_HW1真机记录：新boot UNREFERENCED、EN HIGH、STEP LOW。首次target=0建立controller reference及feedback reference，feedback_zero_count=25，measured=0、error=0，0 STEP production path，唯一completed/position_valid=true。同session +15 primary=133 pulses、160pps/18dps，feedback measured=14.766°、error=+0.234°，correction_bursts=0，completed/true，nominal current_steps=133。
- CL1_HW2真机记录：新session首次target=0 reference成功、feedback_zero_count=3、measured=0、completed/true。同session +45 primary=400 pulses，feedback measured=45.176°、error=−0.176°，correction_bursts=0，completed/true，nominal current_steps=400。
- 两笔primary均自然进入±0.5° prototype success band。真实证明流程为target → primary STEP → AS5600 fresh feedback verify → verify通过后completed；RMT结束本身不再代表成功。Production未执行不必要的correction。Correction/reverify虽有host coverage，尚无真机自然触发证据；CL1_HW2_NEEDS_REVIEW不是硬件失败。不得为触发测试降低阈值、加入scale/offset或随机重复运动；Correction HW Gate保留后续验收，Pre-PCB Freeze前关闭。
- 本轮硬件观察：两次均测得VM-GND约24V；feedback健康、协议terminal唯一，无I2C error、timeout、fault、panic/assert/WDT或reset。用户确认动作方向/运行正常且未触碰机构。hardware wrap仍 NOT VERIFIED。真机运行行为由两个Gate逐笔记录，日志未暴露的窗口计数、age、P-P及pulse ledger不得推定。
- 已知限制：没有 VM sense；prototype 磁铁安装未校准；150/100/500 ms 与成功带只是候选值；反馈中断后的 continuity 不自动恢复可信 session；primary 中途传感器失效在 endpoint 才检测；单轴、无 homing/多轴/负载/长期可靠性保证。callback 隔离依赖当前同核单 worker、queue depth=1 和完整 reap，未来不能直接改成多 owner 或排队执行。EN isolation 永久失败仍隔离在 CLEANUP，不能承诺有限时间内交付终态。
- 下一步主线：Character Action Orchestration V1。Correction HW pending继续跟踪但不阻塞该 APP 设计与实现。prototype阈值不是产品最终参数；无VM sense；磁铁/AS5600几何精修推迟至PCB+3D阶段；不承诺产品级角度精度，不做YC2 scale correction。
- 当前边界：Protocol V0.1/V0.2 保持冻结；固件功能范围、物理动作和产品参数按各阶段任务授权推进。角色编排不得绕过 SerialConsole motion terminal 或将 ACK 当成完成。

本页后续按日期记录的旧阶段/checkpoint 内容用于追溯。除非段落明确标为当前代码基线，否则其中的“当前”“下一步”“尚未实现”只描述该段对应的历史时间点，不覆盖本页开头的 7ddc61e 基线。

## 已完成历史 checkpoint：Yaw Characterization V2 — Energized Reference

- 结果：**YC2_DATA_PASS**。采集对象为 committed HEAD `f85e8ec`，Startup Reference Semantics V1 已 SR1_PASS；单一 boot/session、VM-GND 实测24V、18 dps。observer READ-ONLY；全程 continuity=1、MD=1/ML=0/MH=0，无 I2C error/fault/reset/panic/assert/WDT。用户确认全程未触碰机构。hardware wrap 仍 **NOT VERIFIED**。
- Boot baseline：RAW=3410、observer diagnostic yaw=0°。首次 target=0 建立 energized controller reference R：RAW=3439、diagnostic yaw=-2.55°。boot→R 约29 RAW counts，记录为本次励磁相关位移；方向/幅度不是可复用的常数，不是 calibration 数据。
- 每笔动作均先收到匹配 ACK accepted，再收到唯一 `motion_result=completed`、`position_valid=true`；completed 后至少等待1秒并取三条 observer 样本中位数。median RAW 及三条样本如下：

| 动作 | seq / motion_id | target° | median RAW | 三条 endpoint RAW | measured yaw° | error° |
| --- | --- | ---: | ---: | --- | ---: | ---: |
| A1 | 4101 / `yc2_a1` | 15 | 3276 | 3276/3276/3276 | 14.326172 | -0.673828 |
| A2 | 4102 / `yc2_a2` | 30 | 3105 | 3105/3105/3105 | 29.355469 | -0.644531 |
| A3 | 4103 / `yc2_a3` | 45 | 2936 | 2936/2936/2936 | 44.208984 | -0.791016 |
| A4 inward | 4104 / `yc2_a4` | 30 | 3103 | 3103/3103/3103 | 29.531250 | -0.468750 |
| A5 inward | 4105 / `yc2_a5` | 15 | 3273 | 3273/3273/3273 | 14.589844 | -0.410156 |
| A6 | 4106 / `yc2_a6` | 0 | 3440 | 3441/3440/3440 | -0.087891 | -0.087891 |
| B1 | 4107 / `yc2_b1` | 15 | 3276 | 3276/3276/3277 | 14.326172 | -0.673828 |
| B2 | 4108 / `yc2_b2` | 30 | 3106 | 3106/3106/3106 | 29.267578 | -0.732422 |
| B3 | 4109 / `yc2_b3` | 45 | 2936 | 2936/2936/2936 | 44.208984 | -0.791016 |
| B4 inward | 4110 / `yc2_b4` | 30 | 3103 | 3103/3103/3103 | 29.531250 | -0.468750 |
| B5 inward | 4111 / `yc2_b5` | 15 | 3273 | 3274/3273/3273 | 14.589844 | -0.410156 |
| B6 | 4112 / `yc2_b6` | 0 | 3441 | 3441/3441/3441 | -0.175781 | -0.175781 |

- A/B 同方向重复差：0–1 RAW count；A6 return zero 为+1 count/-0.087891°，B6 为+2 counts/-0.175781°。inward−outward：15°两轮均+0.263672°，30°为+0.175781°至+0.263672°。RAW相邻段变化：A outward -163/-171/-169；B outward -164/-170/-170；inward +167/+170/+167或+168。
- 自由截距拟合 `measured=b+k×commanded`：full-path outward b=-0.210938、k=0.984961、scale error=-1.503906%、最大残差0.237305°；full-path inward b=-0.145020、k=0.986426、scale error=-1.357422%、最大残差0.083496°。endpoint-only outward b=-0.600586、k=0.996094、最大残差0.073242°；endpoint-only inward b=-0.168457、k=0.988770、最大残差0.080566°。不同点集给出不同拟合，不冻结任何比例修正。
- 解释边界：重复性高，误差显示位置/方向相关结构；这些数据不能单独证明误差来自 backlash、传感器、磁铁几何、驱动器或比例。禁止全局×1.01/×1.02补偿，当前样机磁铁/AS5600几何不再优化；精修推迟到 PCB + 3D 产品结构阶段。YC2不是校准、闭环或产品精度验收，也不追求0.1°级优化。
- 优先目标转为跑通单轴反馈控制链、Stop/Fault 与 APP 动作跟随。下一阶段：**Yaw Closed-loop Architecture V1**，先定义反馈、有限修正、位置有效性与安全语义；不改变冻结协议或 observer READ-ONLY 边界，除非后续另行审核决定。

### Startup Reference Semantics V1（已完成历史 checkpoint）

- 稳定提交：`f85e8ec`。Startup Reference V1 实现、119/119 host 回归、ESP-IDF build 与 SR-1 真机验收已完成；observer/Protocol 既有硬件记录仍只适用于各自原验收范围。
- 软件验证：**119/119 host tests PASS**；ESP-IDF v5.5.5、esp32s3 的 `idf.py build` 输出 `Project build complete.`；bin `0x42ad0`（273,104 bytes），1 MiB app partition 约 74% 空闲；无新增第三方依赖。
- boot 保持 EN HIGH / STEP LOW；controller reference 为 `UNREFERENCED`，`current_steps=0` 只是初值，`position_valid=false`，不自动励磁。首次接受的 yaw motion（含 target=0）经 ACK 后由 worker 使能 EN LOW，逐 tick 检查 Stop/deadline，等待 `YAW_ENABLE_SETTLE_MS=100` 后才在现有 `s_lock`/generation 内提交 reference、`current_steps=0`。100 ms 是 prototype validation value，未作产品标定，也未确认机械已稳定。
- reference 与 transaction/busy 独立：`UNREFERENCED` / `REFERENCED` / `UNKNOWN_LOCKED` / `FAULT`。已有 fault latch 同时映射为 reference FAULT；UNKNOWN 不自动恢复，只有新 boot/session 初始化才重新 UNREFERENCED。
- 首次 target=0：enable → settle → reference commit → 0 STEP → 唯一 completed / `position_valid=true`。首次 +45°：reference commit 后才授权 STEP、执行 400 pulses，正常完成提交 400 steps。目标相对于外部供电成立时励磁 settle 后的 open-loop logical zero，而非 boot 自由位置。REFERENCED 下 zero-delta 保留快速完成，不重复 settle；正常完成保持 EN LOW。
- Startup Reference Hardware Gate **SR-1: PASS**。COM7 新 boot：版本字符串 `f93bc27`，ELF SHA 前缀 `8638c2637` 对应当前未提交构建；16MB Flash，EN HIGH / STEP LOW / UNREFERENCED。observer ready，RAW=3913、diagnostic yaw=0.00°，continuity=1，MD=1/ML=0/MH=0。
- SR-1A 首次 target=0（seq=3001，`startup_ref_zero`）：ACK accepted，约 110 ms 后唯一 `completed`、`position_valid=true`；生产路径完成 EN LOW、prototype 100 ms settle、controller reference commit（current_steps=0），不调用 STEP executor start。没有示波器，0 STEP 是软件路径结论，不是电气边沿测量。completed 1 s 后稳定端点 A：RAW=3908、yaw=+0.44°、AGC=65、MAG≈2087–2088；相对 boot RAW modular delta=−5 counts，canonical shift=+0.439453°。用户听到轻微励磁声音；目视未确认微小轴位移。该偏移是 observer 观察到的励磁相关位移，不作为精度或故障归因。
- SR-1B 同一 session 首次 +45°（seq=3002，`startup_ref_plus45`）：未重复 reference commit；controller delta=400、160 pps，唯一 `completed`、`position_valid=true`，current_steps=400，ACK→terminal 约 2.500 s。稳定端点 B：RAW=3403、yaw=+44.82°、AGC=65、MAG=2133。B−A 为 RAW modular delta=−505 counts、canonical delta=+44.384766°。该数值只记录本次 observer 端点差，不是产品精度或校准结果。
- SR-1 现场：VM-GND 实测约24V；用户确认 +45°平顺、无异响、全程未触碰机构。无 I2C error、continuity 丢失、fault、重复 terminal、runtime JSON 破坏、panic、reset、assert 或 WDT。完成后先关闭24V再关闭串口。未执行 Stop、回零或额外动作。
- Stop 三个边界：reference commit 前获胜，禁止 commit/STEP，原 motion stopped / false，reference UNKNOWN_LOCKED；commit 后、STEP 授权前获胜，0 STEP，stopped / true，保留 reference；STEP 授权后沿用保守 stopped / false、UNKNOWN_LOCKED。成功 Stop 不改变 EN。Stop ACK、原 motion 唯一终态、timeout ownership 均沿用冻结 V0.2；fault/timeout cleanup 仍先 EN HIGH isolation。
- 全套 host 回归新增 13 项，使用真实 controller/transaction helper 和虚拟时钟，覆盖首次 0°/+45°、重复 zero-delta、Stop 边界、旧 generation、settle Stop/timeout 竞争、enable 失败、UNKNOWN 拒绝；现有 ACK 失败、Protocol、executor、observer 回归继续通过。软件 shim 不证明真实 GPIO/RMT 时序或 100 ms settle 的物理充分性。
- observer **READ-ONLY / 未修改**：仍由 boot 首个健康 sample 建立 diagnostic reference；controller reference commit 不触发 observer re-anchor。observer 不参与 reference、target、Stop、`position_valid`。app 和冻结 Protocol V0.1/V0.2 文件、wire contract 均未修改。
- 已知限制：无 VM sense，EN LOW + 100 ms 不证明 24V 存在；运行中 24V 掉电/恢复不可自动感知。`position_valid=true` 仅是连续供电且未检测到 open-loop 失效这一前提下的内部可用性，不是 AS5600/机械位置/无失步/绝对精度验证。settle 值、EN 产品级策略、真实故障隔离、多轴/负载/长期运行仍未验证；hardware wrap 仍 NOT VERIFIED。
- 当前 Startup Reference V1 状态：**SOFTWARE PASS / PRE_HARDWARE_PASS / SR1_PASS**。SR-1 只通过首次0°及同 session +45°路径；reference 前后 Stop 的硬件时序没有在 SR-1 中验证。没有 VM sense，运行中24V掉电/恢复仍无法由当前 firmware 可靠检测；100 ms 仍是 prototype provisional 值。
- 本 checkpoint 不改变 Protocol V0.1/V0.2、app、observer read-only boot reference 或 Stop wire semantics；不代表闭环、校准、homing、产品 settle 参数或 pitch/roll/多轴已经完成。

## 已完成 checkpoint：AS5600 yaw observer V1（历史硬件验证）

- AS5600 standalone bring-up：**PASS**。临时诊断工程使用 ESP-IDF v5.5.5 新 I2C master API，GPIO8/9、100 kHz，只读探测/采样地址 0x36。正式固件现已集成 AS5600 yaw observer V1；observer 仅采样和报告，不参与 motion 控制。
- 当前临时接线：VCC→3.3V、GND→GND、SDA→GPIO8、SCL→GPIO9、DIR→GND、OUT/GPO→NC。GPIO8/9 已审计，与正式固件当前用途不冲突。I2C probe 成功。
- 静止样本：STATUS=0x67（MD=1、ML=0、MH=0），RAW 3884–3885（341.37–341.46°），AGC=68，MAGNITUDE=2139–2141；RAW 峰峰变化约 1 count。手动转轴时 RAW 连续随方向变化，未观察到随机跳变或 I2C error。
- **硬件 4095/0 wrap-around 未验证**。曾尝试手动确认边界，但没有可靠捕获跨界证据；状态不是 FAIL。
- Encoder/motor correspondence：**PASS（当前临时安装与测试条件）**。24V 实测约 24V；无人触碰机构；positive yaw 使用 DIR LOW，软件输出 400 pulses、160 pps（理论约 45°）。AS5600：BEFORE STATUS=0x67、RAW=3597、316.14°、AGC=64、MAGNITUDE=2108；AFTER STATUS=0x67、RAW=3099、272.37°、AGC=64、MAGNITUDE=2122；signed delta=-498 counts、-43.77°。用户目视确认电机自行逆时针约 45°、运行正常、全程未触碰。当前方向关系：positive yaw / DIR LOW → AS5600 RAW decreases；负号是坐标方向差异，不要求改变 motor DIR 或 AS5600 DIR。
- 安装和角度限制：约 4 mm 磁铁当前以手工方式用热熔胶固定，非最终定位结构；轴、磁铁、芯片的同轴度、倾斜和气隙可能有误差。Standalone 一次理论 45°测得 43.77°，差约 1.23°，尚无依据归因于芯片精度或任一单独误差源。Gate D 只验证同 session 的两组端点重复，不是统计学重复性或精度校准；未做全圈线性测试、偏心/倾斜误差建模或软件校准。正式结构需用刚性磁铁座和 PCB/结构定位轴心、磁铁中心及芯片中心。
- 正式 observer 的零点只属于 observer diagnostic session：首个有效样本建立 session reference，并将 canonical yaw 设为约 0°。它不是 Protocol 零位、motion_controller 零位、homing 或机械绝对零位。当前坐标关系为 positive yaw → AS5600 RAW decrease → canonical yaw increase。
- 采样中断或无效样本后，observer 在恢复的有效样本处重新锚定，不跨缺失区间推测或补算运动；`continuity_valid=false` 表示采样连续性丢失，丢失的运动不会被推断。observer 失败或无效不改变 motion_controller、Stop、Protocol V0.2 或 `position_valid`。
- Observer V1 软件验证：106/106 host tests、ESP-IDF v5.5.5 build、`git diff --check` 均通过；正式镜像约 272 KB，无第三方依赖。
- Hardware Observer Gate A：**PASS**。正式固件启动与 16MB Flash 正常，observer ready/valid；静止 RAW 稳定、磁状态正常；runtime Ping/Pong 完整共存。Gate B：**PASS**。24V OFF 手动方向验证确认逆时针 positive yaw 时 RAW 减少、canonical yaw 增加，反向变化一致，continuity 有效；未发生 wrap。
- Hardware Observer Gate C：**PASS**。正式 +45° motion 的 observer 读数连续增加至 +43.24° 附近；motion completed 且 `position_valid=true`。observer 保持只读，与 motion 共存正常。
- 首轮 Gate D 因 TMC2209 VM-GND 外接电容机械损坏及测试期间异常放电，供电条件不可信，已标记 **INVALIDATED / NEEDS_RETEST**，其数据仅作历史诊断且不与复测合并。更换同规格电解电容后，用户确认极性、MS1/MS2/VIO、EN、STEP、VM-GND 电压及静态状态正常，异常嗡鸣消失。
- 修复后 Hardware Observer Gate D：**PASS**。同一新 boot/session 完成 0°→+45°→0°→+45°→0°，全程无人触碰；四段均平顺，声音恢复正常，无异常嗡鸣或明显振动。起始 RAW=3923、yaw=0.00°；A45=3423、+43.95°；A0=3925、−0.18°；B45=3423、+43.95°；B0=3925、−0.18°。`repeat_45_diff=0.00°`、`repeat_0_diff=0.00°`；两次回零偏差均约 0.18°（2 counts）。四个 motion 均 ACK、唯一 `motion_result=completed` 且 `position_valid=true`。continuity=1，MD=1/ML=0/MH=0，AGC=64–68，MAGNITUDE=2072–2140；未见 I2C error、observer unavailable、busy/fault、JSON corruption、reset、panic、assert 或 WDT。
- AS5600 硬件 4095/0 wrap-around 仍 **NOT VERIFIED**。当前磁铁约 4 mm 且为临时手工热熔胶固定；没有精确角度校准、闭环控制或精度承诺。没有 homing、pitch/roll encoder，也没有因 observer 存在而改变 Stop 后位置可信度；Stop 后 `position_valid` 仍按现有 open-loop 语义处理。
- 下一步：AS5600 yaw observer V1 checkpoint 收口完成；后续工作等待另行安排。硬件 wrap、刚性安装、校准或闭环均不是本 checkpoint 已完成事项。

## Desktop Protocol V0.2 checkpoint（历史状态）

- Protocol V0.1/V0.2：**FROZEN**。Firmware V0.2：**IMPLEMENTED + planned yaw lifecycle HW PASS**（checkpoint `225eb43`）。下方旧阶段状态属于历史记录，以本节最新状态为准。
- Desktop V0.2：**SOFTWARE PASS；CORE YAW HARDWARE E2E PASS**。最终限定 review NO BLOCKER；57/57 Node tests、typecheck、build、diff-check PASS。本轮只同步文档、复跑软件验证并收口 checkpoint，不新增功能或硬件动作。
- main 独占串口；只有明确 Pong `protocol_version="0.2"` 才启用 look。motion ACK 仅 accepted，按原 `(seq, motion_id)` 匹配 `motion_result` 才结束原 look；普通 ESP 日志不是 completion event。
- 仅保留 3 秒接受响应 timeout；ACK 后没有 Desktop terminal timeout（已移除 30 秒 timeout）。执行 watchdog 由固件负责；接受后断线则结果/位置 UNKNOWN。capability、disconnect、Stop 并发等已有生产逻辑软件测试。
- 核心 yaw 真机链路：Desktop UI → preload → Electron main / Action Engine / SerialConsole → serialport → Protocol V0.2 → ESP32-S3 → TMC2209 → yaw motor。最终结论依据用户现场确认及真实协议日志。
- COM7 连接与 Ping 通过：Pong seq=2，device=`character_dock`，fw_version=`0.1.0`，protocol_version=`0.2`。Look Left（45° / 18 deg/s）与 Look Center（0° / 18 deg/s）均正常 ACK → completed、position_valid=true；实体平顺约 0° → +45° → session 0°。
- **ACK != completion 已真机证明**：用户明确看到 ACK 后电机仍在运动，UI 为 accepted/executing，直到真实 motion_result 后才 completed。
- **terminal 可作为下一动作 barrier**：用户确认在 completed 后立即手动点击 Look Center，第二动作马上开始、无 busy，实体正常回 0°；不依赖 sleep 或 ESP transaction-complete 日志。此验收来自用户手动操作，Agent 较早存在工具间隔的尝试不作为立即发送证据。
- active Stop 通过：原 motion seq=12、motion_id=`desktop_yaw_45`、45° / 18 deg/s，先收到 motion ACK；Stop 使用独立 seq=13 并收到 Stop ACK。Stop ACK 仅表示请求 accepted，不结束原 look、不提供位置可信度；原 motion 随后收到 `{"type":"motion_result","seq":12,"motion_id":"desktop_yaw_45","outcome":"stopped","position_valid":false}`。用户确认实体运动中提前停止，无异常撞击/抖动/异响；Desktop 显示 position UNKNOWN，并阻止其它绝对 Look 按钮。
- yaw 仍为 **open-loop session estimate**，没有 encoder/homing，不代表精确绝对角度闭环；本次 Stop 后 position_valid=false 是预期行为。reconnect/Ping 不自动恢复 uncertainty 已由软件测试验证，本轮没有额外单独执行该项硬件验收。
- 未做真实 execution_timeout 注入或 device_fault / RMT / GPIO / EN / TMC 故障注入；未验证 pitch/roll，未实现 Action Engine Phase 2。软件注入证据不等同于真实故障验收。
- 本节记录的 Desktop checkpoint 已完成；AS5600 standalone bring-up 的当前结果与边界见本页顶部。

## Firmware Protocol V0.2 checkpoint（2026-10-05）

- Protocol V0.2 specification：**FROZEN**；V0.1/V0.2 协议文件均未修改。
- Firmware V0.2 implementation：**IMPLEMENTED**。
- Firmware V0.2 software validation：**PASS**；85/85 host tests、ESP-IDF v5.5.5 build/size、diff-check 通过，image 252,625 bytes，app partition 约 76% free。最终只读 code review：**NO BLOCKER**。本轮提交前再次执行全部软件回归，结果以本次报告/Git checkpoint 为准。
- Firmware V0.2 hardware validation：**PASS within planned yaw lifecycle scope**。真机结果来自用户报告，不是本次 Agent 操作硬件；下方旧阶段未实现/未验证的说明为历史 checkpoint，不覆盖本节最新状态。
- 在该 Firmware checkpoint 时 Desktop V0.2 尚未实现；现已完成，最新软件与核心 yaw E2E 状态见上节。
- 安全启动通过：ESP32-S3、16MB flash、正常 boot、EN HIGH、无自动运动、无 panic/assert/WDT/reboot loop；Ping 的 pong 包含 `protocol_version:"0.2"`。
- 正常 motion：ACK -> 实体约 +45° -> 唯一 `motion_result completed`、`position_valid=true`；随后请求 0°正常 ACK/completed，实体平滑回到人工 session zero。
- active motion 中 Stop：Stop ACK 后实体提前停止；原 motion 唯一 `stopped`、`position_valid=false`。之后 absolute motion 明确返回 `position_unknown`，电机不动。
- busy：A active 时 B 返回 `busy`，B 无 ACK/result/物理动作；A 不受影响并 completed。终态边界：收到 A completed 后不 sleep、不等日志立即发送 B，B 立刻 ACK 后 completed，已验证 cleanup/release-before-result 的正常生命周期边界。
- `speed_dps=1` 的协议合法 motion 返回 `unrepresentable_motion`，无 ACK/result/物理动作。idle Stop ACK no-op，不产生 result、不破坏位置可信度；之后 absolute motion 正常 ACK/completed、position_valid=true，实体约 +45° -> 0°。
- **未做真实故障注入**：真实 watchdog 卡死、RMT peripheral 故障、GPIO API/电气故障、EN 断线/短路、TMC2209 本体故障及 fault isolation 物理反馈确认。相关 fault 路径仅有软件/host injection 证据，不能称 all fault paths hardware validated。
- 当前仅 yaw、open-loop、无 encoder/homing；Stop 后 UNKNOWN，重启重新建立临时软件 session zero，不代表物理回零或精确绝对角度。EN 产品级 hold/release 策略未最终冻结；多轴、负载、长期可靠性仍未验证。
- 已知观察：当前环境打开 COM7 可能触发 ESP32 reset；startup log sink 切换附近偶见一行乱码/拼接，已测 runtime protocol JSON frame 保持完整。目前不是 blocker，但保留为后续复验观察。
- 本轮只同步文档、软件回归和正式 Git checkpoint；不开发新功能、不 flash、不 monitor、不执行新的真机运动。

## 历史工作区 checkpoint：V0.2 Stop/timeout B1 修复（2026-10-04）

- 当前稳定 HEAD 为 `03f1715`；V0.2 固件实现与本次 B1 修复仍未提交。以下旧 checkpoint 的 HEAD、测试数量和实现状态是历史记录，不代表当前工作区。
- B1 根因：worker 最后一次非阻塞 terminal 检查后，Stop 可先绑定；旧 timeout 路径仍用通用 cleanup claim，可能覆盖 Stop 并错误执行 EN HIGH fault isolation。
- 新增纯状态 `motion_transaction_claim_timeout()`，与 Stop bind 使用同一 controller `s_lock`；Stop 已绑定时返回 STOP_WON，不改变 ownership；timeout 先取得 CLEANUP 时同时固定 timeout cause，后到 Stop 不可改写。executor 操作和 TX 均在锁外。
- worker 保留 deadline -> `wait(0)` 收取 completion/fault -> 原子 timeout claim 的顺序；Stop 赢时回到正常 Stop 路径，STEP LOW、EN unchanged、position UNKNOWN，不锁存 fault；timeout 赢时沿用 EN HIGH safety barrier 与 `failed/execution_timeout`。
- 2026-10-04 实际验证：全部 **85/85 host tests PASS**（原 76 项 + 9 项 B1 回归）；`idf.py build` 成功，确认 `Project build complete.`；`idf.py size` 成功，total image 252,625 bytes，bin `0x3db40`，app partition 76% 空闲，DIRAM 92,371 bytes（27.03%）。
- 新增确定性交错覆盖最后 `wait(0)` 后/timeout claim 前 Stop、timeout commit 后 Stop、deadline 时 completion 优先、正常 Stop EN unchanged、exactly-once、Stop ACK 失败仍取消，以及未 ACK/旧 generation/其它 cleanup owner 拒绝 timeout。
- 本次未修改 wire protocol、UART serialization、executor 波形、GPIO、10 us HIGH、18 dps/160 pps、watchdog 策略或 ACK acceptance boundary；仅修复 B1 并增加回归与交接记录。
- 已知 B1 经代码修复和软件回归通过；下一步仅进行最终 code review，随后按用户授权独立进行 V0.2 hardware validation。本次未 flash、未操作硬件、未 commit/push。
- V0.2 真机验证未执行。历史 V0.1 yaw/Action Engine 真机结果不能替代 V0.2 验收；位置仍为 open-loop session estimate。灾难级 EN 控制路径失效、TX 失败/断线交付限制，以及多轴/负载/长期可靠性仍不属于本次软件验证结论。

## Protocol V0.2（规范 FROZEN；固件与桌面端已实现）

- `docs/PROTOCOL_V0.2.md` 已冻结为正式 wire contract；`docs/PROTOCOL_V0.2_DRAFT.md` 已移除。`docs/PROTOCOL_V0.1.md` 完全未修改，仍保持冻结。
- 冻结内容包括 accepted-only ACK、带原 motion `seq` / `motion_id` 的唯一 `motion_result`、终态发送须晚于位置提交和 cleanup、Stop/complete 唯一终态规则、idle stop no-op、`position_valid`、四种请求拒绝码、两种 `failure_code`、整体执行 watchdog 要求及断线后的 outcome/position UNKNOWN 规则。
- **Firmware V0.2: IMPLEMENTED + planned yaw lifecycle HW PASS。Desktop V0.2: SOFTWARE PASS + CORE YAW HARDWARE E2E PASS。** 固件已包含拒绝响应、motion_result、watchdog、runtime TX serialization 和 B1 原子裁决；Desktop Action Engine 已依赖匹配终态结束 look，允许 terminal 后手动下一动作，无 queue 或自动动作。

## 历史 Action Engine Phase 1 / V0.1（针对性 yaw 真机端到端验证通过）

- Action Engine Phase 1 的 `look_left`、`look_center`、`stop` 已通过针对性单轴 yaw 真机端到端验证。真实链路为 Renderer → preload → Electron main → Action Engine → SerialConsole → Protocol V0.1 → ESP32-S3 → motion_controller → TMC2209 → yaw 电机，串口 COM7，设备 `character_dock`，固件版本 `0.1.0`。
- Look Left 真机结果：下发 `motion_id=desktop_yaw_45`、`target_deg=45`、`speed_dps=18`；固件 generation=9，target/delta=400/+400，requested=160 pps，实体电机平稳转动约 +45°，正常完成后日志 session position=400 steps。该日志没有被客户端解释为正式 completion event。
- Look Center 真机结果：下发 `motion_id=desktop_yaw_zero`、`target_deg=0`、`speed_dps=18`；固件 generation=10，target/delta=0/-400，requested=160 pps，实体电机平稳返回本次人工 session zero，正常完成后日志 session position=0 steps。
- Stop 与 UNKNOWN guard 真机结果：从 session zero 执行 Look Left，generation=11；运动中点击 Stop 后收到 stop ACK，电机在到达目标前提前停止。固件日志确认 STEP LOW、EN unchanged、position UNKNOWN。客户端提示位置不可确认，并禁用 Look Left / Look Center；Stop 后没有继续发送 absolute yaw。
- Action Engine 读取 `SerialConsole.positionUncertain` 作为唯一位置可信状态；main 侧再次拒绝 UNKNOWN 时的绝对 yaw，UI 同步禁用。断开重连或 Ping 不会清除该状态，也不会重建 session zero。
- motion/stop ACK 只表示 accepted；当前没有 completion event，也没有 action completion API；设备 `transaction complete` 仍是普通日志。沿用单 pending request 和 3 秒超时，没有 queue 或自动动作；位置仍是 yaw 的 open-loop session estimate，以人工 session zero 为参考，不是编码器闭环或精确绝对角度。
- 软件验证：6 项 Node 内建测试、`npm run typecheck`、`npm run build` 均通过；未增加依赖。上述真机结论仅限当前单轴 yaw open-loop 测试，不外推到三轴或其他动作。

## Transaction generation race checkpoint（2026-10-03）

- 工作区固件版本标识：`7d653ec-dirty`。测试对象为 ESP32-S3、TMC2209 和 yaw 实体步进电机，经 COM7 连接。
- 已知 stop/next-motion transaction ownership race 已修复：stop 绑定接收时的 generation；transaction 经 `PENDING → RUNNING → CLEANUP → IDLE` 管理；worker 独占 executor，notification 只作唤醒；generation 匹配后才能执行清理和提交状态。cleanup 期间仍占用 active transaction。
- 软件验证：29 项 host tests 全部通过；ESP-IDF v5.5.5 `idf.py build` 成功，输出 `Project build complete.`；`idf.py size` 成功，image 249,813 bytes、app partition 约 76% 空闲、DIRAM 92,323 bytes（27.01%）；`git diff --check` 通过。软件测试和编译不等同于真机竞态验证。
- 安全启动真机复验：24V 关闭、USB 上电；ESP32-S3 正常启动、识别 Flash 16MB，版本 `7d653ec-dirty`；session temporary zero=0、EN HIGH、等待命令；serial_transport/protocol 初始化正常，无自动运动、panic、assert、watchdog 或 reboot loop。Desktop Client 经 COM7 Ping/Pong 正常。
- 正向/回零真机复验：generation=1 执行 yaw +45° @ 18 deg/s，target=400、delta=+400、160 pps，实体电机平稳转约 +45°，正常完成后 session position=400；generation=2 请求 0°，delta=-400，实体电机返回本次人工 session zero，正常完成后 position=0。
- Stop 真机复验：generation=3 执行 +45°期间约 1 秒后发送 Stop；收到 stop ack，日志显示 `STEP LOW`、`EN unchanged`、`position UNKNOWN`；实体电机在到达目标前提前停止，无 panic、重启或后续异常运动。
- busy 边界真机复验：generation=3 活动期间请求 yaw 0°，请求未覆盖活动事务，按当前 V0.1 限制无响应，客户端 3 秒后 timeout；generation=3 随后正常完成并提交 400 steps。该 timeout 是缺少冻结 busy 错误响应的协议限制，不代表事务竞态修复失败。
- busy 后恢复：generation=3 完成后，generation=4 成功建立并以 delta=-400 返回零位；再次请求 0°被识别为 already at target，没有 STEP 输出并正常 ack。
- completion/next-generation 边界真机复验：generation=5 正常完成并提交 400 steps 后立即请求 0°；generation=6 约 0.34 秒后建立，执行 delta=-400 并正常回零。generation=6 未被 generation=5 的迟到 completion/cleanup 停止、清除、覆盖或误伤。
- 结论限定为：已修复已知 stop/next-motion transaction ownership race，并通过 host regression tests 与针对性 yaw 边界真机验证。没有对所有并发交错作形式化证明，也不外推到未来多轴、编码器或 Action Engine 场景。位置仍是 open-loop session estimate，人工观察不是精确绝对角度测量。

## 桌面端 yaw motion/stop 端到端真机验证（2026-10-03）

- Desktop UI → preload → Electron main → serialport → Protocol V0.1 → ESP32 → yaw motor 已真实端到端通过：COM7 Ping/Pong（character_dock / 0.1.0）、Yaw +45°（seq=2，desktop_yaw_45，target=45，18 deg/s，motion ack accepted）、Yaw 0°（seq=3，desktop_yaw_zero，target=0，18 deg/s，motion ack accepted），实体电机按人工参考线平稳约 +45°后反向回零附近；固件记录 target/delta 分别为 400/+400 与 0/-400，session position 回到 0。
- 独立干净重启后，客户端启动 yaw motion 并在运动中手动 Stop；实体电机提前停止，客户端收到 stop ack 并显示“停止请求已接受”及 position UNKNOWN 提示；stop 后未继续发送 absolute motion。
- 以上是 open-loop session position 与人工参考线观察，不是编码器反馈或精确绝对角度闭环。motion/stop ack 只表示 accepted；固件 `transaction complete` 仅作为设备日志，Protocol V0.1 没有 completion event，客户端不把它解释为完成事件。
- 客户端 `npm run typecheck`、`npm run build` 通过；Action Engine Phase 1 的 Look Left / Look Center / Stop 与 UNKNOWN guard 已完成限定范围真机验收。busy 时可能无协议响应，position UNKNOWN 后 absolute motion 的协议表达仍未解决；已知 stop/new-motion ownership race 已修复并完成针对性验证；pitch/roll、桌宠、语音未实现。

## 本阶段：Protocol motion → yaw（真实硬件纵向验证通过）

- 已实现冻结 `motion` 的 yaw-only 完整校验与 accepted ack；pitch/roll/未知轴统一 `unsupported_axis`，整条命令验证完成前不调用 controller。
- `motion_controller` 已从 stub 接入单个 yaw worker；正常启动路径不再包含自动 bring-up、5 对运动或 stop 后自动 restart。executor 源码/API 保持原样；STEP GPIO4、DIR GPIO5、EN GPIO6 沿用。
- 软件 session temporary zero 在启动时为 0 steps，不是物理零点。`target_steps = round(target_deg * 3200 / 360)`，`delta_steps = target_steps - current_steps`；仅正常 executor 完成通知后提交 current_steps。
- 真机已完成 Protocol V0.1 motion -> motion_controller -> nonblocking RMT stepper_executor -> TMC2209 -> 42BYGH34-401A 的单轴 yaw 纵向验证。测试硬件为 ESP32-S3，STEP GPIO4、DIR GPIO5、EN GPIO6，1/16 microstep。
- 真机动作：人工建立临时 session zero 后，`target_deg=45`、`speed_dps=18` 转换为 target_steps=400、delta=+400；电机平稳转动约 45°。不重启请求 `target_deg=0` 得 delta=-400，平稳反向回到人工参考线附近。角度是人工参考线观察，属于开环近似，不是精确角度测量。
- 正式 stop 真机测试：重新启动并人工建立 session zero，请求 yaw +90° @ 18 deg/s，约 1.5 秒后发 stop；收到 stop ack，电机提前停止，日志确认 STEP LOW、EN unchanged、position UNKNOWN。stop 后没有再发送 motion。
- 以上只验证 18 deg/s 测试点，不代表冻结协议允许的全部 `speed_dps` 范围都已验证。现有 executor 的 10 us HIGH / 32767 us LOW 编码无法表示某些极低速度（约 <3.43 deg/s）；不 clamp、不借用协议错误码，当前拒绝启动并记录日志；零 delta 无需输出脉冲。
- 截断动作后 `position_valid=false`；不根据时间或已排队 symbols 推测位置。stop 成功保持 EN；stop 后位置未知，不得继续声称绝对位置准确。
- 冻结 V0.1 缺少 busy、position unknown、controller fault/速度不可表示等拒绝码；这些内部拒绝不发成功 ack，也不发冒用的 error，客户端可能超时。协议如何表达这些情况仍待决；未改协议定义。
- B1/B2 输入安全修复完成：LF 分帧，只移除 LF 前一个结尾 CR，正文 CR 原样保留；含原始 NUL 的整帧无效，不解析合法前缀，使用 `invalid_json` / `seq:null`；超过 512-byte 正文仍优先 `message_too_large`。512-byte 正文 + CRLF 的边界已测试。
- cJSON 前增加独立、无动态分配的严格 JSON token 词法校验（数字、string/control/escape、literal、标准 whitespace 和原始 UTF-8）；结构解析及冻结字段校验仍由原流程负责，没有改协议字段或错误码。
- 软件验证：本阶段 `idf.py build`、`idf.py size`、`git diff --check` 均通过；15 项 host 输入校验测试通过。host 测试不替代真机串口边界测试。
- 当前未验证编码器闭环、精确绝对角度、全 `speed_dps` 范围、pitch/roll、三轴并发/sync、AS5600/homing、负载和长期运行。
- 仓库外一次性诊断固件曾验证 VIO=3.3V、VM=24V、EN/DIR 电平链、GPIO4 至 TMC STEP 导通及直接 GPIO 输出 133 pulses 时电机可转；这些是硬件诊断证据，不是正式产品功能验收。

## 历史状态快照：环境与阶段清单（截至 2026-10-03）

以下条目保留原阶段记录；它们不是 7ddc61e 的当前任务清单。

## 历史：环境版本（截至 2026-10-03）

- 操作系统：Windows
- ESP-IDF：v5.5.5
- 固件 target：esp32s3
- 真实硬件：ESP32-S3 revision v0.2
- Flash：16MB，工程配置已对齐
- PSRAM：8MB，已由 esptool 检测到；工程当前未启用 PSRAM，这是预期状态
- USB-UART：CH340
- 历史真机串口：COM4；本次 Desktop Device Console 实际枚举与 ping/pong 日志记录端口为 COM7（不写死在客户端）
- UART0：115200
- 单电机 bring-up 引脚：STEP GPIO4、DIR GPIO5、EN GPIO6（EN 低有效）
- TMC2209：standalone STEP/DIR，VM 约 24V，VIO 3.3V，与 ESP32 共地；VM/GND 附近有外部电解电容；VREF 实测 1.21V；PDN/CLK 接 GND，USART 未使用
- TMC2209 当前实测配置：MS1、MS2 均为 HIGH，1/16 microstep
- 电机：42BYGH34-401A，1.8° full step，200 full steps/rev
- 实测绕组：黑-红约 2.4Ω，绿-蓝约 2.4Ω，其余组合 OL；实际相线为 M1A=黑、M1B=红、M2A=绿、M2B=蓝
- Python：ESP-IDF 环境内 Python 3.12.0 可用
- CMake / Ninja：可用
- Xtensa ESP32-S3 工具链：可用
- 当前固件工程：`D:\Des_Pet\firmware\character-dock-firmware`

## 历史：当时已完成事项（截至 2026-10-03）

- Motion Protocol V0.1 已完成最终修订并冻结到 `docs/PROTOCOL_V0.1.md`。
- 已在 `docs/DECISIONS.md` 记录 Motion Protocol V0.1 的关键决策，后续 Agent 不得随意推翻。
- 已在 `D:\Des_Pet` 建立单仓库 monorepo Git 基线。
- 已建立根目录 `.gitignore`，忽略 ESP-IDF build、Node 依赖、Electron/Vite 构建产物、Python 缓存、系统临时文件、IDE 临时文件和日志。
- 已建立 `app` 和 `hardware` 目录；桌面客户端代码位于 `app`。
- 已在 `app` 初始化最小 Electron + React + TypeScript 桌面端骨架，划分 `src/main`、`src/preload`、`src/renderer`；`npm install` 和 `npm run dev` 成功，Windows 上实际启动了标题为 `Character Dock` 的 Electron 窗口。
- Electron BrowserWindow 已启用 `contextIsolation`、`sandbox`，并关闭 renderer 的 `nodeIntegration`；preload 只暴露 Device Console 的最小 IPC API。
- Desktop Device Console V0.1 已实现枚举串口、Connect、Ping/Pong、Disconnect、状态和设备日志；main 管理 `serialport`，renderer 只调用 preload API。
- 本次运行中的 Electron Console 日志记录 COM7 的真实 `ping seq=1 -> pong seq=1`，响应为 `device: character_dock`、`fw_version: 0.1.0`；已执行断开并确认状态恢复未连接。客户端唯一发送类型是 ping；日志也包含现有固件测试程序的 RMT 输出，不代表本次新增运动功能。
- 已从 ESP-IDF 官方 `hello_world` 示例正规化为 Character Dock 固件工程。
- 顶层项目名已改为 `character_dock_firmware`。
- 固件入口已整理为 `main/app_main.c`。
- 启动日志已包含：
  - `Character Dock firmware starting`
  - `target esp32s3`
  - `firmware version 0.1.0`
- 已建立 `components` 目录，并创建以下模块骨架：
  - `serial_transport`
  - `protocol`
  - `motion_controller`
  - `safety_manager`
  - `status_reporter`
- 已实现第一版最小串口协议：`ping -> pong`。
- 已明确第一版串口 framing：NDJSON，一条 JSON 一行，以 `\n` 结束。
- `serial_transport` 和 `protocol` 已完成职责拆分：
  - `serial_transport` 只负责串口收发和按行组帧。
  - `protocol` 只负责解析消息内容和生成响应字符串。
  - `app_main` 负责初始化 yaw worker、循环读取、调用协议层、发送响应；串口与协议只由 `app_main` 处理，自动运动测试已移除。
- 已使用 ESP-IDF 自带 `json` 组件中的 cJSON 解析 JSON。
- Checkpoint A 已完成：协议基础设施已与冻结文档的 512 bytes JSON 正文上限对齐。
- 当前固件代码中的串口 JSON 正文最大长度为：`SERIAL_TRANSPORT_MAX_JSON_LENGTH = 512`。
- 当前固件代码中的串口行 buffer 为：`SERIAL_TRANSPORT_LINE_BUFFER_SIZE = 513`，用于容纳 512 bytes JSON 正文和 C 字符串结束符 `\0`。
- 当前协议响应 buffer 为：`PROTOCOL_BUFFER_SIZE = 513`。
- `seq` 基础校验已对齐为整数且范围 0 到 2147483647。
- `motion_id` 基础校验函数已准备，规则为 1 到 32 ASCII bytes，且只允许 `A-Z`、`a-z`、`0-9`、`_`、`-`、`.`。
- `serial_transport` 已能向上层返回消息过长状态，由上层调用 `protocol` 生成 `message_too_large` 错误响应。
- 超长串口输入会被丢弃到下一个 `\n`，不会无限增长。
- 已完成 Checkpoint A 嵌入式代码审查与最小修复。
- `serial_transport` 已区分：暂时无数据、正在组帧、完整帧、超长帧、读取错误。
- `app_main` 已避免对每个已接收字节额外固定延时，只在无数据或读取错误时短暂让出 CPU。
- `protocol` 在 cJSON 前执行严格 JSON token 词法校验，再由 cJSON 检查结构，并拒绝非对象 JSON 根节点。
- 16MB Flash 配置已对齐 N16R8 真实硬件。
- ESP32-S3 第一次真机 bring-up 已完成。
- `idf.py build` 已在当前工程成功执行。
- `idf.py -p COM4 flash` 已成功执行。
- 真机 boot 正常，无 panic / Guru Meditation / brownout / reboot loop。
- UART0 / CH340 / COM4 已验证可用。
- PC -> ESP32 UART RX 已验证成功。
- ESP32 -> PC UART TX 已验证成功。
- 真机 `ping seq=1 -> pong seq=1` 已验证成功。
- 真机 `ping seq=2 -> pong seq=2` 已验证成功。
- `ping/pong` 已从“编译验证”升级为“真机验证通过”。
- 当前 ESP_LOG 与协议 JSON 共用 UART0 / CH340 / COM4。
- 当前未提交固件已通过真机 USB-only 启动：无 panic/watchdog、无自动运行旧 motor harness；session temporary zero=0 steps、EN HIGH，等待协议命令。
- Windows Character Dock 客户端通过 COM7 与当前新固件完成真实 Ping/Pong；本次又通过受限 yaw +45°、yaw 0°往返和运动中 Stop 的桌面端到实体电机端到端验证，详见本页顶部记录。
- Protocol V0.1 yaw motion 与 RMT executor/TMC2209/42BYGH34-401A 的真实单轴纵向验证通过：18 deg/s 下 0°->约 +45°->0°，分别是 +400 与 -400 pulses；按人工参考线观察，属于 open-loop 近似角度。
- 新控制路径的 stop 真机通过：yaw +90° @ 18 deg/s 约 1.5 秒时 stop，收到 ack，STEP LOW，EN unchanged，位置标记 UNKNOWN；停止后没有继续发送 motion。
- 历史临时单电机 TMC2209 STEP/DIR bring-up 已完成真机验证；本阶段正常启动路径已移除自动测试流程，改为等待串口 motion/stop。
- 独立 `stepper_executor`：ESP-IDF v5.5.5 非 DMA RMT TX、`mem_block_symbols = 48`、每脉冲可变周期、固定 10 us STEP HIGH；当前仅实例化 yaw。根据用户 2026-10-02 真机报告，正反各 800 pulses（约 1/4 圈）、1/16 microstep、200/400/200 加减速、160 -> 500 -> 160 pps 均通过；当前测试条件下运动丝滑、无明显声音，与旧 `esp_rom_delay_us()` bring-up 表现一致。
- UART/Protocol 与 RMT 并发已按用户最新报告真机通过：5 对正反动作中发送 ping seq=1/2/3，三次均在对应 `RMT motion complete` 前返回 pong；示例约 10 ms 后 protocol 收到 ping 并立即响应。forward、reverse、下一次 forward 均成功，电机继续无明显声音、丝滑运行，无观察到卡顿。
- 单轴 `stop` / restart 已按用户 2026-10-02 报告通过真机验收：运动中发送 `{"type":"stop","seq":12}`，收到对应 `ack`；原 800-pulse 动作提前停止，日志确认 STEP LOW、EN 状态不变（保持励磁）。约 5 秒静止后只执行新的 80-pulse、160 pps 动作，动作正常；未观察到旧 transaction 恢复或重放，最后 cleanup 将驱动禁用。日志时间点和硬件观察记录见 `docs/DECISIONS.md`。
- 1/8 microstep 对照：每方向 400 pulses，accel/cruise/decel 为 100/200/100，速度 80 -> 250 -> 80 pps；正反向各约 1/4 圈，加减速降低启停冲击，运行仍有轻微沙沙/电磁颗粒感。
- 1/16 microstep 对照：每方向 800 pulses，accel/cruise/decel 为 200/400/200，速度 160 -> 500 -> 160 pps，STEP HIGH 10 us，按速度计算 pulse 周期；正反向使用同一 profile。
- 1/16 对照的真实结果：运动正常，启动、运行、减速/停止基本听不到声音，静音表现明显优于 1/8；当前记录为单电机 bring-up 的“已真机验证候选基线”，不是最终产品参数。
- bring-up 启动等待已改为 10 秒，日志每 2 秒提示一次：10 / 8 / 6 / 4 / 2 秒；等待期间 EN 保持 HIGH、STEP 保持 LOW。
- 绕组排查结论：按黑/绿、红/蓝分相时出现明显“噔噔”振动；DIR 电平能从 0V 切换到 3.3V。改为黑/红一相、绿/蓝一相后正反转恢复正常，异常抖动和明显噪声消失。电机相线以电阻实测为准，不以卖家颜色资料为准。

## 历史：当时未完成事项（截至 2026-10-03）

- Motion Protocol V0.1 的 yaw-only `motion`/ack 已接入并完成单轴真实硬件验证；status/home 和完整控制器闭环尚未完成。
- 未实现虚拟 yaw / pitch / roll 状态。
- home ack 未实现。
- 未实现 `status` 响应。
- 已实现 yaw motion 输入校验；忙碌/位置未知/执行故障的协议拒绝表达仍待决。
- 桌面端手动 yaw +45°/0°与 Stop 已在限定条件下完成实体 yaw 端到端联调；产品级运动控制、其他速度和更多动作仍未验证或实现。
- 未实现 `home` 请求处理。
- 新 motion_controller 的真实验证仅覆盖单轴 yaw、18 deg/s、人工 session zero、约 0°↔45°开环往返和运动中 stop；其他速度、负载、多轴和长期运行未验证。
- 尚未验证带负载运动、多轴运动、长期运行、homing 或 TMC UART。
- 尚未确定传感器及 homing 方案。
- Electron 桌面端支持开发 Console 串口/Ping、受限 yaw +45°/0°/Stop，以及 Action Engine Phase 1 的 Look Left/Look Center/Stop；该动作路径已通过当前单轴 yaw 真机验证。桌宠、语音和后续动作系统尚未实现。

## 历史：当时正在进行事项（截至 2026-10-03）

- 旧单电机 STEP/DIR bring-up 与 1/16 静音对照已按用户报告通过真机验证。
- 单轴 RMT executor、限定条件 yaw-only motion/stop 和已知 stop/next-motion transaction ownership race 的针对性修复与真机边界复验已完成。仍需处理 busy/position UNKNOWN/不可表示低速的拒绝策略；AS5600/位置反馈不是已验证功能。
- Desktop Device Console V0.1 的端口枚举、连接、ping/pong 和断开已完成；受限 yaw motion/stop 客户端及 COM7 实体 yaw 端到端验收已完成，仍属开发测试工具。
- 当前 HEAD `f4c49ea` 已包含 transaction generation race 修复；工作区本轮仅有未提交的桌面 Action Engine Phase 1 与三份状态文档。B1/B2 输入完整性另有 15 项 host 测试通过；不据此声称物理串口边界已单独测试。

## 历史验证记录：构建与代码（截至 2026-10-03）

- ESP-IDF 5.5.5 编译流程。
- 固件 target：`esp32s3`。
- CMake / Ninja / link 流程。
- `protocol` / `serial_transport` 代码结构。
- 512 bytes JSON 正文、513 bytes C buffer、超长帧丢弃恢复等静态边界逻辑。
- 新 RMT executor、yaw 测试程序及 stop/restart harness 已通过 `idf.py build`；构建验证与下方用户报告的真机验收分别记录。
- 桌面端：`npm install` 成功；`npm run dev` 启动 Vite 与 Electron，Windows 窗口标题为 `Character Dock`。
- Device Console：`npm run typecheck`、`npm run build` 成功；Electron 实际运行验证 preload API、IPC 枚举 COM7、未连接时拒绝 Ping 和状态订阅。独立软件检查覆盖 UTF-8 分块、多行/CRLF、超长行恢复、seq/type 匹配、单个 Ping、timeout 保留连接及断开/error 清理。

## 历史验证记录：真实硬件（截至 2026-10-03）

- ESP32-S3 revision v0.2 真机启动。
- 16MB Flash 配置与真机一致，未出现 flash size mismatch。
- `idf.py -p COM4 flash` 真机烧录。
- USB-UART：CH340。
- UART0 / COM4 / 115200 真机通信。
- ESP_LOG 与协议 JSON 当前共用 UART0 / COM4。
- `ping seq=1 -> pong seq=1` 真机验证。
- `ping seq=2 -> pong seq=2` 真机验证。
- 单电机 TMC2209 standalone STEP/DIR 正反转。
- STEP GPIO4、DIR GPIO5、EN GPIO6；EN 低有效；启动安全等待阶段 GPIO6/TMC EN 实测约 3.28V。
- TMC2209 VM 约 24V、VIO 3.3V、与 ESP32 共地，PDN/CLK 接 GND、USART 未使用；MS1/MS2 均为 HIGH，对应当前 1/16 microstep 实测。
- 电机绕组和相线：黑-红约 2.4Ω、绿-蓝约 2.4Ω、其余组合 OL；M1A=黑、M1B=红、M2A=绿、M2B=蓝。
- 1/8 与 1/16 A/B 对照的角度、脉冲数、速度曲线及声音结果，详见“当前已完成”。
- RMT 单轴正反各约 1/4 圈、1/16 microstep、160 -> 500 -> 160 pps 加减速，表现与旧阻塞式测试一致（用户报告）。
- RMT 运动期间 UART/Protocol ping seq=1/2/3 均及时返回对应 pong，全部早于该段 motion complete；正反运动无异常噪声或卡顿（用户报告）。
- RMT stop/restart 真机验收（用户报告）：stop seq=12 收到 ack；运动约 290 ms 后请求被接受，约 10 ms 后记录停止且 STEP LOW、EN 不变；原动作未跑完。保持静止约 5 秒后只执行新 80-pulse/160 pps 动作（约 9°），动作正常；无旧 transaction 重放，最终 cleanup 禁用驱动。

## 历史：尚未验证清单（截至 2026-10-03）

- 512-byte 真机串口收发。
- 超长帧真机恢复。
- 带负载、多轴、长期运行。
- homing 及传感器方案。
- TMC UART。
- PSRAM 功能启用与运行时使用。
- 1/16 候选参数作为最终产品参数的适用性。
- 逻辑分析仪下 STEP 时序与精确脉冲数测量。
- RMT sync manager 真机测试、DMA、pitch/roll、AS5600/位置反馈、homing 与 TMC UART。

## 历史：一次 build/test checkpoint（2026-10-03）

- 时间：2026-10-03
- 工程目录：`D:\Des_Pet\firmware\character-dock-firmware`
- 最近执行：
  - 全部 29 项 `tests/host` 测试
  - `idf.py build`
  - `idf.py size`
  - `git diff --check`
  - 针对性 yaw transaction 边界真机结果来自用户 2026-10-03 报告
- 结果：
  - build 成功，构建末尾出现 `Project build complete.`；这仅代表固件编译/链接通过，不替代真机验证。
  - 当前 race 修复软件验证全部通过；image 249,813 bytes，app partition 约 76% 空闲，DIRAM 使用 92,323 bytes（27.01%）。
  - 安全启动、ping/pong、正反向 yaw、stop、busy 拒绝后旧事务完成、完成后新 generation 建立等真机结果由用户报告；本次未执行 flash 或 monitor。

## 历史：Git checkpoint 快照（2026-10-03）

- 时间：2026-10-03
- Git 根目录：`D:\Des_Pet`
- 当时 HEAD：`f4c49ea fix(firmware): 修复 yaw stop 与下一事务并发竞态`；Action Engine Phase 1 与三份状态文档随后提交并继续演进。当前稳定 HEAD 见本页开头。
- 远程仓库：`origin` 已配置为 `https://github.com/DEER-HUA/character-dock.git`
- 截至该历史快照，`main` 跟踪 `origin/main`；当时 app 与状态文档改动尚未提交。当前 checkpoint 与工作区状态见本页开头。

## 历史：已知问题快照（截至 2026-10-03）

- 当前固件工程中仍保留 ESP-IDF 示例遗留文件名 `pytest_hello_world.py` 和示例 README 内容，尚未整理为 Character Dock 专用说明。当前不影响构建，本次 Git 基线阶段不修改业务文件。
- ESP-IDF 输出提示 `esp_blockdev` 目录没有 `CMakeLists.txt`，该提示来自当前 ESP-IDF 安装内容，目前不影响构建。
- `motion_controller` 已接入 yaw-only session-zero 控制；`safety_manager` 仍为骨架。位置未知/忙碌等协议语义尚未定义，不能自动恢复绝对位置。
- 已知 stop/next-motion transaction ownership race 已修复并经针对性验证；这不代表所有并发时序均已形式化证明。busy / position UNKNOWN / 不可表示低速仍缺冻结协议响应；EN hold/release 产品策略未冻结、executor error cleanup 边界未定，wait 缺少总动作 timeout。yaw 位置仅是 session 内 open-loop estimate；stop 后 position UNKNOWN，不保证位置准确。
- 当前 ESP_LOG 与协议 JSON 共用 UART0 / COM4。基础 ping/pong 已验证可用；后续桌面端联调时需要注意日志和协议数据混在同一串口输出中。
- PSRAM 8MB 已由 esptool 检测到，但工程当前未启用 PSRAM，也没有任何 PSRAM 业务逻辑。

## 历史：下一步计划快照（截至 2026-10-03）

当时下一步：review 并整理 Action Engine Phase 1 软件与真机验收 checkpoint；busy、position UNKNOWN、低速不可表示时的协议响应仍待决定。该任务已完成；当前下一主线见本页开头。

## 历史：阶段禁止事项快照（截至 2026-10-03）

当前限制：

- 当前仅接入 yaw-only motion，禁止未经授权扩展 pitch/roll、闭环或其他控制能力。
- 未经用户确认，不增加传感器/homing、多轴或长期运行功能。
- Wi-Fi / BLE
- OTA
- AI
- 未经用户确认，不扩展 Desktop Device Console V0.1 之外的 Electron 功能
- 擅自扩展 motion 协议
- 擅自改变既定协议字段
- 擅自改变 ESP-IDF 版本或 target
