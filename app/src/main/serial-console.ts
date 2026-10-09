import { SerialPort } from 'serialport'
import type { DeviceLog, DeviceState, MotionResult, PingResult, SerialPortInfo, StopResult, UnknownReason } from '../shared/device'
import { NdjsonReceiver } from './ndjson-receiver.ts'

const MAX_SEQ = 2147483647
type ConsolePort = Pick<SerialPort, 'path' | 'isOpen' | 'closing' | 'on' | 'removeListener' | 'open' | 'close' | 'write'>
type PortResource = 'unopened' | 'open' | 'closing' | 'close_failed' | 'closed'

// Test seam for the transport only. Framing, correlation and lifecycle stay in production.
interface ConsoleOptions {
  createPort?: (path: string) => ConsolePort
  listPorts?: () => Promise<SerialPortInfo[]>
  requestTimeoutMs?: number
}

interface PendingRequest {
  seq: number
  type: 'ping' | 'stop'
  timer: ReturnType<typeof setTimeout>
  resolve: (result: PingResult | StopResult) => void
  reject: (error: Error) => void
}

interface PendingMotion {
  seq: number
  motionId: string
  phase: 'awaiting_accept' | 'accepted'
  acceptTimer: ReturnType<typeof setTimeout> | null
  resolve: (result: MotionResult) => void
}

export class SerialConsole {
  private port: ConsolePort | null = null
  // Connection ownership only; unrelated to protocol seq/motion lifecycle.
  private connectionEpoch = 0
  private pendingConnectEpoch: number | null = null
  private closingPorts = new WeakMap<ConsolePort, Promise<void>>()
  // isOpen is a communication getter: SerialPort returns false during closing.
  // Only a successful close callback/event confirms release of an opened resource.
  private portResources = new WeakMap<ConsolePort, PortResource>()
  private receiver = new NdjsonReceiver()
  private nextSeq = 1
  private pending: PendingRequest | null = null
  private motion: PendingMotion | null = null
  private state: DeviceState = {
    revision: 0, connection: 'disconnected', portPath: null,
    pingPending: false, requestPending: false, lastAction: null, motion: null,
    protocolVersion: null, positionUncertain: false, pong: null, error: null,
  }
  private readonly onState: (state: DeviceState) => void
  private readonly onLog: (log: DeviceLog) => void
  private readonly options: ConsoleOptions

  constructor(onState: (state: DeviceState) => void, onLog: (log: DeviceLog) => void, options: ConsoleOptions = {}) {
    this.onState = onState
    this.onLog = onLog
    this.options = options
  }

  getState(): DeviceState {
    return { ...this.state, pong: this.state.pong ? { ...this.state.pong } : null,
      lastAction: this.state.lastAction ? { ...this.state.lastAction } : null,
      motion: this.state.motion ? { ...this.state.motion,
        result: this.state.motion.result ? { ...this.state.motion.result } : null } : null }
  }

  async listPorts(): Promise<SerialPortInfo[]> {
    const ports = this.options.listPorts ? await this.options.listPorts() : await SerialPort.list()
    return ports.map(({ path, manufacturer, vendorId, productId }) => ({ path, manufacturer, vendorId, productId }))
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
  }

  async connect(path: string): Promise<void> {
    if (typeof path !== 'string' || path.length === 0 || path.length > 256) throw new Error('请选择有效串口')
    if (this.port) throw new Error('请先断开当前串口')
    if (this.pendingConnectEpoch !== null) throw new Error('已有串口正在连接或已连接')
    const epoch = ++this.connectionEpoch
    this.pendingConnectEpoch = epoch
    const ownsConnect = (): boolean => this.connectionEpoch === epoch && this.pendingConnectEpoch === epoch
    const canceled = (): Error => new Error('连接已取消')
    try {
      const ports = await this.listPorts()
      if (!ownsConnect()) throw canceled()
      if (!ports.some((info) => info.path === path)) throw new Error('所选串口已不存在，请刷新')
      if (this.port) throw new Error('已有串口正在连接或已连接')
      const port = this.options.createPort ? this.options.createPort(path) : new SerialPort({
        path, baudRate: 115200, dataBits: 8, parity: 'none', stopBits: 1,
        rtscts: false, xon: false, xoff: false, autoOpen: false,
      })
      if (!ownsConnect()) throw canceled()
      const isConnected = (): boolean => ownsConnect() && this.port === port && this.state.connection === 'connected'
      this.port = port
      this.portResources.set(port, 'unopened')
      this.receiver.reset()
      this.update({ connection: 'connecting', portPath: path, pong: null, protocolVersion: null, error: null })
      port.on('data', (chunk: Buffer) => {
        if (this.port !== port || this.state.connection === 'disconnected') return
        this.receiver.push(chunk, (line) => {
          // Loss may occur synchronously while dispatching an earlier line.
          if (this.port === port && this.state.connection !== 'disconnected') this.receiveLine(line)
        }, () => this.log('console', '接收行超过 16 KiB，已丢弃至下一换行符'))
      })
      port.on('error', (error: Error) => this.portFailed(port, error.message))
      port.on('close', () => {
        // @serialport/stream clears closing BEFORE its real close event. A
        // duplicate/stale notification while binding close is pending is no proof.
        if (port.closing) return
        this.portResources.set(port, 'closed')
        if (this.port !== port) return
        const lostConnection = this.state.connection === 'connected'
        const error = this.state.connection === 'disconnected' ? this.state.error : '串口已关闭或设备已移除'
        this.port = null
        // Revoke availability/trust before notifying Main or settling requests.
        // An intentional disconnect already published disconnected beforehand.
        this.update({ connection: 'disconnected', portPath: null, pong: null, protocolVersion: null,
          positionUncertain: this.state.positionUncertain || lostConnection, error })
        this.cancelPending(error ?? '串口已断开')
        this.receiver.reset()
        if (lostConnection) this.log('console', 'Transport lost; position unknown; physical motor stop unconfirmed (accepted motion may continue)')
        this.log('console', error ?? `已断开 ${port.path}`)
      })
      await new Promise<void>((resolve, reject) => {
        const abandon = (): void => {
          // A submitted OS open can finish late. Close its own object, never a
          // newer port; keep this Promise pending if resource cleanup hangs.
          if (this.needsClose(port)) {
            void this.closePort(port).then(() => reject(canceled()), reject)
          } else {
            if (this.port === port) {
              this.port = null
              this.update({ connection: 'disconnected', portPath: null, pong: null, protocolVersion: null })
            }
            reject(canceled())
          }
        }
        // A connecting-state listener may synchronously invalidate before open.
        if (!ownsConnect() || this.port !== port || this.state.connection !== 'connecting') { abandon(); return }
        port.open((error) => {
          if (!error) this.portResources.set(port, 'open')
          if (!ownsConnect() || this.port !== port || this.state.connection !== 'connecting') { abandon(); return }
          if (error) { this.portFailed(port, error.message); reject(error); return }
          this.update({ connection: 'connected', error: null })
          if (!isConnected()) { abandon(); return }
          this.log('console', `已连接 ${path} · 115200 8N1`)
          if (!isConnected()) { abandon(); return }
          resolve()
        })
      })
      if (!isConnected()) {
        if (this.needsClose(port)) await this.closePort(port)
        throw canceled()
      }
    } finally {
      if (this.pendingConnectEpoch === epoch) this.pendingConnectEpoch = null
    }
  }

  invalidatePendingConnect(): void {
    if (this.pendingConnectEpoch === null) return
    ++this.connectionEpoch
    this.pendingConnectEpoch = null
  }

  async disconnect(): Promise<void> {
    this.invalidatePendingConnect()
    const port = this.port
    this.cancelPending('串口已断开')
    this.receiver.reset()
    this.update({ connection: 'disconnected', portPath: port?.path ?? null, pong: null, protocolVersion: null, error: null })
    if (!port) return
    if (this.needsClose(port)) {
      await this.closePort(port)
    } else {
      this.port = null
      this.update({ portPath: null })
      this.log('console', `已断开 ${port.path}`)
    }
  }

  private closePort(port: ConsolePort): Promise<void> {
    const existing = this.closingPorts.get(port)
    if (existing) return existing
    let resolve!: () => void
    let reject!: (error: Error) => void
    const closing = new Promise<void>((yes, no) => { resolve = yes; reject = no })
    this.closingPorts.set(port, closing)
    this.portResources.set(port, 'closing')
    const onClose = (): void => { if (!port.closing) finish() }
    const onError = (error: Error): void => {
      // An externally initiated close has no callback here. Its failure emits
      // error after clearing closing; errors during the pending close don't finish it.
      if (!port.closing) finish(error)
    }
    const finish = (error?: Error | null): void => {
      if (this.closingPorts.get(port) !== closing) return
      this.closingPorts.delete(port)
      port.removeListener('close', onClose)
      port.removeListener('error', onError)
      if (error) {
        this.portResources.set(port, 'close_failed')
        if (this.port === port) this.update({ error: `关闭串口失败：${error.message}` })
        this.log('console', `physical stop unconfirmed: 关闭串口 ${port.path} 失败：${error.message}`)
        reject(error)
      } else {
        this.portResources.set(port, 'closed')
        if (this.port === port) {
          this.port = null
          this.update({ connection: 'disconnected', portPath: null, pong: null, protocolVersion: null })
        }
        resolve()
      }
    }
    // An already-closing port (e.g. error cleanup) must not receive another close.
    port.on('close', onClose)
    port.on('error', onError)
    if (!port.closing) {
      try { port.close(finish) } catch (error) { finish(error instanceof Error ? error : new Error(String(error))) }
    }
    return closing
  }

  private needsClose(port: ConsolePort): boolean {
    const resource = this.portResources.get(port)
    return port.isOpen || port.closing || resource === 'open' || resource === 'closing' || resource === 'close_failed'
  }

  ping(): Promise<PingResult> {
    return this.sendRequest('ping').then((result) => {
      if (!('type' in result) || result.type !== 'pong') throw new Error('非预期 Ping 响应')
      return result
    })
  }

  sendMotion(targetDeg: 0 | 45, speedDps: 18): Promise<MotionResult> {
    const rejected = (errorCode: string, message: string): Promise<MotionResult> =>
      Promise.resolve({ outcome: 'rejected', seq: null, errorCode, message })
    if ((targetDeg !== 0 && targetDeg !== 45) || speedDps !== 18) return rejected('invalid_action', '仅允许 yaw 0° 或 +45°、18 deg/s 测试')
    if (!this.port?.isOpen || this.state.connection !== 'connected') return rejected('not_connected', '请先连接串口')
    if (this.state.protocolVersion !== '0.2') return rejected('unsupported_capability', 'Protocol V0.2 required；请先 Ping 确认协议能力')
    if (this.state.positionUncertain) return rejected('position_unknown', '设备位置已不可确认；重新建立 session zero 后才能发送绝对 yaw')
    if (this.motion || this.pending) return rejected('client_busy', '已有动作或请求正在等待响应；不排队')
    if (this.nextSeq > MAX_SEQ) return rejected('seq_exhausted', 'seq 已用尽，请重启客户端')
    const seq = this.nextSeq++
    const motionId = targetDeg === 45 ? 'desktop_yaw_45' : 'desktop_yaw_zero'
    return new Promise<MotionResult>((resolve) => {
      // The final resolver and correlation exist BEFORE write, including same-chunk ACK/result.
      const timer = setTimeout(() => this.unknownMotion('accept_timeout', 'motion ACK timeout；接受情况与位置无法确认'), this.requestTimeoutMs)
      this.motion = { seq, motionId, phase: 'awaiting_accept', acceptTimer: timer, resolve }
      const label = targetDeg === 45 ? 'Yaw +45°' : 'Yaw 0°'
      this.update({ motion: { seq, motionId, label, phase: 'awaiting_accept', result: null },
        lastAction: { label, seq, status: 'pending', error: null }, requestPending: true, error: null })
      this.write({ type: 'motion', seq, motion_id: motionId, axes: { yaw: { target_deg: targetDeg, speed_dps: speedDps } } }, (error) => {
        if (error && this.motion?.seq === seq) this.unknownMotion('write_error', error.message)
      })
    })
  }

  sendStop(): Promise<StopResult> {
    return this.sendRequest('stop').then((result) => {
      if ('type' in result) throw new Error('非预期 Stop 响应')
      return result
    })
  }

  // One immediate Ping/Stop slot plus one motion lifecycle. Stop never waits for a look terminal.
  private sendRequest(type: 'ping' | 'stop'): Promise<PingResult | StopResult> {
    const fail = (code: string, message: string): Promise<PingResult | StopResult> => type === 'stop'
      ? Promise.resolve({ outcome: 'rejected', seq: null, errorCode: code, message }) : Promise.reject(new Error(message))
    if (!this.port?.isOpen || this.state.connection !== 'connected') return fail('not_connected', '请先连接串口')
    if (this.pending || (type === 'ping' && this.motion)) return fail('client_busy', '已有请求正在等待响应')
    if (this.nextSeq > MAX_SEQ) return fail('seq_exhausted', 'seq 已用尽，请重启客户端')
    const seq = this.nextSeq++
    return new Promise<PingResult | StopResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.seq === seq) this.finishRequest('request_timeout', `${type} timeout（seq=${seq}；接受情况无法确认）`)
      }, this.requestTimeoutMs)
      this.pending = { seq, type, timer, resolve, reject }
      this.update({ pingPending: type === 'ping', requestPending: true, error: null,
        ...(type === 'stop' ? { lastAction: { label: 'Stop', seq, status: 'pending', error: null } as const } : {}) })
      this.write({ type, seq }, (error) => {
        if (error && this.pending?.seq === seq) this.finishRequest('write_error', error.message)
      })
    })
  }

  private write(message: object, callback: (error?: Error | null) => void): void {
    const json = JSON.stringify(message)
    this.log('protocol', `TX ${json}`)
    try { this.port!.write(`${json}\n`, callback) } catch (error) { callback(error instanceof Error ? error : new Error(String(error))) }
  }

  private receiveLine(line: string): void {
    if (!line.trim()) return
    let message: unknown
    try { message = JSON.parse(line) } catch { this.log('device', line); return }
    this.log('protocol', `RX ${line}`)
    if (!message || typeof message !== 'object' || Array.isArray(message)) return
    const response = message as Record<string, unknown>
    if (Buffer.byteLength(line, 'utf8') > 512) { this.log('console', '协议 JSON 超过 512 bytes，已忽略'); return }
    if (response.type === 'motion_result') { this.receiveTerminal(response); return }
    const motion = this.motion
    if (motion && response.seq === motion.seq) {
      if (response.type === 'error' && typeof response.code === 'string' && typeof response.message === 'string') {
        if (motion.phase !== 'awaiting_accept') { this.unknownMotion('protocol_violation', 'motion ACK 后收到请求拒绝'); return }
        if (response.code === 'position_unknown') this.update({ positionUncertain: true })
        this.finishMotion({ outcome: 'rejected', seq: motion.seq, errorCode: response.code, message: response.message })
      } else if (response.type === 'ack' && response.request_type === 'motion' && response.motion_id === motion.motionId) {
        if (motion.phase === 'accepted') { this.log('console', '重复 motion ACK，已忽略'); return }
        if (motion.acceptTimer !== null) clearTimeout(motion.acceptTimer)
        motion.acceptTimer = null
        motion.phase = 'accepted'
        // Firmware owns execution timeout and the final motion_result. No desktop completion timer.
        this.update({ motion: this.state.motion ? { ...this.state.motion, phase: 'accepted' } : null,
          requestPending: this.pending !== null,
          ...(this.state.lastAction?.seq === motion.seq ? { lastAction: { ...this.state.lastAction, status: 'accepted' } as const } : {}) })
      }
      return
    }
    const pending = this.pending
    if (!pending || response.seq !== pending.seq) return
    if (response.type === 'error' && typeof response.code === 'string' && typeof response.message === 'string') {
      if (response.code === 'position_unknown') this.update({ positionUncertain: true })
      this.finishRequest(response.code, response.message)
      return
    }
    let result: PingResult | StopResult
    if (pending.type === 'ping') {
      if (response.type !== 'pong') return
      if (response.device !== 'character_dock' || typeof response.fw_version !== 'string' || !response.fw_version.trim()) {
        this.finishRequest('invalid_response', 'pong 字段不符合冻结协议'); return
      }
      if (response.protocol_version !== undefined && typeof response.protocol_version !== 'string') {
        this.log('console', 'pong 协议能力字段无效；Ping 仍有效，V0.2 动作未启用')
      }
      result = { type: 'pong', seq: pending.seq, device: response.device, fw_version: response.fw_version,
        ...(typeof response.protocol_version === 'string' ? { protocol_version: response.protocol_version } : {}) }
    } else {
      if (response.type !== 'ack' || response.request_type !== 'stop') return
      result = { outcome: 'accepted', seq: pending.seq, requestType: 'stop' }
    }
    clearTimeout(pending.timer)
    this.pending = null
    this.update({ pingPending: false, requestPending: this.motion?.phase === 'awaiting_accept', error: null,
      ...('type' in result ? { pong: result, protocolVersion: result.protocol_version ?? null } : {
        lastAction: { label: 'Stop', seq: pending.seq, status: 'accepted', error: null },
      }) })
    // Stop acceptance has no position information. Only the original terminal decides trust.
    pending.resolve(result)
  }

  private receiveTerminal(response: Record<string, unknown>): void {
    const motion = this.motion
    if (!motion || response.seq !== motion.seq || response.motion_id !== motion.motionId) {
      this.log('console', 'orphan / duplicate / wrong-id motion_result，已忽略'); return
    }
    if (motion.phase !== 'accepted') { this.unknownMotion('protocol_violation', 'Protocol V0.2 lifecycle violation：terminal before ACK'); return }
    const outcome = response.outcome
    if (typeof response.position_valid !== 'boolean' ||
        (outcome !== 'completed' && outcome !== 'stopped' && outcome !== 'failed') ||
        (outcome === 'failed' ? response.failure_code !== 'execution_timeout' && response.failure_code !== 'device_fault' : 'failure_code' in response)) {
      this.unknownMotion('protocol_violation', 'Protocol V0.2 lifecycle violation：无效 motion_result 字段'); return
    }
    const result: MotionResult = outcome === 'failed'
      ? { outcome, seq: motion.seq, motionId: motion.motionId, positionValid: response.position_valid,
          failureCode: response.failure_code as 'execution_timeout' | 'device_fault' }
      : { outcome, seq: motion.seq, motionId: motion.motionId, positionValid: response.position_valid }
    this.update({ positionUncertain: !response.position_valid })
    this.finishMotion(result)
  }

  private finishMotion(result: MotionResult): void {
    const motion = this.motion
    if (!motion) return
    if (motion.acceptTimer !== null) clearTimeout(motion.acceptTimer)
    this.motion = null
    const error = result.outcome === 'rejected' || result.outcome === 'unknown' ? result.message :
      result.outcome === 'failed' ? result.failureCode : null
    this.update({ motion: this.state.motion ? { ...this.state.motion, phase: 'terminal', result } : null,
      requestPending: this.pending !== null, error,
      ...(this.state.lastAction?.seq === motion.seq ? { lastAction: { ...this.state.lastAction, status: result.outcome, error } } : {}) })
    motion.resolve(result)
  }

  private unknownMotion(reason: UnknownReason, message: string): void {
    if (!this.motion) return
    this.update({ positionUncertain: true })
    this.finishMotion({ outcome: 'unknown', seq: this.motion.seq, motionId: this.motion.motionId, reason, message })
    this.log('console', message)
  }

  private finishRequest(errorCode: string, message: string): void {
    const pending = this.pending
    if (!pending) return
    clearTimeout(pending.timer)
    this.pending = null
    const reason = errorCode === 'request_timeout' ? 'accept_timeout' :
      errorCode === 'disconnected' ? 'disconnected' : errorCode === 'write_error' ? 'write_error' : null
    this.update({ pingPending: false, requestPending: this.motion?.phase === 'awaiting_accept', error: message,
      ...(pending.type === 'stop' ? { lastAction: { label: 'Stop', seq: pending.seq,
        status: reason ? 'unknown' : 'rejected', error: `${errorCode}: ${message}` } as const } : {}) })
    this.log('console', message)
    if (pending.type === 'ping') pending.reject(new Error(`${errorCode}: ${message}`))
    else pending.resolve(reason ? { outcome: 'unknown', seq: pending.seq, reason, message } :
      { outcome: 'rejected', seq: pending.seq, errorCode, message })
  }

  private cancelPending(message: string): void {
    this.unknownMotion('disconnected', message)
    this.finishRequest('disconnected', message)
  }

  private portFailed(port: ConsolePort, reason: string): void {
    if (this.port !== port) return
    const lostConnection = this.state.connection === 'connected'
    const ownsResource = this.needsClose(port)
    this.update({ connection: 'disconnected', portPath: ownsResource ? port.path : null, pong: null, protocolVersion: null,
      positionUncertain: this.state.positionUncertain || lostConnection, error: reason })
    this.cancelPending(reason)
    this.receiver.reset()
    if (lostConnection) this.log('console', 'Transport lost; position unknown; physical motor stop unconfirmed (accepted motion may continue)')
    this.log('console', reason)
    if (!ownsResource) this.port = null
    else if (!this.closingPorts.has(port) && this.portResources.get(port) !== 'close_failed') {
      // Same cleanup ownership as explicit Disconnect/Shutdown. Consume failure
      // here; keep the resource/path until a confirmed close or an explicit retry.
      void this.closePort(port).catch(() => {})
    }
  }

  private get requestTimeoutMs(): number { return this.options.requestTimeoutMs ?? 3000 }

  private update(changes: Partial<DeviceState>): void {
    this.state = { ...this.state, ...changes, revision: this.state.revision + 1 }
    this.onState(this.getState())
  }

  private log(kind: DeviceLog['kind'], text: string): void {
    this.onLog({ timestamp: new Date().toISOString(), kind, text })
  }
}
