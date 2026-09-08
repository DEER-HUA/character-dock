# Character Dock 架构说明

更新时间：2026-09-09

## 总体目标

Character Dock 是一个桌面软件与 ESP32-S3 硬件底座配合的桌宠系统。当前阶段只建立 ESP32-S3 固件骨架和最小串口通信协议。

## 当前边界

当前只实现：

- 固件启动日志
- 串口按行收发
- JSON 协议解析
- `ping -> pong`

当前不实现：

- 电机控制
- GPIO
- 具体驱动芯片
- Wi-Fi / BLE
- OTA
- AI
- Electron 桌面端功能

## 仓库目录

当前采用单仓库 monorepo：

```text
D:\Des_Pet
├── AGENTS.md
├── app
├── docs
├── firmware
└── hardware
```

## 固件目录

当前固件工程：

`D:\Des_Pet\firmware\character-dock-firmware`

核心结构：

```text
firmware/character-dock-firmware
├── CMakeLists.txt
├── sdkconfig
├── main
│   ├── CMakeLists.txt
│   └── app_main.c
└── components
    ├── serial_transport
    ├── protocol
    ├── motion_controller
    ├── safety_manager
    └── status_reporter
```

## 模块职责

### app_main

位置：`main/app_main.c`

职责：

- 打印启动日志。
- 初始化基础模块。
- 循环读取串口行。
- 将完整一行交给 `protocol`。
- 如果协议层生成响应，则交给 `serial_transport` 发送。

不应该在 `app_main.c` 中放 JSON 解析细节。

### serial_transport

位置：`components/serial_transport`

职责：

- 初始化串口。
- 从串口读取字节。
- 按 `\n` 组装成一行消息。
- 对外发送一行，并自动追加 `\n`。
- 限制输入缓冲区长度，防止无限增长。

不应该理解 JSON 字段，也不应该判断 `ping`、`motion` 等协议类型。

### protocol

位置：`components/protocol`

职责：

- 解析一行 JSON。
- 校验当前阶段必需字段。
- 识别 `ping`。
- 生成 `pong` 响应字符串。

不应该直接调用串口发送函数。协议层当前只生成响应，具体通过什么通道发送由上层决定。

### motion_controller

位置：`components/motion_controller`

当前状态：仅有模块骨架，未实现运动控制。

未来职责：

- 接收已验证的运动命令。
- 管理 yaw / pitch / roll 三轴运动状态。
- 与具体底层驱动适配层协作。

### safety_manager

位置：`components/safety_manager`

当前状态：仅有模块骨架，未实现安全逻辑。

未来职责：

- 管理急停。
- 管理限位/回零相关安全策略。
- 管理运动范围限制。
- 在异常情况下阻止危险动作。

### status_reporter

位置：`components/status_reporter`

当前状态：最小初始化骨架。

未来职责：

- 生成设备状态。
- 为桌面端提供状态查询数据。

## 当前数据流

```text
电脑串口工具
  ↓ 一行 NDJSON，以 \n 结束
serial_transport_read_line()
  ↓ 完整字符串
app_main.c
  ↓ 调用
protocol_build_response()
  ↓ 如需响应，返回 JSON 字符串
app_main.c
  ↓ 调用
serial_transport_write_line()
  ↓ 自动追加 \n
电脑串口工具
```
