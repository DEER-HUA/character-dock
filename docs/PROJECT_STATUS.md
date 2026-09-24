# Character Dock 项目状态

更新时间：2026-09-25

## 当前环境版本

- 操作系统：Windows
- ESP-IDF：v5.5.5
- 固件 target：esp32s3
- 真实硬件：ESP32-S3 revision v0.2
- Flash：16MB，工程配置已对齐
- PSRAM：8MB，已由 esptool 检测到；工程当前未启用 PSRAM，这是预期状态
- USB-UART：CH340
- 当前真机串口：COM4
- UART0：115200
- 单电机 bring-up 引脚：STEP GPIO4、DIR GPIO5、EN GPIO6（EN 低有效）
- TMC2209：standalone STEP/DIR，VM 约 24V，VIO 3.3V，与 ESP32 共地；VM/GND 附近有外部电解电容；VREF 实测 1.21V；PDN/CLK 接 GND，USART 未使用
- TMC2209 当前实测配置：MS1、MS2 均为 HIGH，1/16 microstep
- 电机：42BYGH34-401A，1.8° full step，200 full steps/rev
- 实测绕组：黑-红约 2.4Ω，绿-蓝约 2.4Ω，其余组合 OL；实际相线为 M1A=黑、M1B=红、M2A=绿、M2B=蓝
- Python：ESP-IDF 环境内 Python 3.12.0 可用
- CMake / Ninja：可用
- Xtensa ESP32-S3 工具链：可用
- 当前固件工程：`D:\Des_Pet\firmware\character-dock-firmware`

## 当前已完成

- Motion Protocol V0.1 已完成最终修订并冻结到 `docs/PROTOCOL_V0.1.md`。
- 已在 `docs/DECISIONS.md` 记录 Motion Protocol V0.1 的关键决策，后续 Agent 不得随意推翻。
- 已在 `D:\Des_Pet` 建立单仓库 monorepo Git 基线。
- 已建立根目录 `.gitignore`，忽略 ESP-IDF build、Node 依赖、Electron/Vite 构建产物、Python 缓存、系统临时文件、IDE 临时文件和日志。
- 已创建 `app` 和 `hardware` 目录占位，当前业务代码仍只在 `firmware` 和 `docs` 中。
- 已从 ESP-IDF 官方 `hello_world` 示例正规化为 Character Dock 固件工程。
- 顶层项目名已改为 `character_dock_firmware`。
- 固件入口已整理为 `main/app_main.c`。
- 启动日志已包含：
  - `Character Dock firmware starting`
  - `target esp32s3`
  - `firmware version 0.1.0`
- 已建立 `components` 目录，并创建以下模块骨架：
  - `serial_transport`
  - `protocol`
  - `motion_controller`
  - `safety_manager`
  - `status_reporter`
- 已实现第一版最小串口协议：`ping -> pong`。
- 已明确第一版串口 framing：NDJSON，一条 JSON 一行，以 `\n` 结束。
- `serial_transport` 和 `protocol` 已完成职责拆分：
  - `serial_transport` 只负责串口收发和按行组帧。
  - `protocol` 只负责解析消息内容和生成响应字符串。
  - `app_main` 只负责初始化、循环读取、调用协议层、发送响应。
- 已使用 ESP-IDF 自带 `json` 组件中的 cJSON 解析 JSON。
- Checkpoint A 已完成：协议基础设施已与冻结文档的 512 bytes JSON 正文上限对齐。
- 当前固件代码中的串口 JSON 正文最大长度为：`SERIAL_TRANSPORT_MAX_JSON_LENGTH = 512`。
- 当前固件代码中的串口行 buffer 为：`SERIAL_TRANSPORT_LINE_BUFFER_SIZE = 513`，用于容纳 512 bytes JSON 正文和 C 字符串结束符 `\0`。
- 当前协议响应 buffer 为：`PROTOCOL_BUFFER_SIZE = 513`。
- `seq` 基础校验已对齐为整数且范围 0 到 2147483647。
- `motion_id` 基础校验函数已准备，规则为 1 到 32 ASCII bytes，且只允许 `A-Z`、`a-z`、`0-9`、`_`、`-`、`.`。
- `serial_transport` 已能向上层返回消息过长状态，由上层调用 `protocol` 生成 `message_too_large` 错误响应。
- 超长串口输入会被丢弃到下一个 `\n`，不会无限增长。
- 已完成 Checkpoint A 嵌入式代码审查与最小修复。
- `serial_transport` 已区分：暂时无数据、正在组帧、完整帧、超长帧、读取错误。
- `app_main` 已避免对每个已接收字节额外固定延时，只在无数据或读取错误时短暂让出 CPU。
- `protocol` 已使用 cJSON 严格解析 JSON，并拒绝非对象 JSON 根节点。
- 16MB Flash 配置已对齐 N16R8 真实硬件。
- ESP32-S3 第一次真机 bring-up 已完成。
- `idf.py build` 已在当前工程成功执行。
- `idf.py -p COM4 flash` 已成功执行。
- 真机 boot 正常，无 panic / Guru Meditation / brownout / reboot loop。
- UART0 / CH340 / COM4 已验证可用。
- PC -> ESP32 UART RX 已验证成功。
- ESP32 -> PC UART TX 已验证成功。
- 真机 `ping seq=1 -> pong seq=1` 已验证成功。
- 真机 `ping seq=2 -> pong seq=2` 已验证成功。
- `ping/pong` 已从“编译验证”升级为“真机验证通过”。
- 当前 ESP_LOG 与协议 JSON 共用 UART0 / CH340 / COM4。
- 临时单电机 TMC2209 STEP/DIR bring-up 已完成真机验证；当前固件保留一次性 bring-up 代码，不是正式 motion controller。
- 1/8 microstep 对照：每方向 400 pulses，accel/cruise/decel 为 100/200/100，速度 80 -> 250 -> 80 pps；正反向各约 1/4 圈，加减速降低启停冲击，运行仍有轻微沙沙/电磁颗粒感。
- 1/16 microstep 对照：每方向 800 pulses，accel/cruise/decel 为 200/400/200，速度 160 -> 500 -> 160 pps，STEP HIGH 10 us，按速度计算 pulse 周期；正反向使用同一 profile。
- 1/16 对照的真实结果：运动正常，启动、运行、减速/停止基本听不到声音，静音表现明显优于 1/8；当前记录为单电机 bring-up 的“已真机验证候选基线”，不是最终产品参数。
- bring-up 启动等待已改为 10 秒，日志每 2 秒提示一次：10 / 8 / 6 / 4 / 2 秒；等待期间 EN 保持 HIGH、STEP 保持 LOW。
- 绕组排查结论：按黑/绿、红/蓝分相时出现明显“噔噔”振动；DIR 电平能从 0V 切换到 3.3V。改为黑/红一相、绿/蓝一相后正反转恢复正常，异常抖动和明显噪声消失。电机相线以电阻实测为准，不以卖家颜色资料为准。

## 当前未完成

- 未在固件代码中实现 Motion Protocol V0.1 的 `motion` / `ack` / `status` / `stop` / `home` 闭环。
- 未实现虚拟 yaw / pitch / roll 状态。
- 未实现 `motion` 请求处理。
- 未实现 `ack` 响应。
- 未实现 `status` 响应。
- 未实现 motion 场景下的完整 `error` 校验闭环。
- 未实现 `stop` 请求处理。
- 未实现 `home` 请求处理。
- 临时 bring-up 代码使用 `esp_rom_delay_us()` 阻塞产生 STEP 脉冲；尚未实现正式 `motion_controller`。
- 尚未验证带负载运动、多轴运动、长期运行、homing 或 TMC UART。
- 尚未确定传感器及 homing 方案。
- 未修改 Electron 桌面端。

## 当前正在进行

- 当前单电机 STEP/DIR bring-up 与 1/16 静音对照已按用户报告通过真机验证。
- 当前没有正在进行的功能开发任务；bring-up 仍为临时代码，下一阶段范围待用户决定。
- 不据此选择传感器/homing 方案，也不自动开始正式 `motion_controller`。

## 已验证：构建与代码

- ESP-IDF 5.5.5 编译流程。
- 固件 target：`esp32s3`。
- CMake / Ninja / link 流程。
- `protocol` / `serial_transport` 代码结构。
- 512 bytes JSON 正文、513 bytes C buffer、超长帧丢弃恢复等静态边界逻辑。

## 已验证：真实硬件

- ESP32-S3 revision v0.2 真机启动。
- 16MB Flash 配置与真机一致，未出现 flash size mismatch。
- `idf.py -p COM4 flash` 真机烧录。
- USB-UART：CH340。
- UART0 / COM4 / 115200 真机通信。
- ESP_LOG 与协议 JSON 当前共用 UART0 / COM4。
- `ping seq=1 -> pong seq=1` 真机验证。
- `ping seq=2 -> pong seq=2` 真机验证。
- 单电机 TMC2209 standalone STEP/DIR 正反转。
- STEP GPIO4、DIR GPIO5、EN GPIO6；EN 低有效；启动安全等待阶段 GPIO6/TMC EN 实测约 3.28V。
- TMC2209 VM 约 24V、VIO 3.3V、与 ESP32 共地，PDN/CLK 接 GND、USART 未使用；MS1/MS2 均为 HIGH，对应当前 1/16 microstep 实测。
- 电机绕组和相线：黑-红约 2.4Ω、绿-蓝约 2.4Ω、其余组合 OL；M1A=黑、M1B=红、M2A=绿、M2B=蓝。
- 1/8 与 1/16 A/B 对照的角度、脉冲数、速度曲线及声音结果，详见“当前已完成”。

## 尚未验证

- 512-byte 真机串口收发。
- 超长帧真机恢复。
- 带负载、多轴、长期运行。
- homing 及传感器方案。
- TMC UART。
- PSRAM 功能启用与运行时使用。
- 1/16 候选参数作为最终产品参数的适用性。

## 最近一次成功 build/test

- 时间：2026-09-25
- 工程目录：`D:\Des_Pet\firmware\character-dock-firmware`
- 最近执行：
  - `idf.py build`
  - 用户报告的单电机 1/8 与 1/16 microstep A/B 真机测试
  - 此前已独立完成的真机 boot / monitor / ping-pong 验证（2026-09-12）
- 结果：
  - build 成功，构建末尾出现 `Project build complete.`；此结果仅代表编译/链接成功。
  - ESP32-S3 启动和 `seq=1`、`seq=2` ping/pong 的真机结果来自此前独立硬件验证。
  - 单电机与 1/16 A/B 的真机结果来自用户报告；本次 checkpoint 不执行 flash 或 monitor。

## 最近一次 Git checkpoint

- 时间：2026-09-25
- Git 根目录：`D:\Des_Pet`
- 最近一次已提交 checkpoint：`a1db772 test(firmware): verify ESP32-S3 ping pong on hardware`
- 远程仓库：`origin` 已配置为 `https://github.com/DEER-HUA/character-dock.git`
- 当前 `main` 与 `origin/main` 指向 `a1db772`；本次工作区改动尚未提交

## 已知问题

- 当前固件工程中仍保留 ESP-IDF 示例遗留文件名 `pytest_hello_world.py` 和示例 README 内容，尚未整理为 Character Dock 专用说明。当前不影响构建，本次 Git 基线阶段不修改业务文件。
- ESP-IDF 输出提示 `esp_blockdev` 目录没有 `CMakeLists.txt`，该提示来自当前 ESP-IDF 安装内容，目前不影响构建。
- 当前 `motion_controller` 和 `safety_manager` 只是规划模块骨架，尚未接入运行逻辑。
- 当前 ESP_LOG 与协议 JSON 共用 UART0 / COM4。基础 ping/pong 已验证可用；后续桌面端联调时需要注意日志和协议数据混在同一串口输出中。
- PSRAM 8MB 已由 esptool 检测到，但工程当前未启用 PSRAM，也没有任何 PSRAM 业务逻辑。

## 下一步

等待用户确定下一阶段范围。单电机 1/16 profile 只作为经真机验证的候选基线；负载、多轴、长期运行、homing 及传感器方案仍待验证或决定，不自动开始正式 motion controller。

## 当前禁止事项

当前限制：

- 现有 GPIO/TMC2209 控制仅用于临时单电机 bring-up，不扩展成正式 motion controller。
- 未经用户确认，不增加传感器/homing、多轴或长期运行功能。
- Wi-Fi / BLE
- OTA
- AI
- Electron 端代码修改
- 擅自扩展 motion 协议
- 擅自改变既定协议字段
- 擅自改变 ESP-IDF 版本或 target
