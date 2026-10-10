# Character Dock 后续任务池

建立日期：2026-10-10（Asia/Shanghai）。任务池最初基线 HEAD：`1267505baff1a2fae3c22c0fe4a39e4ef38566d2`；当前仓库文档 checkpoint：`01944cb05577ef53eba0e6147a0daa496702e38e`。

当前工程判断与事实来源为 `CHARACTER_DOCK_PROJECT_STATE.md`、`CHARACTER_DOCK_DECISIONS.md`、`CHARACTER_DOCK_NEXT_TASKS.md`、`CHARACTER_DOCK_ENGINEERING_RULES.md` 和 `CHARACTER_DOCK_HANDOVER.md`。旧版 `PROJECT_STATUS.md`、`NEXT_TASKS.md`、`DECISIONS.md` 仅保留历史记录；冲突时以本组 `CHARACTER_DOCK_*` 文件的当前状态为准。

本页仅保存用户指定优先级和既有未决任务，不启动开发、实验或新功能规划。任务池不代表 Git、连接、运动或硬件授权。历史验收与风险以 [状态快照](CHARACTER_DOCK_PROJECT_STATE.md) 为入口，判断规则以 [工程宪章](CHARACTER_DOCK_ENGINEERING_RULES.md) 为准。

## 本轮任务状态

`CHAR_PROJECT_MEMORY_FOUNDATION`：五份工程记忆文档已审核，并于 `01944cb05577ef53eba0e6147a0daa496702e38e` 提交、推送。未修改代码、协议或 motion 参数，也未执行 flash / 硬件操作。本任务已完成。

## 当前优先级

| 优先级 | 任务 | 当前状态 / 缺口 | 后续审核所需边界 |
| --- | --- | --- | --- |
| 1 | Position Reference 产品流程 | TODO；UNKNOWN 锁定与说明已存在，UX 子阶段已获既有总工程批准；通用产品流程未收口 | 明确连接、运动权限、参考与 mechanical zero 的区别；记录何时可建立可信参考及失败保持 UNKNOWN 的条件；实际恢复证据独立取得，不用 Connect / Ping / Observer 自动解除锁定 |
| 2 | Window Close 完整协议闭环 | NEEDS_REVIEW；软件 Shutdown / observability 已完成，历史人员观察停止，但原始协议证据不足 | 经独立授权取得实际 trigger / motion identity、Stop TX/ACK、原匹配 terminal、Coordinator 最终状态及 disconnect / 预算结果；现场停止另行记录，协议 confirmed 不替代物理证据 |
| 3 | 长时间稳定性验证 | TODO；少量 Demo / correction PASS 不提供长期与负载证据 | 由总工程先明确时长、次数、工况与停止判据，再取得真实运行记录；异常与未覆盖工况明确，不能由短时正常外推产品可靠性 |

顺序来源为本轮用户指定；本页不选定实现方案、增加恢复按钮、扩充协议或设定新 motion / 产品参数。一次只推进总工程明确授权的小阶段。

## 保留任务：不遗漏、不自动实施

| 任务 | 状态 | 已有边界 / 证据缺口 |
| --- | --- | --- |
| Wrap / Multi-turn | PENDING / NOT VERIFIED | AS5600 RAW 跨界与多圈真机未验收；host unwrap 不证明硬件，协议角度范围不授权机械多圈运行 |
| DOWNLOAD 根因 | PENDING | 偶发启动进入 DOWNLOAD 的根因未确定；保留真实 boot / 现场信息，不预设归因或擅改配置 |
| Link Loss 异常分支 | PENDING（已通过范围除外） | 空闲、24V OFF 的 USB 拔除组合事件有限 PASS；持续供电纯通信断线、运动中断线与其它分支仍缺真机证据 |
| correction 边界 / 失败 / 不收敛 | PENDING（两个正常分支除外） | 正反向正常 correction / reverify 已 HW PASS；超限 / 失败及其它分支仍待验收，Pre-PCB Freeze 前复核 gate，不改阈值制造通过 |
| 异常反馈及执行 / 清理故障 | PENDING | host 注入不替代真实传感器失效、GPIO / RMT / EN / 驱动故障隔离验证；不假称物理停止 |
| 用户方向文案历史 GUI 确认 | 已关闭（历史确认范围） | 来源为 `CHAR_PRODUCT_LOOK_DEMO_USER_DIRECTION_COPY_FIX` 的 E3 历史确认：“向右看 / 回到正前方”；不表示当前 HEAD 重新验收，不再列为 PENDING |
| dynamic looking-left / looking-center 视觉人工验收 | PENDING | 动态 cue / 位移已有 E2，仍缺独立人工 GUI 验收；文案历史确认不替代动态视觉证据 |
| Active Stop / Link Loss 最终 GUI 状态确认 | PENDING | 既有离线 GUI 及自动化范围保留；真实事件后的最终状态仍待人工确认，不绕过 UNKNOWN 为截图执行动作 |
| B1/B2 真 UART 输入边界复验 | PENDING | 15 项 host 测试已过，raw NUL / 正文 CR / CRLF / 512-byte 边界物理 UART 仍需独立验证 |
| VM sensing、EN 产品策略及产品精度 / 几何风险 | 未收口，保留风险 | 无 VM sense；阈值为 provisional，磁铁几何精修沿用 PCB / 3D 阶段决定；本轮不设计或实现方案 |

pitch / roll、多轴、homing、TMC UART、Wi-Fi / BLE、OTA 与 AI 不因本任务池获得开发授权。既有禁止事项继续有效，不另起新功能路线。

## 启动与收口规则

当前保守状态为 UNKNOWN；最近供电 / APP 状态只是既有现场记录，本轮没有实时复核。未来恢复、连接或动作须由总工程明确安排，不能直接沿用历史 trusted session。

每个获准任务先确定 HEAD、修改范围、证据等级和验收条件。结论分别记录软件、E2 自动化、E3 GUI、E4 硬件与 E5 产品证据；没有原始资料就保留未确认。完整协议消息必须来自真实运行，不能用 ACK、日志增强、超时或进程退出补造 terminal。

完成小阶段后更新获准状态与任务文档，列明剩余风险并停止，等待总工程审核。只有明确产品批准才能关闭相应产品范围，不能用代码或测试完成替代。当前最高优先级仍为 Position Reference 产品流程。
