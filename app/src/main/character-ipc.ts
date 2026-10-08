import type { CharacterActionResult, StopResult } from '../shared/device'
import { isCharacterAction } from '../shared/actions.ts'
import { deviceIPC } from '../shared/device-ipc.ts'
import type { OrchestrationResult } from '../shared/orchestration'
import type { ActionEngine } from './action-engine'
import type { CharacterActionCoordinator } from './character-action-coordinator'
import type { CharacterShutdown } from './character-shutdown'

// Electron registration seam: tests replace IPC, never the coordinator or transactions.
export function registerCharacterIPC<Event>(
  ipc: { handle(channel: string, listener: (event: Event, ...args: unknown[]) => unknown): void },
  assertSender: (event: Event) => void,
  coordinator: CharacterActionCoordinator,
  engine: Pick<ActionEngine, 'perform'>,
  shutdown: Pick<CharacterShutdown, 'isBlocked'>,
): void {
  ipc.handle(deviceIPC.getCharacterState, (event) => {
    assertSender(event)
    return coordinator.getSnapshot()
  })
  ipc.handle(deviceIPC.startCharacterDemo, (event) => {
    assertSender(event)
    if (shutdown.isBlocked()) return Promise.resolve({ runId: null, outcome: 'rejected', reason: 'shutting_down',
      cancelReason: null, motionResult: null, stopResult: null } satisfies OrchestrationResult)
    return coordinator.startDemo()
  })
  ipc.handle(deviceIPC.performAction, (event, action) => {
    assertSender(event)
    if (!isCharacterAction(action)) throw new Error('不支持的动作')
    if (shutdown.isBlocked()) return Promise.resolve({ outcome: 'rejected', seq: null, errorCode: 'shutting_down',
      message: '安全清理中或清理结果未确认，禁止新动作' } satisfies CharacterActionResult)
    if (action.type !== 'stop') return coordinator.startLook(action.type).then(manualLookResult)
    const state = coordinator.getSnapshot()
    if (state.status !== 'active' && state.status !== 'canceling') return engine.perform(action)
    return cancelWithStopResult(coordinator)
  })
}

function manualLookResult(result: OrchestrationResult): CharacterActionResult {
  return result.motionResult ?? { outcome: 'rejected', seq: null, errorCode: result.reason,
    message: result.reason === 'coordinator_busy' ? '已有角色动作占用；不排队' : '角色动作已结束，未取得可用的 motion 结果' }
}

// Return the independent Stop result as soon as available; cancellation retains
// ownership until Core also receives the original motion terminal.
function cancelWithStopResult(coordinator: CharacterActionCoordinator): Promise<StopResult> {
  return new Promise((resolve, reject) => {
    let settled = false
    let unsubscribe = (): void => {}
    const finish = (result: StopResult): void => {
      if (settled) return
      settled = true
      unsubscribe()
      resolve(result)
    }
    unsubscribe = coordinator.subscribe((state) => {
      if (state.stopResult) finish(state.stopResult)
    })
    const canceled = coordinator.cancel('user_stop')
    const current = coordinator.getSnapshot()
    if (current.stopResult) finish(current.stopResult)
    canceled.then((result) => {
      finish(result?.stopResult ?? { outcome: 'rejected', seq: null, errorCode: 'no_stop_required',
        message: '角色动作已取消；当前没有未决运动，无需发送 Stop' })
    }, (error: unknown) => {
      if (settled) return
      settled = true
      unsubscribe()
      reject(error)
    })
  })
}
