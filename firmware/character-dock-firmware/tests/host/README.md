# 固件主机回归测试

输入安全测试编译真实的 `serial_transport.c`、`json_lexical.c`、`protocol.c` 和现有
ESP-IDF 安装中的 cJSON。UART 使用内存字节流 shim；此组 controller 回调仅计数。
transaction/worker 与 V0.2 联合测试使用真实 motion_controller 状态机/worker，
以可控 task、clock、executor shim 注入竞争和故障。不链接真实 GPIO/RMT，不打开串口。

需要 Python 3 和本机 C 编译器（GCC、Clang 或 TinyCC），不使用 Xtensa 编译器。
编译产物与测试头文件位于临时目录，测试结束自动清理；不增加 Python 包依赖。

在固件目录运行：

```powershell
$env:IDF_PATH = 'D:\Espressif\.espressif\v5.5.5\esp-idf'
$env:CC = Join-Path $env:TEMP 'character-dock-host-tools\tcc\tcc.exe'
python -m unittest discover -s tests/host -v
```

`CC` 可以改成本机 GCC/Clang 的路径。上述 TinyCC 是本轮从官方 releases 下载、
解压到临时目录的测试工具，没有安装到系统或加入固件依赖。版本 0.9.27 win64，
压缩包 SHA256：`34a721949a2583fdff725312da092fa0f5f1f284b702e6f811c6954714faabb2`。
下载入口：<https://download.savannah.gnu.org/releases/tinycc/tcc-0.9.27-win64-bin.zip>。

可选 `HOST_CFLAGS_JSON` / `HOST_LDFLAGS_JSON` 为额外参数的 JSON 数组。
测试覆盖非法数字、控制字符/escape、NUL、CR 正文、CRLF、511/512/513-byte 边界、
超长与无效帧恢复、分块/多帧，以及合法 ping/stop/yaw 的协议回归。
词法函数只检查 token，JSON 对象/数组结构仍由 cJSON 验证。

## V0.2 验证边界

- `test_motion_transactions.py` / `test_motion_worker.py` 保留 generation 所有权、
  cleanup busy、迟到通知隔离，并验证 ACK 之前不能启动和 Stop 先绑定时不能被 completion 覆盖。
- `test_protocol_v02.py` 联合验证 pong 版本、ACK/终态顺序、拒绝码、零步数、Stop/完成竞争、
  运行/清理故障、watchdog、旧 cleanup 无副作用、事件输出时下一事务可接受，
  并检查每个输出的字段集合、failure_code 条件、原 seq/motion_id 和 512-byte 正文上限。
- 当前 watchdog 从 ACK 成功写入开始一次性计算：primary 波形时间、44 pulses纠偏
  预算、reference及最多8个verify窗口、100 ms首次settle、DIR开销，整体加50%余量及1秒。
  correction不续期；RMT完成仍必须端点verify，deadline先到不能直接completed。
  此策略不使用 `duration_ms` 覆盖速度，也不以 timeout 推断完成。
- `test_serial_tx.py` 使用两个真实 host 线程及 OS mutex；UART shim 每字节让出 CPU，
  验证 ACK/error/pong 与 motion_result 共 120 帧不互相插字节，另检查 TX 正文长度/LF。
  新增三线程测试经过实际安装的 log vprintf sink 输出 400 个日志单元和 400 条协议帧，
  同时覆盖短日志、超过 256 bytes 的日志和堆格式化路径。TinyCC/Windows 的旧 MSVCRT
  `vsnprintf` 截断返回值由测试适配为 newlib 的 C99 语义；不替换生产 TX、mutex 或格式化逻辑。
  Windows 使用 Win32，其他平台使用 pthread；链接参数覆盖时需保留该平台必要的线程库。
- `test_stepper_executor.py` 编译真实 executor/profile 源码，使用 GPIO/RMT/信号量 shim，
  验证 10 us HIGH、15-bit LOW、整数 rounding 边界、零步数、160 pps 基线、镜像 ramp、
  preflight/start 共用校验、正常 Stop 的 EN unchanged，以及 RMT disable 失败时的 EN HIGH
  隔离与 FAULT 锁存。atomic shim 仅模拟串行 ISR 注入，不证明真实多核原子操作或物理电平。
- V0.2 联合测试还覆盖 EN 隔离确认之前不发布终态、fault 后拒绝新 motion、deadline 后
  收取既有 completion/fault、正数 short-write、Stop ACK TX 失败与终态 TX 失败不回放。
  如果 EN 隔离 API 未成功，controller 保留 CLEANUP 所有权并重试，不声称安全终态；
  此保守路径不能用来承诺 GPIO 永久失效情况下仍可交付有限终态。
- Stop/timeout 回归在实际 worker 的最后一次 `wait(0)` 返回 still-running 后、
  timeout claim 取得 controller 锁之前注入 Stop；另在 timeout CLEANUP 提交后、
  fault cleanup 前注入 Stop。检查正常 Stop EN unchanged、无 fault isolation、
  timeout 首因不被改写、deadline 已到但RMT completion可收取时仍不能绕过反馈完成，
  以及各交错恰好一个终态。状态层另覆盖未 ACK、旧 generation 和其它 cleanup owner。
  注入只在 host 的锁/executor shim 内，不向固件添加测试 hook、delay 或优先级策略。

## Startup Reference V1 验证边界（原119项回归，适配闭环端点条件）

- 全套 119 项测试继续调用真实 controller worker 与 transaction ownership helper；
  settle 使用 host clock / task shim 推进虚拟时间，不真实 sleep 100 ms，不改变生产常量。
- 首次 0°验证 ACK 后 enable、100 ms settle、reference commit、0 次 executor start、
  completed / true；首次 +45°验证 commit 后授权 400 pulses，正常完成为 400 steps。
  REFERENCED zero-delta 不重复 enable-settle；ACK 失败仍不使能、不建 reference。
- Stop 注入覆盖 settle 中、commit 锁之前、commit 后授权之前、授权之后；
  同时检查 stopped 的 position_valid、UNKNOWN 拒绝 0°/45°、唯一终态和 EN unchanged。
  settle timeout 与 Stop 双方获胜路径、enable 失败、旧 generation 和 timeout ownership
  阻止 reference/STEP 授权均有覆盖。原 Protocol/executor/observer 回归继续执行。
- 这些测试证明软件分支与 ownership 边界，不证明没有 VM sense 时实际供电、
  100 ms 的物理 settle 充分性、励磁位移、机械端点或真实多核时序。

## Yaw Closed-loop V1 验证边界

- 全套194项通过：原119项保留并适配新端点条件，新增50项闭环及25项deadline回归。`test_yaw_feedback.py`
  编译真实yaw_feedback纯数据helper和包含真实controller的worker fixture；
  `feedback_fixture.h`为旧worker/Protocol回归提供健康20Hz缓存模型，不复制控制状态机。
- helper覆盖重复cache、S+1丢弃/S+2候选、timestamp/age、continuity/磁状态、稳定跨度、
  unwrapped count跨RAW边界、独立feedback zero、理论纠偏、18/44预算、重试/最小脉冲、
  改善/反向hunting、灰色带额外窗口和失败。
- worker覆盖首次0和45、正常主运动verify、纠偏/reverify/ledger、已有reference的zero-delta
  验证及漂移纠偏、首次0漂移仍禁止STEP、preflight失效、reference/endpoint失效不hard-latch、
  各阶段Stop、noSTEP健康Stop保留true/漂移则false、timeout双方ownership竞争、ACK失败、
  current_steps延后提交、总deadline不续期、下一事务与旧generation/burst隔离。
- executor测试注入真实production completion helper的旧ticket：相同pulse count的下一burst
  不能被旧ticket完成，错误wait ticket也不能收取当前完成事件。host串行ISR注入不证明真实
  多核时序；生产仍要求同核单owner、queue depth=1及完整reap。
- deadline回归在worker实际preflight/verify/settle之后、进入production锁之前推进虚拟clock，
  覆盖completion、primary、correction #1/#2、controller reference commit，不靠sleep碰运气。
  同时直接调用真实controller的`yaw_advance_locked`，对arm、controller reference、feedback reference、
  primary/correction grant、verify、completion、phase、普通feedback failure九类transition检查
  `now==deadline`的timeout/CLEANUP及`now==deadline-1 us`的正常推进。timeout后反复调用旧worker
  reference/burst/completion等入口，状态不变、不start、不提交target、唯一failed/execution_timeout。
  fixture包含production controller源码，没有复制版ownership/deadline状态机；硬件依旧为shim。
- AS5600采样、GPIO/RMT、电源、机械端点是shim；测试未验证真实采样抖动、纠偏方向/收敛、
  hardware wrap或Stop电气时序。image build与194测试PASS都不表示闭环真机PASS。

所有测试都是软件验证，不构成 V0.2 真机、RMT 时序、物理串口延迟或故障电气安全验收。
