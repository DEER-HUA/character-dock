# Character Dock 下一步任务

更新时间：2026-10-08

当前 Desktop Protocol V0.2 implementation / core yaw E2E：**DONE**。57/57 tests、typecheck、build、diff-check PASS，最终限定 review NO BLOCKER；用户确认核心 yaw lifecycle 真机 E2E PASS。

AS5600 yaw encoder standalone bring-up 与正式固件 yaw observer V1：**DONE**。Observer 软件 106/106 host tests、build、diff-check PASS；Hardware Observer Gate A/B/C/D 修复后均 PASS。硬件 wrap-around 未验证；observer 继续只读，当前由 controller 消费 cache 实现反馈，observer 本身不作控制裁决。

AS5600 observer V1 checkpoint 为 `f93bc27`。Yaw Startup Reference Semantics V1 已通过 119/119 host tests、ESP-IDF build 与 SR-1。Yaw Characterization V2 基于稳定 HEAD `f85e8ec` 完成 Energized Reference 的 12 笔数据采集，状态 **YC2_DATA_PASS**；observer 仍 READ-ONLY。

## 当前主任务：Desktop / Action Engine feedback-gated yaw integration

| 状态 | 任务 | 验收标准 |
| --- | --- | --- |
| DONE | Startup Reference Semantics V1 软件与 SR-1 | 119/119 host tests、build PASS；首次 target=0 建立 energized reference，同 session +45°完成400 pulses；SR1_PASS |
| DONE | Yaw Characterization V2：Energized Reference | 12笔动作、A/B重复性、回零、方向差异与拟合数据归档；YC2_DATA_PASS，不输出校准参数 |
| DONE | Yaw Closed-loop V1 架构与软件实现 | finite primary/verify/bounded correction/reverify；APP及冻结协议不变，不加入YC2 scale |
| DONE | 闭环 deadline/ownership P1 软件修复 | 统一锁内 fresh clock 裁决 reference/burst/phase/completion；now>=deadline 原子取得 timeout/CLEANUP，旧worker不能继续推进；新增25项确定性回归 |
| DONE | 闭环软件回归与 build | 194/194 host tests PASS；ESP-IDF v5.5.5 build PASS，bin 277,216 bytes；diff-check PASS，仅软件证据 |
| DONE | P1 atomic deadline 修复最终只读 re-audit | PRE_HARDWARE_CL1_PASS；deadline与推进在同锁线性化，now>=deadline由timeout取得ownership |
| DONE | CL1-HW-GATE-1 feedback-gated completion | 首次0 reference/feedback verify通过；+15 primary 133，measured14.766°、error+0.234°，completed/true、current_steps=133 |
| DONE | CL1-HW-GATE-2 primary feedback verification | 首次0 feedback reference通过；+45 primary 400，measured45.176°、error−0.176°，completed/true、current_steps=400；无correction触发，状态NEEDS_REVIEW而非失败 |
| TODO | Bounded correction hardware gate | 等待自然触发或单独设计验收；不得降低阈值、加入scale/offset或随机重复运动；Pre-PCB Freeze前关闭 |
| TODO | Desktop / Action Engine integration | 让现有客户端和角色动作使用feedback-gated yaw生命周期；冻结Protocol V0.2不变，correction pending不阻塞集成 |
| TODO | Feedback阶段 Stop/failure边界验收 | 分别规划reference、primary、verify、correction与reverify期间的Stop和故障响应 |

稳定 HEAD 为 `eff8c38`；当前工作区含已验证但尚未提交的Closed-loop V1。软件、PRE_HARDWARE与feedback-gated completion硬件均PASS；bounded correction硬件仍PENDING。无VM sense，固件不能确认24V掉电/恢复；100ms及反馈阈值为prototype provisional值；hardware wrap和产品精度校准未完成。磁铁/AS5600几何精修推迟至PCB+3D阶段，不增加global scale correction。

状态标记只使用：

- `TODO`
- `DOING`
- `DONE`
- `BLOCKED`

## 当前任务列表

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

## 最近 checkpoint

| 状态 | 任务 | 验收标准 |
| --- | --- | --- |
| DONE | 提交 yaw motion、transaction generation race 修复及 Action Engine Phase 1 checkpoint | 稳定 HEAD `6698823` 已包含 Action Engine Phase 1；不代表 V0.2 已实现 |

## 当前 checkpoint 待整理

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

验收边界：yaw 仍是无 encoder/homing 的 open-loop session estimate。reconnect/Ping 保留 uncertainty 已由软件测试验证，本轮未再单独硬件复验；未做真实 execution_timeout 或 device_fault / RMT / GPIO / EN / TMC 故障注入；pitch/roll 未验证，Action Engine Phase 2 未实现。

## 暂不开始的任务

| 状态 | 任务 | 原因 |
| --- | --- | --- |
| BLOCKED | 实现 Motion Protocol V0.1 虚拟三轴状态 | 等待用户明确确认进入下一阶段 |
| BLOCKED | 实现 home ack、status、home 与完整运行时 error 逻辑 | motion/stop ack 已接入；其余等待用户安排，位置未知/忙碌等语义需先决定 |
| BLOCKED | 确定传感器与 homing 方案 | 尚未完成系统需求评估，由用户后续决定 |
| BLOCKED | Electron 端串口对接的产品化完善 | 进入端到端阶段前先确认桌面端现状与本阶段范围；不阻止按最小范围开展联调 |
