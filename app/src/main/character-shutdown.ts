import type { CharacterActionCoordinator, CoordinatorTimer } from './character-action-coordinator'
import type { SerialConsole } from './serial-console'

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
  handleExit(event: { preventDefault(): void }): void {
    if (this.exitCommitted) return
    event.preventDefault()
    void this.requestExit()
  }

  requestExit(): Promise<ShutdownReport> {
    this.exitRequested = true
    const pending = this.begin()
    // A completed explicit Disconnect can be escalated without cleaning twice.
    if (this.lastReport && this.phase !== 'cleaning') this.commitExit()
    return pending
  }

  requestDisconnect(): Promise<ShutdownReport> { return this.begin() }

  private begin(): Promise<ShutdownReport> {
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
    void this.clean().then(finish, (error: unknown) => {
      this.log(`Character cleanup unexpected error: ${String(error)}; physical stop unconfirmed`)
      finish({ motionWait: 'error', disconnect: 'error', physicalStopUnconfirmed: true, blocked: true })
    })
    return pending
  }

  private async clean(): Promise<ShutdownReport> {
    const before = this.coordinator.getSnapshot()
    const motion = this.device.getState().motion
    const hadMotion = before.motionPending || (motion !== null && motion.phase !== 'terminal')
    this.log('Character cleanup: new actions frozen')
    const cancellation = await this.withinBudget(
      () => {
        const canceled = this.coordinator.cancel(this.exitRequested ? 'shutdown' : 'disconnect')
        const connection = this.connection
        return connection ? Promise.all([canceled, connection.then(() => {}, () => {})]).then(([result]) => result) : canceled
      },
      PROVISIONAL_STOP_TERMINAL_WAIT_MS, 'Stop / original motion terminal',
    )
    const outcome = cancellation.status === 'settled' ? cancellation.value?.motionResult?.outcome : undefined
    const motionUnconfirmed = hadMotion && (cancellation.status !== 'settled' ||
      (outcome !== 'completed' && outcome !== 'stopped' && outcome !== 'rejected'))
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
    return { motionWait: cancellation.status, disconnect: disconnect.status === 'settled' ? 'done' : disconnect.status,
      physicalStopUnconfirmed, blocked }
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
