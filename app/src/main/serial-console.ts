import { SerialPort } from 'serialport'
import type { DeviceLog, DeviceState, PingResult, SerialPortInfo } from '../shared/device'
import { NdjsonReceiver } from './ndjson-receiver'

const PING_TIMEOUT_MS = 3000
const MAX_SEQ = 2147483647

interface PendingPing {
  seq: number
  timer: ReturnType<typeof setTimeout>
  resolve: (result: PingResult) => void
  reject: (error: Error) => void
}

export class SerialConsole {
  private port: SerialPort | null = null
  private receiver = new NdjsonReceiver()
  private nextSeq = 1
  private pending: PendingPing | null = null
  private state: DeviceState = {
    revision: 0, connection: 'disconnected', portPath: null,
    pingPending: false, pong: null, error: null,
  }
  private readonly onState: (state: DeviceState) => void
  private readonly onLog: (log: DeviceLog) => void

  constructor(onState: (state: DeviceState) => void, onLog: (log: DeviceLog) => void) {
    this.onState = onState
    this.onLog = onLog
  }

  getState(): DeviceState {
    return { ...this.state, pong: this.state.pong ? { ...this.state.pong } : null }
  }

  async listPorts(): Promise<SerialPortInfo[]> {
    return (await SerialPort.list()).map(({ path, manufacturer, vendorId, productId }) => ({
      path, manufacturer, vendorId, productId,
    })).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
  }

  async connect(path: string): Promise<void> {
    if (typeof path !== 'string' || path.length === 0 || path.length > 256) {
      throw new Error('请选择有效串口')
    }
    if (this.port) throw new Error('请先断开当前串口')
    const ports = await this.listPorts()
    if (!ports.some((info) => info.path === path)) throw new Error('所选串口已不存在，请刷新')
    // Recheck after asynchronous enumeration to prevent concurrent opens.
    if (this.port) throw new Error('已有串口正在连接或已连接')
    const port = new SerialPort({
      path, baudRate: 115200, dataBits: 8, parity: 'none', stopBits: 1,
      rtscts: false, xon: false, xoff: false, autoOpen: false,
    })
    this.port = port
    this.receiver.reset()
    this.update({ connection: 'connecting', portPath: path, pong: null, error: null })
    port.on('data', (chunk: Buffer) => {
      if (this.port !== port) return
      this.receiver.push(chunk, (line) => this.receiveLine(line), () => {
        this.log('console', '接收行超过 16 KiB，已丢弃至下一换行符')
      })
    })
    port.on('error', (error: Error) => this.portFailed(port, error.message))
    port.on('close', () => {
      if (this.port !== port) return
      const error = this.state.connection === 'disconnected' ? this.state.error :
        '串口已关闭或设备已移除'
      this.port = null
      this.finishPing(new Error(error ?? '串口已断开'))
      this.receiver.reset()
      this.update({ connection: 'disconnected', portPath: null, pong: null, error })
      this.log('console', error ?? `已断开 ${port.path}`)
    })
    await new Promise<void>((resolve, reject) => {
      port.open((error) => {
        if (this.port !== port) {
          if (!error && port.isOpen) port.close(() => {})
          reject(new Error('连接已取消'))
          return
        }
        if (error) {
          this.portFailed(port, error.message)
          reject(error)
          return
        }
        this.update({ connection: 'connected', error: null })
        this.log('console', `已连接 ${path} · 115200 8N1`)
        resolve()
      })
    })
  }

  async disconnect(): Promise<void> {
    const port = this.port
    this.finishPing(new Error('串口已断开'))
    this.receiver.reset()
    this.update({ connection: 'disconnected', portPath: port?.path ?? null, pong: null, error: null })
    if (!port) return
    if (port.isOpen && !port.closing) {
      await new Promise<void>((resolve, reject) => port.close((error) => {
        if (error) {
          this.update({ error: `关闭串口失败：${error.message}` })
          reject(error)
        } else {
          if (this.port === port) this.port = null
          this.update({ portPath: null })
          resolve()
        }
      }))
    } else if (!port.isOpen) {
      this.port = null
      this.update({ portPath: null })
      this.log('console', `已断开 ${port.path}`)
    }
    // An opening port is closed by its open callback after cancellation.
  }

  ping(): Promise<PingResult> {
    const port = this.port
    if (!port?.isOpen || this.state.connection !== 'connected') {
      return Promise.reject(new Error('请先连接串口'))
    }
    if (this.pending) return Promise.reject(new Error('已有 Ping 正在等待响应'))
    if (this.nextSeq > MAX_SEQ) return Promise.reject(new Error('seq 已用尽，请重启客户端'))
    const seq = this.nextSeq++
    return new Promise<PingResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.seq === seq) this.finishPing(new Error(`ping timeout（seq=${seq}，3 秒）`))
      }, PING_TIMEOUT_MS)
      this.pending = { seq, timer, resolve, reject }
      this.update({ pingPending: true, pong: null, error: null })
      const message = JSON.stringify({ type: 'ping', seq })
      this.log('protocol', `TX ${message}`)
      // This is the only serial write in V0.1. No arbitrary command API exists.
      port.write(`${message}\n`, (error) => {
        if (error && this.pending?.seq === seq) this.finishPing(error)
      })
    })
  }

  private receiveLine(line: string): void {
    if (!line.trim()) return
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      this.log('device', line)
      return
    }
    this.log('protocol', `RX ${line}`)
    if (!message || typeof message !== 'object' || Array.isArray(message)) return
    const response = message as Record<string, unknown>
    if (!this.pending || response.seq !== this.pending.seq) return
    if (response.type === 'error' && typeof response.code === 'string') {
      this.finishPing(new Error(`设备协议错误：${response.code}`))
      return
    }
    if (response.type !== 'pong') return
    if (Buffer.byteLength(line, 'utf8') > 512 ||
        response.device !== 'character_dock' ||
        typeof response.fw_version !== 'string' || !response.fw_version.trim()) {
      this.finishPing(new Error('pong 字段或长度不符合冻结协议'))
      return
    }
    const result: PingResult = {
      type: 'pong', seq: this.pending.seq,
      device: response.device, fw_version: response.fw_version,
    }
    const pending = this.pending
    clearTimeout(pending.timer)
    this.pending = null
    this.update({ pingPending: false, pong: result, error: null })
    pending.resolve(result)
  }

  private finishPing(error: Error): void {
    if (!this.pending) return
    const pending = this.pending
    clearTimeout(pending.timer)
    this.pending = null
    this.update({ pingPending: false, pong: null, error: error.message })
    this.log('console', error.message)
    pending.reject(error)
  }

  private portFailed(port: SerialPort, reason: string): void {
    if (this.port !== port) return
    this.finishPing(new Error(reason))
    this.receiver.reset()
    this.update({ connection: 'disconnected', portPath: port.isOpen ? port.path : null,
      pong: null, error: reason })
    this.log('console', reason)
    if (!port.isOpen) this.port = null
    else if (!port.closing) port.close((error) => {
      if (error && this.port === port) this.update({ error: `关闭串口失败：${error.message}` })
    })
  }

  private update(changes: Partial<DeviceState>): void {
    this.state = { ...this.state, ...changes, revision: this.state.revision + 1 }
    this.onState(this.getState())
  }

  private log(kind: DeviceLog['kind'], text: string): void {
    this.onLog({ timestamp: new Date().toISOString(), kind, text })
  }
}
