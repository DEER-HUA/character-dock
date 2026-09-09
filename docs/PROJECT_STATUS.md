# Character Dock 项目状态

更新时间：2026-09-09

## 当前环境版本

- 操作系统：Windows
- ESP-IDF：v5.5.5
- 固件 target：esp32s3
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

## 当前未完成

- 未进行真机串口收发验证。
- 未确认 `UART_NUM_0` 在当前 ESP32-S3 开发板上是否对应用户实际连接的串口。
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
- 未修改 Electron 桌面端。

## 当前正在进行

- 当前没有正在进行的功能开发任务。
- Checkpoint A 已完成并完成代码审查收尾。
- 下一步等待 ESP32-S3 开发板到货后执行真机 bring-up：`build -> flash -> monitor -> ping/pong`。

## 已验证

- ESP-IDF 5.5.5 编译流程。
- 固件 target：`esp32s3`。
- CMake / Ninja / link 流程。
- `protocol` / `serial_transport` 代码结构。
- 512 bytes JSON 正文、513 bytes C buffer、超长帧丢弃恢复等静态边界逻辑。

## 尚未验证

- ESP32-S3 真机启动。
- flash 烧录。
- USB / COM 口枚举与连接。
- `UART_NUM_0` 实际接口是否对应当前开发板的用户串口。
- `ping -> pong` 真机收发。
- 512-byte 真机串口收发。
- 超长帧真机恢复。
- motion。
- 电机 / 驱动器 / 传感器。

## 最近一次成功 build/test

- 时间：2026-09-09
- 工程目录：`D:\Des_Pet\firmware\character-dock-firmware`
- 最近执行：
  - `idf.py fullclean`
  - `idf.py build`
- 结果：成功，构建末尾出现 `Project build complete.`
- 说明：这只代表编译、配置、链接和镜像生成通过，不代表 ESP32-S3 真机 UART 已验证。
- 生成固件：
  - `D:\Des_Pet\firmware\character-dock-firmware\build\character_dock_firmware.bin`
- 固件二进制大小：`0x334f0` 字节。

## 最近一次 Git checkpoint

- 时间：2026-09-09
- Git 根目录：`D:\Des_Pet`
- 提交信息：`chore: establish Character Dock project baseline`
- 远程仓库：`origin` 已配置为 `https://github.com/DEER-HUA/character-dock.git`
- push：首次 push 失败，原因是当前电脑将 `github.com` 解析到 `127.0.0.1` / `::1`

## 已知问题

- 当前固件工程中仍保留 ESP-IDF 示例遗留文件名 `pytest_hello_world.py` 和示例 README 内容，尚未整理为 Character Dock 专用说明。当前不影响构建，本次 Git 基线阶段不修改业务文件。
- 当前 Git 仓库刚建立，后续构建时 ESP-IDF 应可读取 Git 信息；如仍有版本号提示，需要后续单独确认。
- ESP-IDF 输出提示 `esp_blockdev` 目录没有 `CMakeLists.txt`，该提示来自当前 ESP-IDF 安装内容，目前不影响构建。
- 当前只是编译验证通过，还没有进行真实 ESP32-S3 板子的串口测试。
- 当前 `motion_controller` 和 `safety_manager` 只是规划模块骨架，尚未接入运行逻辑。
- 远程仓库 `origin` 已配置为 `https://github.com/DEER-HUA/character-dock.git`，但首次 push 因当前电脑将 `github.com` 解析到 `127.0.0.1` / `::1` 而失败。

## 下一步

等待 ESP32-S3 开发板到货后执行真机 bring-up：

1. `idf.py build`
2. `idf.py flash`
3. `idf.py monitor`
4. 发送 `{"type":"ping","seq":1}\n`
5. 验证返回 `{"type":"pong","seq":1,"device":"character_dock","fw_version":"0.1.0"}\n`

真机验证完成前，不进入 Checkpoint B。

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
