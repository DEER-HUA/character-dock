export interface SerialPortInfo {
  path: string
  manufacturer?: string
  vendorId?: string
  productId?: string
}

export type DeviceConnectionState = 'disconnected' | 'connecting' | 'connected'

export interface PingResult {
  type: 'pong'
  seq: number
  device: string
  fw_version: string
}

export interface DeviceState {
  revision: number
  connection: DeviceConnectionState
  portPath: string | null
  pingPending: boolean
  pong: PingResult | null
  error: string | null
}

export interface DeviceLog {
  timestamp: string
  kind: 'device' | 'protocol' | 'console'
  text: string
}

export interface DeviceConsoleAPI {
  listPorts(): Promise<SerialPortInfo[]>
  getState(): Promise<DeviceState>
  connect(path: string): Promise<void>
  disconnect(): Promise<void>
  ping(): Promise<PingResult>
  subscribeDeviceState(listener: (state: DeviceState) => void): () => void
  subscribeDeviceLog(listener: (log: DeviceLog) => void): () => void
}
