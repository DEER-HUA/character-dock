# Character Dock 负责人交接

建立日期：2026-10-10（Asia/Shanghai）。任务：`CHAR_PROJECT_MEMORY_FOUNDATION`。

## 项目是什么

Character Dock 是 Electron 桌面软件与 ESP32-S3 硬件底座配合的桌宠系统。当前以受限 yaw 单轴实现角色转向、显式 Look Demo 与 Stop；串口使用冻结 Protocol V0.1 / V0.2 NDJSON。APP 发高层动作，固件负责本地运动与反馈门控，Renderer 不直接操纵硬件。

仓库：`D:\Des_Pet`；APP：`app/`；固件：`firmware/character-dock-firmware/`；工程记录：`docs/`。当前不把 pitch / roll、多轴、homing、联网、OTA、AI 或完整桌宠产品系统视为已实现。

## 当前阶段与基线

功能代码 checkpoint 为 `1267505baff1a2fae3c22c0fe4a39e4ef38566d2`，当前仓库 HEAD 为 `01944cb05577ef53eba0e6147a0daa496702e38e`，最新提交增加工程记忆文档，没有改变产品代码。项目处于产品化阶段，受限软件能力与部分硬件 E2E 已通过，但整机产品证据链尚未完成。

当前工程事实源为 `CHARACTER_DOCK_PROJECT_STATE.md`、`CHARACTER_DOCK_DECISIONS.md`、`CHARACTER_DOCK_NEXT_TASKS.md`、`CHARACTER_DOCK_ENGINEERING_RULES.md` 和本文。旧版 `PROJECT_STATUS.md`、`NEXT_TASKS.md`、`DECISIONS.md` 保留历史记录；发生冲突时按本组 `CHARACTER_DOCK_*` 文档判断当前状态。

工程记忆任务开始时 tracked clean，只有 `.vscode/` 与 `firmware/character-dock-firmware/.vscode/` 未跟踪。五份工程记忆文档后来已在 `01944cb05577ef53eba0e6147a0daa496702e38e` 提交并推送；该提交仅包含文档。接手时必须重新核对 Git，不能把这个快照视为永远有效。

最近现场记录为 UNKNOWN、24V OFF、USB 拔出、APP 关闭，本轮未现场复核。历史恢复后发生过运动中窗口关闭，因此当前位置已重新 UNKNOWN。不能凭历史恢复 PASS 发送绝对 yaw。

## 阅读入口与事实裁决

1. 先读 `AGENTS.md` 及六份必读文档：`PROJECT_STATUS.md`、`ARCHITECTURE.md`、`PROTOCOL_V0.1.md`、`DECISIONS.md`、`NEXT_TASKS.md`、`PROTOCOL_V0.2.md`。
2. 再读 [工程宪章](CHARACTER_DOCK_ENGINEERING_RULES.md)、[状态快照](CHARACTER_DOCK_PROJECT_STATE.md)、[关键决策](CHARACTER_DOCK_DECISIONS.md) 和 [任务池](CHARACTER_DOCK_NEXT_TASKS.md)。
3. 核对实际 HEAD、工作区、当前代码与证据日期。旧文档中的 7ddc61e、correction 全部 PENDING、无自动序列、退出直接断连是早期阶段描述，不覆盖后续已完成事项。
4. wire contract 以冻结协议为准；实际实现状态以对应 checkpoint 代码与最新验收记录为准。冻结协议的历史 NOT IMPLEMENTED 描述不能拿来否认当前实现，也不能擅改协议来同步状态。
5. 若来源冲突且无法确认，记录矛盾并保持未确认 / 保守状态，交总工程裁定，不靠猜测宣布产品 PASS。

本组文档用于跨 Chat / Work / Codex / 负责人交接。复制报告不会生成新 E2 / E3 / E4 证据；缺原始资料须明确，不能由工程记忆页面授予 E5。

### 三层 Memory 阅读入口

| 层级 / 位置 | 阅读入口 | 职责 |
| --- | --- | --- |
| Root / `docs/` | 上述五份 `CHARACTER_DOCK_*` 文档；协议依据为 [Protocol V0.1](PROTOCOL_V0.1.md) 与 [Protocol V0.2](PROTOCOL_V0.2.md) | 产品目标、总工程决策、E0–E5、协议事实源与跨系统风险 |
| APP / `app/docs/` | [APP 状态](../app/docs/CHARACTER_APP_STATE.md)、[APP 决策](../app/docs/CHARACTER_APP_DECISIONS.md)、[APP 历史](../app/docs/CHARACTER_APP_HISTORY.md) | Electron、Coordinator、IPC、Renderer 与 APP 生命周期 |
| Firmware / `firmware/docs/` | [Firmware 状态](../firmware/docs/CHARACTER_FIRMWARE_STATE.md)、[Firmware 决策](../firmware/docs/CHARACTER_FIRMWARE_DECISIONS.md)、[Firmware 历史](../firmware/docs/CHARACTER_FIRMWARE_HISTORY.md)、[Firmware 交接](../firmware/docs/CHARACTER_FIRMWARE_HANDOVER.md) | Motion Controller、Observer、Feedback、Executor 与 Firmware 生命周期 |

Root 是最高裁决层；APP / Firmware Memory 记录各自子系统事实，不得覆盖 Root 产品决策、证据规则或冻结协议。先读 Root，再按任务读取对应子系统 Memory；更新归属见工程宪章的文档更新规则。

## 已完成能力及证据边界

| 能力 | 已完成范围 | 保留缺口 |
| --- | --- | --- |
| yaw Firmware / Motion / Protocol / Observer | 有限 RMT、controller / feedback reference、fresh endpoint verify、唯一 terminal 与 Stop ownership | 无产品精度、VM sense、hardware wrap 或多轴承诺 |
| APP / Action Engine / Orchestration | typed 控制、单 Coordinator、显式 Demo、completed/true 后继门控、取消阻断 future steps | 不支持未经授权的新动作或自动恢复 |
| 正常 Look Demo 与 correction | 三笔 yaw completed/true、用户方向 / 平顺性确认；正反向两个正常纠偏分支 HW PASS | 异常与其它边界未验收，正常演示不是稳定性证据 |
| Active Stop | Stop ACK 与原 stopped/false terminal 分离、人员确认停住且无后续回中、UNKNOWN 锁定 | 最终 Demo UI 文字未现场直接观察；其它时序需单独证据 |
| Shutdown / observability | 软件共享清理、预算与实际消息日志已实现 | Active Window Close 完整协议闭环仍 NEEDS_REVIEW |
| Link Loss | 软件处理与资源 ownership 修复通过；空闲 USB 拔除有限 HW PASS | 持续供电 / 运动中断线、异常反馈仍 PENDING |
| Position Recovery UX | 明确状态、UNKNOWN 锁定、恢复说明；既有总工程 UX 子阶段产品批准 | 说明不执行恢复，Position Reference 通用产品流程仍未收口 |
| 用户方向 | `looking-left` / +45° 显示“向右看”，0°显示“回到正前方” | 最新文案 / 动态状态人工 GUI 证据仍有限 |

完整 E2 / E3 / E4 验收矩阵、历史计数与风险见状态页。历史 APP 257/257 不是本 HEAD 的本轮重跑结果。

## 最容易犯的错误

- 把代码完成、测试全绿、tracked clean 或已提交当成产品完成。
- 把 Connect 当 Position Valid、Ping 当 Reference Established、Observer 当 Mechanical Zero、Stop ACK 当 Physical Stop。
- 根据“向右看”去反转 DIR / yaw 符号或改 +45°，破坏已冻结的角色 / 用户坐标映射。
- UNKNOWN 时点击或自动发送 0°作为恢复；把 APP 重启、重连或 Observer 健康当作可信重建。
- 只看到 Electron 退出 / transport close / cleanup confirmed 就清除未知运动风险；丢失链路后固件可能仍运动。
- 把最新日志增强用于追认过去未取得的协议消息；把离线 GUI、fake transport 或 software pulse ledger 当成完整物理证据。
- 用早期“correction 尚未触发”覆盖后来两个正常分支 PASS，或把两个 PASS 扩大为全部异常分支通过。
- 把 protocol 范围当机械安全范围，把临时阈值、磁铁安装与 session reference 当产品精度 / 绝对零位。

## 不允许擅自推翻的决定

方向映射、UNKNOWN 禁止自动恢复、V0.1 / V0.2 冻结、ACK / terminal 分离、completed/true 后继门控、单 active Coordinator、不 queue / replace、不用固定 timer 判完成，均需保持。

observer 的诊断 reference 与 controller / feedback reference 分离；不加入 YC2 global scale correction；prototype 参数不冒充产品参数。ESP-IDF v5.5.5 / esp32s3 与硬件接口未经明确授权不改。完整说明与来源见关键决策页。

## 后续推进方式

只按已有任务池推进：先 Position Reference 产品流程，再 Window Close 完整协议闭环，再长时间稳定性验证；Wrap / Multi-turn、DOWNLOAD 根因和异常分支继续保留。任务池不是本轮实施授权，不扩大为新功能开发计划。

每次由总工程明确选择一个小阶段，写清范围、证据、停止条件与硬件权限。先核对事实，再做获准工作；分别记录软件、自动化、GUI、硬件与产品结论。缺证据保留 NEEDS_REVIEW / PENDING，完成阶段后更新获准交接文档并停止。

未来获准实现任务按 [工程宪章](CHARACTER_DOCK_ENGINEERING_RULES.md) 的文档更新规则同步对应层级 Memory；旧状态 / 任务 / 决策文档仅保留历史记录，不能成为新的事实源。固件修改必须实际 build。保留用户已有文件与两处 `.vscode/`；commit / push / flash 均按明确授权执行。

**代码完成不等于产品完成。** 整机交付只有在总工程核对完整 E5 证据链并明确批准后成立。工程记忆文档已完成审核、提交并推送；后续按任务池推进产品化任务。
