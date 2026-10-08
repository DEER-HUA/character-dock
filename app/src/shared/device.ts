import type { CharacterAction } from './actions'
import type { OrchestrationResult, OrchestrationSnapshot } from './orchestration'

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
  protocol_version?: string
}

export type MotionFailureCode = 'execution_timeout' | 'device_fault'
export type UnknownReason = 'disconnected' | 'accept_timeout' | 'write_error' | 'protocol_violation'

export interface RejectedAction {
  outcome: 'rejected'
  seq: number | null
  errorCode: string
  message: string
}

export type MotionResult =
  | { outcome: 'completed' | 'stopped'; seq: number; motionId: string; positionValid: boolean }
  | { outcome: 'failed'; seq: number; motionId: string; positionValid: boolean; failureCode: MotionFailureCode }
  | { outcome: 'unknown'; seq: number; motionId: string; reason: UnknownReason; message: string }
  | RejectedAction

export type StopResult =
  | { outcome: 'accepted'; seq: number; requestType: 'stop' }
  | { outcome: 'unknown'; seq: number; reason: 'accept_timeout' | 'disconnected' | 'write_error'; message: string }
  | RejectedAction

export type CharacterActionResult = MotionResult | StopResult

export interface ActionRequestState {
  label: 'Yaw +45°' | 'Yaw 0°' | 'Stop'
  seq: number
  status: 'pending' | 'accepted' | 'completed' | 'stopped' | 'failed' | 'rejected' | 'unknown'
  error: string | null
}

export interface MotionLifecycleState {
  seq: number
  motionId: string
  label: 'Yaw +45°' | 'Yaw 0°'
  phase: 'awaiting_accept' | 'accepted' | 'terminal'
  result: MotionResult | null
}

export interface DeviceState {
  revision: number
  connection: DeviceConnectionState
  portPath: string | null
  pingPending: boolean
  requestPending: boolean
  lastAction: ActionRequestState | null
  motion: MotionLifecycleState | null
  protocolVersion: string | null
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
  performAction(action: CharacterAction): Promise<CharacterActionResult>
  startCharacterDemo(): Promise<OrchestrationResult>
  getCharacterState(): Promise<OrchestrationSnapshot>
  subscribeCharacterState(listener: (state: OrchestrationSnapshot) => void): () => void
  subscribeDeviceState(listener: (state: DeviceState) => void): () => void
  subscribeDeviceLog(listener: (log: DeviceLog) => void): () => void
}
