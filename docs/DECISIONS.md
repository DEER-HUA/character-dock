# Character Dock 已定决策

更新时间：2026-10-09

> **历史记录文档**：本文保留各阶段的决策及其背景。当前工程判断以 `CHARACTER_DOCK_PROJECT_STATE.md`、`CHARACTER_DOCK_DECISIONS.md`、`CHARACTER_DOCK_NEXT_TASKS.md`、`CHARACTER_DOCK_ENGINEERING_RULES.md` 和 `CHARACTER_DOCK_HANDOVER.md` 为准；若本文与这些 `CHARACTER_DOCK_*` 文档冲突，以后者作为当前状态依据。既有决策历史不因该说明而删除。

本文档记录已经定死的重要决定。后续 Agent 不要随意推翻；如确实需要改变，必须先向用户说明影响并获得明确确认。

## 角色方向规范与 Renderer 对齐（2026-10-09）

- 用户正式确认：桌宠安装在电机上方，机械正前方为桌宠正面对用户。Character Dock 左右方向采用角色自身视角；面对用户时，角色左 = 用户看到的右，角色右 = 用户看到的左。
- Look Left 固定 target +45° / 18°/s；历史正 yaw 用户视角右转符合此产品定义。Look Center 返回本次可信 session 参考 0°。不修改 Firmware DIR、yaw 符号、APP 目标角度或速度。
- Renderer `looking-left` 状态名与 Look Left 动作名保持，视觉箭头朝屏幕右侧、符号右移 16px，匹配用户正面观察到的实体方向；`looking-center` 原有符号与 translateX(0) 保持。该规范只定义产品坐标，不表示机械绝对零点校准或帧级同步。
- 本轮只调整 Renderer 表达和对应测试；动态方向由实际 App 渲染及生产 CSS 的确定性测试证明，离线 Electron 仅观察方向说明、禁用按钮与空闲布局，没有人工验证动态 left/center 状态。

## Link Loss 软件 checkpoint 与首次 A 有限硬件验收决策（2026-10-09）

- 总工程确认 Link Loss 软件阶段 PASS，并授权将已有三份生产文件、34 项专项测试及三份状态文档建立七文件 checkpoint。父基线为 `f62337e3924e11e64be855bffd777edd59f59363`；提交前七文件 SHA-256 与冻结记录一致，原 207 项测试不变。本轮不改生产实现或测试，不操作硬件。软件证据为 Link Loss 34/34、APP 241/241、typecheck/build/diff-check PASS。
- 接受总工程本次交接的 **CHAR_LINK_LOSS_A_IDLE_USB_DISCONNECT_PASS**：24V OFF、底座始终静止；COM7 Connect 成功，seq=1 Ping/Pong 匹配 device=character_dock、protocol_version=0.2；AS5600 MD=1 ML=0 MH=0 continuity=1。只拔 USB 一次后 APP 立即 Transport lost、位置 UNKNOWN、绝对 yaw 禁用，无自动 motion 观察。
- 用户正常关闭 Electron，Shutdown freeze/finish 各一次；active_motion=false、stop=no_stop_required、original_terminal=not_required、disconnect=done、completion=confirmed、confirmation_scope=protocol_and_transport_only。终端返回 PowerShell 提示符，USB 未重新插入、APP 关闭、24V 持续 OFF。空闲清理结果不伪造 Stop TX/ACK 或 motion terminal，也不是独立物理停止证据。
- PASS 严格限定为 **24V OFF、无运动，USB 拔除引起通信中断并预计同时使 ESP32 失去供电的组合事件**；没有独立测量控制器掉电，不宣称纯通信断线、控制器持续运行时断线、运动中断线、物理停止机制或机械位置恢复通过。
- 当前物理位置仍 UNKNOWN，不能因 APP 退出、USB 拔除或历史恢复通过而变成可信 0°。CHAR_E2E_1D_ACTIVE_WINDOW_CLOSE 保持 NEEDS_REVIEW；其它 Link Loss/异常反馈分支、correction 异常/边界、DOWNLOAD 根因、AS5600 wrap/multi-turn 仍 PENDING，后续实验和位置恢复必须另行授权。
- ownership/close_failed、同步取消、unknown 结算、此前 unknown 的 physicalStopUnconfirmed、Stop ACK/原 terminal 分离与 5000/1000 ms 预算保持既有审核实现；Firmware、冻结 Protocol、Coordinator Core、ActionEngine 不因该 checkpoint 改变。

## 历史 Shutdown 风险摘要冻结例外（2026-10-09，当时等待最终审核，现已通过）

- 总工程仅批准修复 physicalStopUnconfirmed 判定及对应日志，不解除整个 Shutdown 冻结。基线 HEAD 为 `f62337e3924e11e64be855bffd777edd59f59363`；已有 ownership/Main 修复保留，本轮未再修改它们。
- hadMotion 继续表示清理开始时活动 motion，决定原有 Stop/等待政策。另以现有 DeviceState.motion.phase=terminal、result.outcome=unknown 作为此前未确认运动证据；它独立进入最终风险摘要，不能被 hadMotion=false 或真实 transport close 成功掩盖。未新增接口、状态机、timer 或全局变量。
- 对此前 unknown 的日志使用真实 motion identity，明确 original_terminal=not_confirmed、action_result=unknown、position_valid=not_exposed、physical_stop=unconfirmed；transport 已清理可报告 done，同时风险 completion=provisional。physicalStopUnconfirmed=true 表示物理停止未确认，不表示电机确定仍在转。无 motion 的普通断线和已完成的真实 terminal 不被无依据地改写为未知运动；positionUncertain 本身不作为该 motion 风险证据。
- Shutdown 调用流程、Stop 次数/ACK、terminal 归属、5000/1000 ms 预算、transport 清理、Connect epoch、exit 防递归与正常 motion 等真实 terminal 均不变。Frozen Firmware/Protocol、Coordinator Core、ActionEngine 无 diff；ownership 生命周期保护完整保留。
- 原失败回归修复前 FAIL、修复后 PASS；加强已有测试而未重复添加。Link Loss 34/34、APP 241/241、typecheck/build/diff-check、新增文件 whitespace/末尾换行 PASS，原 207 项文件未修改。结论 CHAR_LINK_LOSS_SOFTWARE_READY_FOR_FINAL_REVIEW，仅待最终审核，不代表硬件通过或批准下一阶段。当前位置 UNKNOWN，硬件未验收范围不变。

## 历史 SerialPort ownership 修复（2026-10-09，当时 BLOCKED，后续授权及结果见上节）

- 实际 @serialport/stream 的 isOpen getter 在 closing=true 时返回 false；该 getter 仅表明通信不可用，不是底层资源释放证据。上一轮 Link Loss 最终审核因此 FAIL。本轮先复现问题，不改冻结模块，仅在 SerialConsole 内跟踪 per-port unopened/open/closing/close_failed/closed。
- 已打开资源只有成功 close callback 或 closing 已清除的真实 close 事件才释放 ownership。关闭失败保留 port 与 portPath，重复 error 不自动重试；显式 Disconnect 可重试。尚未完成的关闭复用共享 Promise，旧 port 未确认释放时 Connect 拒绝，不因 getter 为 false 绕过清理。Pending Connect epoch 与迟到 open 的既有隔离规则保留。
- Shutdown 继续读取原接口：disconnected 表示通信失效，非空 portPath 表示仍有资源待清理。清理失败或 1000 ms disconnect 预算到期仍 blocked/physicalStopUnconfirmed=true；5000 ms共同等待预算不变，未新增 motion 完成超时，也未将关闭失败当成 terminal。晚到结果不改写已完成 report，不自动解除 guard。
- 关闭 Promise 的临时监听器结算后移除；后台 error cleanup 的 rejection 被消费，旧 port callback 按各自关闭尝试去重，不能覆盖新连接状态。缺少全部关闭结算信号时保留等待和资源，软件退出由原 Shutdown 预算限定，不假称 OS close 已完成。
- 新增 12 项 lifecycle 回归，其中 11 项通过；第 12 项发现已有冻结 Shutdown 的另一风险报告缺口：accepted motion 在 cleanup 前已因 transport loss 结算 unknown，随后真实 close 成功时，hadMotion=false 导致 physicalStopUnconfirmed=false。Link Loss 33 PASS / 1 FAIL、APP 240 PASS / 1 FAIL（241 项），typecheck/build/diff-check PASS；原 207 项文件不变。结论 CHAR_LINK_LOSS_OWNERSHIP_FIX_BLOCKED，不标记 READY。
- 按总工程冻结规则停止这部分实施，Shutdown 文件未改。最小建议仅调整其风险摘要计算：消费已有 DeviceState.motion.result 的先前 unknown，保持风险未确认及对应日志；不改变等待/预算/cancel/Stop/退出/ownership，无需新增共享或协议接口。等待授权后才能实施并关闭失败回归。关闭串口不等于电机已停止；位置 UNKNOWN 与硬件 PENDING 范围不变。

## APP Transport Loss 软件处理边界（2026-10-09）

- 基于 `f62337e3924e11e64be855bffd777edd59f59363`，仅针对实际 serial close/error 同步撤销连接可用性并失效 position trust，包括 idle/reaction hold。Main 通过既有 Coordinator.cancel('transport_lost') 作废 future steps；不新增第二个 Coordinator、重试队列或动作映射。失效/旧 port 数据不再发布协议状态。
- 未取得 firmware terminal 的 motion 使用已有 unknown/disconnected 结果，不伪造 stopped/completed/position_valid。真实 terminal 先到仍保留其历史内容；尚未结束的 Demo 被取消，不继续回中。已完整结束的历史 Demo 可以仍为 completed，当前 DeviceState position trust 独立为 UNKNOWN。
- Connect/Ping 不恢复可信位置。正常 accepted motion 继续无限等待真实 terminal，未增加 completion timeout。Stop ACK 仍独立；Shutdown provisional 5000/1000 ms、Connect epoch、Core ownership、Firmware/Protocol 均不变。
- Fake transport 测试只证明 APP 软件行为，无法证明物理停止；固件已接收的运动可能在链路丢失后继续。本轮不实现固件断线停止策略、不声明硬件安全保证。后续真机断线与异常反馈 Gate 必须单独授权；当前位置 UNKNOWN，历史 active-window-close 协议证据仍 NEEDS_REVIEW。

## Shutdown Observability 边界（2026-10-09）

- 基于稳定 HEAD `b16be731f36bb89ab1769095b8e2e32066939b08`，复用现有 Main logger 与已有 SerialConsole log callback，清理期间输出原始协议 TX/RX及结构化清理摘要；不新增串口订阅，不重构事务，不新增 await、锁或动作，不调整 callback 结算顺序。
- 原始消息、StopResult 与原 motion terminal 分开记录。Stop ACK 仅为 Stop accepted；只有已有生产路径匹配的 terminal 才记录 protocol terminal confirmed。摘要中的 `confirmed` scope 为 `protocol_and_transport_only`；外部物理停止未独立测量，不能由 ACK、正常退出或无 timeout 推断。
- 清理开始记录实际触发入口（window_close/before_quit/disconnect）；共享清理沿用首次 trigger。未取得的字段明确 `not_exposed`，没有原 terminal 记 `not_confirmed`；fallback 明确 `unconfirmed`，迟到回调不改写已结束摘要。5000 ms 共同等待与 1000 ms disconnect 预算继续为 provisional。
- 上次 active-window-close 现场表现符合预期，但缺少实际 Stop ACK/原 terminal/最终快照，Gate 仍 **NEEDS_REVIEW**。本轮增强只服务未来证据采集，不追认历史硬件 PASS。新增软件测试验证生产路径，不能替代新一次现场协议证据。

## 当前 Character Action 硬件验收状态（2026-10-09）

- **CHAR_E2E_1B_GATE_B_PASS**：真实 APP × ESP32 Look Demo 完成初始化 0°、+45°、reaction、回中 0°；三笔 yaw 均为匹配 terminal `completed / position_valid=true`。用户确认方向、平顺性与视觉表现正常。
- 正反向正常 correction/reverify 分支均硬件 PASS：+45° 初始 error +0.879°，+8 pulses 后 reverify error +0.088°、completed/true；回中初始 error −0.879°，−8 pulses 后 reverify error 0°、completed/true。此决定只覆盖这两个正常分支，不代表超限/失败等全部 correction 分支。
- Active Stop 核心硬件与软件行为 PASS：Stop ACK 独立于原 motion terminal；原 motion `stopped / position_valid=false`，实体停止且没有发 Demo 后续回中 yaw；APP 位置 UNKNOWN、绝对 yaw 禁用。最终 Demo UI 文字未被用户当时直接观察，后续只读 UI 状态审计通过。
- UNKNOWN 位置恢复曾 PASS：完全断电后由用户手动将机构放至认可的机械正前方，再 USB 冷启动；Observer 建立新启动参考，首次 Look Center `completed / position_valid=true`，feedback reference 建立、verify error=0，无异常旋转或振动。这不是机械绝对零位校准。
- 后续 Active Window Close 测试发生在上述恢复之后，实体在运动中途停止，故**当前物理位置是 UNKNOWN**。目前 24V OFF、APP 关闭；恢复验收只证明当时建立成功，不代表此后当前位置可信。
- **CHAR_E2E_1D_ACTIVE_WINDOW_CLOSE 仍 NEEDS_REVIEW**：用户确认关闭窗口时电机仍运动，关闭后及时停止、未观察到回中、Electron 正常退出并安全关闭 24V；当次 Stop TX/ACK、原 motion stopped/false terminal 与 Coordinator 最终快照未取得。新增日志不可追认。其它 correction 边界/失败、断线/异常反馈、DOWNLOAD 根因、AS5600 wrap/multi-turn 仍 PENDING。

## 历史仓库基线快照（2026-10-08；当前硬件状态见上节）

- Orchestration V1 software integration 已通过：Core **PRE-INTEGRATION PASS**（P1 reentrant notification blocker CLOSED）、Integration Gate 1 **PRE-SHUTDOWN PASS**、Integration Gate 2 **PRE-ELECTRON PASS**（P1 pending Connect resurrection blocker CLOSED）。No-COM Electron GUI Gate 1 **PASS**；该结果不代表真实硬件验收。
- APP 回归 **197/197 PASS**，typecheck/build/diff-check PASS。用户确认 GUI 正常、无白屏、未自动动作并手动关闭；Electron Main/Renderer、开发 watcher 已退出，5173 端口已释放，无退出递归。
- 当前 Main 使用唯一 CharacterActionCoordinator；Look 与显式 Demo 共享 ownership。ACK 只表示 accepted；动作只有在匹配 `motion_result` terminal 后结算。只有 `outcome === 'completed' && positionValid === true` 才进入位置依赖下一步。Stop ACK 不结算原 motion。500 ms reaction hold、5000/1000 ms shutdown 预算均为 provisional。
- Protocol V0.1/V0.2 均 FROZEN，Firmware feedback-verified closed-loop V1 未因本轮改变。硬件待办包括 APP + ESP32 Character Action E2E、真实运动 Stop/Cancel、运动期间窗口关闭、断线/异常行为、correction/reverify 分支；hardware wrap NOT VERIFIED。软件 shutdown 不构成物理停止证明。
- 下一主线为 **APP × ESP32 Character Action E2E Gate**。本轮没有把无设备 GUI 结果标成真实硬件 PASS。
- 本文件后续按日期记录的决定/验收边界保留历史内容；其中当时的 HEAD、阶段状态和未实现描述只适用于所标注的历史阶段，不覆盖本节。

## ORCH INTEGRATION GATE 2：GRACEFUL SHUTDOWN（2026-10-08，最终软件 checkpoint）

- Gate 2 的 production shutdown、pending Connect epoch 修复及 narrow re-audit 均通过，结论 **ORCH_INTEGRATION_2_PRE_ELECTRON_PASS**。核心行为通过 APP tests；无 COM Electron GUI Gate 1 通过用户观察和退出检查。未在本轮连接硬件或运行真实动作。
- window close、before-quit、主动 Disconnect 共用清理机制。清理开始前同步冻结动作和旧 Connect；必要 Stop 最多发送一次，Stop ACK 与原 motion terminal 分离。Stop/terminal 与 disconnect 预算分别为 provisional 5000 ms/1000 ms，fallback 只报告 physical stop unconfirmed，不伪造 terminal、position validity 或物理停止。
- APP 全套 197/197 tests、typecheck、build、diff-check PASS。No-COM GUI 用户确认界面正常且无自动角色动作；关闭后 Electron Main/Renderer 与 watcher 退出，5173 端口释放。此检查不覆盖活动硬件运动中的关闭、串口或电机行为。
## 历史阶段：INTEGRATION GATE 1（2026-10-08，当前进度以上节为准）

- Core narrow re-audit 为 **ORCH_CORE_PRE_INTEGRATION_PASS**，P1 reentrant notification blocker closed；本轮 Gate 1 为 **ORCH_INTEGRATION_1_READY_FOR_REVIEW**，仅软件集成，等待总工程审核。稳定基线 `105ed77` 不变。
- Main 单一 Coordinator 复用既有 ActionEngine/SerialConsole，人工 Look 与显式 Look Demo 共享 ownership；preload 仅新增 demo/snapshot/subscribe typed API。不自动启动 demo 或 target=0，不修改协议、NDJSON/ACK/terminal 匹配及 ActionEngine 映射，不增加 AS5600/correction 字段。
- active Stop 使用薄 IPC adapter 调用 cancel，并在独立 StopResult 可用时返回，保持 Stop ACK=accepted。原 motion 仍由 Core 等 terminal；不因 Stop ACK 解锁新 Look。hold/pre-motion 取消没有硬件 Stop 请求，本地返回 `rejected/no_stop_required` 并显示无需 Stop；该结果不是 wire code，也不伪造 accepted。
- Renderer 先 subscribe 再查询 snapshot，以 runId+revision 去重/排序，cleanup 忽略迟到响应；简单 visual 状态由 Main snapshot 驱动，CSS transition 不完成 character action，不承诺物理同步。positionUncertain 仍唯一来自 SerialConsole；重连/Ping 不清除 UNKNOWN，APP 重启也不等于重新建立固件 reference。
- Gate 1 验证为 Integration29/Core58/APP144 tests PASS、typecheck/build/diff-check PASS；真实 Electron、完整 React DOM/屏幕自动化与硬件未执行。窗口退出、before-quit、disconnect cleanup 保持原样；graceful shutdown/bounded fallback 留给 **Gate 2**，软件 PASS 不批准真实 COM/24V，不能声称 Orchestration V1 整体完成。

## 历史阶段：CORE SOFTWARE GATE（2026-10-08，当前进度以上节为准）

- 核心实现基于 `105ed77`，新增 main coordinator、共享状态类型与 host tests；ActionEngine 映射、SerialConsole 协议事务、真实 IPC/Renderer/退出路径均不变。通知再入 P1 修复后结论 **ORCH_CORE_P1_FIX_READY_FOR_REAUDIT**，待总工程再审；不代表整体集成或真机完成。
- `startDemo()` 与未来人工 `startLook()` 共用单 run ownership，拒绝第二 start、不排队、不替换。每步 visual start cue 先发布，再在同一同步调用流程中执行现有 `ActionEngine.perform()`；发布后再次检查取消/ownership，visual cue 不代表物理运动已开始。
- 正常后继绝对 yaw 要求 `completed && positionValid === true`、同一有效 run/step 且未取消；500 ms reaction hold 为 provisional 视觉节奏，不能判定 motion 完成。原 motion 与 Stop 请求结果分开保存；取消后两者均结算才释放 run，Stop ACK 不确认原 motion 已停止，也不复制或更新串口位置 truth。
- runId、step identity 与 cancel flag 在异步恢复时再次验证；run 内 revision 递增，snapshot 为隔离副本，订阅通知按顺序交付并隔离 subscriber 异常。取消标记在 timer clear 前提交，清除 timer 后已排队回调仍无法推进旧 run。
- P1 冻结规则：notification dispatch 期间 `startLook/startDemo` 一律在 run 创建前返回已有结构化 `rejected/coordinator_busy`，不消耗 runId/revision、不排队/replace/隐式重试；分发结束后外部正常 start 允许。当前 run 的同步 cancel 仍可提交意图并排入 canceling/terminal 通知；保留现有队列、try/finally 与异常隔离，无 microtask 延迟 workaround，不新增 wire error code。
- host 软件验证当前58/58、APP 全套115/115、typecheck/build/diff-check PASS（初始51/108项）。新增7项并调整3项原测试，覆盖 P1 A～E、stopped terminal 先到/Stop ACK 后到及旧 ACK 不污染下一 run；所有断言通过 production 入口和 fake transport。Coordinator 尚未由应用实例化；Integration Gate 必须统一人工入口，并实现 graceful shutdown/fallback 后才可声称整体集成完成。

## Yaw Closed-loop V1：当前软件实现决定（2026-10-08）

- 以稳定 `eff8c38` 为开发基线的 Yaw Closed-loop V1 已在 `7ddc61e` checkpoint。实现有限端点反馈，不使用连续 PID、YC2 global scale correction 或自动重新归零。状态 **SOFTWARE PASS / PRE_HARDWARE PASS / FEEDBACK-GATED COMPLETION HW PASS / BOUNDED CORRECTION HW PENDING**。CL1_HW2_NEEDS_REVIEW表示本次未触发correction，不是硬件失败。
- motion_controller 是唯一决策者；小型 `yaw_feedback` 仅处理 cached snapshot 的健康、窗口、中位数、坐标和纠偏决定。observer 保持 READ-ONLY boot diagnostic reference，方向/unwrap/采样不变；新增 readonly integer unwrapped yaw count，复用现有 sample_counter。
- controller energized reference commit 后捕获事件序号 S，忽略 ≤S+1 的样本；至少3个不同完整有效样本（S+2起）建立稳定 reference。controller feedback reference 独立于 observer reference，建立后 session 内不重建。
- prototype provisional 值集中于 yaw_feedback header：最大 age150 ms、稳定跨度至少100 ms、3样本 P-P≤2 counts、每阶段500 ms；成功≤0.5°、触发>0.6°、中间带一次额外稳定窗口；单次18/总44 pulses、最多3次、最少2、改善至少2 counts、最多一次反向。纠偏速度=min(request,9 dps)，不可表示时拒绝，不提速；这些不是产品最终值。
- current_steps 是最后 verified completed nominal target；实际 signed pulse ledger 只累计完整完成并reap的 burst，不能视为编码器角度真值或 wire state。primary 仍按理论 round(target×3200/360)-current_steps；纠偏也只用理论换算。
- 首次target=0保持0 STEP；它仍需建立feedback reference并验证，不允许因漂移变为首次纠偏。REFERENCED zero-delta不再无条件fast-complete，可有限纠偏。
- 任意STEP授权是事务sticky事实，直到terminal：Stop在reference未完整时或曾授权STEP时产生stopped/false、UNKNOWN_LOCKED；完整reference、未STEP且最近verified位置仍健康可stopped/true。成功Stop保持EN，不自动home或release。timeout与其它terminal遵循同一generation/ownership。
- 普通反馈失效/不收敛wire暂映射现有failed/device_fault/false，内部保留reference_failed/unavailable/discontinuity/stale/window_timeout/not_converged原因，UNKNOWN_LOCKED但不锁存hard executor fault。硬件或安全cleanup失败仍走FAULT/EN HIGH隔离；total deadline从ACK成功开始不续期。
- total deadline的比较和推进是同一`s_lock`内的原子裁决，不得沿用锁外旧时间：集中入口`yaw_advance_locked`在reference、burst、phase、verify/completion等推进点读取fresh monotonic now；`now>=deadline`视为timeout并当场commit CLEANUP ownership。completion claim与nominal target提交同锁；后续late worker不得commit/reference/start/completed。Stop先绑定仍按旧ownership获胜，timeout先claim后不被late Stop改写；cleanup/TX/log/等待均在锁外。不以margin或延长deadline规避竞争。
- burst序号与事务generation分别校验；每次必须完整reap后才复用波形buffer和启动下一次。executor保持同核单owner、queue depth=1，使用官方ISR完成回调与local ticket；旧ticket的软件注入测试不替代真实ISR时序验证，未来改owner/core/queue必须重新审计。
- completed/position_valid=true在本实现中要求finite pulses完成及fresh/stable端点进入候选成功带；wire字段不变、ACK仍只是accepted。这不是机械绝对精度、校准或产品合格证明。
- APP、Protocol V0.1/V0.2文件及wire contract不变；未新增第三方依赖。194/194 host tests、ESP-IDF build及diff-check通过；P1 atomic deadline blocker CLOSED。CL1_HW1：首次0反馈reference count=25、verify误差0；+15 primary 133 pulses、measured14.766°、error+0.234°、correction=0、completed/true、current_steps=133。CL1_HW2：首次0 feedback_zero_count=3；+45 primary 400 pulses、measured45.176°、error−0.176°、correction=0、completed/true、current_steps=400。两次均自然进入±0.5° prototype success band，验证feedback参与completed判定且系统没有执行不必要的correction。Correction与reverify已有host coverage，真机pending；不降低阈值、不加scale/offset、不随机重复运动。该pending须在Pre-PCB Freeze前关闭。prototype参数不是产品最终值；不承诺产品精度。无VM sense、hardware wrap NOT VERIFIED；磁铁/AS5600几何精修推迟至PCB+3D阶段。
- 当时下一主线为 Desktop / Action Engine integration with feedback-gated yaw motion；该工作现已完成。当前下一主线为 Character Action Orchestration V1；correction硬件pending继续跟踪但不阻塞APP/Action集成。

## Yaw Characterization V2：Energized Reference（历史 checkpoint，2026-10-07）

- 状态：**YC2_DATA_PASS**。数据采集基于 committed HEAD `f85e8ec`、Startup Reference Semantics V1 的 SR1_PASS；同一 boot/session、VM-GND 实测 24V、18 dps。AS5600 observer 全程 READ-ONLY，continuity=1、MD=1/ML=0/MH=0；无 I2C error、fault、reset、panic、assert 或 WDT。用户确认全程未触碰机构。hardware wrap 仍 **NOT VERIFIED**。
- boot observer RAW=3410、diagnostic yaw=0°。首次 target=0 建立 energized controller reference：R=RAW 3439、diagnostic yaw=-2.55°；boot→R 约29 RAW counts，是本次励磁相关位移。它再次说明 startup alignment shift 不是固定 offset，不把该差值用于校准。
- 按 A、B 两轮各自执行 15→30→45→30→15→0，12 个目标 endpoint（RAW 与 measured yaw 相对 R）依次为：A1 3276/14.326172°，A2 3105/29.355469°，A3 2936/44.208984°，A4 3103/29.531250°，A5 3273/14.589844°，A6 3440/-0.087891°；B1 3276/14.326172°，B2 3106/29.267578°，B3 2936/44.208984°，B4 3103/29.531250°，B5 3273/14.589844°，B6 3441/-0.175781°。原始三样本及逐笔 ACK/result 记录在 `PROJECT_STATUS.md`。
- A/B 同方向重复差为 0–1 RAW count。回零 A6 为 +1 count/-0.087891°，B6 为 +2 counts/-0.175781°。方向进入差异（inward−outward）：15°为 +0.263672°；30°为 +0.175781°至+0.263672°。相邻段 RAW counts：A outward -163/-171/-169，B outward -164/-170/-170；inward +167/+170/+167或+168。
- 自由截距拟合 `measured=b+k×commanded`：full-path outward b=-0.210938、k=0.984961、scale error=-1.503906%、最大残差0.237305°；full-path inward b=-0.145020、k=0.986426、scale error=-1.357422%、最大残差0.083496°。endpoint-only outward b=-0.600586、k=0.996094、最大残差0.073242°；endpoint-only inward b=-0.168457、k=0.988770、最大残差0.080566°。不同拟合点口径会改变参数，结果只用于描述样机当前响应。
- 冻结解释：可重复误差不呈明显随机噪声，且存在位置/方向相关结构；不把原因归给 AS5600、磁铁、TMC、backlash 或单一比例误差。禁止加入全局 ×1.01、×1.02 等 scale correction，不在本阶段追求 0.1°级优化。
- 当时（YC2 checkpoint）平台被冻结为功能开发样机，下一阶段计划是 Yaw Closed-loop Architecture V1；该固件阶段现已完成并 checkpoint 于 `7ddc61e`。磁铁/AS5600 几何精修仍推迟至 PCB 与 3D 产品结构阶段；不代表产品级精度承诺。
- YC2 决定本身不改变 Protocol V0.1/V0.2、observer READ-ONLY 语义或 Startup Reference V1。YC2 当时没有实现闭环；后续 Closed-loop V1 已在 `7ddc61e` 完成 checkpoint。硬件 wrap 与产品校准仍未完成。

## 历史决定：Yaw Startup Reference Semantics V1（prototype 冻结，2026-10-07；后由 Closed-loop V1 扩展）

- 按用户冻结决定采用 C' lazy-arm，不在 boot 自动励磁：EN HIGH / STEP LOW，reference UNREFERENCED。`current_steps=0` 不再把 boot 自由位置声明为可用 logical zero。
- 首次 accepted motion 包括 target=0：完整 ACK transport acceptance 后，worker 授权 enable，EN LOW → 可取消 settle → reference commit。`YAW_ENABLE_SETTLE_MS=100` 为 prototype validation value; not product-calibrated/final。等待在锁外进行，每 tick 观察 Stop/deadline。
- reference 独立于 transaction phase/busy，以 UNREFERENCED、REFERENCED、UNKNOWN_LOCKED、FAULT 表达；FAULT 与已有 device fault latch 一致。reference commit 与 STEP-start authorization 分别在同一 `s_lock` / generation 机制下裁决。持锁期间不执行 GPIO/RMT、TX、日志或等待。
- commit 在外部供电前提成立时，将励磁 settle 后的位置定义为本 session 的 open-loop zero（`current_steps=0`）。首次 +45°在其后执行 400 pulses；首次 0°不调用 executor start、不提交 RMT、不发 STEP。已 REFERENCED 的 zero-delta 不重复 arm/settle。
- Stop 在 commit 前获胜：no commit、no STEP，原 motion stopped / position_valid=false，UNKNOWN_LOCKED；commit 后、STEP 授权前：no STEP，stopped / true，reference 保留；授权后：沿用 stopped / false、UNKNOWN_LOCKED。正常 Stop 保持 EN，不新增自动 release。UNKNOWN 状态拒绝 target=0 和其它 absolute motion，不允许借零目标自动恢复，只有新 boot/session 初始化重置。
- ACK/唯一 motion_result/timeout ownership 及 failure code 不变；首次事务 watchdog 在既有 waveform + 50% + 1 s 上增加 100 ms settle allowance。enable 失败或 timeout 沿用 EN HIGH fault isolation、position invalid 和 FAULT。
- 在该 Startup Reference checkpoint 中，observer 仍 READ-ONLY、controller commit 不 re-anchor observer；当时 observer failure 尚不参与 motion/position_valid 裁决。随后 Closed-loop V1 已改变此关系：observer 仍只采样，但 controller 消费其 snapshot 做 endpoint verify。
- 当时无 VM sense，EN LOW 和定时 settle 不确认 VM 或真实机械稳定；运行中掉电/恢复仍未解决。controller logical reference 不是物理零点。该 checkpoint 的 open-loop position_valid 描述已由后续 feedback-gated motion semantics 扩展，仍不构成机械绝对精度保证。
- 软件验证：119/119 host tests、ESP-IDF v5.5.5 build PASS。Startup Reference Hardware Gate SR-1 亦 PASS，限定于首次0°后同 session +45°的硬件路径；这不是所有 Stop 边界的硬件验收。
- SR-1 新 boot：UNREFERENCED / EN HIGH / STEP LOW；observer ready，RAW=3913、yaw=0.00°、continuity=1、MD=1/ML=0/MH=0。首次0°（seq=3001）ACK→唯一 completed/valid，约110 ms；生产路径 reference commit 后不调用 STEP executor start。没有示波器，因此 STEP=0 仅由软件执行路径确认。
- 首次励磁后稳定端点 A：RAW=3908、observer yaw=+0.44°、AGC=65、MAG≈2087–2088；boot→A 的 RAW modular delta=−5 counts，canonical shift=+0.439453°。记录为 observer 观察到的励磁相关位移；用户未目视确认微小跳动，现场听到轻微励磁声音。
- 同 session +45°（seq=3002）没有再次 commit reference；delta=400 steps、160 pps，唯一 completed/valid、current_steps=400，ACK→terminal约2.500 s。稳定端点 B：RAW=3403、observer yaw=+44.82°、AGC=65、MAG=2133。B−A=−505 RAW counts、+44.384766° canonical。仅为本次观测差值，不是产品精度或校准结果。
- VM-GND 实测约24V；用户确认 +45°平顺、无异响、全程未触碰机构。无 I2C/continuity/fault/terminal/JSON/panic/reset/assert/WDT 异常；完成后先关24V再关串口。未执行 Stop、回零或其他动作。hardware wrap 仍 NOT VERIFIED。
- 100 ms 仍为 prototype provisional 值，未产品标定。没有 VM sense；firmware 无法可靠获知24V是否存在或运行中是否掉电/恢复。Startup Reference V1 的 SR-1 已通过，但没有因此完成闭环、校准或 Stop 边界真机验证。

## AS5600 yaw standalone 验证 checkpoint（2026-10-07）

- standalone 接线记录：AS5600 VCC=3.3V、GND=ESP32 GND、SDA=GPIO8、SCL=GPIO9、DIR=GND、OUT/GPO=NC；GPIO8/9 已审计，与正式固件当前用途不冲突。yaw TMC 接口仍为 STEP=GPIO4、DIR=GPIO5、EN=GPIO6；UART0=GPIO43/44。
- ESP-IDF v5.5.5 新 I2C master API，100 kHz，7-bit 地址 0x36 探测通过。静止 STATUS=0x67，MD=1/ML=0/MH=0；典型 RAW=3884–3885、AGC=68、MAGNITUDE=2139–2141，静止 RAW 峰峰波动约 1 count。手转读数连续随方向变化，无随机大跳或 I2C error。
- 手动操作未能可靠完成 4095→0 边界捕获：**hardware wrap-around NOT VERIFIED**，不记为失败。
- encoder/motor correspondence 在临时诊断固件与现有安装条件下通过：positive yaw=DIR LOW，400 microstep pulses、160 pps；BEFORE RAW=3597（316.14°）、STATUS=0x67、AGC=64、MAGNITUDE=2108；AFTER RAW=3099（272.37°）、STATUS=0x67、AGC=64、MAGNITUDE=2122；signed delta=-498 counts（-43.77°）。用户实测 VM-GND≈24V，并确认电机自行逆时针约45°、全程未触碰。方向映射为 DIR LOW / positive yaw 时 RAW 减小；符号不构成修改 motor DIR 或 AS5600 DIR 的理由。
- 实测角差与理论 45°相差约 1.23°。目前磁铁约 4 mm，以临时手工方式热熔胶固定；同轴度、倾斜、气隙均可能影响读数。没有精确校准、重复性统计、全圈线性、误差建模或软件校准证据，不将差值归因于传感器精度或某一个误差源。正式结构应以刚性磁铁座与 PCB/机构定位轴心、磁铁中心、AS5600 芯片中心。
- 正式固件 AS5600 yaw observer V1 已实现并通过 Hardware Observer Gate A/B/C/D。observer 保持 **READ-ONLY**：首个有效 sample 建立 observer-only session reference；positive yaw 对应 RAW decrease、canonical yaw increase。采样中断后在恢复的有效样本 re-anchor，置 `continuity_valid=false`，不推断中断期间的运动。
- Observer 不改变 motion_controller、motion target、STEP/DIR、Stop、Protocol V0.2 或 `position_valid`；observer failure 不影响上述路径，AS5600 存在不表示 Stop 后位置已知。当前没有 encoder closed-loop、homing、pitch/roll encoder、角度校准或精度承诺。
- Gate D 首轮因 VM-GND 电解电容机械损坏及测试中的异常放电，供电状态不可信，标记 **INVALIDATED / NEEDS_RETEST**，旧数据不得与复测混算。更换同规格电容并确认硬件状态后，新 boot/session 的四段往返 Gate D PASS：起始 (3923, 0.00°)，A45 (3423, +43.95°)，A0 (3925, −0.18°)，B45 (3423, +43.95°)，B0 (3925, −0.18°)；45°重复差 0.00°，0°重复差 0.00°，回零各约 0.18°（2 counts）。全程无人触碰，四段运动平滑、声音正常、无异常嗡鸣或明显振动。
- Gate A/B/C/D 最终均 PASS（仅首轮 Gate D 作废，修复后复测 PASS）。Gate A 验证正式 observer 静态读取及 Ping 共存；Gate B 验证方向/连续性；Gate C 验证 +45°正式 motion 与只读 observer 共存；Gate D 验证同 session 两次 0°↔+45°端点重复性。Hardware 4095→0 wrap-around 仍 **NOT VERIFIED**。
- standalone 诊断后，正式 Character Dock firmware 已在 24V OFF 下重新 build/flash；COM7 启动识别 16MB Flash，`ping seq=1` 返回 `protocol_version:"0.2"`。板上恢复正式 firmware，未执行 motion/Stop。

## 历史 checkpoint：Desktop V0.2 与当时验收边界（2026-10-06）

- Desktop Protocol V0.2 software implementation PASS：57/57 tests、typecheck/build/diff-check PASS，最终限定 review NO BLOCKER。main 独占串口；preload 保持最小 typed API，renderer 不访问 Node/serial 或任意 IPC channel。
- 明确 Pong protocol_version="0.2" 才启用 look；原 motion 的 seq + motion_id 匹配 ACK 和唯一 motion_result。ACK 仅 accepted，look Promise 等真实 terminal 才返回；设备日志和固定 timer 不作为 completion。只保留 3 秒接受响应 timeout；ACK 后无 Desktop terminal timeout（无 30 秒 timeout），执行 watchdog 归固件。
- 一个 motion lifecycle 与一个即时 Ping/Stop 请求槽分开，Stop 不被 look pending 卡住。Stop ACK 只返回 accepted，不结束原 look、不直接设置 position UNKNOWN；原 terminal 的 position_valid 决定唯一 SerialConsole.positionUncertain。断线后未知，reconnect/Ping 不自动恢复位置可信度。
- 用户现场确认及真实日志证明核心 yaw E2E PASS：COM7 / protocol_version=0.2；18 deg/s 的约 0° → +45° → session 0°；ACK 后 UI accepted/executing，真实 motion_result 后才 completed。用户在 completed 后立即点击下一动作，无 busy、实体正常；terminal 是下一动作 barrier，不等 sleep 或 ESP transaction-complete 日志。Agent 较早的工具间隔尝试不作为该边界证据。
- active Stop 真机证据：motion seq=12 / desktop_yaw_45，Stop seq=13 独立 ACK；原 motion_result 使用 seq=12 + desktop_yaw_45、outcome=stopped、position_valid=false。用户确认实体运动中提前停止且无异常；Desktop 显示 UNKNOWN，UI 阻止继续绝对 Look。
- 验收仅限当前 yaw lifecycle；仍是 open-loop session estimate，无 encoder/homing。reconnect/Ping 保留 uncertainty 仅有本轮软件证据，未额外单独硬件复验；没有真实 execution_timeout 或 device_fault / RMT / GPIO / EN / TMC 故障注入，未验证 pitch/roll、未实现 Action Engine Phase 2。
- Protocol V0.1/V0.2 保持 FROZEN；下一阶段仅为 AS5600 到货后的 yaw encoder standalone bring-up，未到货停在 checkpoint，不提前写 driver。下方旧阶段状态为历史记录。

## 历史 checkpoint：Firmware V0.2 与当时验收边界（2026-10-05）

- Protocol V0.1/V0.2 均 FROZEN，该 Firmware checkpoint 未修改 wire contract；Firmware V0.2 已实现。当时 Desktop V0.2 尚未实现，当前状态见上节。后文旧阶段状态属于历史记录，当前 wire 约束以冻结协议为准。
- 已实现工程决定：Stop bind 与 timeout CLEANUP/cause commit 在同一 controller s_lock 内原子裁决；generation 不复用；ACK 只表示 accepted，executor 在完整 ACK transport acceptance 后运行；终态在必要 cleanup、位置提交和 active release 后由局部快照发送，TX 失败不重放。
- runtime log/protocol 共用 transport mutex 与 UART driver TX；整数 STEP profile 使用单一事实源，HIGH 保持 10 us。正常成功 Stop 保持 EN；fault cleanup 优先 EN HIGH isolation 并锁存 fault。这些是当前执行策略，不表示 EN 产品级 hold/release 策略已最终冻结。
- 软件证据：85/85 host tests、ESP-IDF v5.5.5 build/size、diff-check PASS；image 252,625 bytes、app partition 约 76% free；最终 code review NO BLOCKER。
- 用户报告的真机证据限定为 ESP32-S3 + TMC2209 + yaw motor 的 planned normal/lifecycle scope：安全启动、0.2 pong、正常约 +45°及回 session zero、Stop ACK/唯一 stopped、UNKNOWN 拒绝、busy 拒绝且不影响原动作、completed 后零延时下一 motion、不可表示低速拒绝、idle Stop no-op 与后续正常 motion。
- 未进行真实 watchdog 卡死、RMT/GPIO/电气、EN 断线/短路或 TMC2209 本体故障注入，也没有 fault isolation 物理反馈确认；不能将 host fault injection 等同于 all fault paths hardware validated。
- 在该 2026-10-05 checkpoint 中，yaw 是无 encoder/homing 的 open-loop session estimate；后续状态见本文当前基线。COM7 打开可能触发 reset；startup log sink 切换附近偶见乱码/拼接，作为当时的非 blocker observation 保留。
- 该 checkpoint 的下一主任务为 Desktop Protocol V0.2 implementation，现已完成；当前下一主任务见上节。

## 开发环境

- ESP-IDF 固定使用：v5.5.5
- 固件 target 固定使用：esp32s3
- 当前固件工程路径：`D:\Des_Pet\firmware\character-dock-firmware`
- 不重新安装环境，不擅自更换 ESP-IDF 版本。

## 桌面客户端（基础架构决定；动作能力以顶部当前基线为准）

- 桌面端自行开发，不基于现有桌宠项目 fork。
- 技术栈采用 Electron、React、TypeScript；React 仅运行在 renderer。
- 使用 electron-vite 管理 main、preload、renderer 的本地开发构建，避免额外并行启动器依赖。
- Electron main 负责串口和系统能力；preload 仅暴露最小安全 IPC；renderer 不直接访问串口或 Node API。
- BrowserWindow 使用 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；IPC 校验来源窗口及主 frame，并禁止页面导航/新窗口。
- Desktop Device Console V0.1 使用 `serialport` 13.0.0，串口仅由 main 内的 `SerialConsole` 管理，固定 115200 / 8N1 / 无流控。端口枚举后人工选择，不按 USB 信息认定设备身份。
- preload 仅暴露端口枚举、状态快照、连接、断开、Ping、受限 typed `performAction()` 和状态/日志订阅；订阅返回取消函数，不暴露 channel、ipcRenderer、原始 motion 目标或任意发送能力。
- 2026-10-03 桌面端 yaw motion/stop 已由用户报告通过真实端到端验证：COM7 Ping/Pong 后，seq=2 `desktop_yaw_45`（45°，18 deg/s）及 seq=3 `desktop_yaw_zero`（0°，18 deg/s）均收到对应 motion ack，实体电机约 +45°后反向回到人工参考零位附近；独立干净重启后运动中 Stop 使实体电机提前停止并收到 stop ack，客户端显示 position UNKNOWN 提示，之后未继续测试 absolute motion。该结果是 open-loop session position，不是精确绝对角度闭环。
- 历史 V0.1 客户端仅允许手动 Look Left/Look Center（分别映射 yaw +45°/0°，固定 18 deg/s），motion_id 为 desktop_yaw_45/desktop_yaw_zero。Ping/motion/stop 共用从 1 递增的 seq（不超过 2147483647）及单个待响应槽；motion ack 匹配 seq/type/request_type/motion_id，stop ack 匹配 seq/type/request_type。ack 只表示接受，设备日志（包括 transaction complete）不作为完成事件；V0.1 没有 completion event。3 秒超时保留连接；Stop 后位置不可确认提示跨 Ping/重连保留，客户端不能确认 session zero。不自动发送、不排队、不自动重连。当前 V0.2 生命周期见上节。
- 接收采用 UTF-8 StringDecoder + NDJSON buffer，普通非 JSON 行作为设备日志；接收行超过 16 KiB 丢弃到下一换行，协议 pong 仍遵守 512-byte JSON 正文限制。renderer 显示最近 300 条日志。

## 历史决定：Action Engine Phase 1（2026-10-03）

- 产品语义层位于桌面 app main；renderer 经 typed preload API 只提交 `look_left`、`look_center`、`stop`，IPC main 校验三种无附加字段的动作。Action Engine 调用现有 SerialConsole 请求 API，不直接控制串口或生成 Protocol JSON。
- `look_left` 固定映射 yaw target_deg=45、speed_dps=18；`look_center` 固定映射 target_deg=0、speed_dps=18；`stop` 复用既有 stop 路径。SerialConsole 继续负责受限 motion_id、seq、NDJSON、ACK 匹配与 timeout。
- Action Engine 从 SerialConsole 读取 `positionUncertain`，Stop 后拒绝继续发绝对 yaw，UI 同步禁用；不维护另一份位置状态。stop ACK 只表示接受，不代表已经停止；motion ACK 也不代表完成。设备日志不是 completion event。
- 当时保持单 pending request、无 queue、无自动动作。6 项 Node 内建测试及桌面端 typecheck/build 通过；该版本的 open-loop 描述已由后续 Closed-loop V1 超越。
- 用户报告 Action Engine Phase 1 针对性真机验收通过：COM7、`character_dock`、fw_version `0.1.0`。Look Left 下发 `desktop_yaw_45`、45°、18 deg/s，generation=9、delta=+400，实体电机约 +45°；Look Center 下发 `desktop_yaw_zero`、0°、18 deg/s，generation=10、delta=-400，返回本次人工 session zero。两次正常完成日志中的 open-loop steps 未被客户端当作 completion event。
- 真机 Stop/UNKNOWN guard：generation=11 的 Look Left 运动中点击 Stop，stop ACK 正常，实体电机提前停止；固件日志为 STEP LOW、EN unchanged、position UNKNOWN。UI 提示位置未知并禁用 Look Left / Look Center，Stop 后未再发送 absolute yaw。
- 以上仅验证当前单轴 yaw open-loop 路径和所列动作，不代表编码器闭环、精确绝对角度、三轴或所有 Action Engine 行为通过真机验证。

## 历史仓库 checkpoint 快照（截至 2026-10-03）

- 采用单仓库 monorepo。
- Git 根目录：`D:\Des_Pet`
- `app`、`firmware`、`docs`、`hardware` 都属于同一个 Character Dock 仓库。
- 远程仓库 `origin` 已绑定到 `https://github.com/DEER-HUA/character-dock.git`。
- 当时 `main` 跟踪 `origin/main`，HEAD 为 `f4c49ea`（yaw stop 与下一事务竞态修复）；Action Engine Phase 1 随后提交。当前稳定 HEAD 为 `7ddc61e`，见本文开头基线。
- 不使用 force push 或重写历史。
- ESP-IDF `sdkconfig` 保留版本管理，不加入忽略规则。

## 固件工程

- 固件工程名：`character_dock_firmware`
- 固件入口文件：`main/app_main.c`
- 当前固件版本：`0.1.0`

## 通信协议

- `docs/PROTOCOL_V0.2.md` 的 wire specification 状态为 **FROZEN**。V0.2 保留 V0.1 请求形状及 accepted-only ACK；用原 motion 的 `seq` + `motion_id` 关联专用 `motion_result`，保留 `position_valid`；新增 `busy`、`position_unknown`、`unrepresentable_motion`、`device_fault` 请求拒绝；V0.2 pong 增加 `protocol_version:"0.2"`，无需复杂协商；内部 generation 不上 wire。终态须晚于 executor 终止、位置提交、cleanup 及旧事务释放；持续可用的 transport/session 内每个 accepted motion 恰好一个终态，整体执行 watchdog 是实现要求。`failed` 必带 `failure_code`：`execution_timeout` 或 `device_fault`。**Firmware IMPLEMENTED + planned yaw lifecycle HW PASS；Desktop SOFTWARE PASS + core yaw hardware E2E PASS。**`docs/PROTOCOL_V0.1.md` 及其 wire semantics 仍保持冻结不变。

- 对外字段统一使用 `snake_case`。
- 保留字段：
  - `type`
  - `seq`
- 第一版 framing 使用 NDJSON / line-delimited JSON。
- 一条 JSON 消息占一行。
- 每条消息以 `\n` 结束。
- 不使用“延时多少毫秒就认为一帧结束”的方式。
- 当前已实现并真机验证 `ping -> pong`、单轴 yaw-only `motion -> ack` 与 `stop -> ack`；status/home 未接入。
- JSON 解析使用 ESP-IDF 自带 `json` 组件中的 cJSON。
- 不引入不必要的大型第三方 JSON 库。
- 单条 JSON 正文本身最大长度：512 UTF-8 bytes。
- 512 bytes 不包含结尾 `\n`，不包含 C 字符串结束符 `\0`。
- C 实现至少需要为 JSON 正文准备 513 bytes buffer。
- `seq` 必须是整数，范围固定为 0 到 2147483647。
- 协议错误不改变设备 `state`。
- `state: "error"` 只用于未来真实设备/控制器故障。
- 桌面端不得依赖 `error.message` 文本做逻辑判断，只能依赖 `error.code`。

## Motion Protocol V0.1

- Motion Protocol V0.1 已冻结，协议依据为 `docs/PROTOCOL_V0.1.md`。
- 协议文档已冻结；单轴 yaw-only controller 已实现并通过本阶段限定的真实硬件验证，不代表闭环定位或完整产品控制器已验证。
- `motion_id` 必填，长度为 1 到 32 ASCII bytes。
- `motion_id` 只允许 `A-Z`、`a-z`、`0-9`、`_`、`-`、`.`。
- `target_deg` 必填，单位为度，表示相对当前设备零点的绝对目标角度。
- `speed_dps` 必填，单位为度/秒，是运动速度依据。
- `duration_ms` 可选，单位为毫秒，只表示动作时间预算/期望时长。
- `duration_ms` 不覆盖 `speed_dps`，不反推速度，也不构成第二套运动控制规则。
- 未提供某个轴时，该轴状态保持不变。
- `ack` 只表示请求格式合法并已被控制器接受，不代表动作完成。
- `stop` 表示尽快停止当前动作并保持当前位置，不等于 `home`。
- `home` 表示请求设备执行回零流程并建立轴零点。
- V0.1 不包含 completed/event/queue 机制。
- `duration_too_short` 是预留错误码，V0.1 虚拟 controller 当前不产生该错误。

## 已约定 motion 字段

本轮没有修改协议字段、消息格式、范围或错误码。

后续 `motion` 相关协议字段已经约定如下，不要擅自改名或改变含义：

- `type`
- `seq`
- `motion_id`
- `axes`
- `target_deg`
- `speed_dps`
- `duration_ms`

## 硬件方向

- 硬件起步主选：步进电机 + 静音驱动。
- 已完成临时单电机 bring-up：ESP32-S3 STEP=GPIO4、DIR=GPIO5、EN=GPIO6；EN 低有效。
- 当前测试驱动为 TMC2209 standalone STEP/DIR，未使用 TMC UART；PDN 和 CLK 接 GND，VIO=3.3V，VM 约 24V，ESP32 与驱动器共地。
- 当前 1/16 测试将 MS1、MS2 均接 HIGH；启动安全等待阶段 GPIO6/TMC EN 实测约 3.28V。
- 42BYGH34-401A：1.8° full step、200 full steps/rev；VREF 实测 1.21V，VM/GND 附近有外部电解电容。
- 绕组必须以电阻实测识别，不以卖家或其他资料中的导线颜色相序为准。当前电机实测黑-红约 2.4Ω、绿-蓝约 2.4Ω，其余组合 OL；实际接线 M1A=黑、M1B=红、M2A=绿、M2B=蓝。
- 错误按黑/绿、红/蓝分相时出现明显振动；DIR 仍能从 0V 切换到 3.3V。修正为黑/红一相、绿/蓝一相后正反转正常，异常抖动和明显噪声消失。
- 1/8 与 1/16 A/B 测试保持近似相同机械角度和机械速度：1/8 为每方向 400 pulses、100/200/100、80 -> 250 -> 80 pps；1/16 为每方向 800 pulses、200/400/200、160 -> 500 -> 160 pps。
- 1/16 + 简单加减速在当前单电机测试中运动正常，启动、运行、减速/停止基本听不到声音，实测静音表现优于 1/8。该参数仅为“已真机验证候选基线”，不是最终产品参数或不可更改决定。
- 旧 1/16 阻塞式 bring-up、新 RMT 单轴正反转/加减速、UART/RMT 并发及 stop/restart 均已按用户报告通过真机验证。RMT 基线为 ESP-IDF 5.5.5、非 DMA、48 symbols、STEP HIGH 10 us；每方向 800 pulses、200/400/200、160 -> 500 -> 160 pps。此为当前单轴候选基线，不是最终产品参数。
- 协议 stop 与 disable driver 分开：成功 stop 只停止 STEP，运动时 EN 仍为 LOW 保持励磁；测试 cleanup 可 EN HIGH，底层故障保留断励磁的安全路径。没有编码器，不承诺实际位置反馈或失步检测。
- 当前 stop 测试中，电机任务在 RMT 中断分配的 CPU 核上独占 executor；protocol 经注册的接受回调通知该任务，ack 只表示已接受。用户报告的真机日志：10809 ms motion active，11099 ms stop received/accepted，11109 ms stopped（STEP LOW、driver enable unchanged）并 armed restart；16119 ms 开始新的同方向 80 pulses/160 pps，16639 ms 完成，17639 ms cleanup 后 driver disabled。实物观察为原 800-pulse 动作提前停止、静止约 5 秒、EN 保持励磁，之后只有新约 9°动作；没有旧 transaction 恢复或重放。该自动 restart 仅为本轮 harness 验收步骤，不是协议 stop 的自动恢复语义。
- RMT 运动期间 UART/Protocol 并发已真机通过：5 对正反动作期间发送 ping seq=1/2/3，均在相应 motion complete 前返回 pong；电机运行无明显噪声，未观察到卡顿或异常声音。
- 单轴 RMT executor、yaw-only motion/stop、已知 transaction ownership race 边界，以及 Action Engine Phase 1 的 Look Left/Look Center/Stop/UNKNOWN guard 均已按各自限定范围通过真机验证；yaw 位置仍为 open-loop session estimate。busy/position UNKNOWN/不可表示低速的拒绝策略仍待决定。AS5600/位置反馈不是前置条件。带负载、多轴、长期运行、RMT sync manager、DMA、pitch/roll、homing 与 TMC UART 仍未验证。桌宠与语音未实现。
- 正式 STEP 执行层先采用 ESP-IDF 5.5.5 的非 DMA RMT TX，每轴一个 channel、48 symbols；本轮只实例化 yaw。ESP32-S3 有 4 个 TX 候选通道，第四个暂预留；这不冻结另外两轴的 GPIO 或电机。

## yaw session-zero 接入决定（2026-10-02）

- 正常启动移除自动运动/restart harness，初始化后 EN HIGH、STEP idle LOW，等待串口命令；已验证 executor 原样复用，由一个固定到 RMT 初始化核的 worker 独占 init 后的调用。
- 3200 pulses/rev，整数绝对 target_steps 和 delta_steps；启动软件位置暂为 0，只有 executor 正常 wait 完成才提交目标。该位置是开环 session 估计，不是物理绝对位置或失步检测。
- 正 delta 用已验证 DIR LOW，负 delta 用 DIR HIGH；仅称 positive/negative yaw，不冻结产品 left/right。
- speed_dps 决定请求 pps；复用按 pulse index 线性加速和镜像减速，最多 200 pulses/ramp，短动作按 pulse count 缩短；<=160 pps 使用请求速率，不静默提速。duration_ms 仅校验和记录预算，不反推轨迹、不产生 reserved duration_too_short。
- 每次只有一笔已接受事务，无命令队列。UART/protocol 不等待运动完成；worker 以短 wait 检查 executor 完成及 stop 通知。
- 截断 stop 后软件位置失效，不估算剩余/已发 STEP，不把 target 当 current。成功 stop 保持 EN；正常完成也保持 enable holding；executor 故障尝试 stop 并禁用 driver。
- 未输出 STEP 的取消不必失效位置；stop 时若 executor 已明确正常完成，可提交已完成目标。其他部分运动均保守标记 unknown。
- busy/位置未知/故障/现有 RMT 周期无法表示的有效速度等拒绝只记录内部日志，不启动、不 ack、不冒用 frozen error code。V0.1 如何表达这些拒绝尚待决定；此为安全暂停行为，客户端可能超时，不是新增协议语义。
- 现有 executor 的最大 period 为 32777 us；极低 speed_dps 虽通过协议范围校验，实际周期可能不可表示（约 <3.43 deg/s）。不修改协议范围或重构 executor；完整低速支持及拒绝响应留待后续决策。
- 真实硬件验收（用户 2026-10-02 报告）：当前未提交固件成功 flash 到 ESP32-S3；USB-only 启动无 panic/watchdog、无自动旧 harness，temporary zero=0、EN HIGH、等待协议命令。Windows 客户端经 COM7 对这份固件真实 Ping/Pong 成功。
- 正式 yaw motion 真机结果：18 deg/s 时从人工 session 0°请求 +45°，target_steps=400、delta=+400，电机平稳转动约 45°；不重启请求 0°，delta=-400，平稳回到人工参考线附近。这是 open-loop session estimate + 人工参考线观察，不是编码器反馈或精确绝对角测量。
- 正式 stop 真机结果：重启并重新建立 session zero，请求 +90° @ 18 deg/s，约 1.5 秒后 stop；收到 stop ack，电机明显提前停止，日志为 STEP LOW、EN unchanged、position UNKNOWN，随后未再发送 motion。
- 上述仅验证 18 deg/s 测试点。pitch/roll、三轴同步、所有 speed_dps 范围、带负载及长期运行均未验证；AS5600/homing 未实现。
- 仓库外一次性诊断固件验证 VIO=3.3V、VM=24V、EN 与 DIR 电气链、GPIO4 至 TMC STEP 连通，以及普通 GPIO 直接输出 133 pulses 可驱动电机。仅记为硬件排查证据，不属于正式产品功能验收。

## 输入完整性修复（2026-10-02）

- LF 仍是唯一帧结束标记；只移除 LF 前一个结尾 CR，正文 CR 不删除。冻结协议文件没有“正文任意 CR 都忽略”的规定，本次不修改协议文档定义。
- 原始 NUL 使当前整帧无效，直到 LF 都不解析任何前缀；上层用已有 `invalid_json`、`seq:null` 响应。超过 512-byte 正文仍使用 `message_too_large`；512-byte 正文加 CRLF 不误报超长。
- 保留现有 cJSON 作为结构解析/DOM，在其前增加独立严格 JSON token 词法校验，不修改 ESP-IDF 自带 cJSON、不增加 JSON 库或协议错误码。
- 主机软件测试使用真实 transport/protocol/validator、安装中的 cJSON、内存 UART shim 和接受回调计数；临时 TinyCC 仅为测试工具，不是固件依赖。15 项测试及 build/size 通过；物理串口下的 raw NUL/CR/长度边界仍需独立复验。

## Transaction generation race 修复与真机边界验证（2026-10-03）

- 已知 race 根因是 STOP notification 不带 transaction identity、旧 completion/cancel 曾无条件清 active，以及 executor cleanup 与 active 状态释放次序可能交错。修复使用单调递增且不复用的内部 generation、`PENDING → RUNNING → CLEANUP → IDLE` 生命周期和短临界区；worker 独占 executor，notification 只作唤醒，stop 绑定接收时的 generation，cleanup 需匹配身份且完成前保持 busy。
- 该修复通过 29 项 host tests（包含 transaction state 和实际 yaw worker 的确定性交错测试）、ESP-IDF v5.5.5 `idf.py build`、`idf.py size` 和 `git diff --check`。image 249,813 bytes，app partition 约 76% 空闲，DIRAM 92,323 bytes（27.01%）。软件验证不替代真机测试。
- 用户报告的真机固件标识为 `7d653ec-dirty`，硬件为 ESP32-S3 + TMC2209 + yaw 实体步进电机，串口 COM7。USB-only 安全启动、16MB Flash 识别、EN HIGH、等待命令、无自动运动或启动异常，以及 Desktop Client Ping/Pong 均通过。
- 真机正向和回零复验：generation=1，+45° @ 18 deg/s，target/delta=400/+400，正常完成后 session position=400；generation=2，0°，delta=-400，正常返回人工 session zero，完成后 position=0。此位置仍是 open-loop session estimate，非编码器或精确绝对角度测量。
- 真机 stop：generation=3 的 +45°运动约 1 秒后接收 Stop，stop ack 正常，实体电机在到达目标前提前停止；日志确认 STEP LOW、EN unchanged、position UNKNOWN，无后续异常运动。
- 真机 busy 边界：generation=3 活动时请求 0°未覆盖或破坏当前 transaction；由于 V0.1 没有 busy 错误响应，客户端 3 秒后 timeout；旧 generation=3 随后仍正常完成并提交 400 steps。此 timeout 是协议限制，不表示 race 修复失败。
- 真机恢复及完成边界：generation=3 完成后 generation=4 正常反向回零；已在零位再次请求时无 STEP 输出并正常 ack。另一次 generation=5 正常完成后立即请求反向 motion，generation=6 建立并正常回零；未观察到旧 completion/cleanup 停止、清除、覆盖或误伤 generation=6。
- 结论限于已知 stop/next-motion transaction ownership race，已通过 host regression tests 与针对性 yaw 边界真机验证；不声称对所有可能并发时序作形式化证明，也不外推到未来多轴、编码器或 Action Engine 场景。

## 历史遗留控制边界快照（2026-10-03；已完成项由后续 checkpoint 覆盖）

- 已知 stop/next-motion transaction ownership race 已修复，并经上述软件测试与针对性真机边界验证；其他未覆盖的并发时序不视为形式化证明。
- busy、position UNKNOWN、低速不可表示等拒绝语义由后续 Protocol V0.2 冻结与实现覆盖。
- `wait` 总动作 timeout 与 transaction ownership 由后续固件 checkpoint 覆盖。EN 产品级 hold/release 策略及真实硬件故障隔离仍有限制。
- open-loop yaw 仅为早期 checkpoint 状态；当前 successful motion 需要 AS5600 endpoint feedback verify，但不保证机械绝对精度。
- 当前仍未实现/验证 pitch/roll、三轴并发/sync、homing、硬件 wrap、负载与长期可靠性；bounded correction/reverify 硬件触发路径仍 pending。

## 运动轴命名

后续运动轴概念：

- `yaw`：底部水平旋转关节，带动上方整个机构
- `pitch`：中部前后倾关节
- `roll`：上部左右倾关节

协议 V0.1 中各轴表示串联机械关节自身相对设备零点的角度，而非世界坐标系最终姿态的 Euler angles。本轮不做逆运动学或机构补偿；不改变冻结协议字段及范围。

实现顺序建议：

1. `yaw`
2. `pitch`
3. `roll`
4. 多轴组合

## 团队协作原则

- 桌面端和固件端以 `docs/PROTOCOL_V0.1.md` 作为共同协议依据。
- 桌面端不直接理解底层硬件细节。
- 固件端不关心桌面 UI 结构。
- 软件发送高层命令，ESP32-S3 在本地执行运动控制。
