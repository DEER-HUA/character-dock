# Character Dock 工程宪章

建立日期：2026-10-10（Asia/Shanghai）。任务：`CHAR_PROJECT_MEMORY_FOUNDATION`。

适用项目：`D:\Des_Pet`。本宪章建立长期工程判断和交接规则，不授予代码开发、Git 发布或硬件实验权限。当前状态见 [项目状态快照](CHARACTER_DOCK_PROJECT_STATE.md)，冻结决定见 [关键工程决策](CHARACTER_DOCK_DECISIONS.md)。

## 总工程负责人职责

- 定义每阶段目标、允许修改范围、验收条件和停止条件，保持任务可独立审核。
- 审核架构、协议、环境和硬件决定；冻结例外必须明确对象、原因、影响和授权范围。
- 分别审核软件、自动化、人工 GUI、真实硬件与产品证据，裁定阶段 PASS 的边界。
- 对位置参考、运动权限、异常停止及现场安全负责；硬件操作须有独立任务授权和现场确认。
- 维护风险、未决事项和交接记录；产品交付必须具备完整证据链，不能由 Agent 报告代签。

## 工程判断原则

以实际仓库文件、对应版本和可追溯证据为准。聊天记录可提供线索与授权，但不能替代工程状态。对照日期、checkpoint 和任务范围阅读旧文档，不把历史段落中的“当前”当成最新事实。

实现事实、测试结果、人工观察和工程结论必须分别写明。证据缺失记为未确认；未测记为 PENDING / NOT VERIFIED；只有实际失败证据才记 FAIL。禁止为关闭任务而猜测结果、补造日志或扩大验收范围。

以下概念不能混淆：

| 必须区分 | 工程含义 |
| --- | --- |
| Connect != Position Valid | 连接恢复仅证明链路可用，不恢复当前位置可信度 |
| Ping != Reference Established | Pong 可证明响应与协议能力，不证明 controller / feedback reference 已建立 |
| Observer != Mechanical Zero | Observer 是采样与诊断参考，不是机械绝对零点、homing 或校准 |
| Stop ACK != Physical Stop | ACK 仅表示 Stop accepted；原 motion terminal 与现场物理停止须分别确认 |

`position_valid=true` 是设备对后续绝对目标的定位可用性判断，不是产品级角度精度或机械绝对零位保证。日志中的 `confirmed` 必须说明范围；`protocol_and_transport_only` 不能解释成物理停止验收。

## E0–E5 证据等级

| 等级 | 定义 | 可支持的结论与边界 |
| --- | --- | --- |
| E0 | 无证据 | 假设、未测或未取得资料；不能声明 PASS |
| E1 | Codex 报告 | 实现说明、代码审计或 Agent 自述；缺少对应实际输出时不能升级为 E2–E5 |
| E2 | 自动化证据 | 可追溯测试、构建或检查输出；仅支持被执行的软件条件，不替代 GUI / 硬件验收 |
| E3 | 人工 GUI 证据 | 人员在真实应用中观察并记录条件与结果；离线窗口不能证明连接或运动行为 |
| E4 | 真实硬件证据 | 真机条件下实际协议、传感器、测量或人员现场观察；逐项限定硬件、供电、session 和场景 |
| E5 | 完整产品证据链 | 需求、版本、软件、GUI、硬件、安全、恢复及稳定性验收可追溯，并由总工程审核产品交付 |

等级描述证据来源与完整性，不是自动递增的成绩。E4 单个硬件场景不替代其它 E2 / E3 覆盖，也不自动成为 E5。测试数量、Git clean、commit 或 push 都不能直接提升为产品验收。

每条验收记录应包含：任务 / 场景、日期、代码及固件版本、运行条件、预期与实测、证据等级、原始资料位置、审核人、结论和未覆盖范围。历史资料转录须标明来源；无法访问原始资料时注明未复核，不新授等级。

## PASS 定义

PASS 表示指定版本在指定条件下满足已定义验收标准。结论必须带范围，例如 SOFTWARE PASS、GUI PASS（无 COM）、HW PASS（指定场景）；单写 PASS 不足以代表项目完成。

- SOFTWARE PASS：实现与审计满足本阶段软件约束，并有对应软件验证；不声称真机行为。
- AUTOMATION PASS：实际执行的测试 / 构建 / 检查通过；必须记录对象、命令和结果，不把旧结果写成本轮重跑。
- GUI PASS：人工观察的真实界面范围通过；未观察的动态状态与尺寸继续待验收。
- HW PASS：真实硬件在明确条件下通过；软件脉冲 ledger 不是独立仪器测得的 STEP 边沿数。
- PRODUCT PASS：总工程依据完整产品证据链裁定明确交付范围。某个 UX 子阶段的产品批准不等于整机 E5。

**自动化测试通过不等于产品交付完成；代码完成不等于产品完成。** READY_FOR_REVIEW 表示可审核，NEEDS_REVIEW 表示证据或结论仍待审核，两者都不等于最终批准。产品级阈值、精度、稳定性与恢复流程不能由样机测试直接定值。

## Codex 使用规则

- 开始前读取 `AGENTS.md` 及其六份必读文档，再读本组工程记忆，核对实际 HEAD、工作区和当前任务授权。
- 单次只完成一个明确小阶段；声明输入、范围、验收及停止条件，完成后停止并等待总工程审核。
- 仅改获准文件；不得顺便修代码、改文案、调 motion 参数、扩协议或进入硬件阶段。不得以测试需要为由绕过 UNKNOWN。
- 不伪造设备 terminal、参考可信、截图或物理状态，不用固定等待时长模拟 motion 完成。
- 固件代码修改后必须实际执行 `idf.py build`；需要干净验证时执行 `idf.py fullclean` 后再 build。仅文档任务不要求运行 APP / 固件或连接设备。
- 后续获准阶段按下述文档更新规则同步对应层级 Memory；如任务明确限制修改范围，遵守限制并在获准文档中记录交接及待同步项，不越界。
- 会话结束或资源不足前停止新增工作，记录完成项、未完成项、证据、风险和下一步，避免只留聊天结论。

本轮明确例外边界：只新增指定五份 `docs/*.md`，不改既有状态 / 决策 / 协议文件，不开发、不运行 GUI、不操作硬件。

## 文档更新规则

- 未来修改 APP 相关事实时，同步 `app/docs/` 的对应 APP Memory 状态、决策及历史记录。
- 未来修改 Firmware 相关事实时，同步 `firmware/docs/` 的对应 Firmware Memory 状态、决策、历史及交接记录。
- 跨系统产品事实、总工程决策、证据结论及风险变化，同步 Root `docs/CHARACTER_DOCK_*` 对应文档；同时涉及多个层级时，各层按职责同步。
- Root 保持最高裁决权；APP / Firmware Memory 不得覆盖 Root 产品决策或另设 E0–E5。协议事实源仍为冻结的 `docs/PROTOCOL_V0.1.md` 与 `docs/PROTOCOL_V0.2.md`，本规则不授权修改协议。
- 旧 `PROJECT_STATUS.md`、`NEXT_TASKS.md`、`DECISIONS.md` 继续作为历史记录，不能成为新的事实源；补充历史记录不能替代当前 Memory 的同步更新。

以上同步须在任务授权范围内进行；范围受限时明确记录待同步项，不擅自扩大文件修改范围。

## Git 规则

开始和交付时核对 `git rev-parse HEAD`、`git status --short` 与差异范围，执行 `git diff --check`。新文件未跟踪时该命令不覆盖其内容，应另行检查新文件空白和换行。

保留用户已有修改和未跟踪目录。本轮 `.vscode/` 与 `firmware/character-dock-firmware/.vscode/` 不删除、不加入、不处理。Git 状态仅说明版本与文件变化，不证明运行正确或产品安全。

提交与推送按明确任务授权执行；无授权不暂存或提交，不推送，不 force push，不重写历史。本轮明确 **NO COMMIT / NO PUSH**，交付文件保持可审核。

## 硬件安全原则

UNKNOWN 状态禁止自动回中、自动校准、自动恢复可信，以及零 / 非零绝对 yaw。Connect、Ping、Observer、idle、APP 重启与 transport cleanup 不解除锁定。当前 UNREFERENCED 首次建立参考与运行中 UNKNOWN_LOCKED 恢复不是同一流程。

已接受 motion 在通信丢失后可能继续；关闭串口、退出 Electron 或没有 timeout 不证明物理停止。`physicalStopUnconfirmed=true` 表示未确认，不断言电机仍运动。Stop 不等于 home，也不等于 disable driver；保持励磁与物理安全要按实际场景验证。

未来硬件实验必须先明确供电、机械状态、可信参考、允许动作和停止条件；完全断电后的手动调整不得推广为带电操作。无 VM sense，EN LOW / settle 定时不证明 24V 存在或机械稳定。协议允许角度范围不是已验收的机械安全范围。

禁止用改 DIR、yaw 符号、阈值、scale / offset 或随机反复运动来“制造”验收通过。未授权不 flash、不连接 COM、不切换供电、不操作机构。负载、故障、wrap / multi-turn 和长期运行均需各自证据。
