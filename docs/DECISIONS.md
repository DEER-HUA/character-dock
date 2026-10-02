# Character Dock 已定决策

更新时间：2026-10-02

本文档记录已经定死的重要决定。后续 Agent 不要随意推翻；如确实需要改变，必须先向用户说明影响并获得明确确认。

## 开发环境

- ESP-IDF 固定使用：v5.5.5
- 固件 target 固定使用：esp32s3
- 当前固件工程路径：`D:\Des_Pet\firmware\character-dock-firmware`
- 不重新安装环境，不擅自更换 ESP-IDF 版本。

## 桌面客户端

- 桌面端自行开发，不基于现有桌宠项目 fork。
- 技术栈采用 Electron、React、TypeScript；React 仅运行在 renderer。
- 使用 electron-vite 管理 main、preload、renderer 的本地开发构建，避免额外并行启动器依赖。
- Electron main 负责串口和系统能力；preload 仅暴露最小安全 IPC；renderer 不直接访问串口或 Node API。
- BrowserWindow 使用 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；IPC 校验来源窗口及主 frame，并禁止页面导航/新窗口。
- Desktop Device Console V0.1 使用 `serialport` 13.0.0，串口仅由 main 内的 `SerialConsole` 管理，固定 115200 / 8N1 / 无流控。端口枚举后人工选择，不按 USB 信息认定设备身份。
- preload 仅暴露端口枚举、状态快照、连接、断开、Ping、状态/日志订阅；订阅返回取消函数，不暴露 channel、ipcRenderer 或任意发送能力。
- 此阶段串口仅发送冻结 `ping`。seq 从 1 递增，限制在 0..2147483647，仅允许一笔 Ping；按 seq + pong type + device/fw_version 校验响应。3 秒超时保留串口连接，不自动重连。
- 接收采用 UTF-8 StringDecoder + NDJSON buffer，普通非 JSON 行作为设备日志；接收行超过 16 KiB 丢弃到下一换行，协议 pong 仍遵守 512-byte JSON 正文限制。renderer 显示最近 300 条日志。

## 仓库结构

- 采用单仓库 monorepo。
- Git 根目录：`D:\Des_Pet`
- `app`、`firmware`、`docs`、`hardware` 都属于同一个 Character Dock 仓库。
- 远程仓库 `origin` 已绑定到 `https://github.com/DEER-HUA/character-dock.git`。
- 当前 `main` 跟踪 `origin/main`；最近已提交 checkpoint 为 `96090e7`（桌面客户端初始化）。
- 不使用 force push 或重写历史。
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
- 当前已实现 `ping -> pong` 及最小单轴 `stop -> ack` 接线；motion/status/home 未接入。
- JSON 解析使用 ESP-IDF 自带 `json` 组件中的 cJSON。
- 不引入不必要的大型第三方 JSON 库。
- 单条 JSON 正文本身最大长度：512 UTF-8 bytes。
- 512 bytes 不包含结尾 `\n`，不包含 C 字符串结束符 `\0`。
- C 实现至少需要为 JSON 正文准备 513 bytes buffer。
- `seq` 必须是整数，范围固定为 0 到 2147483647。
- 协议错误不改变设备 `state`。
- `state: "error"` 只用于未来真实设备/控制器故障。
- 桌面端不得依赖 `error.message` 文本做逻辑判断，只能依赖 `error.code`。

## Motion Protocol V0.1

- Motion Protocol V0.1 已冻结，协议依据为 `docs/PROTOCOL_V0.1.md`。
- 当前只冻结协议文档，不代表固件已实现 motion controller。
- `motion_id` 必填，长度为 1 到 32 ASCII bytes。
- `motion_id` 只允许 `A-Z`、`a-z`、`0-9`、`_`、`-`、`.`。
- `target_deg` 必填，单位为度，表示相对当前设备零点的绝对目标角度。
- `speed_dps` 必填，单位为度/秒，是运动速度依据。
- `duration_ms` 可选，单位为毫秒，只表示动作时间预算/期望时长。
- `duration_ms` 不覆盖 `speed_dps`，不反推速度，也不构成第二套运动控制规则。
- 未提供某个轴时，该轴状态保持不变。
- `ack` 只表示请求格式合法并已被控制器接受，不代表动作完成。
- `stop` 表示尽快停止当前动作并保持当前位置，不等于 `home`。
- `home` 表示请求设备执行回零流程并建立轴零点。
- V0.1 不包含 completed/event/queue 机制。
- `duration_too_short` 是预留错误码，V0.1 虚拟 controller 当前不产生该错误。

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
- 已完成临时单电机 bring-up：ESP32-S3 STEP=GPIO4、DIR=GPIO5、EN=GPIO6；EN 低有效。
- 当前测试驱动为 TMC2209 standalone STEP/DIR，未使用 TMC UART；PDN 和 CLK 接 GND，VIO=3.3V，VM 约 24V，ESP32 与驱动器共地。
- 当前 1/16 测试将 MS1、MS2 均接 HIGH；启动安全等待阶段 GPIO6/TMC EN 实测约 3.28V。
- 42BYGH34-401A：1.8° full step、200 full steps/rev；VREF 实测 1.21V，VM/GND 附近有外部电解电容。
- 绕组必须以电阻实测识别，不以卖家或其他资料中的导线颜色相序为准。当前电机实测黑-红约 2.4Ω、绿-蓝约 2.4Ω，其余组合 OL；实际接线 M1A=黑、M1B=红、M2A=绿、M2B=蓝。
- 错误按黑/绿、红/蓝分相时出现明显振动；DIR 仍能从 0V 切换到 3.3V。修正为黑/红一相、绿/蓝一相后正反转正常，异常抖动和明显噪声消失。
- 1/8 与 1/16 A/B 测试保持近似相同机械角度和机械速度：1/8 为每方向 400 pulses、100/200/100、80 -> 250 -> 80 pps；1/16 为每方向 800 pulses、200/400/200、160 -> 500 -> 160 pps。
- 1/16 + 简单加减速在当前单电机测试中运动正常，启动、运行、减速/停止基本听不到声音，实测静音表现优于 1/8。该参数仅为“已真机验证候选基线”，不是最终产品参数或不可更改决定。
- 旧 1/16 阻塞式 bring-up、新 RMT 单轴正反转/加减速、UART/RMT 并发及 stop/restart 均已按用户报告通过真机验证。RMT 基线为 ESP-IDF 5.5.5、非 DMA、48 symbols、STEP HIGH 10 us；每方向 800 pulses、200/400/200、160 -> 500 -> 160 pps。此为当前单轴候选基线，不是最终产品参数。
- 协议 stop 与 disable driver 分开：成功 stop 只停止 STEP，运动时 EN 仍为 LOW 保持励磁；测试 cleanup 可 EN HIGH，底层故障保留断励磁的安全路径。没有编码器，不承诺实际位置反馈或失步检测。
- 当前 stop 测试中，电机任务在 RMT 中断分配的 CPU 核上独占 executor；protocol 经注册的接受回调通知该任务，ack 只表示已接受。用户报告的真机日志：10809 ms motion active，11099 ms stop received/accepted，11109 ms stopped（STEP LOW、driver enable unchanged）并 armed restart；16119 ms 开始新的同方向 80 pulses/160 pps，16639 ms 完成，17639 ms cleanup 后 driver disabled。实物观察为原 800-pulse 动作提前停止、静止约 5 秒、EN 保持励磁，之后只有新约 9°动作；没有旧 transaction 恢复或重放。该自动 restart 仅为本轮 harness 验收步骤，不是协议 stop 的自动恢复语义。
- RMT 运动期间 UART/Protocol 并发已真机通过：5 对正反动作期间发送 ping seq=1/2/3，均在相应 motion complete 前返回 pong；电机运行无明显噪声，未观察到卡顿或异常声音。
- 单轴 RMT executor 核心验收已完成。下一阶段为桌面端 -> Protocol V0.1 -> ESP32 -> yaw 单轴实体电机最小端到端联调；AS5600/位置反馈不作为该阶段前置条件。带负载、多轴、长期运行、RMT sync manager、DMA、pitch/roll、homing 与 TMC UART 仍未验证。
- 正式 STEP 执行层先采用 ESP-IDF 5.5.5 的非 DMA RMT TX，每轴一个 channel、48 symbols；本轮只实例化 yaw。ESP32-S3 有 4 个 TX 候选通道，第四个暂预留；这不冻结另外两轴的 GPIO 或电机。

## 运动轴命名

后续运动轴概念：

- `yaw`：底部水平旋转关节，带动上方整个机构
- `pitch`：中部前后倾关节
- `roll`：上部左右倾关节

协议 V0.1 中各轴表示串联机械关节自身相对设备零点的角度，而非世界坐标系最终姿态的 Euler angles。本轮不做逆运动学或机构补偿；不改变冻结协议字段及范围。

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
