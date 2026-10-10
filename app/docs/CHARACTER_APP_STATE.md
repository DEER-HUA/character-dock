# Character Dock APP 当前状态

更新日期：2026-10-10（Asia/Shanghai）。本文件是 APP 子系统状态索引，不替代 Root 工程状态与验收裁决。

## 基线与阅读入口

- 当前仓库 HEAD：`01944cb05577ef53eba0e6147a0daa496702e38e`（Root 工程记忆文档提交）。最近产品代码 checkpoint：`1267505baff1a2fae3c22c0fe4a39e4ef38566d2`。
- `01944cb` 没有改 APP 产品代码。读取时仍须重新运行 Git 状态检查；本文是有日期的快照，不代表实时工作区或设备状态。
- APP 架构见本文件；冻结规则见 [APP 决策](CHARACTER_APP_DECISIONS.md)；代码历史见 [APP 历史](CHARACTER_APP_HISTORY.md)。
- Root 当前产品、硬件和验收状态以 [Root 状态](../../docs/CHARACTER_DOCK_PROJECT_STATE.md) 为准；产品决策以 [Root 决策](../../docs/CHARACTER_DOCK_DECISIONS.md) 为准；未决项目见 [Root 任务池](../../docs/CHARACTER_DOCK_NEXT_TASKS.md)。证据分级和安全原则沿用 [Root 工程宪章](../../docs/CHARACTER_DOCK_ENGINEERING_RULES.md)，交接入口见 [Root 交接](../../docs/CHARACTER_DOCK_HANDOVER.md)。

## APP 模块地图

| 模块 | 主要代码 | 职责与所有权 |
|---|---|---|
| Electron Main | `src/main/index.ts` | 创建唯一 SerialConsole、ActionEngine、Coordinator 和 Shutdown；注册 IPC、校验窗口发送者、接入 transport loss 与窗口退出。 |
| Coordinator | `src/main/character-action-coordinator.ts` | 持有角色动作 run、步骤、revision、取消和视觉 cue；负责单 active run 及是否可以推进下一步。 |
| ActionEngine | `src/main/action-engine.ts` | 将高层 `look_left` / `look_center` / `stop` 映射到设备 API；不实现 wire protocol。 |
| Serial / framing | `src/main/serial-console.ts`、`src/main/ndjson-receiver.ts` | 拥有串口资源、连接 epoch、seq、pending 请求、ACK/terminal 关联、设备状态和 NDJSON framing。 |
| Shutdown | `src/main/character-shutdown.ts` | 冻结新请求、取消当前 run、在既有预算内处理 Stop、motion 等待和 disconnect；软件 cleanup 不能证明物理停止。 |
| IPC / preload / shared | `src/main/character-ipc.ts`、`src/preload/index.ts`、`src/shared/*` | 限定 Renderer 可调用的 API，并共享设备动作、设备状态和 orchestration 类型。 |
| Renderer | `src/renderer/src/main.tsx`、`device-safety-panel.tsx`、`character-state.ts`、`style.css` | 展示连接、位置、动作和方向；按 Main 状态决定按钮权限并拒绝过期 Coordinator 快照。 |
| Tests | `tests/*.test.mjs` | 对 ActionEngine、Coordinator、Main 集成、串口、Shutdown、断线、位置 UX 和方向 UI 进行自动化验证。 |

主要调用关系：Main wiring → IPC/preload → Renderer；动作从 IPC 进入 Coordinator → ActionEngine → SerialConsole → device protocol。Coordinator 保存角色动作所有权；SerialConsole 保存传输和协议事务所有权；Renderer 只消费快照，不拥有硬件动作状态。

## APP 能力矩阵

| 能力 | APP 当前实现/记录 | 证据边界 |
|---|---|---|
| Orchestration | 单 active run；显式 Demo 顺序 +45°、有效完成后 reaction hold、再回 0°；取消阻止后续步骤。 | 历史软件集成测试记录 197/197；不是硬件或物理停止证明。 |
| Shutdown | window close、before-quit、Disconnect 进入共享 cleanup；Stop ACK 与原 motion terminal 分开；清理预算不改变正常 motion 等待方式。 | 历史 Shutdown checkpoint 207/207 和日志审计；`CHAR_E2E_1D_ACTIVE_WINDOW_CLOSE` 因当次原始协议证据缺失仍 NEEDS_REVIEW。 |
| Link Loss | 断线时失效连接/位置状态、结算缺 terminal 的动作为 unknown、取消未来步骤；关闭失败保留端口资源 ownership。 | 历史 34/34 专项、241/241 APP 自动化记录；真机范围只覆盖 Root 文档明确记录的有限空闲场景。 |
| Position Recovery UX | 显示连接、参考、权限和恢复说明；UNKNOWN 锁住绝对运动按钮；没有自动回中/校准入口。 | 历史新增 9 项、250/250 APP 测试和离线 Electron GUI 范围；Root 认可 UX 子阶段，不等于整机产品验收。 |
| Direction visual alignment | 内部 `looking-left` cue 保留；角色面向用户时箭头朝屏幕右侧、位移 +16px。 | 历史新增 7 项、257/257；动态状态人工 GUI 证据按 Root 状态矩阵判断。 |
| 用户方向文案 | “向右看 / 回到正前方”；内部动作名和运动定义不变。 | `CHAR_PRODUCT_LOOK_DEMO_USER_DIRECTION_COPY_FIX` 历史 259/259 自动化记录（E2）；GUI 文案及真实 Look Demo 结果按任务报告记录，限于当次验收范围，不代表本 HEAD 重跑。 |

以上数量及验收均是历史证据索引，并非本文件创建时重新执行。能力状态、范围及是否被后续审核接受，以 Root 状态矩阵为准。

## E0–E5 证据索引

E0–E5 定义只使用 Root [工程宪章](../../docs/CHARACTER_DOCK_ENGINEERING_RULES.md)，APP 不另设等级。

- **软件实现**：当前源代码可审阅，作为实现事实；仅源码检查不能代替自动化运行结果。
- **自动化 E2**：可追溯到具体 APP checkpoint 与历史命令/测试数量；不得把测试通过称为产品交付。
- **GUI E3**：离线窗口观察、截图和真实连接界面必须分别记录条件；自动化 DOM/React 测试不能代替人工 GUI。
- **硬件 E4**：真实串口和动作记录属于 Root 状态矩阵中的场景证据，需注明固件身份、供电、session 与缺项；软件日志、ACK 或 Electron 退出不能单独证明实体停止。
- **产品 E5**：由 Root 总工程维护与裁决；APP 子系统文档不授予产品通过。

## 当前 APP 风险与待办

- 活动运动期间 Window Close 的历史现场观察符合预期，但原始 Stop ACK、原 motion terminal 和 Coordinator 最终快照未完整捕获，保持 NEEDS_REVIEW。
- 位置参考产品流程和恢复准入仍需 Root 裁决；设备/现场当前位置状态只以 Root 最近状态记录为准，不从本文件推导实时可信位置。
- 断线真机异常场景、反馈故障、correction 超限/失败分支、DOWNLOAD 根因、AS5600 wrap/multi-turn 和长时间稳定性仍按 Root 任务池保留。
- APP 需继续避免将连接、Ping、日志、Stop ACK 或正常退出误显示为位置可信或物理停止。
