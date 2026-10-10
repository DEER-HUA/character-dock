# Character Dock 下一步任务

更新时间：2026-10-09

> **历史记录文档**：本文保留各阶段的任务和状态记录。当前工程判断以 `CHARACTER_DOCK_PROJECT_STATE.md`、`CHARACTER_DOCK_DECISIONS.md`、`CHARACTER_DOCK_NEXT_TASKS.md`、`CHARACTER_DOCK_ENGINEERING_RULES.md` 和 `CHARACTER_DOCK_HANDOVER.md` 为准；若本文与这些 `CHARACTER_DOCK_*` 文档冲突，以后者作为当前状态依据。历史任务状态不覆盖新工程记忆中的当前结论。

## 当前交付与下一步：角色方向视觉对齐

- CHAR_DIRECTION_VISUAL_ALIGNMENT_READY_FOR_REVIEW，基线 `2b9454498f40ef52a87b13753dc025f3134ecc8a`。已正式冻结角色自身左右；面对用户时 Look Left +45° = 用户看到的右转。Renderer looking-left 右箭头/右移 16px，looking-center 回到中心；其它动作及权限未变。
- 7 项新增实际 App Renderer/CSS/ActionEngine 测试 PASS，原 250 项未修改，APP 257/257、typecheck/build/diff-check PASS。离线实窗仅确认中文说明、禁用按钮、空闲布局，动态 left/center 尚无新人工视觉证据。
- 下一步仅总工程审核。本轮未提交推送、未连接设备或执行动作。后续经独立授权正常联调时顺带确认动态方向及 Stop/Link Loss 最终 UI；不得为补截图绕过 UNKNOWN、连接真机或自动运动。实体 UNKNOWN、USB 拔出、24V OFF、APP 已关闭；既有硬件未完成事项保持。

## 当前交付与下一步：位置 UNKNOWN 恢复 UX

- **CHAR_POSITION_RECOVERY_UX_READY_FOR_REVIEW**：基线 `e7aa5f62fac6b029b9fbcbf960403b1a6af4b016`，仅 Renderer 状态说明、中文角色状态、恢复阅读说明及布局调整；权限沿用现有 characterControls/Main，未添加任何恢复动作或自动运动。
- 9 项实际生产组件测试覆盖首次未连接、Stop UNKNOWN、Link Loss UNKNOWN、等待真实 terminal、重连/Ping 不恢复、正常可信、失败及五步恢复说明；原 241 项测试不变，APP 250/250、typecheck/build/diff-check PASS。
- 无设备连接的 Electron 实窗已检查默认、最大化及放大字体布局；未连接、无参考可信宣称、动作禁用和说明可读。较窄窗口未取得独立人工截图；Stop/断线等动态状态仅有自动化证据，不追认真机界面验收。截图目录及详细边界见 PROJECT_STATUS。
- **下一步仅总工程审核**，本轮未 commit/push。当前实体 UNKNOWN、USB 拔出、24V OFF、APP 已关闭；不得由 UX 说明自行进入位置恢复、COM 连接或硬件实验。Active Window Close 完整协议证据仍 NEEDS_REVIEW；Link Loss 其它硬件分支、correction 异常/边界、DOWNLOAD 根因和 wrap/multi-turn 仍 PENDING。

## 当前 checkpoint 与下一步：Link Loss 软件 PASS，空闲 USB 拔除有限 PASS

- 父基线为 `f62337e3924e11e64be855bffd777edd59f59363`；本次七文件 checkpoint 已获授权，仅更新三份文档并执行软件回归、显式暂存、commit/push。生产实现及 34 项专项测试保持冻结指纹；软件阶段已获总工程审核通过，专项 34/34、APP 241/241、typecheck/build/diff-check PASS，原 207 项测试不变。实际新 HEAD 以 Git 与交付报告为准。
- **DONE — CHAR_LINK_LOSS_A_IDLE_USB_DISCONNECT_PASS**：总工程交接确认 24V OFF、底座始终静止；COM7 Connect，seq=1 Ping/Pong 匹配 character_dock / protocol_version=0.2，Observer MD=1 ML=0 MH=0 continuity=1；只拔 USB 一次，APP 立即 Transport lost、位置 UNKNOWN、绝对 yaw 禁用，无自动 motion 观察。
- 正常关闭 Electron，freeze/finish 各一次；active_motion=false、stop=no_stop_required、original_terminal=not_required、disconnect=done、completion=confirmed、confirmation_scope=protocol_and_transport_only；终端回到 PowerShell 提示符。USB 未重新插入，APP 已关闭，24V 保持 OFF。
- 仅验收 **无运动、24V OFF 下的 USB 通信中断并预计同时使控制器失去供电的组合事件**，没有独立测量掉电行为。不是纯通信断线、持续供电下断线、运动中断线、物理停止机制或位置恢复 PASS。后续不自动重试、不重连、不执行 motion。
- **下一步仅等待总工程审核 checkpoint**。当前位置 UNKNOWN；绝对 yaw 前必须另行授权恢复。Active Window Close 完整协议证据仍 NEEDS_REVIEW；其它 Link Loss/异常反馈、correction 边界/失败、DOWNLOAD 根因和 wrap/multi-turn 均 PENDING。

## 历史软件交付：Link Loss 最后风险摘要修复（当时等待最终审核，现已通过）

- 总工程已批准 CharacterShutdown 一次最小冻结例外：读取现有 terminal/unknown motion 的风险，纳入 physicalStopUnconfirmed 与对应摘要；未调整 Stop、cancel、预算、transport cleanup、ownership、Connect epoch 或 app.exit。稳定 HEAD 仍为 `f62337e3924e11e64be855bffd777edd59f59363`，未暂存/commit/push。
- 原失败回归已 PASS。通过加强现有 production 路径测试覆盖八类风险场景，未增加重复测试；Link Loss 34/34、APP 241/241、typecheck/build/diff-check、新增文件 whitespace/末尾换行 PASS；原 207 项测试文件不变，ownership 保护保留。
- 当前结论 **CHAR_LINK_LOSS_SOFTWARE_READY_FOR_FINAL_REVIEW**。下一步仅等待总工程最终代码审核，不能自行提交或开展硬件实验。成功关闭串口仍不是物理停止证据；此前 motion unknown 不因清理而消失，日志与返回结果均保留 unconfirmed。没有 motion 的普通断线、历史 completed 不被当作 unknown motion。
- 当前实体 UNKNOWN，24V OFF、APP 关闭。未来绝对 yaw 须另行授权位置恢复；真机断线/异常反馈、Active Window Close 完整协议证据、correction 其它边界/失败、DOWNLOAD 根因及 AS5600 wrap/multi-turn 仍待验收。

## 历史软件交付：Link Loss ownership 修复（当时 BLOCKED，后续授权及结果见上节）

- 基线 HEAD `f62337e3924e11e64be855bffd777edd59f59363` 保持不变。上一轮最终审核 FAIL：重复 error 利用 closing 时 isOpen=false 提前释放 port ownership。已先以真实 getter/失败 callback 行为复现，再在 SerialConsole 内最小修复资源状态与共享 close Promise。
- 原 207 项测试不变；新增 12 项中 11 项通过，覆盖同步中间状态、未释放时拒绝 Connect、Shutdown 1000 ms 有界未知清理、关闭失败无 close 事件、重复事件、缺失事件但 callback 成功、迟到失败消费和旧/新 port 隔离。第 12 项证明冻结 Shutdown 在 accepted motion 已因断线结算 unknown、随后真实 close 成功时会报告 physicalStopUnconfirmed=false。Link Loss 33 PASS / 1 FAIL、APP 240 PASS / 1 FAIL（241 项）；typecheck/build/diff-check PASS，未 commit/push。结论 **CHAR_LINK_LOSS_OWNERSHIP_FIX_BLOCKED**，不标记 READY。
- 下一步仅等待总工程授权最小冻结摘要调整：使用已有 DeviceState.motion.result 的此前 unknown 风险，纳入 physicalStopUnconfirmed/日志；不改 Stop/cancel/预算/ownership/退出行为，无需新增 wire 字段。已停止该部分实施，未改 Shutdown。未完成 OS close 保留可追踪资源；Shutdown fallback 后 guard 不因迟到 callback 自动解除。真实断线/异常反馈 Gate 仍 TODO，不得自行开展。
- 当前实体 UNKNOWN、24V OFF、APP 关闭。绝对 yaw 前仍需独立授权恢复，重连/Ping 不恢复 position trust；不改变 Frozen Shutdown、Coordinator、ActionEngine、Protocol 或 Firmware。

## 历史软件交付：Link Loss Software Gate 1（随后最终审核 FAIL）

- 基线 `f62337e3924e11e64be855bffd777edd59f59363`；本轮 APP 最小修复意外断线时的 position trust 失效和 Main 同步取消 hold。新增 22 项 production 路径故障注入，APP 229/229 PASS，原 207 项不变。结论 **CHAR_LINK_LOSS_SOFTWARE_READY_FOR_REVIEW**；未 commit/push。
- 当时计划等待总工程审核；该审核随后因 ownership blocker 判 FAIL，当前修复及复核任务见上节。真实断线测试及异常反馈硬件行为仍 TODO，不能由软件 fake transport 通过自动转为硬件 PASS。没有 terminal 时保持 unknown/unconfirmed，接受过的实体 motion 可能继续。
- 当前实体 UNKNOWN、24V OFF、APP 关闭。重连或 Ping 不重建 firmware reference，也不恢复 APP position trust；未来绝对 yaw 前需另行授权位置恢复。

## 当前主线：E2E 剩余证据与边界

- 本次 Link Loss checkpoint 的父基线：`f62337e3924e11e64be855bffd777edd59f59363`；新稳定提交以 Git HEAD 和交付报告为准。Character Action 正常 Look Demo（0°→+45°→reaction→0°）、正反向正常 correction/reverify、运动中手动 Stop 核心行为、UNKNOWN 位置恢复均已按本页与 [PROJECT_STATUS.md](PROJECT_STATUS.md) 中记录的范围真机 PASS。
- `CHAR_E2E_1D_ACTIVE_WINDOW_CLOSE` **NEEDS_REVIEW**：现场运动停止与退出结果符合预期，但缺少当次完整 Stop TX/ACK、原 motion `stopped/false` terminal 和 Coordinator 最终快照。未来可观测性日志不追认历史协议证据。
- 当前实体位置为 **UNKNOWN**：位置恢复验收发生在后续 active-window-close 中途停止之前，不能作为当前可信位置。24V OFF、APP 关闭；任何绝对 yaw 前必须另行完成恢复流程。
| 状态 | 后续任务 | 验收边界 |
| --- | --- | --- |
| TODO | Active Window Close 协议证据复核 | 经总工程授权后采集实际 Stop、原 motion terminal、Coordinator 终态；若不能复现则保留 NEEDS_REVIEW，不推断物理停止 |
| TODO | correction 其它边界与故障分支 | 正反向正常 correction/reverify 已硬件 PASS；超限、失败及其它未测分支仍待验证 |
| DONE（有限范围） | 空闲 USB 拔除组合事件 | CHAR_LINK_LOSS_A_IDLE_USB_DISCONNECT_PASS；仅 24V OFF、无运动，通信中断且预计同时控制器掉电，不代表纯通信或运动中断线 |
| TODO | 其它断线、异常反馈及启动故障调查 | 持续供电下纯通信断线、运动中断线及其它分支仍待独立授权与证据；偶发 DOWNLOAD 根因仍未确定 |
| TODO | AS5600 wrap/multi-turn 验证 | 另行定义并授权安全测试；目前 NOT VERIFIED |

以上为本轮当前任务状态；下方更早的 checkpoint 与阶段记录是历史快照。不得因历史记录中的“尚未触发 correction”或“所有 APP×ESP32 E2E 待验收”等旧描述覆盖当前已通过范围。

历史 Firmware 基线：`7ddc61e feat(firmware): add feedback-verified yaw closed loop v1`。该 checkpoint 当时的 bounded correction/reverify 状态为 PENDING；本页当前硬件验收已将其中正反向正常纠偏分支更新为 PASS，超限/失败等其它分支仍 PENDING。

Protocol V0.1/V0.2 均 FROZEN。Firmware `completed / position_valid=true` 现在须经过 AS5600 fresh endpoint feedback verify。+15°：primary 133 pulses、measured 14.766°、error +0.234°、0 correction、completed/true；+45°：primary 400 pulses、measured 45.176°、error −0.176°、0 correction、completed/true。Correction/reverify 真机路径尚未触发，保持 PENDING（不是 PASS/FAIL），Pre-PCB Freeze 前关闭。

Desktop Protocol V0.2 与 Action Engine 当前已提交并通过核心 yaw E2E。APP 正常 motion 等匹配合法 `motion_result` terminal；ACK 仅表示 accepted。已有动作只有 `look_left`、`look_center`、`stop`；没有固定完成 timer 或自动多步骤序列。session reference 在首次 accepted motion 的励磁 settle 后建立，并另行采集 feedback reference；不称“人工 session zero”。

AS5600 yaw encoder standalone bring-up 与正式固件 yaw observer V1：**DONE**。Observer 软件 106/106 host tests、build、diff-check PASS；Hardware Observer Gate A/B/C/D 修复后均 PASS。硬件 wrap-around 未验证；observer 继续只读，当前由 controller 消费 cache 实现反馈，observer 本身不作控制裁决。

AS5600 observer V1 checkpoint 为 `f93bc27`。Yaw Startup Reference Semantics V1 已通过 119/119 host tests、ESP-IDF build 与 SR-1。Yaw Characterization V2 基于稳定 HEAD `f85e8ec` 完成 Energized Reference 的 12 笔数据采集，状态 **YC2_DATA_PASS**；observer 仍 READ-ONLY。

## 历史任务快照：APP × ESP32 Character Action E2E Gate（后续结果见当前主线）

Character Action Orchestration V1 软件集成已通过：Core PRE-INTEGRATION、Gate 1 PRE-SHUTDOWN、Gate 2 PRE-ELECTRON；两个 P1 blocker 均 CLOSED。No-COM Electron GUI Gate 通过，用户确认界面正常、无白屏、串口状态正常、无自动动作并关闭窗口；Electron Main/Renderer 与 watcher 均退出，5173 端口释放。APP 197/197 tests、typecheck、build、diff-check PASS。

下一步在单独授权和现场安全条件下执行 APP + ESP32 角色动作端到端验收。必须分别记录真实 motion terminal、Stop/Cancel、窗口关闭期间运动、断线/异常行为；软件 shutdown 结果不能证明物理停止。

| 状态 | 任务 | 验收标准 |
| --- | --- | --- |
| DONE | Character Action Orchestration V1 software integration | Core + IPC/Renderer + graceful shutdown；APP 197/197、typecheck/build/diff-check PASS；两个 P1 blocker CLOSED |
| DONE | No-COM Electron GUI Gate 1 | 用户现场确认界面、离线状态和手动关闭正常；无硬件 PASS 声明 |
| TODO（历史快照） | APP × ESP32 Character Action E2E Gate | 当时尚待真机验收；当前已完成范围和剩余证据见本页开头 |
| TODO（历史快照） | Bounded correction/reverify hardware gate | 当时尚未真机触发；当前正反向正常分支已 PASS，其它边界仍待验收 |
| TODO | Hardware wrap verification | Hardware wrap NOT VERIFIED；另行制定安全测试与验收边界 |
位置依赖的下一物理 step 只有在 `outcome === 'completed' && positionValid === true` 后启动。Stop ACK 不结束原 motion；取消后不继续 future step。视觉 cue 与硬件请求在同一 logical start 发起，不承诺微秒级物理同步。shutdown 已使用 Stop/terminal 共同等待5000ms及disconnect等待1000ms，均为 provisional，仅用于清理，不改变正常 motion timeout。

其它限制：无 VM sense，固件不能确认 24V 掉电/恢复；100 ms 与反馈阈值为 prototype provisional 值；hardware wrap 和产品精度校准未完成。磁铁/AS5600 几何精修推迟至 PCB+3D 阶段，不增加 global scale correction。

状态标记只使用：

- `TODO`
- `DOING`
- `DONE`
- `BLOCKED`

## 历史任务记录（非当前主线）

| 状态 | 任务 | 验收标准 |
| --- | --- | --- |
| DONE | 建立固件第一阶段骨架 | 工程名、入口文件、components 架构建立，`idf.py build` 成功 |
| DONE | 明确并实现 V0.1 `ping -> pong` | 使用 NDJSON，cJSON 解析，`fullclean + build` 成功 |
| DONE | 建立项目持续交接文档 | `AGENTS.md` 和 `docs` 下 5 个文档创建完成 |
| DONE | 建立 Git 项目基线 | `D:\Des_Pet` 初始化 Git，创建 `.gitignore`，完成首个 checkpoint commit |
| DONE | 冻结 Motion Protocol V0.1 | `docs/PROTOCOL_V0.1.md` 和 `docs/DECISIONS.md` 写入最终协议约束 |
| DONE | Checkpoint A：协议基础设施与冻结文档对齐 | 512 bytes 上限、513 buffer、seq 校验、motion_id 校验函数、消息过长状态完成，`fullclean + build` 成功 |
| DONE | 实现 512 bytes 消息上限 | JSON 正文最大 512 UTF-8 bytes，不含 `\n` 和 `\0` |
| DONE | 保持 transport/protocol 解耦并支持消息过长状态 | transport 只报告消息过长，由 protocol 生成 `message_too_large` |
| DONE | Checkpoint A 嵌入式代码审查与 Git 收尾 | 完成最小修复、`fullclean + build` 成功，并拆分为文档冻结和代码对齐两个 commit |
| DONE | 16MB Flash 配置对齐 N16R8 硬件 | `sdkconfig` Flash size 配置为 16MB，`idf.py fullclean` + `idf.py build` 成功 |
| DONE | ESP32-S3 第一次真机 bring-up | `build -> flash -> monitor -> ping/pong` 已完成 |
| DONE | 真机烧录当前固件 | ESP32-S3 已通过 COM4 成功烧录 `character_dock_firmware.bin` |
| DONE | 真机串口验证 `ping -> pong` | `seq=1` 和 `seq=2` 均收到对应 `pong` |
| DONE | 记录真机串口测试信息 | ESP32-S3 rev v0.2、Flash 16MB、PSRAM 8MB、CH340、COM4、UART0 115200 已记录到 `PROJECT_STATUS.md` |
| DONE | 根据真机验证结果更新状态文档 | `PROJECT_STATUS.md` 和 `NEXT_TASKS.md` 已反映真实测试结果 |
| DONE | 单电机 TMC2209 standalone STEP/DIR bring-up | GPIO4/5/6、EN 安全电平、正确绕组相序、正反转已完成真机验证 |
| DONE | 1/8 与 1/16 microstep A/B 测试 | 1/16、800 pulses、200/400/200、160 -> 500 -> 160 pps 静音表现优于 1/8；记录为候选基线 |
| DONE | 10 秒启动安全等待验证 | 等待日志 10/8/6/4/2 秒；GPIO6/EN 约 3.28V，等待期间无 STEP 脉冲 |
| DONE | 单轴 RMT STEP 执行层编译验证 | yaw 一轴、48-symbol 非 DMA RMT、800-pulse profile、完成通知与 stop；`fullclean + build` 成功，不等于真机验证 |
| DONE | 单轴 RMT 真机基础运动验证 | 用户报告 ESP-IDF 5.5.5 非 DMA RMT TX、48 symbols、STEP HIGH 10 us；正反各 800 pulses 约 1/4 圈，1/16、200/400/200、160 -> 500 -> 160 pps 均通过，当前测试条件下丝滑且无明显声音 |
| DONE | UART/RMT 并发测试 harness 编译准备 | 独立电机测试任务执行 5 对有限 800-pulse profile，app_main 持续处理原 UART/NDJSON/protocol；`idf.py build` 成功 |
| DONE | UART/RMT 并发真机验收 | 用户报告 seq=1/2/3 均在对应 motion complete 前返回 pong；forward/reverse/下一次 forward 均正常，电机无声丝滑，无观察到卡顿 |
| DONE | 最小单轴 stop/restart 实现与编译 | stop/ack 接线、单任务操作 RMT、STEP 显式 LOW、保持 EN、干净新事务；`idf.py build` 成功 |
| DONE | 单轴 stop 与 clean restart 真机验收 | 运动期间 stop seq=12 收到 ack，原 800-pulse 事务提前停止，STEP LOW 且 EN 保持；静止约 5 秒后新的 80-pulse/160 pps 动作正常，无旧 transaction 重放，最终 cleanup 禁用驱动 |
| DONE | 初始化桌面端最小 Electron + React + TypeScript 骨架 | `npm install` 与 `npm run dev` 成功，Windows Electron 窗口显示 Character Dock 和开发状态；main/preload/renderer 分层，启用 contextIsolation 且关闭 nodeIntegration |
| DONE | Desktop Device Console V0.1 | 枚举 → Connect → Ping/Pong → Disconnect 已实现；typecheck/build 通过，Electron Console 日志记录 COM7 的真实 seq=1 ping/pong；断开后恢复未连接；客户端只发送 ping |
| DONE | 当前 yaw motion + B1/B2 输入校验 + 真机结果 checkpoint | yaw-only Protocol V0.1 至真实单轴电机：USB-only 安全启动、COM7 Ping/Pong、18 deg/s 下 0°→约+45°→0°、运动中 stop；15 项 host 输入校验测试和 build/size/diff-check 通过。角度为人工参考线的开环近似 |
| DONE | 修复已知 stop/new-motion transaction ownership race | generation 绑定 stop 与 cleanup；29 项 host tests、build/size 通过，并完成针对性 yaw 真机 stop/busy/completion-next-generation 边界验证；不代表所有并发时序均已形式化证明 |
| DONE | 冻结 Character Dock Protocol V0.2 wire specification | `docs/PROTOCOL_V0.2.md` 为正式冻结依据；V0.1 不变。冻结时未实现的状态为历史记录，当前验收见下方 checkpoint |
| DONE | 桌面端受限 yaw motion/stop 真机端到端验证 | COM7；Ping/Pong；18 deg/s 下客户端 Yaw +45°（seq=2）后 Yaw 0°（seq=3）实体电机平稳往返；独立重启后运动中 Stop 使实体电机提前停止，stop ack 与 position UNKNOWN UI 提示正确；open-loop 人工参考位置，不代表精确绝对角度闭环 |
| DONE | Action Engine Phase 1 软件实现与验证 | `look_left`→yaw +45°/18 deg/s、`look_center`→yaw 0°/18 deg/s、`stop`→现有 stop；6 项 Node 测试、typecheck、build 通过；ACK 仅 accepted，无完成事件、队列或自动动作 |
| DONE | Action Engine Phase 1 针对性单轴 yaw 真机验收 | COM7；Look Left generation=9 转约 +45°，Look Center generation=10 返回 session zero；generation=11 运动中 Stop 提前停止，ACK 正常，STEP LOW、EN unchanged、position UNKNOWN；UI 禁用绝对动作。open-loop 人工 session zero，不是编码器闭环或精确角度验证 |
| DONE | AS5600 yaw encoder standalone bring-up | GPIO8/9、100 kHz、0x36 probe；静止磁状态/RAW 与手转连续性通过；hardware wrap-around 未验证；400 pulse positive yaw 对应 −43.77° encoder delta，用户确认电机自行转约45°且全程未触碰 |
| DONE | 正式 Firmware AS5600 read-only yaw observer V1 | 只读采样；首个有效样本建立 observer-only session reference；positive yaw 对应 RAW decrease、canonical yaw increase；Gate A/B/C/D 修复后通过。采样中断后 re-anchor 并标记 continuity_valid=false，不推断丢失运动；不影响 controller、Stop、position_valid 或 Protocol V0.2 |
| TODO | B1/B2 实际串口帧边界复验 | 在真机 UART 上验证 raw NUL、正文 CR、CRLF 与 512-byte 边界恢复；host 测试通过不代表物理串口已验证 |
| TODO | USB-only 条件下人工复验 Device Console | 多次 Ping、断开/重连、USB 拔出状态及日志；不发送电机命令、不要求 24V 电源，作为桌面控制前的辅助检查 |

## 历史 checkpoint 记录

| 状态 | 任务 | 验收标准 |
| --- | --- | --- |
| DONE | 提交 yaw motion、transaction generation race 修复及 Action Engine Phase 1 checkpoint | 稳定 HEAD `6698823` 已包含 Action Engine Phase 1；不代表 V0.2 已实现 |

## 已完成 checkpoint 收口记录

| 状态 | 任务 | 验收标准 |
| --- | --- | --- |
| DONE | Action Engine Phase 1 checkpoint 与推送 | commit `6698823` 已推送，两个 `.vscode/` 配置未跟踪 |
| DONE | Firmware V0.2 实现及 B1 Stop/timeout 修复的软件验证 | 同一 controller 锁内裁决 Stop bind / timeout CLEANUP claim；全部 85/85 host tests、build、size 通过，纳入本次正式 checkpoint |
| DONE | B1 修复后的最终刷机前 code review | NO BLOCKER；ownership、唯一终态、ACK、normal Stop EN unchanged 与 lock-order 已审查，协议未修改 |
| DONE | V0.2 planned yaw normal/lifecycle hardware validation | 用户报告安全 boot、0.2 pong、motion completed/回零、Stop/stopped、position_unknown、busy、终态后立即下一 motion、unrepresentable_motion、idle Stop 及后续 motion 均通过；非真实 fault injection 验收 |
| DONE | Desktop Protocol V0.2 implementation | capability protocol_version=0.2、motion_result parsing、accepted/completed 分离、四种拒绝码、terminal-driven Action Engine、独立 Stop 并发；57/57 tests、typecheck/build/diff-check PASS；无 30 秒 terminal timeout |
| DONE | Desktop Protocol V0.2 core yaw hardware E2E | 用户确认 COM7 / 0.2 Pong、约 +45°及回 session 0°、ACK != completion、terminal 后立即下一动作无 busy；原 motion seq=12 / desktop_yaw_45、Stop seq=13 独立 ACK，原 motion stopped / position_valid=false；实体提前停止，Desktop UNKNOWN，UI 阻止绝对 Look |
| DONE | AS5600 yaw encoder standalone bring-up | 独立诊断与对应关系验证完成；hardware wrap-around 未验证。正式固件 observer V1 状态见上方 DONE 项 |
| DONE | 正式 Firmware AS5600 read-only yaw observer V1 | 单独采样，不参与运动决策；方向、正式 motion 共存和同 session 0°/45°重复性已通过 Gate A/B/C/D；hardware wrap 仍未验证 |

历史验收边界（Desktop V0.2 checkpoint）：当时 yaw 是无 encoder/homing 的 open-loop session estimate；当前反馈门控状态见本文件顶部与 `PROJECT_STATUS.md`。reconnect/Ping 保留 uncertainty 有软件测试证据；未做真实 execution_timeout 或 device_fault / RMT / GPIO / EN / TMC 故障注入；pitch/roll 未验证。

## 历史暂缓任务记录（当前优先级以本页顶部主线为准）

| 状态 | 任务 | 原因 |
| --- | --- | --- |
| BLOCKED | 实现 Motion Protocol V0.1 虚拟三轴状态 | 等待用户明确确认进入下一阶段 |
| BLOCKED | 实现 home ack、status、home 与完整运行时 error 逻辑 | motion/stop ack 已接入；其余等待用户安排，位置未知/忙碌等语义需先决定 |
| BLOCKED | 确定传感器与 homing 方案 | 尚未完成系统需求评估，由用户后续决定 |
| BLOCKED | Electron 端串口对接的产品化完善 | 进入端到端阶段前先确认桌面端现状与本阶段范围；不阻止按最小范围开展联调 |
