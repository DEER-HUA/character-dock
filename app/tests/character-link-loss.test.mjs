import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { SerialConsole } from '../src/main/serial-console.ts'
import { ActionEngine } from '../src/main/action-engine.ts'
import { CharacterActionCoordinator } from '../src/main/character-action-coordinator.ts'
import { CharacterShutdown } from '../src/main/character-shutdown.ts'
import { registerCharacterIPC } from '../src/main/character-ipc.ts'
import { deviceIPC } from '../src/shared/device-ipc.ts'
import { characterControls, characterVisual, subscribeCharacterState } from '../src/renderer/src/character-state.ts'

const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve() }
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
class FakeTimer {
  now = 0
  jobs = []
  schedule(callback, delay) { const job = { callback, due: this.now + delay, canceled: false, fired: false }; this.jobs.push(job); return job }
  clear(job) { job.canceled = true }
  advance(ms) {
    this.now += ms
    for (const job of [...this.jobs]) if (!job.canceled && !job.fired && job.due <= this.now) { job.fired = true; job.callback() }
  }
}
class FakePort extends EventEmitter {
  path = 'LINK_LOSS_FAKE'
  bindingOpen = false
  get isOpen() { return this.bindingOpen && !this.closing }
  closing = false
  writes = []
  closeGate = null
  closeCalls = 0
  closeCallbacks = []
  emitClose = true
  open(cb) { this.bindingOpen = true; cb(null) }
  close(cb) {
    this.closeCalls++
    if (!this.isOpen) { queueMicrotask(() => cb(new Error('Port is not open'))); return }
    this.closing = true
    // @serialport/stream: closing hides isOpen before the binding closes;
    // close failure calls the callback without emitting a close event.
    const finish = (error) => {
      this.closing = false
      if (!error) { this.bindingOpen = false; if (this.emitClose) this.emit('close') }
      cb(error)
    }
    this.closeCallbacks.push(cb)
    if (this.closeGate) this.closeGate.promise.then(() => finish(null), finish)
    else finish(null)
  }
  write(data, cb) { assert.ok(data.endsWith('\n')); this.writes.push(JSON.parse(data)); cb(null); return true }
  receive(...messages) { this.emit('data', Buffer.from(messages.map(JSON.stringify).join('\n') + '\n')) }
  lose(kind) {
    if (kind === 'close') { this.bindingOpen = false; this.closing = false; this.emit('close') }
    else this.emit('error', new Error('injected transport loss'))
  }
}
const ack = (port, request) => port.receive({ type: 'ack', seq: request.seq, request_type: request.type,
  ...(request.type === 'motion' ? { motion_id: request.motion_id } : {}) })
const terminal = (port, request, outcome = 'completed', valid = true) => port.receive({
  type: 'motion_result', seq: request.seq, motion_id: request.motion_id, outcome, position_valid: valid,
})

// Execute the actual Main module and its registration/onState callbacks. Only
// Electron, OS serial transport and clocks are replaced; no start/perform/cancel
// or protocol transaction implementation is mocked or copied into the fixture.
async function fixture(t) {
  const timer = new FakeTimer(), ports = [], handlers = new Map(), delivered = [], logs = []
  let device, coordinator, shutdown, window
  class HostSerial extends SerialConsole {
    constructor(onState, onLog) {
      super(onState, onLog, { listPorts: async () => [{ path: 'LINK_LOSS_FAKE' }],
        createPort: () => { const port = new FakePort(); ports.push(port); return port } })
      device = this
    }
  }
  class HostCoordinator extends CharacterActionCoordinator {
    constructor(engine) { super(engine, timer); coordinator = this }
  }
  class HostShutdown extends CharacterShutdown {
    constructor(coord, serial, options) { super(coord, serial, { ...options, timer }); shutdown = this }
  }
  class HostWindow extends EventEmitter {
    webContents = new EventEmitter()
    constructor() {
      super(); window = this
      this.webContents.mainFrame = {}
      this.webContents.isDestroyed = () => false
      this.webContents.send = (channel, value) => delivered.push([channel, value])
      this.webContents.setWindowOpenHandler = () => {}
    }
    isDestroyed() { return false }
    loadFile() {}
    static getAllWindows() { return [window] }
  }
  const app = new EventEmitter()
  app.whenReady = () => Promise.resolve()
  app.quit = () => { throw new Error('link loss must not quit APP') }
  app.exit = () => { throw new Error('link loss must not exit APP') }
  const source = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
  runInNewContext(stripTypeScriptTypes(source).replace(/^import .* from .*\r?\n/gm, ''), {
    join, app, BrowserWindow: HostWindow, ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    deviceIPC, SerialConsole: HostSerial, ActionEngine, CharacterActionCoordinator: HostCoordinator,
    CharacterShutdown: HostShutdown, registerCharacterIPC, process: { platform: 'win32', env: {} },
    __dirname: 'FAKE_MAIN', console: { warn: (...args) => logs.push(args.join(' ')) },
  })
  await flush()
  const invoke = (channel, ...args) => handlers.get(channel)({ sender: window.webContents, senderFrame: window.webContents.mainFrame }, ...args)
  const c = { timer, ports, device, coordinator, shutdown, delivered, logs, invoke,
    get port() { return ports.at(-1) },
    demo: () => invoke(deviceIPC.startCharacterDemo),
    look: () => invoke(deviceIPC.performAction, { type: 'look_center' }),
    stop: () => invoke(deviceIPC.performAction, { type: 'stop' }),
    motions: () => ports.flatMap((p) => p.writes).filter((r) => r.type === 'motion'),
    stops: () => ports.flatMap((p) => p.writes).filter((r) => r.type === 'stop'),
  }
  c.ping = async () => {
    const done = invoke(deviceIPC.ping)
    c.port.receive({ type: 'pong', seq: c.port.writes.at(-1).seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
    return done
  }
  c.connect = async () => { await invoke(deviceIPC.connect, 'LINK_LOSS_FAKE'); await c.ping() }
  await c.connect()
  t.after(async () => {
    for (const p of ports) p.closeGate?.resolve()
    await flush()
    for (const p of ports) p.closeGate = null
    await device.disconnect()
  })
  return c
}

function assertUnknown(result, request) {
  assert.equal(result.outcome, 'unknown')
  assert.equal(result.reason, 'disconnected')
  assert.equal(result.seq, request.seq)
  assert.equal(result.motionId, request.motion_id)
  assert.equal('positionValid' in result, false, 'no fabricated firmware position_valid')
}
function cleanupEvidence(c, event) {
  const prefix = 'Character cleanup evidence: '
  return c.logs.filter((line) => line.startsWith(prefix))
    .map((line) => JSON.parse(line.slice(prefix.length)))
    .filter((entry) => entry.event === event)
}
function assertPriorUnknownRisk(c, report, request) {
  const start = cleanupEvidence(c, 'start').at(-1)
  const original = cleanupEvidence(c, 'original_motion').at(-1)
  const finish = cleanupEvidence(c, 'finish').at(-1)
  assert.equal(start.active_motion, false, 'already settled unknown, not an active motion')
  assert.equal(start.prior_motion_unknown, true)
  assert.equal(start.seq, request.seq)
  assert.equal(start.motion_id, request.motion_id)
  assert.equal(start.original_terminal, 'not_confirmed')
  assert.equal(cleanupEvidence(c, 'cancel').at(-1).physical_stop, 'unconfirmed')
  assert.equal(cleanupEvidence(c, 'stop').at(-1).status, 'no_stop_required', 'risk flag sends no new Stop')
  assert.equal(original.seq, request.seq)
  assert.equal(original.motion_id, request.motion_id)
  assert.equal(original.action_result, 'unknown')
  assert.equal(original.terminal, 'not_confirmed')
  assert.equal(original.outcome, 'not_exposed', 'unknown is not a fabricated firmware terminal')
  assert.equal(original.position_valid, 'not_exposed')
  assert.equal(original.physical_stop, 'unconfirmed')
  assert.equal(report.physicalStopUnconfirmed, true)
  assert.equal(finish.physical_stop_unconfirmed, report.physicalStopUnconfirmed)
  assert.equal(finish.disconnect, report.disconnect)
  assert.equal(finish.blocked, report.blocked)
  assert.equal(finish.prior_motion_unknown, true)
  assert.equal(finish.original_terminal, 'not_confirmed')
  assert.equal(finish.physical_stop, 'unconfirmed')
  assert.notEqual(finish.completion, 'confirmed')
  assert.ok(c.logs.some((line) => line.includes('physical stop unconfirmed: motion terminal or transport cleanup not confirmed')))
}
async function assertNoContinuation(c, count) {
  c.timer.advance(100_000)
  for (const job of c.timer.jobs) job.callback() // queued callback even after clear
  await flush()
  assert.equal(c.motions().length, count)
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(characterControls(c.device.getState(), c.coordinator.getSnapshot(), false).lookDisabled, true)
  assert.notEqual(c.coordinator.getSnapshot().terminal?.outcome, 'completed')
}

for (const kind of ['close', 'error']) {
  for (const accepted of [false, true]) {
    test(`${accepted ? 'B' : 'A'}: ${kind} ${accepted ? 'after' : 'before'} ACK settles original motion unknown through real Main`, async (t) => {
      const c = await fixture(t)
      const done = c.demo(), motion = c.motions()[0]
      if (accepted) ack(c.port, motion)
      c.port.lose(kind)
      assert.equal(c.device.getState().connection, 'disconnected', 'synchronous loss, no await')
      const result = await done
      assert.equal(result.outcome, 'unknown')
      assertUnknown(result.motionResult, motion)
      assert.equal(c.coordinator.getSnapshot().status, 'terminal')
      assert.equal(characterVisual(c.coordinator.getSnapshot()), 'unknown')
      assert.equal(c.stops().length, 0, 'no Stop written through a lost transport')
      assert.ok(c.delivered.some(([channel, log]) => channel === deviceIPC.log &&
        log.text.includes('physical motor stop unconfirmed (accepted motion may continue)')))
      await assertNoContinuation(c, 1)
    })
  }
  test(`C/G: ${kind} during reaction hold cancels immediately and reconnect/Ping cannot revive it`, async (t) => {
    const c = await fixture(t)
    const done = c.demo(), motion = c.motions()[0]
    ack(c.port, motion); terminal(c.port, motion); await flush()
    assert.equal(c.coordinator.getSnapshot().stage, 'reaction_hold')
    const oldCallback = c.timer.jobs.at(-1).callback
    c.port.lose(kind)
    assert.equal(c.coordinator.getSnapshot().cancelRequested, true, 'loss cancels hold before returning')
    const result = await done
    assert.equal(result.outcome, 'canceled')
    assert.equal(result.cancelReason, 'transport_lost')
    assert.equal(result.motionResult.outcome, 'completed', 'preserve genuine prior +45 terminal')
    assert.equal(c.stops().length, 0)
    assert.equal(c.device.getState().positionUncertain, true)
    await c.connect()
    oldCallback(); await flush()
    assert.equal((await c.look()).errorCode, 'position_unknown')
    assert.equal((await c.demo()).motionResult.errorCode, 'position_unknown')
    await assertNoContinuation(c, 1)
  })
  test(`D: ${kind} during center returns unknown for center, never a completed Demo`, async (t) => {
    const c = await fixture(t)
    const done = c.demo(), first = c.motions()[0]
    ack(c.port, first); terminal(c.port, first); await flush(); c.timer.advance(500)
    const center = c.motions()[1]
    assert.equal(center.axes.yaw.target_deg, 0)
    ack(c.port, center); c.port.lose(kind)
    const result = await done
    assert.equal(result.outcome, 'unknown')
    assertUnknown(result.motionResult, center)
    await assertNoContinuation(c, 2)
  })
}

for (const terminalFirst of [true, false]) {
  test(`E: terminal/close same-turn race, terminal first=${terminalFirst}`, async (t) => {
    const c = await fixture(t)
    const done = c.demo(), motion = c.motions()[0], port = c.port
    ack(port, motion)
    if (terminalFirst) { terminal(port, motion); port.lose('close') }
    else { port.lose('close'); terminal(port, motion) }
    const result = await done
    assert.equal(result.outcome, terminalFirst ? 'canceled' : 'unknown')
    if (terminalFirst) assert.equal(result.motionResult.outcome, 'completed', 'real received terminal is not rewritten')
    else assertUnknown(result.motionResult, motion)
    await assertNoContinuation(c, 1)
  })
}

test('E: center real terminal wins before close but still-pending Demo callback cannot report completed', async (t) => {
  const c = await fixture(t)
  const done = c.demo(), first = c.motions()[0]
  ack(c.port, first); terminal(c.port, first); await flush(); c.timer.advance(500)
  const center = c.motions()[1]
  ack(c.port, center); terminal(c.port, center); c.port.lose('close')
  const result = await done
  assert.equal(result.outcome, 'canceled')
  assert.equal(result.motionResult.outcome, 'completed')
  await assertNoContinuation(c, 2)
})

test('E: fully settled completed Demo remains historical completed after idle link loss; current trust is unknown', async (t) => {
  const c = await fixture(t)
  const done = c.demo(), first = c.motions()[0]
  ack(c.port, first); terminal(c.port, first); await flush(); c.timer.advance(500)
  const center = c.motions()[1]
  ack(c.port, center); terminal(c.port, center)
  assert.equal((await done).outcome, 'completed')
  const snapshot = c.coordinator.getSnapshot()
  c.port.lose('close')
  assert.deepEqual(c.coordinator.getSnapshot(), snapshot, 'do not fabricate a replacement motion terminal')
  assert.equal(c.device.getState().positionUncertain, true)
  const completedMotion = c.device.getState().motion
  const report = await c.shutdown.requestDisconnect()
  assert.equal(report.physicalStopUnconfirmed, false, 'real completed history is not unknown motion risk')
  assert.deepEqual(c.device.getState().motion, completedMotion)
  assert.deepEqual(c.coordinator.getSnapshot(), snapshot)
  assert.equal(cleanupEvidence(c, 'start').at(-1).prior_motion_unknown, false)
  assert.equal(cleanupEvidence(c, 'original_motion').at(-1).terminal, 'not_required')
  assert.equal(cleanupEvidence(c, 'finish').at(-1).physical_stop, 'not_applicable')
  await c.connect()
  assert.equal((await c.look()).errorCode, 'position_unknown')
  assert.equal(c.motions().length, 2)
})

for (const lateCloseError of [false, true]) {
  test(`F: old port data/close/error and deferred close ${lateCloseError ? 'reject' : 'resolve'} cannot affect new port`, async (t) => {
    const c = await fixture(t)
    const done = c.demo(), motion = c.motions()[0], old = c.port
    ack(old, motion)
    old.closeGate = deferred()
    old.lose('error') // OS close callback stays pending
    old.lose('close') // port identity released before old close callback
    assert.equal((await done).outcome, 'unknown')
    await c.connect()
    const current = c.port, state = c.device.getState(), snapshot = c.coordinator.getSnapshot()
    const ping = c.invoke(deviceIPC.ping), request = current.writes.at(-1)
    old.receive({ type: 'pong', seq: request.seq, device: 'old', fw_version: '0.1.0', protocol_version: '0.2' })
    terminal(old, motion); old.lose('close'); old.lose('error')
    if (lateCloseError) old.closeGate.reject(new Error('late close error'))
    else old.closeGate.resolve()
    await flush()
    assert.equal(current.isOpen, true)
    assert.equal(current.closeCalls, 0)
    assert.equal(c.device.getState().pingPending, true, 'old Pong must not settle current Ping')
    current.receive({ type: 'pong', seq: request.seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
    await ping
    assert.equal(c.device.getState().connection, state.connection)
    assert.equal(c.device.getState().positionUncertain, true)
    assert.deepEqual(c.coordinator.getSnapshot(), snapshot)
    assert.equal(old.closeCalls, 1)
    assert.equal(c.motions().length, 1)
    assertUnknown(c.device.getState().motion.result, motion)
    const report = await c.shutdown.requestDisconnect()
    assertPriorUnknownRisk(c, report, motion)
  })
}

test('F: error immediately revokes data while OS close is pending; late terminal cannot restore trust', async (t) => {
  const c = await fixture(t)
  const done = c.demo(), motion = c.motions()[0]
  ack(c.port, motion); c.port.closeGate = deferred(); c.port.lose('error')
  const result = await done, before = c.device.getState(), deliveredBefore = c.delivered.length
  terminal(c.port, motion)
  c.port.receive('unused')
  assert.deepEqual(c.device.getState(), before)
  assert.equal(c.delivered.length, deliveredBefore, 'revoked port data cannot publish even RX/device logs')
  assertUnknown(result.motionResult, motion)
  assert.equal(c.port.closeCalls, 1)
  c.port.closeGate.resolve(); await flush()
  await assertNoContinuation(c, 1)
})

for (const kind of ['close', 'error']) {
  test(`G: idle unexpected ${kind} invalidates trust; Connect and Ping grant capability only`, async (t) => {
    const c = await fixture(t)
    assert.equal(c.device.getState().positionUncertain, false)
    c.port.lose(kind)
    assert.equal(c.device.getState().positionUncertain, true)
    await c.connect()
    assert.equal(c.device.getState().protocolVersion, '0.2')
    assert.equal((await c.look()).errorCode, 'position_unknown')
    assert.equal(c.motions().length, 0)
    assert.equal(c.stops().length, 0)
  })
}

test('H: repeated close/error and matching late ACK/terminal settle once and never resurrect Demo', async (t) => {
  const c = await fixture(t)
  const initial = deferred(), applied = []
  let listener
  const cleanup = subscribeCharacterState({ subscribeCharacterState: (fn) => { listener = fn; return () => {} },
    getCharacterState: () => initial.promise }, (s) => applied.push(s), (e) => { throw e })
  c.coordinator.subscribe((s) => listener(s))
  const done = c.demo(), motion = c.motions()[0], old = c.port
  const stale = c.coordinator.getSnapshot()
  let settlements = 0
  done.then(() => settlements++)
  ack(old, motion); old.lose('error'); old.lose('close'); old.lose('error')
  assert.equal((await done).outcome, 'unknown')
  const snapshot = c.coordinator.getSnapshot()
  initial.resolve(stale); listener(stale)
  ack(old, motion); terminal(old, motion); old.lose('close'); await flush()
  assert.equal(settlements, 1)
  assert.equal(applied.filter((s) => s.status === 'terminal').length, 1)
  assert.equal(characterVisual(applied.at(-1)), 'unknown')
  assert.deepEqual(c.coordinator.getSnapshot(), snapshot)
  await assertNoContinuation(c, 1)
  cleanup()
})

test('H: Stop ACK then transport loss cannot substitute stopped terminal or restore position', async (t) => {
  const c = await fixture(t)
  const done = c.demo(), motion = c.motions()[0]
  ack(c.port, motion)
  const stop = c.stop(), request = c.stops()[0]
  ack(c.port, request)
  assert.equal((await stop).outcome, 'accepted')
  assert.equal(c.coordinator.getSnapshot().motionPending, true)
  c.port.lose('close')
  const result = await done
  assert.equal(result.stopResult.seq, request.seq)
  assertUnknown(result.motionResult, motion)
  assert.equal(result.outcome, 'unknown')
  assert.equal(c.stops().length, 1)
  await assertNoContinuation(c, 1)
})

test('H: pending Stop and motion both settle unknown on repeated transport loss, without duplicate Stop', async (t) => {
  const c = await fixture(t)
  const done = c.demo(), motion = c.motions()[0]
  ack(c.port, motion)
  const stop = c.stop(), request = c.stops()[0], old = c.port
  old.lose('error'); old.lose('close'); old.lose('error')
  const stopResult = await stop
  assert.equal(stopResult.outcome, 'unknown')
  assert.equal(stopResult.seq, request.seq)
  assert.equal(stopResult.reason, 'disconnected')
  assertUnknown((await done).motionResult, motion)
  assert.equal(c.coordinator.getSnapshot().stopPending, false)
  assert.equal(c.stops().length, 1)
  await assertNoContinuation(c, 1)
})

test('normal ACK keeps waiting without any motion deadline; loss alone settles it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const c = await fixture(t)
  const done = c.demo(), motion = c.motions()[0]
  let settled = false
  done.then(() => { settled = true })
  ack(c.port, motion)
  t.mock.timers.tick(1_000_000); c.timer.advance(1_000_000); await flush()
  assert.equal(settled, false)
  assert.equal(c.device.getState().motion.phase, 'accepted')
  assert.equal(c.timer.jobs.length, 0, 'no shutdown deadline during normal motion')
  c.port.lose('close')
  assertUnknown((await done).motionResult, motion)
  assert.equal(settled, true)
})

test('pending Ping rejects on actual transport loss and rejection is consumed', async (t) => {
  const c = await fixture(t)
  const ping = c.invoke(deviceIPC.ping)
  const rejected = assert.rejects(ping, /disconnected/)
  c.port.lose('error')
  await rejected
  assert.equal(c.device.getState().pingPending, false)
  assert.equal(c.device.getState().connection, 'disconnected')
})

test('ownership: repeated error while closing retains resource and blocks Connect until real close', async (t) => {
  const c = await fixture(t), old = c.port
  const done = c.demo(), motion = c.motions()[0]
  ack(old, motion)
  old.closeGate = deferred()
  old.lose('error')
  assert.equal(old.closing, true)
  assert.equal(old.isOpen, false, 'real SerialPort getter during async close')
  assert.equal(old.bindingOpen, true, 'OS resource still open')
  old.lose('error')
  assert.equal(c.device.getState().connection, 'disconnected')
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(c.device.getState().portPath, old.path, 'ownership must survive second error')
  await assert.rejects(c.connect())
  assert.equal(c.ports.length, 1, 'do not construct another port')
  assertUnknown((await done).motionResult, motion)
  assert.equal(old.closeCalls, 1)
  old.closeGate.resolve(); await flush()
  assert.equal(c.device.getState().portPath, null)
  await c.connect()
  assert.equal((await c.look()).errorCode, 'position_unknown')
  await assertNoContinuation(c, 1)
})

test('ownership: original double-error injection keeps Shutdown pending and reports bounded unconfirmed fallback', async (t) => {
  const c = await fixture(t), old = c.port
  const done = c.demo(), motion = c.motions()[0]
  ack(old, motion); old.closeGate = deferred()
  old.lose('error'); old.lose('error'); await done
  const cleanup = c.shutdown.requestDisconnect()
  let settled = false
  cleanup.then(() => { settled = true })
  await flush()
  assert.equal(settled, false, 'isOpen=false must not skip in-flight cleanup')
  assert.equal(old.closeCalls, 1, 'join existing close; no second deadline or OS close')
  c.timer.advance(999); await flush()
  assert.equal(settled, false)
  c.timer.advance(1); await flush()
  const report = await cleanup
  assert.equal(report.disconnect, 'timeout')
  assert.equal(report.blocked, true)
  assert.equal(report.physicalStopUnconfirmed, true)
  assertPriorUnknownRisk(c, report, motion)
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal(old.bindingOpen, true)
  old.closeGate.resolve(); await flush()
  assert.equal(c.device.getState().portPath, null)
  assert.deepEqual(c.shutdown.getLastReport(), report, 'late close cannot upgrade completed fallback')
  assert.equal(c.shutdown.isBlocked(), true)
  await assert.rejects(c.connect(), /shutting_down/)
})

test('ownership: close callback failure without event retains resource, consumes rejection and allows explicit cleanup retry', async (t) => {
  const c = await fixture(t), old = c.port
  old.closeGate = deferred(); old.lose('error')
  old.closeGate.reject(new Error('binding close failed')); await flush()
  assert.equal(old.closing, false)
  assert.equal(old.bindingOpen, true)
  assert.equal(c.device.getState().portPath, old.path)
  assert.match(c.device.getState().error, /binding close failed/)
  old.lose('error'); await flush()
  assert.equal(old.closeCalls, 1, 'error must not auto-retry a failed close')
  await assert.rejects(c.connect())
  old.closeGate = null
  await c.device.disconnect()
  assert.equal(old.closeCalls, 2)
  assert.equal(old.bindingOpen, false)
  assert.equal(c.device.getState().portPath, null)
  await c.connect()
  const state = c.device.getState()
  old.closeCallbacks[0](new Error('obsolete callback failure'))
  old.lose('error'); old.lose('close'); await flush()
  assert.deepEqual(c.device.getState(), state)
  assert.equal(c.port.closeCalls, 0)
})

test('ownership: failed cleanup cannot be reported as Shutdown done or physical stop confirmed', async (t) => {
  const c = await fixture(t), old = c.port
  const done = c.demo(), motion = c.motions()[0]
  ack(old, motion); old.closeGate = deferred(); old.lose('error')
  assertUnknown((await done).motionResult, motion)
  old.closeGate.reject(new Error('first close failed')); await flush()
  old.closeGate = deferred()
  const cleanup = c.shutdown.requestDisconnect(); await flush()
  old.closeGate.reject(new Error('explicit close failed')); await flush()
  const report = await cleanup
  assert.equal(report.disconnect, 'error')
  assert.equal(report.blocked, true)
  assert.equal(report.physicalStopUnconfirmed, true)
  assertPriorUnknownRisk(c, report, motion)
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal(old.bindingOpen, true)
  assert.ok(c.logs.some((log) => log.includes('physical stop unconfirmed')))
})

test('ownership: contradictory repeated close/error during closing cannot release resource or add listeners', async (t) => {
  const c = await fixture(t), old = c.port
  old.closeGate = deferred(); old.lose('error')
  const listeners = old.listenerCount('close') + old.listenerCount('error')
  for (let i = 0; i < 5; i++) { old.emit('close'); old.lose('error') }
  assert.equal(old.bindingOpen, true)
  assert.equal(old.closing, true)
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal(old.closeCalls, 1)
  assert.equal(old.listenerCount('close') + old.listenerCount('error'), listeners)
  let settled = false
  const cleanup = c.device.disconnect().then(() => { settled = true })
  await flush(); assert.equal(settled, false)
  old.closeGate.resolve(); await cleanup
  assert.equal(c.device.getState().portPath, null)
  assert.equal(old.listenerCount('close'), 1, 'temporary cleanup listener removed')
  assert.equal(old.listenerCount('error'), 1, 'permanent old-port error consumer retained')
})

test('ownership: successful close callback without event releases ownership and joins concurrent disconnects', async (t) => {
  const c = await fixture(t), old = c.port
  old.emitClose = false; old.closeGate = deferred(); old.lose('error')
  const first = c.device.disconnect(), second = c.device.disconnect()
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal(old.closeCalls, 1)
  old.closeGate.resolve(); await Promise.all([first, second])
  assert.equal(old.bindingOpen, false)
  assert.equal(c.device.getState().portPath, null)
  await c.connect()
  const state = c.device.getState()
  old.closeCallbacks[0](new Error('late callback')); old.lose('error'); old.lose('close')
  assert.deepEqual(c.device.getState(), state)
})

test('ownership: external closing failure without close event rejects waiter and retains resource', async (t) => {
  const c = await fixture(t), old = c.port
  old.closing = true // binding close initiated by transport, not SerialConsole
  old.lose('error')
  const cleanup = c.device.disconnect()
  const rejected = assert.rejects(cleanup, /external close failed/)
  assert.equal(old.closeCalls, 0, 'never call close on an already closing port')
  assert.equal(c.device.getState().portPath, old.path)
  old.closing = false
  old.emit('error', new Error('external close failed'))
  await rejected
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal(old.listenerCount('close'), 1)
  assert.equal(old.listenerCount('error'), 1)
  await c.device.disconnect()
  assert.equal(c.device.getState().portPath, null)
})

test('ownership: error during reaction hold cancels synchronously even while resource remains closing', async (t) => {
  const c = await fixture(t), old = c.port
  const done = c.demo(), motion = c.motions()[0]
  ack(old, motion); terminal(old, motion); await flush()
  assert.equal(c.coordinator.getSnapshot().stage, 'reaction_hold')
  old.closeGate = deferred(); old.lose('error'); old.lose('error')
  assert.equal(c.coordinator.getSnapshot().cancelRequested, true)
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal((await done).outcome, 'canceled')
  await assertNoContinuation(c, 1)
})

test('ownership: failed resource with isOpen=false remains unconfirmed until an actual close event', async (t) => {
  const c = await fixture(t), old = c.port
  old.closeGate = deferred(); old.lose('error')
  old.closeGate.reject(new Error('cleanup unconfirmed')); await flush()
  old.bindingOpen = false // even a false binding getter is not successful cleanup evidence
  old.lose('error')
  assert.equal(old.closing, false)
  assert.equal(old.isOpen, false)
  assert.equal(c.device.getState().portPath, old.path)
  await assert.rejects(c.connect())
  await assert.rejects(c.device.disconnect(), /Port is not open/)
  assert.equal(c.device.getState().portPath, old.path, 'failed retry must not pretend released')
  old.lose('close')
  assert.equal(c.device.getState().portPath, null)
  await c.connect()
  assert.equal(c.device.getState().positionUncertain, true)
})

test('ownership: Shutdown joins in-flight idle cleanup and settles only after successful callback', async (t) => {
  const c = await fixture(t), old = c.port
  old.emitClose = false; old.closeGate = deferred()
  old.lose('error'); old.lose('error')
  const first = c.shutdown.requestDisconnect(), second = c.shutdown.requestDisconnect()
  assert.equal(first, second, 'one shared cleanup promise')
  let settled = false
  first.then(() => { settled = true })
  await flush(); c.timer.advance(999); await flush()
  assert.equal(settled, false)
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal(old.closeCalls, 1)
  old.closeGate.resolve(); await flush()
  const report = await first
  assert.equal(report.disconnect, 'done', 'actual successful binding callback, not getter')
  assert.equal(report.blocked, false)
  assert.equal(report.physicalStopUnconfirmed, false, 'ordinary idle loss is not evidence of unknown motion')
  assert.equal(c.device.getState().motion, null)
  assert.equal(c.device.getState().positionUncertain, true, 'position UNKNOWN alone is not motion risk')
  assert.equal(cleanupEvidence(c, 'start').at(-1).prior_motion_unknown, false)
  assert.equal(cleanupEvidence(c, 'original_motion').at(-1).terminal, 'not_required')
  assert.equal(cleanupEvidence(c, 'finish').at(-1).physical_stop_unconfirmed, false)
  assert.equal(cleanupEvidence(c, 'finish').at(-1).physical_stop, 'not_applicable')
  assert.equal(c.device.getState().portPath, null)
  assert.equal(old.listenerCount('close'), 1)
  assert.equal(old.listenerCount('error'), 1)
})

test('ownership: late close rejection after bounded fallback is consumed without changing report', async (t) => {
  const c = await fixture(t), old = c.port, unhandled = []
  const onUnhandled = (error) => unhandled.push(error)
  process.on('unhandledRejection', onUnhandled)
  t.after(() => process.removeListener('unhandledRejection', onUnhandled))
  old.closeGate = deferred(); old.lose('error'); old.lose('error')
  const cleanup = c.shutdown.requestDisconnect(); await flush()
  c.timer.advance(1000); await flush()
  const report = await cleanup
  assert.equal(report.disconnect, 'timeout')
  assert.equal(report.physicalStopUnconfirmed, true)
  old.closeGate.reject(new Error('late binding rejection')); await flush()
  await new Promise(setImmediate)
  assert.deepEqual(unhandled, [])
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal(old.bindingOpen, true)
  assert.equal(old.listenerCount('close'), 1)
  assert.equal(old.listenerCount('error'), 1)
})

test('ownership: actual transport close cannot erase physical risk from a previously accepted unknown motion', async (t) => {
  const c = await fixture(t), old = c.port
  const done = c.demo(), motion = c.motions()[0]
  ack(old, motion); old.closeGate = deferred()
  old.lose('error'); old.lose('error')
  await assert.rejects(c.connect(), 'old resource still owned')
  assertUnknown((await done).motionResult, motion)
  const cleanup = c.shutdown.requestDisconnect(); await flush()
  assert.equal(c.device.getState().portPath, old.path)
  assert.equal(old.bindingOpen, true)
  old.closeGate.resolve(); await flush()
  const report = await cleanup
  assert.equal(report.disconnect, 'done', 'transport was actually released')
  assert.equal(c.device.getState().portPath, null)
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(c.device.getState().motion.result.outcome, 'unknown')
  assert.equal(report.physicalStopUnconfirmed, true, 'closed transport does not settle accepted motion physically')
  assert.equal(report.blocked, false, 'motion risk does not change resource cleanup/guard policy')
  assert.equal(report.motionWait, 'settled')
  assertPriorUnknownRisk(c, report, motion)
  assert.equal(cleanupEvidence(c, 'finish').at(-1).completion, 'provisional')
  assert.equal(cleanupEvidence(c, 'finish').at(-1).bounded_fallback, false)
  const saved = c.shutdown.getLastReport(), logs = [...c.logs]
  old.lose('error'); old.lose('close'); ack(old, motion); terminal(old, motion)
  await flush()
  assertUnknown(c.device.getState().motion.result, motion)
  assert.deepEqual(c.shutdown.getLastReport(), saved)
  assert.deepEqual(c.logs, logs, 'late port events cannot rewrite cleanup evidence')
  assert.equal(c.motions().length, 1)
  assert.equal(c.stops().length, 0)
})
