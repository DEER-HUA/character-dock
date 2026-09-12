# Character Dock 项目状态

更新时间：2026-09-12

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

## 当前未完成

- 未在固件代码中实现 Motion Protocol V0.1 的 `motion` / `ack` / `status` / `stop` / `home` 闭环。
- 未实现虚拟 yaw / pitch / roll 状态。
- 未实现 `motion` 请求处理。
- 未实现 `ack` 响应。
- 未实现 `status` 响应。
- 未实现 motion 场景下的完整 `error` 校验闭环。
- 未实现 `stop` 请求处理。
- 未实现 `home` 请求处理。
- 未实现任何电机控制。
- 未绑定任何 GPIO。
- 未适配任何具体步进电机驱动芯片。
- 未验证任何电机、驱动器或传感器。
- 未修改 Electron 桌面端。

## 当前正在进行

- 当前没有正在进行的功能开发任务。
- ESP32-S3 基础通信阶段已验收通过。
- 下一阶段尚未开始；在用户明确确认前，不进入 motion controller。

## 已验证

- ESP-IDF 5.5.5 编译流程。
- 固件 target：`esp32s3`。
- CMake / Ninja / link 流程。
- `protocol` / `serial_transport` 代码结构。
- 512 bytes JSON 正文、513 bytes C buffer、超长帧丢弃恢复等静态边界逻辑。
- ESP32-S3 revision v0.2 真机启动。
- 16MB Flash 配置与真机一致，未出现 flash size mismatch。
- `idf.py -p COM4 flash` 真机烧录。
- USB-UART：CH340。
- UART0 / COM4 / 115200 真机通信。
- ESP_LOG 与协议 JSON 当前共用 UART0 / COM4。
- `ping seq=1 -> pong seq=1` 真机验证。
- `ping seq=2 -> pong seq=2` 真机验证。

## 尚未验证

- 512-byte 真机串口收发。
- 超长帧真机恢复。
- motion。
- 电机 / 驱动器 / 传感器。
- PSRAM 功能启用与运行时使用。

## 最近一次成功 build/test

- 时间：2026-09-12
- 工程目录：`D:\Des_Pet\firmware\character-dock-firmware`
- 最近执行：
  - `idf.py build`
  - `idf.py -p COM4 flash`
  - 真机 boot / monitor
  - `{"type":"ping","seq":1}\n`
  - `{"type":"ping","seq":2}\n`
- 结果：
  - build 成功，构建末尾出现 `Project build complete.`
  - flash 成功
  - boot 正常
  - `seq=1` 和 `seq=2` 均收到对应 `pong`
  - 未出现 panic / Guru Meditation / brownout / reboot loop

## 最近一次 Git checkpoint

- 时间：2026-09-12
- Git 根目录：`D:\Des_Pet`
- 最近一次配置 checkpoint：`e78893a chore(firmware): align flash size with N16R8 hardware`
- 远程仓库：`origin` 已配置为 `https://github.com/DEER-HUA/character-dock.git`
- push：截至 `fca32bf` 已推送到 GitHub；`e78893a` 尚未 push

## 已知问题

- 当前固件工程中仍保留 ESP-IDF 示例遗留文件名 `pytest_hello_world.py` 和示例 README 内容，尚未整理为 Character Dock 专用说明。当前不影响构建，本次 Git 基线阶段不修改业务文件。
- ESP-IDF 输出提示 `esp_blockdev` 目录没有 `CMakeLists.txt`，该提示来自当前 ESP-IDF 安装内容，目前不影响构建。
- 当前 `motion_controller` 和 `safety_manager` 只是规划模块骨架，尚未接入运行逻辑。
- 当前 ESP_LOG 与协议 JSON 共用 UART0 / COM4。基础 ping/pong 已验证可用；后续桌面端联调时需要注意日志和协议数据混在同一串口输出中。
- PSRAM 8MB 已由 esptool 检测到，但工程当前未启用 PSRAM，也没有任何 PSRAM 业务逻辑。

## 下一步

等待用户确认下一阶段任务。

建议下一阶段仍先保持无硬件运动输出，进入 Virtual Motion Controller V0.1 的最小实现；在用户明确确认前，不开始 motion controller。

## 当前禁止事项

在用户明确批准前，不要开始：

- 步进电机控制
- GPIO 引脚绑定
- 具体驱动芯片实现
- Wi-Fi / BLE
- OTA
- AI
- Electron 端代码修改
- 擅自扩展 motion 协议
- 擅自改变既定协议字段
- 擅自改变 ESP-IDF 版本或 target
