# Character Dock APP 历史 checkpoint

本表只索引 APP 重要 Git checkpoint 及其已记录证据。commit 身份不等于当前复验。E0–E5 使用 Root [工程宪章](../../docs/CHARACTER_DOCK_ENGINEERING_RULES.md) 定义；证据结论及产品范围以 [Root 状态](../../docs/CHARACTER_DOCK_PROJECT_STATE.md) 为准。

| Commit | 功能 / 影响 | 证据记录 | 未覆盖范围 |
|---|---|---|---|
| `b16be731f36bb89ab1769095b8e2e32066939b08` | Character Orchestration V1：新增 Coordinator、角色 IPC、Shutdown、Renderer 状态与集成；确立 APP 角色动作 ownership。 | 历史软件/自动化 E2：记录 197/197 APP tests、typecheck/build 等通过。 | 不证明活动硬件 Window Close 的协议闭环，也不代表长期稳定性。 |
| `f62337e3924e11e64be855bffd777edd59f59363` | Shutdown evidence logging：记录退出 cleanup、Stop 与原 motion 证据及预算结果。 | 历史自动化 E2：记录 207/207 APP tests；后续代码审计及回归修复见 Link Loss checkpoint。 | 日志不能补造此前缺失的硬件消息，也不证明物理停止。 |
| `e7aa5f62fac6b029b9fbcbf960403b1a6af4b016` | Link Loss：断线同步失效位置状态、取消后续步骤、保护端口 close ownership 并隔离旧端口回调。 | 历史自动化 E2：Link Loss 34/34、APP 241/241、typecheck/build 记录通过。 | 真机运动中断线、持续供电纯通信断线和异常反馈仍未由这些假端口测试证明。 |
| `2b9454498f40ef52a87b13753dc025f3134ecc8a` | Position Recovery UX：新增安全状态面板、UNKNOWN 解释、恢复阅读说明和禁用动作控件。 | 历史自动化 E2：新增 9 项、APP 250/250；有离线 GUI E3 观察，Root 对 UX 子阶段有产品批准。 | 不代表通用恢复流程、真机 Stop/Link Loss 最终 UI 或整机 E5 通过。 |
| `43eaaa3a6c53c770f909deee256883a213dcc1a8` | Direction visual alignment：looking-left 箭头及符号位移改为用户正面观察向右，补测试和 Root 方向记录。 | 历史自动化 E2：新增 7 项、APP 257/257。 | 自动化动态渲染不等于人工动态 GUI；电气方向与机械安装事实由 Root 记录。 |
| `1267505baff1a2fae3c22c0fe4a39e4ef38566d2` | User-facing direction copy：界面使用“向右看 / 回到正前方”，保留内部状态和运动映射。 | 来源任务 `CHAR_PRODUCT_LOOK_DEMO_USER_DIRECTION_COPY_FIX` 的历史 E2：259/259 tests；该任务记录 GUI 文案确认及 Look Demo 真机通过。 | 以上是任务时的历史证据，不是当前 HEAD 重新运行/复验；未扩展为整机产品通过。 |
| `01944cb05577ef53eba0e6147a0daa496702e38e` | Root 工程记忆文档 checkpoint；增加工程状态、规则、决策、交接和任务池文档，不改变 APP 产品代码。 | 文档/Git 身份可核查；没有新增 APP E2、E3 或 E4 验收证据。 | 不更新产品行为，也不使历史 GUI/硬件证据变成当前重新验证。 |

## 证据使用规则

- 表中测试数量、GUI 观察与真机结果都是其任务/checkpoint 的历史记录；后续引用时保留来源和范围。
- 自动化 E2 只证明执行过的测试条件；人工 GUI E3、真实硬件 E4 与产品 E5 由 Root 分别维护和裁决。
- 已知未决事项包括 Active Window Close 完整协议证据、位置参考产品流程、断线及反馈异常硬件场景、correction 边界/失败分支、DOWNLOAD 根因、AS5600 wrap/multi-turn 和长期稳定性。具体当前状态以 Root 任务池为准。
