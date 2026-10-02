# Character Dock 项目状态

更新时间：2026-10-02

## 当前环境版本

- 操作系统：Windows
- ESP-IDF：v5.5.5
- 固件 target：esp32s3
- 真实硬件：ESP32-S3 revision v0.2
- Flash：16MB，工程配置已对齐
- PSRAM：8MB，已由 esptool 检测到；工程当前未启用 PSRAM，这是预期状态
- USB-UART：CH340
- 历史真机串口：COM4；本次 Desktop Device Console 实际枚举与 ping/pong 日志记录端口为 COM7（不写死在客户端）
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
- 已建立 `app` 和 `hardware` 目录；桌面客户端代码位于 `app`。
- 已在 `app` 初始化最小 Electron + React + TypeScript 桌面端骨架，划分 `src/main`、`src/preload`、`src/renderer`；`npm install` 和 `npm run dev` 成功，Windows 上实际启动了标题为 `Character Dock` 的 Electron 窗口。
- Electron BrowserWindow 已启用 `contextIsolation`、`sandbox`，并关闭 renderer 的 `nodeIntegration`；preload 只暴露 Device Console 的最小 IPC API。
- Desktop Device Console V0.1 已实现枚举串口、Connect、Ping/Pong、Disconnect、状态和设备日志；main 管理 `serialport`，renderer 只调用 preload API。
- 本次运行中的 Electron Console 日志记录 COM7 的真实 `ping seq=1 -> pong seq=1`，响应为 `device: character_dock`、`fw_version: 0.1.0`；已执行断开并确认状态恢复未连接。客户端唯一发送类型是 ping；日志也包含现有固件测试程序的 RMT 输出，不代表本次新增运动功能。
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
  - `app_main` 负责初始化、启动独立单轴测试任务、循环读取、调用协议层、发送响应；串口与协议只由 `app_main` 处理。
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
- 临时单电机 TMC2209 STEP/DIR bring-up 已完成真机验证；当前固件保留等价的一次性测试流程并改由 RMT 执行，不是正式 motion controller。
- 独立 `stepper_executor`：ESP-IDF v5.5.5 非 DMA RMT TX、`mem_block_symbols = 48`、每脉冲可变周期、固定 10 us STEP HIGH；当前仅实例化 yaw。根据用户 2026-10-02 真机报告，正反各 800 pulses（约 1/4 圈）、1/16 microstep、200/400/200 加减速、160 -> 500 -> 160 pps 均通过；当前测试条件下运动丝滑、无明显声音，与旧 `esp_rom_delay_us()` bring-up 表现一致。
- UART/Protocol 与 RMT 并发已按用户最新报告真机通过：5 对正反动作中发送 ping seq=1/2/3，三次均在对应 `RMT motion complete` 前返回 pong；示例约 10 ms 后 protocol 收到 ping 并立即响应。forward、reverse、下一次 forward 均成功，电机继续无明显声音、丝滑运行，无观察到卡顿。
- 单轴 `stop` / restart 已按用户 2026-10-02 报告通过真机验收：运动中发送 `{"type":"stop","seq":12}`，收到对应 `ack`；原 800-pulse 动作提前停止，日志确认 STEP LOW、EN 状态不变（保持励磁）。约 5 秒静止后只执行新的 80-pulse、160 pps 动作，动作正常；未观察到旧 transaction 恢复或重放，最后 cleanup 将驱动禁用。日志时间点和硬件观察记录见 `docs/DECISIONS.md`。
- 1/8 microstep 对照：每方向 400 pulses，accel/cruise/decel 为 100/200/100，速度 80 -> 250 -> 80 pps；正反向各约 1/4 圈，加减速降低启停冲击，运行仍有轻微沙沙/电磁颗粒感。
- 1/16 microstep 对照：每方向 800 pulses，accel/cruise/decel 为 200/400/200，速度 160 -> 500 -> 160 pps，STEP HIGH 10 us，按速度计算 pulse 周期；正反向使用同一 profile。
- 1/16 对照的真实结果：运动正常，启动、运行、减速/停止基本听不到声音，静音表现明显优于 1/8；当前记录为单电机 bring-up 的“已真机验证候选基线”，不是最终产品参数。
- bring-up 启动等待已改为 10 秒，日志每 2 秒提示一次：10 / 8 / 6 / 4 / 2 秒；等待期间 EN 保持 HIGH、STEP 保持 LOW。
- 绕组排查结论：按黑/绿、红/蓝分相时出现明显“噔噔”振动；DIR 电平能从 0V 切换到 3.3V。改为黑/红一相、绿/蓝一相后正反转恢复正常，异常抖动和明显噪声消失。电机相线以电阻实测为准，不以卖家颜色资料为准。

## 当前未完成

- Motion Protocol V0.1 仅已接入 `stop` 与其 ack；`motion` / `status` / `home` 及完整控制器闭环未实现。
- 未实现虚拟 yaw / pitch / roll 状态。
- 未实现 `motion` 请求处理。
- 未实现 motion/home 的 `ack` 响应；stop ack 已实现。
- 未实现 `status` 响应。
- 未实现 motion 场景下的完整 `error` 校验闭环。
- 桌面端 `move` 控制及桌面端到实体 yaw 的端到端联调尚未完成。
- 未实现 `home` 请求处理。
- 旧阻塞式、新 RMT 单轴 profile、UART/RMT 并发及 stop/restart 均已真机验证；尚未实现正式 `motion_controller`。
- 尚未验证带负载运动、多轴运动、长期运行、homing 或 TMC UART。
- 尚未确定传感器及 homing 方案。
- Electron 桌面端仅支持开发 Console 的串口/ping；电机命令及后续产品功能尚未实现。

## 当前正在进行

- 旧单电机 STEP/DIR bring-up 与 1/16 静音对照已按用户报告通过真机验证。
- 单轴 RMT executor 核心真机验收已完成，包含正反运动、加减速、运动期间 UART ping/pong、stop 与干净 restart。下一阶段记录为桌面端 -> Protocol V0.1 -> ESP32 -> yaw 单轴实体电机最小端到端联调；AS5600/位置反馈不是该阶段前置条件。
- Desktop Device Console V0.1 已完成；本次仅覆盖端口枚举、连接、ping/pong 和断开，不进入电机联调。
- 本轮未执行 flash/monitor，也未修改固件源码。真实硬件结果来自用户报告。

## 已验证：构建与代码

- ESP-IDF 5.5.5 编译流程。
- 固件 target：`esp32s3`。
- CMake / Ninja / link 流程。
- `protocol` / `serial_transport` 代码结构。
- 512 bytes JSON 正文、513 bytes C buffer、超长帧丢弃恢复等静态边界逻辑。
- 新 RMT executor、yaw 测试程序及 stop/restart harness 已通过 `idf.py build`；构建验证与下方用户报告的真机验收分别记录。
- 桌面端：`npm install` 成功；`npm run dev` 启动 Vite 与 Electron，Windows 窗口标题为 `Character Dock`。
- Device Console：`npm run typecheck`、`npm run build` 成功；Electron 实际运行验证 preload API、IPC 枚举 COM7、未连接时拒绝 Ping 和状态订阅。独立软件检查覆盖 UTF-8 分块、多行/CRLF、超长行恢复、seq/type 匹配、单个 Ping、timeout 保留连接及断开/error 清理。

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
- RMT 单轴正反各约 1/4 圈、1/16 microstep、160 -> 500 -> 160 pps 加减速，表现与旧阻塞式测试一致（用户报告）。
- RMT 运动期间 UART/Protocol ping seq=1/2/3 均及时返回对应 pong，全部早于该段 motion complete；正反运动无异常噪声或卡顿（用户报告）。
- RMT stop/restart 真机验收（用户报告）：stop seq=12 收到 ack；运动约 290 ms 后请求被接受，约 10 ms 后记录停止且 STEP LOW、EN 不变；原动作未跑完。保持静止约 5 秒后只执行新 80-pulse/160 pps 动作（约 9°），动作正常；无旧 transaction 重放，最终 cleanup 禁用驱动。

## 尚未验证

- 512-byte 真机串口收发。
- 超长帧真机恢复。
- 带负载、多轴、长期运行。
- homing 及传感器方案。
- TMC UART。
- PSRAM 功能启用与运行时使用。
- 1/16 候选参数作为最终产品参数的适用性。
- 逻辑分析仪下 STEP 时序与精确脉冲数测量。
- RMT sync manager 真机测试、DMA、pitch/roll、AS5600/位置反馈、homing 与 TMC UART。

## 最近一次成功 build/test

- 时间：2026-10-02
- 工程目录：`D:\Des_Pet\firmware\character-dock-firmware`
- 最近执行：
  - `git diff --check`
  - `idf.py build`
  - RMT 单轴运动、UART 并发、stop/restart 真机结果来自用户 2026-10-02 报告
- 结果：
  - build 成功，构建末尾出现 `Project build complete.`；这仅代表固件编译/链接通过，不替代真机验证。
  - ESP32-S3 启动和 `seq=1`、`seq=2` ping/pong 的真机结果来自此前独立硬件验证。
  - 单轴 RMT 基础运动、UART 并发、stop/restart 已由用户报告真机通过；本次 checkpoint 不执行 flash 或 monitor。

## 最近一次 Git checkpoint

- 时间：2026-10-02
- Git 根目录：`D:\Des_Pet`
- 最近一次已提交 checkpoint：`96090e7 feat(app): 初始化 Electron React 桌面客户端`
- 远程仓库：`origin` 已配置为 `https://github.com/DEER-HUA/character-dock.git`
- 当前 `main` 跟踪 `origin/main`；本次 Device Console 工作区改动尚未提交

## 已知问题

- 当前固件工程中仍保留 ESP-IDF 示例遗留文件名 `pytest_hello_world.py` 和示例 README 内容，尚未整理为 Character Dock 专用说明。当前不影响构建，本次 Git 基线阶段不修改业务文件。
- ESP-IDF 输出提示 `esp_blockdev` 目录没有 `CMakeLists.txt`，该提示来自当前 ESP-IDF 安装内容，目前不影响构建。
- 当前 `motion_controller` 和 `safety_manager` 只是规划模块骨架，尚未接入运行逻辑。
- 当前 ESP_LOG 与协议 JSON 共用 UART0 / COM4。基础 ping/pong 已验证可用；后续桌面端联调时需要注意日志和协议数据混在同一串口输出中。
- PSRAM 8MB 已由 esptool 检测到，但工程当前未启用 PSRAM，也没有任何 PSRAM 业务逻辑。

## 下一步

下一步最小建议：由用户在 USB-only 条件下人工复验 Console 的多次 Ping、断开/重连和 USB 拔出。之后再单独确认“桌面端 -> Protocol V0.1 -> ESP32 -> yaw”的电机联调范围与安全边界。

## 当前禁止事项

当前限制：

- 当前 GPIO/TMC2209 与 RMT 控制仅用于单轴执行层验证，不扩展成正式 motion controller。
- 未经用户确认，不增加传感器/homing、多轴或长期运行功能。
- Wi-Fi / BLE
- OTA
- AI
- 未经用户确认，不扩展 Desktop Device Console V0.1 之外的 Electron 功能
- 擅自扩展 motion 协议
- 擅自改变既定协议字段
- 擅自改变 ESP-IDF 版本或 target
