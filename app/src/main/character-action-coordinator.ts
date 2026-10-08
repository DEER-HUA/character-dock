import type { CharacterActionResult, StopResult } from '../shared/device'
import type {
  CharacterSequence, LookAction, OrchestrationOutcome, OrchestrationResult, OrchestrationSnapshot,
} from '../shared/orchestration'
import type { ActionEngine } from './action-engine'

// Visual rhythm only; never a motion completion deadline or a firmware parameter.
export const PROVISIONAL_REACTION_HOLD_MS = 500

export interface CoordinatorTimer {
  schedule(callback: () => void, delayMs: number): unknown
  clear(handle: unknown): void
}

const defaultTimer: CoordinatorTimer = {
  schedule: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

interface Run {
  snapshot: OrchestrationSnapshot
  done: Promise<OrchestrationResult>
  resolve: (result: OrchestrationResult) => void
  stopSent: boolean
  motionError: string | null
  hold: { handle: unknown } | null
}

type Listener = (snapshot: OrchestrationSnapshot) => void

function copyResult(result: OrchestrationResult): OrchestrationResult {
  return { ...result, motionResult: result.motionResult ? { ...result.motionResult } : null,
    stopResult: result.stopResult ? { ...result.stopResult } : null }
}

function copySnapshot(snapshot: OrchestrationSnapshot): OrchestrationSnapshot {
  return { ...snapshot, motionResult: snapshot.motionResult ? { ...snapshot.motionResult } : null,
    stopResult: snapshot.stopResult ? { ...snapshot.stopResult } : null,
    terminal: snapshot.terminal ? copyResult(snapshot.terminal) : null }
}

export class CharacterActionCoordinator {
  private readonly engine: Pick<ActionEngine, 'perform'>
  private readonly timer: CoordinatorTimer
  private nextRunId = 1
  private active: Run | null = null
  private snapshot: OrchestrationSnapshot = {
    status: 'idle', runId: null, revision: 0, sequence: null, stepIndex: null, stepId: null,
    stage: 'idle', visualCue: null, cancelRequested: false, cancelReason: null,
    motionPending: false, motionResult: null, stopPending: false, stopResult: null, terminal: null,
  }
  private readonly listeners = new Set<Listener>()
  private readonly notifications: { snapshot: OrchestrationSnapshot; listeners: Listener[] }[] = []
  private notifying = false

  constructor(engine: Pick<ActionEngine, 'perform'>, timer: CoordinatorTimer = defaultTimer) {
    this.engine = engine
    this.timer = timer
  }

  getSnapshot(): OrchestrationSnapshot { return copySnapshot(this.snapshot) }

  // Changes only; getSnapshot supplies initial state. Unsubscribe is idempotent.
  // Listeners may cancel synchronously, but starts during dispatch are rejected.
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  startDemo(): Promise<OrchestrationResult> { return this.start('demo') }

  // Future manual Look integration shares exactly the same ownership as the demo.
  // Nothing instantiates or wires this coordinator into IPC in the core gate.
  startLook(action: LookAction): Promise<OrchestrationResult> { return this.start(action) }

  cancel(reason = 'requested'): Promise<OrchestrationResult | null> {
    const run = this.active
    if (!run) return Promise.resolve(null)
    if (run.snapshot.cancelRequested) return run.done
    const needsStop = run.snapshot.motionPending && !run.stopSent
    if (needsStop) run.stopSent = true
    this.update(run, { status: 'canceling', visualCue: 'canceling', cancelRequested: true,
      cancelReason: reason, stopPending: needsStop }, false)
    this.clearHold(run)
    this.notify(run.snapshot)
    if (needsStop && this.owns(run)) this.sendStop(run)
    this.finishCanceledIfSettled(run)
    return run.done
  }

  private start(sequence: CharacterSequence): Promise<OrchestrationResult> {
    // A nested start would queue its visual cue behind this dispatch while
    // perform ran first. Reject before allocating a run or causing any effects.
    if (this.notifying || this.active) return Promise.resolve({ runId: null, outcome: 'rejected',
      reason: 'coordinator_busy', cancelReason: null, motionResult: null, stopResult: null })
    let resolve!: Run['resolve']
    const done = new Promise<OrchestrationResult>((settle) => { resolve = settle })
    const run: Run = { done, resolve, stopSent: false, motionError: null, hold: null, snapshot: {
      ...this.snapshot, status: 'active', runId: this.nextRunId++, revision: 0, sequence,
      stepIndex: 0, stepId: 0, stage: 'idle', visualCue: null,
      cancelRequested: false, cancelReason: null, motionPending: false, motionResult: null,
      stopPending: false, stopResult: null, terminal: null,
    } }
    this.active = run
    this.snapshot = run.snapshot
    this.startStep(run, sequence === 'look_center' ? 'look_center' : 'look_left', 0)
    return done
  }

  private owns(run: Run, stepId = run.snapshot.stepId): boolean {
    return this.active === run && this.snapshot.runId === run.snapshot.runId && run.snapshot.stepId === stepId
  }

  private canAdvance(run: Run, stepId: number | null): boolean {
    return this.owns(run, stepId) && !run.snapshot.cancelRequested
  }

  private startStep(run: Run, action: LookAction, stepIndex: number): void {
    if (!this.canAdvance(run, run.snapshot.stepId)) return
    const stepId = (run.snapshot.stepId ?? 0) + 1
    this.update(run, { stage: action, stepIndex, stepId,
      visualCue: action === 'look_left' ? 'look_left_start' : 'look_center_start', motionResult: null })
    // Publication and perform are in one synchronous flow. A reentrant subscriber
    // may cancel, so check ownership again before making any hardware request.
    if (!this.canAdvance(run, stepId)) return
    // Reserve pending ownership before perform can reenter. Publish it only after
    // dispatch, so a subscriber canceling the visual cue sends no idle Stop.
    this.update(run, { motionPending: true }, false)
    const dispatchRevision = run.snapshot.revision
    this.perform({ type: action }, (result) => {
      if (!this.owns(run, stepId)) return
      if (result.outcome === 'accepted' || (result.outcome === 'unknown' && !('motionId' in result))) {
        run.motionError = 'unexpected_motion_result'
        this.update(run, { motionPending: false })
        if (run.snapshot.cancelRequested) this.finishCanceledIfSettled(run)
        else this.finish(run, 'unknown', run.motionError)
        return
      }
      this.update(run, { motionPending: false, motionResult: { ...result } })
      if (!this.owns(run, stepId)) return
      if (run.snapshot.cancelRequested) { this.finishCanceledIfSettled(run); return }
      if (result.outcome !== 'completed' || result.positionValid !== true) {
        this.finish(run, result.outcome === 'completed' ? 'failed' : result.outcome,
          result.outcome === 'completed' ? 'position_invalid' : `motion_${result.outcome}`)
      } else if (run.snapshot.sequence === 'demo' && stepIndex === 0) {
        this.startHold(run, stepId)
      } else this.finish(run, 'completed', 'sequence_complete')
    }, () => {
      if (!this.owns(run, stepId)) return
      run.motionError = 'motion_action_error'
      this.update(run, { motionPending: false })
      if (run.snapshot.cancelRequested) this.finishCanceledIfSettled(run)
      else this.finish(run, 'unknown', run.motionError)
    })
    if (this.owns(run, stepId) && run.snapshot.revision === dispatchRevision) this.notify(run.snapshot)
  }

  private startHold(run: Run, motionStepId: number): void {
    if (!this.canAdvance(run, motionStepId)) return
    const stepId = motionStepId + 1
    this.update(run, { stage: 'reaction_hold', stepId, visualCue: 'reaction' })
    if (!this.canAdvance(run, stepId)) return
    run.hold = { handle: this.timer.schedule(() => {
      if (!this.canAdvance(run, stepId) || run.snapshot.stage !== 'reaction_hold') return
      run.hold = null
      const result = run.snapshot.motionResult
      if (result?.outcome === 'completed' && result.positionValid === true) {
        this.startStep(run, 'look_center', 1)
      }
    }, PROVISIONAL_REACTION_HOLD_MS) }
  }

  private sendStop(run: Run): void {
    this.perform({ type: 'stop' }, (result) => {
      if (!this.owns(run)) return
      let stopResult: StopResult
      if (result.outcome === 'accepted' || result.outcome === 'rejected') stopResult = result
      else if (result.outcome === 'unknown' && result.reason !== 'protocol_violation') {
        stopResult = { outcome: 'unknown', seq: result.seq, reason: result.reason, message: result.message }
      } else stopResult = { outcome: 'rejected', seq: null,
        errorCode: 'unexpected_stop_result', message: 'Unexpected Stop result' }
      this.update(run, { stopPending: false, stopResult: { ...stopResult } })
      this.finishCanceledIfSettled(run)
    }, () => {
      if (!this.owns(run)) return
      this.update(run, { stopPending: false, stopResult: { outcome: 'rejected', seq: null,
        errorCode: 'stop_action_error', message: 'Stop action threw or rejected' } })
      this.finishCanceledIfSettled(run)
    })
  }

  private perform(action: Parameters<ActionEngine['perform']>[0],
    settled: (result: CharacterActionResult) => void, failed: () => void): void {
    try { this.engine.perform(action).then(settled, failed) } catch { failed() }
  }

  private finishCanceledIfSettled(run: Run): void {
    if (!this.owns(run) || !run.snapshot.cancelRequested || run.snapshot.motionPending || run.snapshot.stopPending) return
    const result = run.snapshot.motionResult
    const outcome = run.motionError ? 'unknown' : result?.outcome === 'completed'
      ? result.positionValid === true ? 'canceled' : 'failed' : result?.outcome ?? 'canceled'
    this.finish(run, outcome, run.motionError ?? 'cancel_requested')
  }

  private clearHold(run: Run): void {
    if (run.hold) this.timer.clear(run.hold.handle)
    run.hold = null
  }

  private finish(run: Run, outcome: OrchestrationOutcome, reason: string): void {
    if (!this.owns(run)) return
    this.clearHold(run)
    const result: OrchestrationResult = { runId: run.snapshot.runId, outcome, reason,
      cancelReason: run.snapshot.cancelReason, motionResult: run.snapshot.motionResult,
      stopResult: run.snapshot.stopResult }
    run.snapshot = { ...run.snapshot, revision: run.snapshot.revision + 1,
      status: 'terminal', stage: 'terminal', visualCue: 'terminal', terminal: copyResult(result) }
    this.snapshot = run.snapshot
    this.active = null
    run.resolve(copyResult(result))
    this.notify(run.snapshot)
  }

  private update(run: Run, changes: Partial<OrchestrationSnapshot>, notify = true): void {
    if (!this.owns(run)) return
    run.snapshot = { ...run.snapshot, ...changes, revision: run.snapshot.revision + 1 }
    this.snapshot = run.snapshot
    if (notify) this.notify(run.snapshot)
  }

  private notify(snapshot: OrchestrationSnapshot): void {
    this.notifications.push({ snapshot: copySnapshot(snapshot), listeners: [...this.listeners] })
    if (this.notifying) return
    this.notifying = true
    try {
      while (this.notifications.length) {
        const event = this.notifications.shift()!
        for (const listener of event.listeners) {
          if (!this.listeners.has(listener)) continue
          // Subscriber faults cannot abandon ownership or cause a second motion.
          try { listener(copySnapshot(event.snapshot)) } catch { /* Main subscriber isolation */ }
        }
      }
    } finally { this.notifying = false }
  }
}
