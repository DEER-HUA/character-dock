import type { DeviceConsoleAPI, DeviceState } from '../../shared/device'
import type { OrchestrationSnapshot } from '../../shared/orchestration'

export function subscribeCharacterState(
  api: Pick<DeviceConsoleAPI, 'subscribeCharacterState' | 'getCharacterState'>,
  apply: (state: OrchestrationSnapshot) => void,
  onError: (error: unknown) => void,
): () => void {
  let active = true
  let latest: OrchestrationSnapshot | null = null
  const accept = (next: OrchestrationSnapshot): void => {
    if (!active) return
    const nextRun = next.runId ?? 0
    const currentRun = latest?.runId ?? 0
    if (latest && (nextRun < currentRun || (nextRun === currentRun && next.revision <= latest.revision))) return
    latest = next
    apply(next)
  }
  const unsubscribe = api.subscribeCharacterState(accept)
  api.getCharacterState().then(accept).catch((error: unknown) => { if (active) onError(error) })
  return () => { active = false; unsubscribe() }
}

export function characterControls(device: DeviceState, character: OrchestrationSnapshot | null,
  localBusy: boolean): { lookDisabled: boolean; stopDisabled: boolean; occupied: boolean } {
  const occupied = !character || character.status === 'active' || character.status === 'canceling'
  const motionActive = device.motion !== null && device.motion.phase !== 'terminal'
  return {
    occupied,
    lookDisabled: occupied || localBusy || device.connection !== 'connected' || device.positionUncertain ||
      device.protocolVersion !== '0.2' || device.requestPending || device.pingPending || motionActive,
    stopDisabled: !character || device.connection !== 'connected' || character.stopPending ||
      (device.lastAction?.label === 'Stop' && device.lastAction.status === 'pending') ||
      (device.requestPending && !motionActive),
  }
}

export function characterVisual(state: OrchestrationSnapshot | null): string {
  if (!state || state.status === 'idle') return 'idle'
  if (state.status === 'canceling') return 'canceling'
  if (state.status === 'terminal') return state.terminal?.outcome ?? 'unknown'
  if (state.visualCue === 'look_left_start') return 'looking-left'
  if (state.visualCue === 'look_center_start') return 'looking-center'
  if (state.visualCue === 'reaction') return 'reaction'
  return 'unknown'
}
