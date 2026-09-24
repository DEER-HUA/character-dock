# Character Dock 下一步任务

更新时间：2026-09-25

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
| TODO | 由用户确定下一阶段任务 | 不预设传感器/homing 方案，不自动实现正式 motion controller |

## 暂不开始的任务

| 状态 | 任务 | 原因 |
| --- | --- | --- |
| BLOCKED | 实现正式 `motion_controller` | 等待用户确认下一阶段范围；当前代码仍是临时单电机 bring-up |
| BLOCKED | 实现 Motion Protocol V0.1 虚拟三轴状态 | 等待用户明确确认进入下一阶段 |
| BLOCKED | 实现 `ack` / `status` / `stop` / `home` / `error` 最小逻辑 | 等待用户明确重新进入 Checkpoint B / C |
| BLOCKED | 确定传感器与 homing 方案 | 尚未完成系统需求评估，由用户后续决定 |
| BLOCKED | Electron 端串口对接 | 等待用户安排桌面端与固件端联调阶段 |
