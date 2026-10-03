import type { CharacterAction } from './actions'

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

export type ActionAck =
  | { type: 'ack'; seq: number; request_type: 'motion'; motion_id: string }
  | { type: 'ack'; seq: number; request_type: 'stop' }

export interface ActionRequestState {
  label: 'Yaw +45°' | 'Yaw 0°' | 'Stop'
  seq: number
  status: 'pending' | 'accepted' | 'timeout' | 'error'
  error: string | null
}

export interface DeviceState {
  revision: number
  connection: DeviceConnectionState
  portPath: string | null
  pingPending: boolean
  requestPending: boolean
  lastAction: ActionRequestState | null
  positionUncertain: boolean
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
  performAction(action: CharacterAction): Promise<ActionAck>
  subscribeDeviceState(listener: (state: DeviceState) => void): () => void
  subscribeDeviceLog(listener: (log: DeviceLog) => void): () => void
}
