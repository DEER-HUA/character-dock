# Character Dock 关键工程决策

建立日期：2026-10-10（Asia/Shanghai）。基线 HEAD：`1267505baff1a2fae3c22c0fe4a39e4ef38566d2`。

本文件汇总既有冻结决定和本轮明确的工程记忆规则，来源为 [DECISIONS.md](DECISIONS.md)、冻结协议、当前源码与用户本轮要求。没有新协议、motion 参数或硬件决定。改变冻结事项必须先由总工程明确批准；文案或测试需要不能作为隐式授权。

## D1：方向定义与用户文案冻结

桌宠安装方式：**正面朝用户**。因此 **角色自身左 = 用户看到右**。

| 层次 | 冻结映射 |
| --- | --- |
| 内部状态 | `looking-left` |
| 内部动作 | `look_left` / Look Left |
| 角度 | yaw `+45°` |
| 用户显示 | **向右看** |
| Renderer 表达 | 箭头朝屏幕右侧，`translateX(+16px)` |
| 回中内部状态 / 动作 | `looking-center` / `look_center` |
| 回中角度 / 用户显示 | 本次可信 session `0°` / **回到正前方** |

现有 Look 动作速度 18 deg/s 保持不变。用户显示以面对桌宠时的观察方向描述，内部仍采用角色自身方向语义。历史正 yaw 的用户视角右转与此映射一致。

**禁止未来因为视觉文案问题修改 DIR、yaw 符号、电机方向或 motion 语义。** 不改内部状态名、ActionEngine 目标或速度来修正屏幕文字。回到正前方只是回可信 session 参考，不是机械绝对零点校准；屏幕 cue 与硬件请求同一 logical start 不保证帧级 / 物理同步。

来源：既有 2026-10-09 方向决定、`43eaaa3` 视觉对齐及当前 HEAD `1267505` 中文文案修正。动态视觉当前只有该阶段自动化证据，人工 GUI 缺口见状态页。

## D2：UNKNOWN 规则冻结

UNKNOWN 状态禁止：

- 自动回中，包括把 target=0 当恢复手段。
- 自动校准或重新定义可信零点。
- 自动恢复可信，包括由 Connect、Ping、Observer 健康、idle、APP 重启或成功关闭 transport 清除 UNKNOWN。

零 / 非零绝对 yaw 在 UNKNOWN 下均不得绕过权限锁定。已接受 motion 在正常连接和运行流程中必须保持 pending，并等待合法 terminal 结算；只有既有异常路径（例如断线、请求超时或 Shutdown cleanup fallback）导致无法取得合法 terminal 时，才允许将结果记为 unknown / unconfirmed，不能伪造 completed / stopped / position_valid。Shutdown cleanup 摘要中的 unconfirmed 不替代原 motion terminal。

首次 boot 的 UNREFERENCED 可在获准 accepted motion 的 lazy-arm 流程中建立新 session reference；这不等于在同一 session 的 UNKNOWN_LOCKED 内自动恢复。新 boot 初始化也不单独证明机械正前方或产品参考可信。历史人员完全断电摆正再冷启动的恢复通过，仅代表当次受限流程。

当前恢复 UX 是说明与锁定界面，不执行恢复、校准、重试或自动回中。通用 Position Reference 产品流程仍待总工程收口。

## D3：协议与生命周期冻结

[Protocol V0.1](PROTOCOL_V0.1.md) 与 [Protocol V0.2](PROTOCOL_V0.2.md) 均 FROZEN；不得因工程记忆或实现方便修改 wire contract。NDJSON、UTF-8、snake_case、512-byte 正文上限等沿用正式协议，不在本文件重新定义。

motion ACK 仅 accepted；正常 motion 等匹配合法 `motion_result`。Stop ACK 属于 Stop 自己的 seq，原 motion terminal 以原 seq + motion_id 匹配；ACK 不结算原 motion，也不代表物理停止。正常 position-dependent 后继只在 `outcome === 'completed' && positionValid === true`、当前 run 有效且未取消时推进。

无固定 motion completion timer，不用日志或 CSS transition 结算动作。V0.2 不提供历史 terminal 回放或自动重连恢复；链路失效后的未知事务不能与新连接自动合并。未实现 home / status 不因协议文档存在而成为可用能力。

## D4：参考、反馈与精度边界

controller energized-session logical reference、独立 feedback reference、observer boot diagnostic reference 与机械物理零位是不同概念。启动 EN HIGH、STEP LOW、UNREFERENCED；首次 accepted yaw motion 才励磁，经过 provisional 100 ms settle 后提交 controller reference，再采集 feedback reference。

首次 target=0 不启动 primary STEP，仍须两个 reference 与 endpoint verify 成功。已有 reference 的 zero-delta 也必须 verify，不能由零 pulse 无条件宣称 completed。observer 自身保持只读采样，但 controller 消费 snapshot，反馈失败可影响 terminal 与位置可信。

成功 completed/true 由 fresh endpoint feedback verify 门控，不能仅凭 RMT pulses 完成。无 YC2 global scale correction；不加入比例 / offset 来补样机数据或制造测试通过。100 ms、反馈窗口、成功带及纠偏限额是 prototype provisional，不是产品最终参数。

无 VM sense、无机械绝对零位保证、无产品级角度精度承诺。磁铁 / AS5600 几何精修沿用推迟至 PCB / 3D 产品结构阶段的决定；硬件 wrap / multi-turn 未验收。

## D5：动作 ownership 与清理边界

Main 只有一个 CharacterActionCoordinator；人工 Look 与显式 Demo 共用单 active run，第二动作 reject，不 queue、不 replace、不自动启动。取消后禁止 future steps，正常 Demo 仅按用户显式点击运行。

Shutdown 沿用共享清理、同步冻结新动作及旧 Connect、必要 Stop 最多一次；5000 ms Stop / terminal 共同等待与 1000 ms disconnect 预算仍 provisional，不改变正常 motion 完成语义。

Link Loss 先撤销连接与位置可信，取消后续动作。串口 isOpen=false 不等于资源释放；关闭失败仍保留 ownership 与共享关闭 Promise。旧 port 的迟到结果不能污染新连接。清理成功不能消除此前 unknown motion 的物理停止未确认风险。

`confirmation_scope=protocol_and_transport_only` 仅表示协议与 transport。`physicalStopUnconfirmed` 不代表确定仍运动；正常退出也不是物理停止证据。不以新增 observability 追认历史缺失的 Stop / terminal。

## D6：验收结论不得扩大

正常正反向 correction / reverify 已在两个真机场景通过，不再写成“所有 correction 仍 PENDING”；其它超限、失败、异常与边界分支仍 PENDING。

空闲 USB 拔除 PASS 仅覆盖 24V OFF、无运动、通信中断且预计控制器同时掉电的组合事件。没有独立控制器失电电测，不扩展为纯通信断线、持续供电断线或运动中停止策略通过。

Active Window Close 仍 Partial / NEEDS_REVIEW：有人员物理观察，缺当次完整 Stop TX/ACK、原 motion terminal 和 Coordinator 最终快照。当前位置 UNKNOWN，历史恢复通过不能使其可信。

依照 [工程宪章](CHARACTER_DOCK_ENGINEERING_RULES.md) 使用 E0–E5；Codex 报告、自动化和 Git 状态不能升级为产品交付。既有 Position Recovery UX 产品批准是子阶段范围，不是整机 E5。

## D7：环境与本轮工作范围

沿用 ESP-IDF v5.5.5、ESP32-S3 target；未经明确授权不改环境版本、target、GPIO、驱动、协议或 motion 参数。当前仅 yaw，不因任务池记录而授权 pitch / roll、多轴、homing、Wi-Fi / BLE、OTA 或 AI。

本轮仅新增五份 `docs/*.md`，不改任何既有文件，不处理两处 `.vscode/`，不 commit / push / flash / 硬件操作。其它阶段的文档更新规则继续保留，本轮修改范围优先，不顺便同步旧文件。
