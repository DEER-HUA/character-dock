# Character Dock 当前项目状态快照

快照日期：2026-10-10（Asia/Shanghai）。任务：`CHAR_PROJECT_MEMORY_FOUNDATION`。

## 当前事实源与快照边界

当前工程判断的事实源为本组 `CHARACTER_DOCK_*` 文档：本文件、[关键决策](CHARACTER_DOCK_DECISIONS.md)、[任务池](CHARACTER_DOCK_NEXT_TASKS.md)、[工程宪章](CHARACTER_DOCK_ENGINEERING_RULES.md) 和 [负责人交接](CHARACTER_DOCK_HANDOVER.md)。旧版 `PROJECT_STATUS.md`、`NEXT_TASKS.md`、`DECISIONS.md` 保留历史记录；发生冲突时以本组文档中的当前状态为准。

本快照记录的功能代码 checkpoint 为 `1267505baff1a2fae3c22c0fe4a39e4ef38566d2`；当前仓库文档 checkpoint 为 `01944cb05577ef53eba0e6147a0daa496702e38e`，仅加入工程记忆文档。以下历史测试和验收结果按其来源及范围记录，不表示在当前 HEAD 重新执行或复验。

## 版本与阶段

- Git 根目录：`D:\Des_Pet`。
- 当前仓库 HEAD：`01944cb05577ef53eba0e6147a0daa496702e38e`（工程记忆文档提交）；功能代码 checkpoint：`1267505baff1a2fae3c22c0fe4a39e4ef38566d2`（`Fix user-facing look direction copy`）。
- 开始时 tracked clean；既有未跟踪目录仅 `.vscode/` 与 `firmware/character-dock-firmware/.vscode/`，本轮保持不处理。
- 当前阶段：产品化中的受限单轴动作系统；软件链路与部分真机 E2E 已完成，产品参考流程、窗口关闭完整证据及长期稳定性仍未收口。
- 工程记忆文档已在仓库 HEAD 中提交并推送；该文档提交未改变产品代码，也未新增运行或产品验收证据。

## 来源与新旧记录处理

基础来源：[PROJECT_STATUS.md](PROJECT_STATUS.md)、[NEXT_TASKS.md](NEXT_TASKS.md)、[DECISIONS.md](DECISIONS.md)、[ARCHITECTURE.md](ARCHITECTURE.md)、[Protocol V0.1](PROTOCOL_V0.1.md)、[Protocol V0.2](PROTOCOL_V0.2.md)，以及本轮只读核对的 Git / 当前方向文案源码。

现有状态 / 决策顶层最新记录日期为 2026-10-09，AGENTS / 架构及部分段落仍是更早 checkpoint。旧记录中的“无自动序列”“退出直接 disconnect”“全部 correction 硬件 PENDING”不能覆盖后续 Orchestration、Shutdown 和正常纠偏验收。协议文件的旧实现状态描述不是本 HEAD 的运行状态；wire contract 仍以两份冻结协议为准。

下文 E2 / E3 / E4 标记为既有记录的证据类型与范围，本轮仅转录，未重跑测试、重开 GUI 或复验硬件，也未重新核验外部原始附件。历史证据不能因转录成为本轮新证据；单纯 Codex 自述仍只能是 E1。

## 软件状态：已有能力

| 能力 | 软件状态与边界 |
| --- | --- |
| Firmware 运动链路 | yaw-only、有限 RMT、唯一 terminal、Stop / timeout ownership、AS5600 fresh endpoint verify 及 bounded correction / reverify 已实现；不是完整三轴产品 |
| Reference | boot EN HIGH / STEP LOW / UNREFERENCED；首次 accepted motion 励磁 settle 后建立 controller logical reference，再取得独立 feedback reference；首次 0°也需 verify |
| Observer | 只读采样与诊断；controller 消费 snapshot 作成功判断，反馈失败可使 motion failed / position invalid；不是机械零点 |
| APP 控制链路 | Electron Main → typed IPC / preload → Renderer；ActionEngine 映射 `look_left` / `look_center` / `stop`，串口层管理 seq、ACK 与 terminal |
| Orchestration V1 | 唯一 Main Coordinator、单 active action、第二动作 reject、不 queue / replace；显式 Demo +45° → completed/true → provisional reaction → 0°，取消后禁止 future steps |
| Shutdown observability | window_close / before_quit / disconnect 共享清理；Stop ACK 与原 motion terminal 分开记录；5000 / 1000 ms 为 provisional 清理预算，正常 motion 无固定完成 timer |
| Link Loss | 连接与位置可信同步失效、取消后续步骤；缺 terminal 的 motion 结算 unknown；资源关闭失败保留 ownership；旧 port / callback 隔离及未知运动风险摘要已修复 |
| Position Recovery UX | 分别展示连接、权限、参考、最近结果；UNKNOWN 锁定与五步恢复说明已实现，没有执行恢复或校准的功能 |
| 用户方向 | 本 HEAD 按用户视角显示“向右看 / 回到正前方”；内部 `looking-left` / `look_left` / +45° 不变，looking-left 右箭头与右移 16px 已在前一 checkpoint 实现 |

## 自动化证据：E2 历史记录

| 对象 / checkpoint | 记录结果 | 证据边界 |
| --- | --- | --- |
| Firmware Closed-loop V1 / `7ddc61e` | 194/194 host tests、ESP-IDF v5.5.5 build、diff-check PASS | host shim / clock / sensor 注入，不独立证明电气时序与全部硬件异常 |
| Orchestration 软件集成 | 197/197 APP、typecheck / build / diff-check PASS | 软件集成和 pending Connect 修复，不代表活动硬件关闭通过 |
| Shutdown observability / `f62337e` | 207/207 APP、typecheck / build / diff-check PASS | 日志真实性与清理的软件路径，不追认历史硬件消息 |
| Link Loss / `e7aa5f6` 对应记录 | 专项 34/34、APP 241/241、typecheck / build / diff-check PASS | fake transport 证明 APP 行为，不证明通信丢失后实体停止 |
| Position Recovery UX / `2b94544` 对应记录 | 新增 9 项，APP 250/250、typecheck / build / diff-check PASS | 生产组件与状态链路，实际 Stop / Link Loss 最终 UI 尚需人工观察 |
| 方向视觉对齐 / `43eaaa3` 对应记录 | 新增 7 项，APP 257/257、typecheck / build / diff-check PASS | 动态 Renderer / CSS 证据是自动化，非人工动态视觉验收 |
| `CHAR_PRODUCT_LOOK_DEMO_USER_DIRECTION_COPY_FIX` 用户文案修正 | 259/259 tests PASS；E2，历史自动化结果 | 来源为任务 `CHAR_PRODUCT_LOOK_DEMO_USER_DIRECTION_COPY_FIX`；是该任务的历史执行结果，不表示在当前 HEAD 重新运行 |

软件实现事实和 Git 身份不能补齐缺少的自动化运行输出。本轮只做文档与差异检查，以上测试数量均为历史记录。

## GUI 证据：E3 历史记录

| 场景 | 已记录的人工观察 | 未覆盖 |
| --- | --- | --- |
| Orchestration 无 COM Electron | 界面正常、无白屏、串口状态正常、无自动动作、手动关闭正常 | 无连接、无实体 motion / Stop |
| Position Recovery UX 离线 | USB 拔出、24V OFF；未连接、不宣称可信、按钮禁用、恢复说明可展开；默认 / 最大化 / 放大字体布局正常 | 较窄尺寸无独立截图；真实 Stop / Link Loss 后最终 UI 和恢复状态未人工补测 |
| 方向视觉对齐离线 | 中文说明、禁用按钮、空闲布局无异常 | 动态 looking-left 右移与 looking-center 回中没有该阶段人工验收 |
| `CHAR_PRODUCT_LOOK_DEMO_USER_DIRECTION_COPY_FIX` / `1267505` 用户方向文案 | 用户在该任务中确认“向右看 / 回到正前方”文案，E3 历史人工 GUI 确认；不是对当前仓库 HEAD `01944cb` 的重新验收 | 来源为该任务记录；未独立人工验收动态 looking-left / looking-center cue 与位移 |

既有离线截图目录记录在 `C:/Users/deerhua/.codex/attachments/char-position-recovery-ux-v1/` 与 `C:/Users/deerhua/.codex/attachments/char-direction-visual-alignment-v1/`。本轮未读取或验证这些附件。早期用户认可 Demo 视觉表现不替代后来文案 / 动态样式的独立验收。

## 硬件证据：E4 历史验收矩阵

| 验收项 | 证据等级 / 状态 | 来源 | 基线 / 版本 | 备注 |
| --- | --- | --- | --- | --- |
| +15° / +45° feedback-gated completion | E4 / 有限 HW PASS | `PROJECT_STATUS.md` 的 CL1_HW1 / CL1_HW2 真机记录（§“Yaw Closed-loop V1”） | 固件 checkpoint `7ddc61e`；真机运行镜像 build / version 未记录 | measured 14.766° / 45.176°，error +0.234° / −0.176°，均 completed/true、0 correction；产品精度未验证，133 / 400 pulses 是软件记录，非仪器测得边沿数 |
| `CHAR_E2E_1B_GATE_B` Look Demo | E4 / HW PASS（场景内，历史记录） | `PROJECT_STATUS.md` 与 `DECISIONS.md` 的 Character Action 硬件验收记录（2026-10-09） | 文档所列硬件验收 / 文档修正基线 `b16be731f36bb89ab1769095b8e2e32066939b08`；实际运行固件身份未记录 | 本 boot 初始化 0° → +45° → reaction → 0°，三笔匹配 completed/true；用户确认方向和平顺性；不是对当前仓库 HEAD `01944cb` 的重新验收；不证明多轴、其它工况或长期可靠性 |
| 正反向正常 correction / reverify | E4 / HW PASS（两个正常分支） | `PROJECT_STATUS.md` 与 `DECISIONS.md` 的 Character Action 硬件验收记录（2026-10-09） | 文档所列硬件验收 / 文档修正基线 `b16be731f36bb89ab1769095b8e2e32066939b08`；实际运行固件身份未记录 | +45° error +0.879° → +8 pulses → +0.088°；回中 error −0.879° → −8 pulses → 0°；均 completed/true；超限、失败、异常反馈及其它 correction 分支未验收 |
| Active Stop 核心 | E4 / 有限 HW PASS | `PROJECT_STATUS.md` 与 `DECISIONS.md` 的 Character Action 硬件验收记录（2026-10-09） | 文档所列硬件验收 / 文档修正基线 `b16be731f36bb89ab1769095b8e2e32066939b08`；实际运行固件身份未记录 | 独立 Stop ACK、原 motion stopped/false；用户确认停止且无后续回中，APP UNKNOWN / 绝对 yaw 禁用；当时 Demo 最终状态文字未被用户直接观察，不代表所有 Stop 时序 |
| UNKNOWN 位置恢复历史场景 | E4 / 当时 HW PASS | `PROJECT_STATUS.md` 与 `DECISIONS.md` 的 Character Action 硬件验收记录（2026-10-09） | 文档所列硬件验收 / 文档修正基线 `b16be731f36bb89ab1769095b8e2e32066939b08`；实际运行固件身份未记录 | 完全断电后人员摆正、USB 冷启动、首次 Look Center completed/true、feedback reference 成功且 verify error=0；不证明通用产品恢复流程、机械绝对零位或当前位置可信 |
| `CHAR_E2E_1D_ACTIVE_WINDOW_CLOSE` | E4 / Partial、NEEDS_REVIEW | `PROJECT_STATUS.md` 与 `DECISIONS.md` 的 Character Action 硬件验收记录（2026-10-09） | 文档所列硬件验收 / 文档修正基线 `b16be731f36bb89ab1769095b8e2e32066939b08`；实际运行固件身份未记录 | 用户观察关闭后及时停止、无回中、Electron 正常退出；当次 Stop TX/ACK、原 stopped/false terminal、Coordinator 最终快照缺失，未获完整协议闭环 PASS |
| `CHAR_LINK_LOSS_A_IDLE_USB_DISCONNECT_PASS` | E4 / 有限 HW PASS | `PROJECT_STATUS.md` 与 `DECISIONS.md` 的 Link Loss A 验收记录（2026-10-09）；原始终端证据未在本轮复核 | Link Loss checkpoint 父基线 `f62337e3924e11e64be855bffd777edd59f59363`；真机运行固件 build / version 未记录 | 24V OFF、始终静止；COM7 / 0.2 Pong、Observer 健康；拔 USB 后 Transport lost / UNKNOWN / 禁用，无自动 motion；控制器掉电仅预计、未独立电测，不代表持续供电纯通信断线、运动中断线或物理停止机制 |
| Wrap / Multi-turn、其它断线 / 异常、correction 边界 / 失败 | E4 / PENDING、NOT VERIFIED | `PROJECT_STATUS.md`、`NEXT_TASKS.md` 与 `DECISIONS.md` 的未验收清单（截至 2026-10-09） | 未记录（没有相应真机通过验收） | 不得宣称 PASS，也不因未测试而记 FAIL |

## 产品状态：独立判断

总工程已在既有记录中确认 `CHAR_POSITION_RECOVERY_UX_PRODUCT_PASS`，范围是位置恢复 UX 子阶段；其真实 Stop / Link Loss 最终 UI 仍待后续人工验收。说明页面不等于执行恢复流程。

项目已进入产品化，但**整机 E5 产品交付未完成**。Direction 修正代码已存在于本 HEAD，不因提交身份而自动获得完整 GUI / HW / 产品验收。Position Reference 产品流程、Window Close 完整协议闭环与长期稳定性仍需总工程分别收口。

## 当前现场状态：记录与实时事实分开

最近现场记录为位置 **UNKNOWN**、24V OFF、USB 拔出、APP 关闭；UNKNOWN 是历史恢复后又在 active-window-close 中途停止造成的最新可信度结论。本轮没有现场复核供电、连接或机构状态，不能把记录当成实时测量。

未来动作前保持 UNKNOWN 的保守判断。重连、Ping、Observer 或 APP 重启不恢复可信；必须另行授权恢复并取得参考 / terminal 与现场证据。boot UNREFERENCED 不等于运行中 UNKNOWN_LOCKED，首次 0°也不等于机械 homing。

## 剩余风险矩阵

| ID | 风险 / 影响 | 当前证据缺口与状态 | 约束 / 收口归属 |
| --- | --- | --- | --- |
| R1 | 无可信位置却发绝对 yaw，产生不可预期运动 | 当前 UNKNOWN；通用 Position Reference 产品流程未收口 | 禁止自动恢复；优先级 1，由总工程审核独立恢复流程 |
| R2 | 窗口退出成功被误认为停止已确认 | Active Window Close 缺完整原始协议，NEEDS_REVIEW | 保持 unconfirmed；优先级 2，分别取得 ACK、terminal、终态与现场观察 |
| R3 | 少量 Demo 正常被外推为长期可靠 | 负载 / 长时间 / 反复运行无完整证据，PENDING | 优先级 3；测试条件与判据先由总工程批准 |
| R4 | 断线后固件继续运动而 APP 已退出 | 仅空闲、24V OFF 的 USB 拔除组合事件通过 | 其它 Link Loss 与异常分支保留 PENDING；transport clean 不清除未知运动风险 |
| R5 | 反馈失效或 correction 超限 / 不收敛 | 两个正常纠偏分支通过，其它真机分支未验收 | 不改阈值制造通过；Pre-PCB Freeze 前复核剩余 gate |
| R6 | RAW 跨界 / 多圈被误读为连续可信位置 | hardware wrap / multi-turn NOT VERIFIED | 不由 host unwrap 推定真机 PASS，不扩大运行范围 |
| R7 | 偶发 DOWNLOAD 启动异常影响可用性 | 根因未确定，PENDING | 记录实际 boot 证据，保持原因未知，不猜测硬件归因 |
| R8 | VM 掉电 / 恢复未检测、EN 策略不足 | 无 VM sense，EN 产品 hold / release 及故障隔离仍有限制 | EN / 定时 settle 不等于供电与物理安全确认 |
| R9 | 样机角度数据被当作产品精度 | 临时磁铁几何、prototype 阈值；无产品精度链 | 不加 YC2 global scale correction；几何精修沿用 PCB / 3D 阶段决定 |
| R10 | 界面状态及方向的人工证据仍有缺口 | 用户方向文案有 `CHAR_PRODUCT_LOOK_DEMO_USER_DIRECTION_COPY_FIX` 的 E3 历史确认；动态 looking-left / looking-center、真实 Stop / Link Loss 最终 UI 仍待独立人工验收 | 历史 GUI 不代表当前仓库 HEAD 重新验收；不以文案确认或自动化测试替代动态 GUI 证据 |
| R11 | 通信输入边界只在 host 验证 | B1/B2 15 项软件测试通过；raw NUL / CR / 512-byte 真 UART 待复验 | 保留物理 UART 复验，不改冻结协议 |
| R12 | Firmware image identity traceability | 部分历史真机记录缺少运行镜像身份，版本追溯仍有缺口 | 未来硬件验收必须记录 source commit、build identity、flashed image identity 与 session 信息；未知信息必须写“未记录”，禁止根据时间推断或将历史证据绑定当前 HEAD；由总工程审核追溯完整性 |

后续任务仅按 [任务池](CHARACTER_DOCK_NEXT_TASKS.md) 的既定优先级推进。工程记忆文档已审核、提交并推送；当前不表示下一产品化任务已经实施。
