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
| TODO | 真机烧录当前固件 | ESP32-S3 能成功烧录 `character_dock_firmware.bin` |
| TODO | 真机串口验证 `ping -> pong` | 发送 `{"type":"ping","seq":1}\n` 后收到正确 `pong` |
| TODO | 记录真机串口测试信息 | 写明 COM 口、波特率、发送内容、返回内容、是否稳定 |
| TODO | 根据真机验证结果更新状态文档 | `PROJECT_STATUS.md` 和 `NEXT_TASKS.md` 反映真实测试结果 |

## 暂不开始的任务

| 状态 | 任务 | 原因 |
| --- | --- | --- |
| BLOCKED | 实现 `motion` 协议 | 需要先完成真机串口基础验证 |
| BLOCKED | 控制步进电机 | 需要先确定驱动芯片、供电、电机、接线、限位/回零方案 |
| BLOCKED | 绑定 GPIO | 需要硬件接线方案确认 |
| BLOCKED | Electron 端串口对接 | 当前用户要求本阶段只处理固件和交接文档 |
