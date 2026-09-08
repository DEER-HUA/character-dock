# Character Dock 协议 V0.1

更新时间：2026-09-08

本文档是桌面端和固件端在 V0.1 阶段的唯一协议依据。

## 基本规则

- 编码：UTF-8
- 消息格式：JSON
- 分帧方式：NDJSON / line-delimited JSON
- 一条 JSON 消息占一行
- 每条消息必须以 `\n` 结束
- 不使用“延时多少毫秒就认为一帧结束”的方式
- 对外字段统一使用 `snake_case`
- 保留字段：
  - `type`
  - `seq`

## 当前串口参数

- 当前固件使用：`UART_NUM_0`
- 当前波特率：`115200`
- 数据位：8
- 校验：无
- 停止位：1
- 硬件流控：无

注意：`UART_NUM_0` 是否对应用户实际连接的开发板串口，需要真机验证。

## 输入长度限制

- 当前单行输入缓冲上限：`SERIAL_TRANSPORT_MAX_LINE_LENGTH = 256`
- 实际 JSON 内容最多 255 字节，另留 1 字节给字符串结束符。
- 如果一行超过上限，固件会丢弃当前行直到下一个 `\n`。
- 不允许无限增长输入缓冲区。

## 当前已实现消息

### ping

电脑发送：

```json
{"type":"ping","seq":1}
```

实际串口发送内容：

```text
{"type":"ping","seq":1}\n
```

字段说明：

- `type`：必须是字符串，当前支持值为 `ping`。
- `seq`：必须是数字，设备响应时原样返回当前整数值。

### pong

设备返回：

```json
{"type":"pong","seq":1,"device":"character_dock","fw_version":"0.1.0"}
```

实际串口返回内容：

```text
{"type":"pong","seq":1,"device":"character_dock","fw_version":"0.1.0"}\n
```

字段说明：

- `type`：固定为 `pong`。
- `seq`：来自请求中的 `seq`。
- `device`：固定为 `character_dock`。
- `fw_version`：当前固件版本，当前为 `0.1.0`。

## 当前异常输入行为

当前 V0.1 阶段尚未实现正式 `error` 响应。

固件面对以下情况时必须不崩溃：

- 非 JSON 输入
- 空行
- 缺少 `type`
- 缺少 `seq`
- `type` 不是字符串
- `seq` 不是数字
- 未支持的 `type`
- 超长单行输入

当前实现策略：

- 无效 JSON：记录日志，不返回协议响应。
- 字段缺失或类型错误：记录日志，不返回协议响应。
- 未支持的 `type`：记录日志，不返回协议响应。
- 超长输入：丢弃到下一个 `\n`。

## 已保留但当前禁止实现的消息类型

以下类型为后续阶段预留，当前不要擅自实现：

- `motion`
- `ack`
- `status`
- `error`
- `stop`
- `home`

## 已约定 motion 字段

后续实现 `motion` 时，不要随意修改以下已约定字段：

- `type`
- `seq`
- `motion_id`
- `axes`
- `target_deg`
- `speed_dps`
- `duration_ms`

当前阶段不得擅自扩展或改名这些字段。

