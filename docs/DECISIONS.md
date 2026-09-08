# Character Dock 已定决策

更新时间：2026-09-09

本文档记录已经定死的重要决定。后续 Agent 不要随意推翻；如确实需要改变，必须先向用户说明影响并获得明确确认。

## 开发环境

- ESP-IDF 固定使用：v5.5.5
- 固件 target 固定使用：esp32s3
- 当前固件工程路径：`D:\Des_Pet\firmware\character-dock-firmware`
- 不重新安装环境，不擅自更换 ESP-IDF 版本。

## 仓库结构

- 采用单仓库 monorepo。
- Git 根目录：`D:\Des_Pet`
- `app`、`firmware`、`docs`、`hardware` 都属于同一个 Character Dock 仓库。
- 当前不配置远程仓库。
- 当前不 push。
- ESP-IDF `sdkconfig` 保留版本管理，不加入忽略规则。

## 固件工程

- 固件工程名：`character_dock_firmware`
- 固件入口文件：`main/app_main.c`
- 当前固件版本：`0.1.0`

## 通信协议

- 对外字段统一使用 `snake_case`。
- 保留字段：
  - `type`
  - `seq`
- 第一版 framing 使用 NDJSON / line-delimited JSON。
- 一条 JSON 消息占一行。
- 每条消息以 `\n` 结束。
- 不使用“延时多少毫秒就认为一帧结束”的方式。
- 当前唯一已实现协议：`ping -> pong`。
- JSON 解析使用 ESP-IDF 自带 `json` 组件中的 cJSON。
- 不引入不必要的大型第三方 JSON 库。

## 已约定 motion 字段

后续 `motion` 相关协议字段已经约定如下，不要擅自改名或改变含义：

- `type`
- `seq`
- `motion_id`
- `axes`
- `target_deg`
- `speed_dps`
- `duration_ms`

## 硬件方向

- 硬件起步主选：步进电机 + 静音驱动。
- 当前固件阶段不假设具体步进电机驱动型号。
- 当前固件阶段不绑定 GPIO。
- 当前固件阶段不实现真实电机控制。

## 运动轴命名

后续运动轴概念：

- `yaw`：左右旋转
- `pitch`：前后倾斜
- `roll`：左右倾斜

实现顺序建议：

1. `yaw`
2. `pitch`
3. `roll`
4. 多轴组合

## 团队协作原则

- 桌面端和固件端以 `docs/PROTOCOL_V0.1.md` 作为共同协议依据。
- 桌面端不直接理解底层硬件细节。
- 固件端不关心桌面 UI 结构。
- 软件发送高层命令，ESP32-S3 在本地执行运动控制。
