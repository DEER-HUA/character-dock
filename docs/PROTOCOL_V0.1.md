# Character Dock 协议 V0.1

更新时间：2026-09-09

本文档是桌面端和固件端在 V0.1 阶段的唯一协议依据。

当前状态：Motion Protocol V0.1 已冻结，但固件代码尚未实现 `motion`、`ack`、`status`、`stop`、`home`、`error` 的完整逻辑。

## 基本规则

- 编码：UTF-8
- 消息格式：JSON
- 分帧方式：NDJSON / line-delimited JSON
- 一条 JSON 消息占一行
- 每条消息必须以 `\n` 结束
- 不使用“延时多少毫秒就认为一帧结束”的方式
- 对外字段统一使用 `snake_case`
- JSON 正文本身最大长度：512 UTF-8 bytes
- 512 bytes 不包含结尾 `\n`
- 512 bytes 不包含 C 字符串结束符 `\0`
- C 实现至少需要为 JSON 正文准备 513 bytes buffer
- 不允许无限增长输入缓冲区

## 通用字段

### type

- 必填
- 类型：字符串
- 表示消息类型

V0.1 定义的消息类型：

- `ping`
- `pong`
- `motion`
- `ack`
- `status`
- `stop`
- `home`
- `error`

### seq

- 必填
- 类型：整数
- 范围：0 到 2147483647
- 设备响应必须原样返回请求中的 `seq`
- 如果无法读取 `seq`，错误响应中使用 `seq: null`
- V0.1 使用该范围是为了保持与当前 cJSON/C 实现简单兼容

## 数字规则

- 所有数字必须是合法 JSON number
- `seq` 和 `duration_ms` 必须是整数
- `target_deg` 和 `speed_dps` 可以是整数或小数
- 不允许 `NaN`
- 不允许 `Infinity`
- 不允许 `-Infinity`

## 当前串口参数

- 当前固件使用：`UART_NUM_0`
- 当前波特率：`115200`
- 数据位：8
- 校验：无
- 停止位：1
- 硬件流控：无

注意：`UART_NUM_0` 是否对应用户实际连接的开发板串口，需要真机验证。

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

- `type`：固定为 `pong`
- `seq`：来自请求中的 `seq`
- `device`：固定为 `character_dock`
- `fw_version`：当前固件版本，当前为 `0.1.0`

## Motion Protocol V0.1

本节为已冻结协议定义。当前阶段只冻结文档，不代表固件代码已经实现。

### motion 请求

```json
{
  "type": "motion",
  "seq": 10,
  "motion_id": "m_001",
  "axes": {
    "yaw": {
      "target_deg": 30,
      "speed_dps": 60,
      "duration_ms": 500
    },
    "pitch": {
      "target_deg": -10,
      "speed_dps": 40
    }
  }
}
```

压缩后一行串口发送示例：

```text
{"type":"motion","seq":10,"motion_id":"m_001","axes":{"yaw":{"target_deg":30,"speed_dps":60,"duration_ms":500},"pitch":{"target_deg":-10,"speed_dps":40}}}\n
```

### motion_id

- `motion` 请求中必填
- 类型：字符串
- 长度：1 到 32 ASCII bytes
- 只允许以下字符：
  - `A-Z`
  - `a-z`
  - `0-9`
  - `_`
  - `-`
  - `.`
- 用于追踪一次动作请求

### axes

- `motion` 请求中必填
- 类型：对象
- 至少包含一个轴
- 只允许包含：
  - `yaw`
  - `pitch`
  - `roll`
- 未提供某个轴时，该轴状态保持不变
- 出现其他轴名时返回 `unsupported_axis`

轴含义：

- `yaw`：左右旋转
- `pitch`：前后倾斜
- `roll`：左右倾斜

## 轴参数

每个被提供的轴对象必须包含：

- `target_deg`
- `speed_dps`

可以选择包含：

- `duration_ms`

### target_deg

- 必填
- 类型：有限数字
- 单位：度
- 含义：相对当前设备零点的绝对目标角度
- V0.1 协议层合理范围：-360 到 360

注意：该范围只是协议层通用保护范围，不代表最终硬件物理范围。真实硬件层后续必须根据机械结构进一步限制。

### speed_dps

- 必填
- 类型：有限正数
- 单位：度/秒
- 含义：运动速度依据
- V0.1 协议层合理范围：大于 0 且小于等于 720

### duration_ms

- 可选
- 类型：整数
- 单位：毫秒
- 含义：动作时间预算/期望时长
- V0.1 协议层合理范围：1 到 60000
- `duration_ms` 不覆盖 `speed_dps`
- `duration_ms` 不用于反推速度
- `duration_ms` 不构成第二套运动控制规则

V0.1 唯一规则：

- `target_deg` 决定目标位置
- `speed_dps` 决定运动速度
- `duration_ms` 只表达时间预算/期望
- 如果未来控制器发现按 `speed_dps` 无法满足 `duration_ms`，可以使用预留错误码 `duration_too_short`
- V0.1 虚拟 controller 当前不产生 `duration_too_short`

## ack

`ack` 只表示：请求格式合法，并已被控制器接受。

`ack` 不代表动作完成。

### motion ack

```json
{"type":"ack","seq":10,"request_type":"motion","motion_id":"m_001"}
```

### stop ack

```json
{"type":"ack","seq":12,"request_type":"stop"}
```

### home ack

```json
{"type":"ack","seq":13,"request_type":"home"}
```

## status

桌面端请求：

```json
{"type":"status","seq":11}
```

设备返回：

```json
{
  "type": "status",
  "seq": 11,
  "device": "character_dock",
  "fw_version": "0.1.0",
  "state": "idle",
  "last_motion_id": "m_001",
  "axes": {
    "yaw": {
      "current_deg": 30,
      "target_deg": 30,
      "moving": false
    },
    "pitch": {
      "current_deg": -10,
      "target_deg": -10,
      "moving": false
    },
    "roll": {
      "current_deg": 0,
      "target_deg": 0,
      "moving": false
    }
  }
}
```

压缩后一行返回示例：

```text
{"type":"status","seq":11,"device":"character_dock","fw_version":"0.1.0","state":"idle","last_motion_id":"m_001","axes":{"yaw":{"current_deg":30,"target_deg":30,"moving":false},"pitch":{"current_deg":-10,"target_deg":-10,"moving":false},"roll":{"current_deg":0,"target_deg":0,"moving":false}}}\n
```

`state` V0.1 可用值：

- `idle`
- `moving`
- `stopped`
- `homing`
- `error`

协议错误不改变设备 `state`。

`state: "error"` 只用于未来真实设备/控制器故障。`invalid_json`、`missing_field`、`unknown_type` 等请求错误不能使设备进入 `error` 状态。

## stop

请求：

```json
{"type":"stop","seq":12}
```

语义：

- 尽快停止当前动作
- 保持当前位置
- `stop` 不等于 `home`
- V0.1 虚拟 controller 中表现为：停止虚拟运动，并保持当前虚拟位置

响应：

```json
{"type":"ack","seq":12,"request_type":"stop"}
```

## home

请求：

```json
{"type":"home","seq":13}
```

协议语义：

- 请求设备执行回零流程
- 请求设备建立轴零点

未来真实硬件中，`home` 可能涉及限位、传感器、低速搜索、回退和安全检查。

V0.1 虚拟 controller 可以模拟为立即把虚拟三轴归零，但这只是虚拟实现方式，不是真实硬件协议定义。

响应：

```json
{"type":"ack","seq":13,"request_type":"home"}
```

## error

最小结构：

```json
{"type":"error","seq":10,"code":"invalid_field","message":"axes.yaw.target_deg is out of range"}
```

如果 `seq` 无法读取：

```json
{"type":"error","seq":null,"code":"missing_field","message":"seq is required"}
```

规则：

- `code` 给程序判断
- `message` 给人看
- 桌面端不得依赖 `message` 文本做逻辑判断
- 协议错误不改变设备 `state`

V0.1 错误码：

- `invalid_json`
- `missing_field`
- `invalid_field`
- `out_of_range`
- `message_too_large`
- `unknown_type`
- `unsupported_axis`

预留错误码：

- `duration_too_short`

`duration_too_short` 为后续真实控制器预留，V0.1 虚拟 controller 当前不产生该错误。

## 非法输入处理

- 非 JSON：返回 `invalid_json`
- JSON 正文超过 512 UTF-8 bytes：返回 `message_too_large`
- 缺字段：返回 `missing_field`
- 字段类型错误：返回 `invalid_field`
- 数值超范围：返回 `out_of_range`
- 数字为 `NaN` / `Infinity` / `-Infinity`：返回 `invalid_field`
- 出现 `yaw` / `pitch` / `roll` 之外的轴：返回 `unsupported_axis`
- 未支持的 `type`：返回 `unknown_type`

## transport 与 protocol 的错误边界

`serial_transport` 只负责收字节、组装一行、发送一行。

当输入超过 512 UTF-8 bytes 时，`serial_transport` 只应向上层返回“消息过长”状态，不直接生成协议 JSON。

由上层调用 `protocol` 生成 `message_too_large` 的 `error` JSON。

这样可以保持 `serial_transport` 与 `protocol` 解耦。

## V0.1 暂不包含

- completed 事件
- event 推送机制
- motion queue
- GPIO
- 步进电机控制
- 具体驱动芯片
- Wi-Fi / BLE
- OTA
- AI

