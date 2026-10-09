import type { CharacterActionCoordinator, CoordinatorTimer } from './character-action-coordinator'
import type { SerialConsole } from './serial-console'
import type { DeviceLog, StopResult } from '../shared/device'

// Cleanup budgets only. Normal accepted motion has no desktop completion timer.
export const PROVISIONAL_STOP_TERMINAL_WAIT_MS = 5000
export const PROVISIONAL_DISCONNECT_WAIT_MS = 1000

export interface ShutdownReport {
  motionWait: 'settled' | 'timeout' | 'error'
  disconnect: 'done' | 'timeout' | 'error'
  physicalStopUnconfirmed: boolean
  blocked: boolean
}

type BudgetResult<T> = { status: 'settled'; value: T } | { status: 'timeout' | 'error' }
type ShutdownTrigger = 'window_close' | 'before_quit' | 'disconnect'
type Coordinator = Pick<CharacterActionCoordinator, 'getSnapshot' | 'cancel'>
type Device = Pick<SerialConsole, 'getState' | 'connect' | 'disconnect' | 'invalidatePendingConnect'>
interface ShutdownOptions {
  exit(): void
  log(message: string): void
  timer?: CoordinatorTimer
}
const defaultTimer: CoordinatorTimer = {
  schedule: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export class CharacterShutdown {
  private readonly coordinator: Coordinator
  private readonly device: Device
  private readonly options: ShutdownOptions
  private readonly timer: CoordinatorTimer
  private phase: 'ready' | 'cleaning' | 'blocked' | 'finished' = 'ready'
  private exitRequested = false
  private exitCommitted = false
  private cleanup: Promise<ShutdownReport> | null = null
  private lastReport: ShutdownReport | null = null
  private connection: Promise<void> | null = null

  constructor(coordinator: Coordinator, device: Device, options: ShutdownOptions) {
    this.coordinator = coordinator
    this.device = device
    this.options = options
    this.timer = options.timer ?? defaultTimer
  }

  isBlocked(): boolean { return this.phase !== 'ready' || this.exitRequested }
  getLastReport(): ShutdownReport | null { return this.lastReport ? { ...this.lastReport } : null }

  // Passive copy of logs already delivered to Main. No transport access or new
  // subscriber/Promise; raw TX/RX remain distinct from interpreted settlement.
  observeProtocolLog(log: DeviceLog): void {
    if (this.phase !== 'cleaning' || log.kind !== 'protocol') return
    this.evidence('protocol', { timestamp: log.timestamp, text: log.text })
  }

  assertAvailable(): void {
    if (this.isBlocked()) throw new Error('shutting_down：安全清理中或清理结果未确认，禁止新请求')
  }

  // A Connect already awaiting enumeration/open must not appear after an idle
  // cleanup has declared success. Observe it within the same cleanup budget.
  connect(path: string): Promise<void> {
    this.assertAvailable()
    if (this.connection) return Promise.reject(new Error('已有连接请求正在进行'))
    const pending = this.device.connect(path)
    this.connection = pending
    const settled = (): void => { if (this.connection === pending) this.connection = null }
    void pending.then(settled, settled)
    return pending
  }

  // Both Electron close/before-quit handlers call this production entry point.
  // exitCommitted also protects against a synchronous nested exit event.
  handleExit(event: { preventDefault(): void }, trigger: Exclude<ShutdownTrigger, 'disconnect'> = 'before_quit'): void {
    if (this.exitCommitted) return
    event.preventDefault()
    void this.requestExit(trigger)
  }

  requestExit(trigger: Exclude<ShutdownTrigger, 'disconnect'> = 'before_quit'): Promise<ShutdownReport> {
    this.exitRequested = true
    const pending = this.begin(trigger)
    // A completed explicit Disconnect can be escalated without cleaning twice.
    if (this.lastReport && this.phase !== 'cleaning') this.commitExit()
    return pending
  }

  requestDisconnect(): Promise<ShutdownReport> { return this.begin('disconnect') }

  private begin(trigger: ShutdownTrigger): Promise<ShutdownReport> {
    if (this.cleanup) return this.cleanup
    this.phase = 'cleaning' // Freeze BEFORE logging, cancel notifications or any await.
    let resolve!: (report: ShutdownReport) => void
    const pending = new Promise<ShutdownReport>((settle) => { resolve = settle })
    this.cleanup = pending // Reserve shared ownership before synchronous cancel reentry.
    this.device.invalidatePendingConnect() // Revoke old Connect before logging/cancel/first await.
    const finish = (report: ShutdownReport): void => {
      this.lastReport = { ...report }
      this.phase = report.blocked ? 'blocked' : 'ready'
      // Successful manual cleanup may be followed by an explicit new connection.
      // Unresolved disconnect/ownership stays latched; do not retry in the background.
      if (!report.blocked && !this.exitRequested) this.cleanup = null
      resolve({ ...report })
      if (this.exitRequested) this.commitExit()
    }
    void this.clean(trigger).then(finish, (error: unknown) => {
      this.log(`Character cleanup unexpected error: ${String(error)}; physical stop unconfirmed`)
      finish({ motionWait: 'error', disconnect: 'error', physicalStopUnconfirmed: true, blocked: true })
    })
    return pending
  }

  private async clean(trigger: ShutdownTrigger): Promise<ShutdownReport> {
    const before = this.coordinator.getSnapshot()
    const motion = this.device.getState().motion
    const hadMotion = before.motionPending || (motion !== null && motion.phase !== 'terminal')
    // Transport loss may have already settled a submitted motion as unknown.
    // Cleanup of its port cannot supply the missing firmware terminal. This is
    // risk evidence only: do not change cancellation, Stop or waiting policy.
    const priorMotionUnknown = motion?.phase === 'terminal' && motion.result?.outcome === 'unknown'
    const motionNeedsConfirmation = hadMotion || priorMotionUnknown
    const stopRequired = hadMotion || before.stopPending
    this.log('Character cleanup: new actions frozen')
    this.evidence('start', { trigger, active_motion: hadMotion, run_id: before.runId,
      prior_motion_unknown: priorMotionUnknown,
      seq: motionNeedsConfirmation && motion ? motion.seq : 'not_exposed',
      motion_id: motionNeedsConfirmation && motion ? motion.motionId : 'not_exposed',
      stop_terminal_budget_ms: PROVISIONAL_STOP_TERMINAL_WAIT_MS,
      disconnect_budget_ms: PROVISIONAL_DISCONNECT_WAIT_MS, budgets: 'provisional',
      original_terminal: motionNeedsConfirmation ? 'not_confirmed' : 'not_required' })
    const cancellation = await this.withinBudget(
      () => {
        const canceled = this.coordinator.cancel(this.exitRequested ? 'shutdown' : 'disconnect')
        const connection = this.connection
        const submitted = this.coordinator.getSnapshot()
        this.evidence('cancel', { run_id: submitted.runId, revision: submitted.revision,
          status: submitted.status, cancel_requested: submitted.cancelRequested,
          submission: before.status !== 'active' && before.status !== 'canceling' ? 'not_required' :
            before.cancelRequested ? 'already_requested' :
            submitted.cancelRequested && submitted.runId === before.runId ? 'submitted' : 'not_required',
          stop: !stopRequired ? 'no_stop_required' : submitted.stopPending ? 'requested' : submitted.stopResult?.outcome ?? 'not_exposed',
          stop_seq: stopRequired ? submitted.stopResult?.seq ?? 'not_exposed' : 'not_exposed',
          // stopPending is cancellation intent, not proof of wire transmission.
          stop_tx: 'see_protocol_log', physical_stop: motionNeedsConfirmation ? 'unconfirmed' : 'not_applicable' })
        return connection ? Promise.all([canceled, connection.then(() => {}, () => {})]).then(([result]) => result) : canceled
      },
      PROVISIONAL_STOP_TERMINAL_WAIT_MS, 'Stop / original motion terminal',
    )
    const outcome = cancellation.status === 'settled' ? cancellation.value?.motionResult?.outcome : undefined
    const motionUnconfirmed = priorMotionUnknown || (hadMotion && (cancellation.status !== 'settled' ||
      (outcome !== 'completed' && outcome !== 'stopped' && outcome !== 'rejected')))
    // Capture evidence BEFORE disconnect can settle an unresolved motion as
    // unknown. Timeout reports never get upgraded by late Promise callbacks.
    const observed = this.coordinator.getSnapshot()
    const observedMotion = this.device.getState().motion
    const original = cancellation.status === 'settled' ? cancellation.value?.motionResult : observed.motionResult
    const terminal = original ?? (observedMotion?.phase === 'terminal' ? observedMotion.result : null)
    const matchedTerminal = hadMotion && motion && terminal && 'motionId' in terminal &&
      terminal.seq === motion.seq && terminal.motionId === motion.motionId &&
      (terminal.outcome === 'completed' || terminal.outcome === 'stopped' || terminal.outcome === 'failed')
      ? terminal : null
    const stop = cancellation.status === 'settled' ? cancellation.value?.stopResult : observed.stopResult
    this.evidence('stop', this.stopEvidence(stopRequired ? stop : null, stopRequired))
    this.evidence('original_motion', { seq: motionNeedsConfirmation && motion ? motion.seq : 'not_exposed',
      motion_id: motionNeedsConfirmation && motion ? motion.motionId : 'not_exposed',
      terminal: matchedTerminal ? 'confirmed' : motionNeedsConfirmation ? 'not_confirmed' : 'not_required',
      outcome: matchedTerminal?.outcome ?? 'not_exposed',
      position_valid: matchedTerminal && 'positionValid' in matchedTerminal ? matchedTerminal.positionValid : 'not_exposed',
      failure_code: matchedTerminal && 'failureCode' in matchedTerminal ? matchedTerminal.failureCode : 'not_exposed',
      action_result: priorMotionUnknown ? 'unknown' : hadMotion ? terminal?.outcome ?? 'not_exposed' : 'not_required', motion_wait: cancellation.status,
      physical_stop: matchedTerminal ? 'not_independently_measured' : motionNeedsConfirmation ? 'unconfirmed' : 'not_applicable' })
    const disconnect = await this.withinBudget(() => {
      const current = this.device.getState()
      if (current.connection === 'disconnected' && current.portPath === null) return Promise.resolve()
      return this.device.disconnect()
    },
      PROVISIONAL_DISCONNECT_WAIT_MS, 'disconnect')
    const state = this.device.getState()
    const owner = this.coordinator.getSnapshot()
    const blocked = disconnect.status !== 'settled' || this.connection !== null ||
      state.connection !== 'disconnected' || state.portPath !== null ||
      owner.status === 'active' || owner.status === 'canceling'
    const physicalStopUnconfirmed = motionUnconfirmed || blocked
    if (physicalStopUnconfirmed) this.log('physical stop unconfirmed: motion terminal or transport cleanup not confirmed')
    if (blocked) this.log('Character cleanup incomplete: Main remains blocked; no automatic retry')
    this.evidence('finish', { trigger, completion: cancellation.status === 'timeout' || disconnect.status === 'timeout'
      ? 'timeout' : cancellation.status === 'settled' && disconnect.status === 'settled' &&
        !blocked && !priorMotionUnknown && (!hadMotion || matchedTerminal) ? 'confirmed' : 'provisional',
      confirmation_scope: 'protocol_and_transport_only',
      bounded_fallback: cancellation.status !== 'settled' || disconnect.status !== 'settled',
      motion_wait: cancellation.status, disconnect: disconnect.status === 'settled' ? 'done' : disconnect.status,
      coordinator_status: owner.status, coordinator_outcome: owner.terminal?.outcome ?? 'not_exposed',
      run_id: owner.runId, revision: owner.revision, cancel_requested: owner.cancelRequested,
      original_terminal: matchedTerminal ? 'confirmed' : motionNeedsConfirmation ? 'not_confirmed' : 'not_required',
      prior_motion_unknown: priorMotionUnknown,
      physical_stop_unconfirmed: physicalStopUnconfirmed, blocked,
      physical_stop: physicalStopUnconfirmed || (hadMotion && !matchedTerminal) ? 'unconfirmed' :
        hadMotion ? 'not_independently_measured' : 'not_applicable' })
    return { motionWait: cancellation.status, disconnect: disconnect.status === 'settled' ? 'done' : disconnect.status,
      physicalStopUnconfirmed, blocked }
  }

  private stopEvidence(result: StopResult | null | undefined, required: boolean): Record<string, unknown> {
    return { status: !required ? 'no_stop_required' : result?.outcome === 'rejected' ? 'failed' : result?.outcome ?? 'unknown',
      seq: result?.seq ?? 'not_exposed', ack: result?.outcome === 'accepted' ? 'accepted' : 'not_confirmed',
      request_type: result?.outcome === 'accepted' ? result.requestType : 'not_exposed',
      error_code: result?.outcome === 'rejected' ? result.errorCode : 'not_exposed',
      reason: result?.outcome === 'unknown' ? result.reason : 'not_exposed',
      physical_stop: 'not_inferred_from_stop_ack' }
  }

  private evidence(event: string, fields: Record<string, unknown>): void {
    this.log(`Character cleanup evidence: ${JSON.stringify({ event, ...fields })}`)
  }

  private withinBudget<T>(operation: () => Promise<T>, budgetMs: number, name: string): Promise<BudgetResult<T>> {
    return new Promise((resolve) => {
      let settled = false
      const finish = (result: BudgetResult<T>): void => {
        if (settled) return
        settled = true
        this.timer.clear(handle)
        resolve(result)
      }
      const handle = this.timer.schedule(() => {
        if (settled) return
        this.log(`Character cleanup ${name} timeout (${budgetMs}ms provisional)`)
        finish({ status: 'timeout' })
      }, budgetMs)
      // Register both outcomes even after timeout: late rejection is consumed,
      // late fulfillment cannot change the report, unfreeze IPC or exit twice.
      try {
        operation().then((value) => finish({ status: 'settled', value }), (error: unknown) => {
          if (!settled) this.log(`Character cleanup ${name} error: ${String(error)}`)
          finish({ status: 'error' })
        })
      } catch (error) {
        this.log(`Character cleanup ${name} error: ${String(error)}`)
        finish({ status: 'error' })
      }
    })
  }

  private commitExit(): void {
    if (this.exitCommitted) return
    this.exitCommitted = true
    this.phase = 'finished'
    this.log('Character cleanup finished; exiting (physical stop is not inferred from ACK or timeout)')
    try { this.options.exit() } catch (error) { this.log(`Character exit error: ${String(error)}`) }
  }

  private log(message: string): void {
    try { this.options.log(message) } catch { /* Logging cannot prevent bounded cleanup. */ }
  }
}
