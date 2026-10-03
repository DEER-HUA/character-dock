# Character Dock Protocol V0.2

规范状态：**FROZEN**。实现状态：固件 **NOT IMPLEMENTED**；桌面端 **NOT IMPLEMENTED**；V0.2 真机验证 **NOT PERFORMED**。当前设备代码仍运行 Protocol V0.1；规范冻结不代表功能已实现。V0.1 的唯一依据仍为 [Protocol V0.1](PROTOCOL_V0.1.md)。

## 范围与延续规则

- 保持 V0.1 的 UTF-8 NDJSON、每条 JSON 正文最多 512 bytes（不含结尾 LF 与 C `\0`）、`snake_case`、`seq` 取值 0..2147483647、`motion_id` 约束及 `motion` / `stop` 请求形状和语义。每条线上消息仍以 `\n` 结束；不依靠延时分帧。
- `motion` 与 `stop` 的 ACK 只表示请求已接受，不表示执行完成。错误响应仍使用 V0.1 的 `{"type":"error","seq":...,"code":...,"message":...}`；客户端只依据 `code` 分支。
- V0.1 所有已定义错误码及其含义保持不变。本协议为已出现的拒绝增加错误码，并增加 motion 终态事件。不加入队列、自动动作、三轴、回零或位置反馈协议。
- 固件内部 `generation` 不上报。设备日志，包括 `yaw transaction complete`，不是协议消息或完成依据。

## 方案比较与推荐

| 方案 | 优点 | 代价 | 结论 |
| --- | --- | --- | --- |
| 专用 `motion_result` 终态事件 | 一种事件只描述 motion；字段少；客户端可按原 motion 的公开身份匹配 | 将来其他异步请求若需要终态，须另行设计 | **推荐**，当前只有 motion 需要终态 |
| 通用 `request_result` / 通用事件 | 可复用到未知的未来异步请求 | 需要请求类型、通用结果及各请求的结果约定；增加 MCU 与客户端分支 | 当前不采用 |

`motion_result` 是设备主动发送的终态消息，不是对 `stop` 的第二次 ACK，也不是 `status`。`type` 固定为 `motion_result`，必填字段：

```json
{"type":"motion_result","seq":10,"motion_id":"m_001","outcome":"completed","position_valid":true}
```

- `seq`：**原 motion 请求的** `seq`，不是 stop 的 `seq`；遵守原有整数范围。
- `motion_id`：原 motion 的 `motion_id`，原样返回。
- `outcome`：恰为 `completed`、`stopped`、`failed` 之一。`completed` 表示该 motion 正常结束；`stopped` 表示 stop 使已接受的 motion 未到达目标就终止，包括尚未发出 STEP 的取消；`failed` 表示接受后执行/清理发生故障或总动作超时。无新增 completion ACK。
- `position_valid`：必填布尔值。表示**设备当前能否以其现有定位方式继续受理绝对 `target_deg`**，不是编码器精度保证。当前 yaw 为开环 session 估计；部分运动被 stop 截断或执行故障后通常为 `false`。若尚未发 STEP 就取消，或 stop 与正常完成竞争而正常完成先赢，设备可报告 `true`。未来有可信位置反馈时，`stopped` 也可能为 `true`。客户端不得从 `outcome` 单独推断此值。
- `failure_code`：仅在 `outcome:"failed"` 时**必填**；`completed`、`stopped` 时**不得出现**。V0.2 仅定义 `execution_timeout`（总动作 watchdog 先触发）和 `device_fault`（其他执行或清理故障）。若 watchdog 触发后清理也失败，仍报首个触发原因 `execution_timeout`，同时按实际可信程度设置 `position_valid`；诊断细节留在日志。这不是新的请求 `error`，客户端按 `type` 和 `outcome` 区分接受前拒绝与接受后失败。
- 终态消息没有新的事件序号或内部 generation。一个连续连接内，客户端以 `(seq, motion_id)` 同时匹配原 motion；当前重复使用同一 `motion_id` 的动作仍可由不同 `seq` 区分。客户端在未决 motion 存在期间不得复用其 `seq`。断线/设备重启后的未决事务不得与新连接中的事件自动合并。

## 可观察生命周期

```text
motion request -> rejected -> error -> end
motion request -> accepted -> ACK -> executing
                                    -> terminal condition -> cleanup
                                    -> final position committed + transaction released
                                    -> motion_result(completed | stopped | failed)
```

**发送边界：**对同一 motion，设备先发送 ACK，后发送唯一 `motion_result`；零步数动作也适用。只有 executor 已进入终态、最终位置状态已提交、必要清理已完成、旧 transaction 已不再阻止新 motion，才允许发送 `motion_result`。事件一旦可见，旧事务的迟到 cleanup 不能再影响下一 motion。客户端收到终态后，不需 sleep、delay 或等待日志；若 `position_valid` 和其他设备状态允许，就可以立即尝试下一条绝对 motion（下一请求仍可能因新状态被拒绝）。cleanup 期间继续返回 `busy`。

**有限终态保证：**在同一设备运行、transport/session 持续可用的条件下，每个已 ACK accepted 的 motion 最终必须产生**恰好一个** `motion_result`，包括零步数、stop 和故障路径。实现必须有整体执行超时/watchdog，不能让 executor 永久 wait。watchdog 是异常兜底，不能用固定延时推断正常完成；正常完成仍由 executor 的真实完成条件确认。超时先触发时停止/清理 executor，根据实际可信程度提交 `position_valid`，然后发送 `outcome:"failed",failure_code:"execution_timeout"`。其他运行/清理故障发送 `failure_code:"device_fault"`。

当前固件尚无整体超时、终态事件及完整交付保证；冻结文档不代表已实现。断线、掉电、重启或 TX 失败时不保证终态可被客户端收到。客户端若已收到 ACK 却未收到匹配终态便断线，必须把结果和位置视为**未知**；重连或 Ping 成功也不能推断 motion 已完成。V0.2 不提供历史终态回放、持久化、重连恢复、seq 续接或 transaction journal，也不新增 status 查询。终态等待超时只能表示结果未确认，不能表示成功。

### Stop 与原 motion

- `{"type":"ack","seq":12,"request_type":"stop"}` 只表示 stop 请求被接受；不宣称物理停止已完成，不宣称一定截断了某个 motion。
- **线性化裁决：**正常完成的 terminal commit 与 Stop 对 active motion 的 cancellation commit 只能有一个先取得该 motion 的终态所有权。若正常完成先提交，唯一结果固定为 `completed`；之后到达的 Stop 可 ACK 为安全 no-op，不得改成 `stopped` 或产生第二条终态。若 Stop 取消先提交，正常完成不能再覆盖；成功停止并清理后唯一结果为 `stopped`，即使尚未发 STEP。若停止/清理本身失败，最终唯一结果改为 `failed` 并带 `failure_code:"device_fault"`。
- Stop ACK 用 Stop 自己的 `seq`，只表示请求已被接受；原 motion 的 `motion_result` 用原 `seq` + `motion_id`，表示最终执行结果。Stop ACK **绝不**表示物理停止已完成。Stop 真正取消了 motion 时，先发送 Stop ACK，再在停止、清理、释放旧事务后发送 `stopped` 终态；如果完成先赢，`completed` 终态与后到 Stop ACK 的先后取决于请求到达与输出时序，但结果不能改变。
- **空闲 Stop：**没有 active motion 时，Stop 是幂等安全 no-op，仍按 V0.1 形状回复 `{"type":"ack","seq":12,"request_type":"stop"}`，不凭空产生 `motion_result`；不改变当前位置可信状态。V0.1 已定义相同 stop 请求/ACK 外形，这一规则不与冻结 wire shape 冲突。
- 客户端在等待停止一项已接受 motion 时，应分别匹配 Stop ACK 和原 motion 的终态；只有终态能确认旧事务结束，再根据其 `position_valid` 决定能否发送下一条绝对动作。若 Stop 只是空闲 no-op，则没有原 motion 可等；ACK 本身也不提供位置可信度。
- stop 的产品语义仍是尽快停止并保持当前位置，不是 home 或 set-zero；`position_valid:false` 是当前开环实现的结果，不是 stop 永久等于位置未知的协议规则。

## 新增拒绝响应

新码仅用于请求**尚未被接受**的阶段；一旦返回 motion ACK，该 motion 后续失败必须用 `motion_result` 的 `failed`，不得再把请求前错误当作它的终态。所有拒绝都不启动新 motion，也不生成该请求的 `motion_result`。

| `code` | 类别 | 精确定义 |
| --- | --- | --- |
| `busy` | 当前设备状态拒绝 | 另一个 motion 仍处于已接受、执行或 cleanup 阶段；无队列，不覆盖现有事务 |
| `position_unknown` | 当前设备状态拒绝 | 设备无法确认用于绝对 `target_deg` 的 session 位置；不能安全计算新目标差值 |
| `unrepresentable_motion` | 当前执行能力拒绝 | 请求符合协议范围，但当前轴/执行层无法生成对应的有限运动，例如低非零 `speed_dps` 超出可表达 STEP 周期；不静默 clamp |
| `device_fault` | 当前设备状态拒绝 | 接受前控制器/执行层已故障或不可用，不能承诺执行及终态交付；不是“正在忙” |

请求 JSON 不合法仍使用 V0.1 的 `invalid_json` / `message_too_large` 等；缺字段、类型错误、超范围、`unsupported_axis` 等仍按原码返回。有效轴和协议范围内的数值不应借用 `invalid_field` / `out_of_range` 表示硬件执行能力不足。V0.1 预留的 `duration_too_short` 语义不变，V0.2 不启用它。请求前拒绝是 `type:error`；接受后的运行故障是带 `failure_code` 的 `motion_result`，不是第二个请求错误。`device_fault` 可同时作为接受前 error code 和接受后 failure_code，其位置由消息 `type` 明确区分。

当多个拒绝原因并存，设备应先完成 V0.1 的结构/语义校验；对有效 motion 再按 `device_fault`、`busy`、`position_unknown`、`unrepresentable_motion` 的优先级选一个响应。cleanup 尚未完成时必须报 `busy`，即使位置已暂时无效。同一请求只返回一个 ACK 或一个 error；错误 `seq` 沿用 V0.1：有效时原样返回，否则 `null`。对于未接受的 stop，必须返回相应的明确 `error`（例如 `device_fault`），不能静默超时。

## NDJSON 消息示例

下面每个 `PC>` / `设备>` 是阅读标记，**不在线上发送**；其后的紧凑 JSON 正文各占一行，每一行实际以 LF (`\n`) 结束，均不含 C 字符串 `\0`。示例中设备版本仍写当前的 `0.1.0`；协议版本与固件版本是不同概念。

### 0. 最小能力发现

```text
PC>   {"type":"ping","seq":1}\n
设备> {"type":"pong","seq":1,"device":"character_dock","fw_version":"0.1.0","protocol_version":"0.2"}\n
```

V0.2 设备在现有 pong 上增加 `protocol_version:"0.2"`；不改变 `ping`。V0.1 pong 无此字段。新版客户端只有看到明确的 `0.2` 声明，才启用终态事件驱动流程；缺失或未知值时按 V0.1 能力处理。这里是单向能力声明，不增加协商往返；`fw_version` 不用于推断协议能力。

### 1. motion accepted -> completed

```text
PC>   {"type":"motion","seq":10,"motion_id":"m_001","axes":{"yaw":{"target_deg":45,"speed_dps":18}}}\n
设备> {"type":"ack","seq":10,"request_type":"motion","motion_id":"m_001"}\n
设备> {"type":"motion_result","seq":10,"motion_id":"m_001","outcome":"completed","position_valid":true}\n
```

ACK 后，客户端继续等待同一 `(10, m_001)` 的终态；该示例的 `true` 只表示当前开环 session 估计可继续用于绝对命令。

### 2. 活动期间收到另一条 motion

```text
PC>   {"type":"motion","seq":20,"motion_id":"m_active","axes":{"yaw":{"target_deg":45,"speed_dps":18}}}\n
设备> {"type":"ack","seq":20,"request_type":"motion","motion_id":"m_active"}\n
PC>   {"type":"motion","seq":21,"motion_id":"m_busy","axes":{"yaw":{"target_deg":0,"speed_dps":18}}}\n
设备> {"type":"error","seq":21,"code":"busy","message":"motion is active"}\n
设备> {"type":"motion_result","seq":20,"motion_id":"m_active","outcome":"completed","position_valid":true}\n
```

`seq:21` 的请求未被接受，不产生终态；`seq:20` 仍按原运动完成。

### 3. position UNKNOWN 时请求 absolute motion

前置条件：已有部分运动被截断，设备当前 `position_valid=false`。

```text
PC>   {"type":"motion","seq":30,"motion_id":"m_unknown","axes":{"yaw":{"target_deg":0,"speed_dps":18}}}\n
设备> {"type":"error","seq":30,"code":"position_unknown","message":"yaw position is unknown"}\n
```

该错误不建立零点，也不产生终态。位置恢复机制不在 V0.2 范围内。

### 4. 协议有效但当前 executor 无法表示

```text
PC>   {"type":"motion","seq":40,"motion_id":"m_slow","axes":{"yaw":{"target_deg":45,"speed_dps":1}}}\n
设备> {"type":"error","seq":40,"code":"unrepresentable_motion","message":"requested speed cannot be represented"}\n
```

`1 deg/s` 符合 V0.1 协议范围；本示例当前执行层不能表示该非零速度。没有 ACK、没有 STEP、没有该请求的终态。

### 5. motion accepted -> stop accepted -> original motion stopped

```text
PC>   {"type":"motion","seq":50,"motion_id":"m_stop","axes":{"yaw":{"target_deg":90,"speed_dps":18}}}\n
设备> {"type":"ack","seq":50,"request_type":"motion","motion_id":"m_stop"}\n
PC>   {"type":"stop","seq":51}\n
设备> {"type":"ack","seq":51,"request_type":"stop"}\n
设备> {"type":"motion_result","seq":50,"motion_id":"m_stop","outcome":"stopped","position_valid":false}\n
```

终态属于原 motion `(50, m_stop)`；stop ACK 属于请求 `51`。此示例当前开环位置未知，不能继续发送绝对 yaw；未来有可信反馈时 `stopped` 可以伴随 `position_valid:true`。

### 6. completion 赢得与 Stop 的竞争

```text
PC>   {"type":"motion","seq":60,"motion_id":"m_complete_first","axes":{"yaw":{"target_deg":45,"speed_dps":18}}}\n
设备> {"type":"ack","seq":60,"request_type":"motion","motion_id":"m_complete_first"}\n
设备> {"type":"motion_result","seq":60,"motion_id":"m_complete_first","outcome":"completed","position_valid":true}\n
PC>   {"type":"stop","seq":61}\n
设备> {"type":"ack","seq":61,"request_type":"stop"}\n
```

完成先提交、终态已发出后，Stop 作为空闲 no-op 被接受；不会再有 `(60, m_complete_first)` 的第二条终态。若 Stop 在完成提交后、终态发送前到达，Stop ACK 可以先于 `completed` 出现，但原结果仍是 `completed`。

### 7. Stop 赢得与 completion 的竞争

前置条件：原 motion 尚未提交完成，Stop 的 cancellation commit 先取得终态所有权。

```text
PC>   {"type":"motion","seq":70,"motion_id":"m_stop_first","axes":{"yaw":{"target_deg":90,"speed_dps":18}}}\n
设备> {"type":"ack","seq":70,"request_type":"motion","motion_id":"m_stop_first"}\n
PC>   {"type":"stop","seq":71}\n
设备> {"type":"ack","seq":71,"request_type":"stop"}\n
设备> {"type":"motion_result","seq":70,"motion_id":"m_stop_first","outcome":"stopped","position_valid":false}\n
```

Stop ACK 可先发，但 `stopped` 终态必须等停止、cleanup、最终位置提交和旧事务释放完成后再发；不能同时再发 `completed`。

### 8. accepted -> overall execution timeout

```text
PC>   {"type":"motion","seq":80,"motion_id":"m_timeout","axes":{"yaw":{"target_deg":45,"speed_dps":18}}}\n
设备> {"type":"ack","seq":80,"request_type":"motion","motion_id":"m_timeout"}\n
设备> {"type":"motion_result","seq":80,"motion_id":"m_timeout","outcome":"failed","failure_code":"execution_timeout","position_valid":false}\n
```

设备内部整体动作 watchdog 先触发，停止/清理 executor 并提交最终位置状态后才发终态。本例位置不可信；watchdog 不改变 V0.1 `duration_ms` 的时间预算/期望含义，也不替代正常完成条件。

### 9. accepted -> device runtime fault

```text
PC>   {"type":"motion","seq":90,"motion_id":"m_fault","axes":{"yaw":{"target_deg":45,"speed_dps":18}}}\n
设备> {"type":"ack","seq":90,"request_type":"motion","motion_id":"m_fault"}\n
设备> {"type":"motion_result","seq":90,"motion_id":"m_fault","outcome":"failed","failure_code":"device_fault","position_valid":false}\n
```

这里 `device_fault` 是已接受 motion 的终态故障原因；接受前控制器不可用则返回 `type:"error",code:"device_fault"`，没有 motion ACK。故障路径应尝试安全清理、将清理失败纳入故障状态，再提交可信标志和终态。

### 10. 空闲时 Stop

```text
PC>   {"type":"stop","seq":100}\n
设备> {"type":"ack","seq":100,"request_type":"stop"}\n
```

这是幂等 no-op；没有已接受的 active motion，不产生 `motion_result`，也不凭 ACK 改变位置可信判断。

### 11. motion ACK 后连接中断

```text
PC>   {"type":"motion","seq":110,"motion_id":"m_disconnected","axes":{"yaw":{"target_deg":45,"speed_dps":18}}}\n
设备> {"type":"ack","seq":110,"request_type":"motion","motion_id":"m_disconnected"}\n
```

随后 transport 断开，客户端未收到终态。此处**没有可伪造的 wire 消息**：客户端必须把 `(110, m_disconnected)` 的 outcome 和位置视为未知。重连、重新 Ping 或再次看到设备在线都不证明该 motion 成功，也不能靠延时自动开始下一绝对动作。

## 兼容与部署

- V0.2 固件继续接受 V0.1 的 `ping`、`motion`、`stop` 请求形状和字段约束；不要求旧请求带版本字段。V0.1 未实现的 `status` / `home` 不因本协议自动获得支持。
- 新增字段只在 V0.2 pong 中声明能力；V0.2 的 motion 会发送新的 `motion_result`。**当前仓库客户端**对未知 JSON 消息只记录并忽略，已知 `pong` 解析也不拒绝额外字段，因此有条件兼容；不能推断所有第三方 V0.1 客户端都能忽略新消息。
- 新版客户端必须先 Ping 并确认 `protocol_version:"0.2"`，才能启用依赖终态的串行动作；若缺失则保持 V0.1 手动/保守模式。此处不引入请求协商、队列或通用 capability map。实际发布时固件与客户端的升级顺序及断线恢复需验证。
- 串口可能混有诊断日志；客户端只能将结构完整、字段匹配且符合 512-byte 上限的 JSON 当作协议消息。不得把日志或固定时长当终态。当前 firmware `fw_version=0.1.0` 本轮不修改。

## 协议不变量与实现验收边界

1. 每个请求的即时响应恰好是一个 ACK（接受）或一个 error（拒绝）；被拒绝的 motion 不产生终态。接受后运行故障仅用该 motion 的 `motion_result` 报告。
2. 同一 motion 的 ACK 必须先于其唯一终态发送。当前设备运行且 transport/session 持续可用时，每个已接受 motion 最终**恰好一个** `motion_result`。
3. `motion_result` 只在 executor 终态、最终位置提交、必要 cleanup 完成且旧事务不再阻止新 motion 后发送。客户端收到后无需延时或读日志；是否可发送绝对目标取决于 `position_valid` 和其他设备状态。
4. 完成与取消的竞争只有一个赢家；较晚的 Stop 可以 ACK 为 no-op，但不能改写已提交的 `completed`。取消赢时，Stop ACK 不表示停止完成，原 motion 成功清理后才发 `stopped`；故障时唯一终态为带 `failure_code` 的 `failed`。
5. `failure_code` 仅随 `failed` 出现且必填；`completed`、`stopped` 不带该字段。`position_valid` 必须反映终态时设备对后续绝对命令的实际可信判断，不保证闭环精度。
6. 实现必须提供整体执行 watchdog、终态去重和有序输出。watchdog 阈值和硬件清理细节由实现确定，不在 wire 中增加字段，也不得改变 V0.1 `duration_ms` 含义。实现前必须测试零步数、stop/complete 竞争、cleanup 故障、超时与事件顺序。
7. 断线、重启或输出失败时不保证终态可送达；客户端保留 outcome/位置未知。当前仓库 V0.1 客户端忽略新增事件及 pong 额外字段的结论来自源码审计，不能推广到任意第三方客户端，仍需端到端兼容验证。

wire 字段、错误码和上述可观察语义已经冻结。当前没有阻塞本规范的 wire-level 未决问题；实现和真机验收按项目任务另行开展。

本规范未修改冻结 V0.1。规范冻结不代表固件或桌面端 V0.2 行为已实现，也不构成硬件验收。
