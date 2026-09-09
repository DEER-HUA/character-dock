# Character Dock 下一步任务

更新时间：2026-09-09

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
| TODO | 等待 ESP32-S3 开发板到货后执行真机 bring-up | 执行 `build -> flash -> monitor -> ping/pong` |
| TODO | 真机烧录当前固件 | ESP32-S3 能成功烧录 `character_dock_firmware.bin` |
| TODO | 真机串口验证 `ping -> pong` | 发送 `{"type":"ping","seq":1}\n` 后收到正确 `pong` |
| TODO | 记录真机串口测试信息 | 写明 COM 口、波特率、发送内容、返回内容、是否稳定 |
| TODO | 根据真机验证结果更新状态文档 | `PROJECT_STATUS.md` 和 `NEXT_TASKS.md` 反映真实测试结果 |

## 暂不开始的任务

| 状态 | 任务 | 原因 |
| --- | --- | --- |
| BLOCKED | 控制真实 motion 硬件 | 当前只允许虚拟三轴状态，禁止真实硬件控制 |
| BLOCKED | 实现 Motion Protocol V0.1 虚拟三轴状态 | 用户要求当前阶段停止在 Checkpoint A，等待 ESP32-S3 实物 |
| BLOCKED | 实现 `ack` / `status` / `stop` / `home` / `error` 最小逻辑 | 等待用户明确重新进入 Checkpoint B / C |
| BLOCKED | 控制步进电机 | 需要先确定驱动芯片、供电、电机、接线、限位/回零方案 |
| BLOCKED | 绑定 GPIO | 需要硬件接线方案确认 |
| BLOCKED | Electron 端串口对接 | 当前用户要求本阶段只处理固件和交接文档 |
