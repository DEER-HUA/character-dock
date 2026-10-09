import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { ActionEngine } from '../src/main/action-engine.ts'
import { CharacterActionCoordinator } from '../src/main/character-action-coordinator.ts'
import { registerCharacterIPC } from '../src/main/character-ipc.ts'
import { CharacterShutdown, PROVISIONAL_STOP_TERMINAL_WAIT_MS, PROVISIONAL_DISCONNECT_WAIT_MS } from '../src/main/character-shutdown.ts'
import { SerialConsole } from '../src/main/serial-console.ts'
import { deviceIPC } from '../src/shared/device-ipc.ts'

const flush = async () => { for (let i = 0; i < 24; i++) await Promise.resolve() }
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
class FakeTimer {
  now = 0
  jobs = []
  schedule(callback, ms) { const job = { callback, ms, due: this.now + ms, canceled: false, fired: false }; this.jobs.push(job); return job }
  clear(job) { job.canceled = true }
  advance(ms) {
    this.now += ms
    for (const job of [...this.jobs]) if (!job.canceled && !job.fired && job.due <= this.now) { job.fired = true; job.callback() }
  }
}
class FakePort extends EventEmitter {
  path = 'SHUTDOWN_FAKE'
  isOpen = false
  closing = false
  writes = []
  closeMode = 'normal'
  closeCallback = null
  openMode = 'normal'
  openCallback = null
  openCalls = 0
  closeCalls = 0
  open(callback) {
    this.openCalls++
    this.openCallback = callback
    if (this.openMode !== 'hang') this.finishOpen()
  }
  finishOpen(error = null) {
    const callback = this.openCallback
    this.openCallback = null
    this.isOpen = !error
    callback?.(error)
  }
  close(callback) {
    this.closeCalls++
    if (this.closeMode === 'throw') throw new Error('fake close throw')
    if (this.closeMode === 'reject') { callback(new Error('fake close error')); return }
    this.closing = true
    this.closeCallback = callback
    if (this.closeMode !== 'hang') this.finishClose()
  }
  finishClose(error = null) {
    const callback = this.closeCallback
    this.closeCallback = null
    this.closing = false
    if (!error) { this.isOpen = false; this.emit('close') }
    callback?.(error)
  }
  write(data, callback) { assert.ok(data.endsWith('\n')); this.writes.push(JSON.parse(data)); callback(null); return true }
  receive(message) { this.emit('data', Buffer.from(JSON.stringify(message) + '\n')) }
}
const ack = (c, request) => c.port.receive({ type: 'ack', seq: request.seq, request_type: request.type,
  ...(request.type === 'motion' ? { motion_id: request.motion_id } : {}) })
const terminal = (c, request, outcome = 'stopped', valid = false) => c.port.receive({ type: 'motion_result',
  seq: request.seq, motion_id: request.motion_id, outcome, position_valid: valid,
  ...(outcome === 'failed' ? { failure_code: 'device_fault' } : {}) })
const event = () => ({ prevented: 0, preventDefault() { this.prevented++ } })
const evidence = (c, name) => c.logs.filter((line) => line.startsWith('Character cleanup evidence: '))
  .map((line) => JSON.parse(line.slice('Character cleanup evidence: '.length)))
  .filter((entry) => !name || entry.event === name)
const wireEvidence = (c) => evidence(c, 'protocol').map((entry) => ({
  direction: entry.text.slice(0, 2), message: JSON.parse(entry.text.slice(3)), timestamp: entry.timestamp,
}))

async function fixture(t, options = {}) {
  const timer = new FakeTimer()
  const port = new FakePort()
  const logs = [], deviceLogs = [], events = [], states = [], createdPorts = []
  const device = new SerialConsole((state) => { states.push(state); options.onState?.(state, device) }, (log) => {
    deviceLogs.push(log)
    shutdown.observeProtocolLog(log)
  }, {
    listPorts: options.listPorts ?? (async () => [{ path: port.path }]),
    createPort: () => { const created = options.createPort?.() ?? port; createdPorts.push(created); return created },
    requestTimeoutMs: options.requestTimeoutMs ?? 20_000 })
  const realDisconnect = device.disconnect.bind(device)
  let disconnects = 0, exits = 0
  device.disconnect = () => { disconnects++; return realDisconnect() }
  t.after(async () => { port.closeMode = 'normal'; port.finishClose(); await realDisconnect() })
  const engine = new ActionEngine(device)
  const coordinator = new CharacterActionCoordinator(engine, timer)
  const shutdown = new CharacterShutdown(coordinator, device, {
    timer,
    exit: () => { exits++; options.onExit?.(shutdown) },
    log: (message) => { logs.push(message); options.onLog?.(message, shutdown) },
  })
  coordinator.subscribe((s) => events.push(s))
  const handlers = new Map()
  registerCharacterIPC({ handle: (channel, handler) => handlers.set(channel, handler) },
    (sender) => { if (sender !== 'authorized') throw new Error('denied') }, coordinator, engine, shutdown)
  const invoke = (channel, ...args) => handlers.get(channel)('authorized', ...args)
  const ping = async () => {
    const promise = device.ping()
    port.receive({ type: 'pong', seq: port.writes.at(-1).seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
    await promise
  }
  if (options.connected !== false) { await shutdown.connect(port.path); await ping() }
  return { timer, port, device, engine, coordinator, shutdown, logs, deviceLogs, events, states, createdPorts, invoke, ping,
    look: () => invoke(deviceIPC.performAction, { type: 'look_left' }), demo: () => invoke(deviceIPC.startCharacterDemo),
    stop: () => invoke(deviceIPC.performAction, { type: 'stop' }),
    disconnects: () => disconnects, exits: () => exits,
    motions: () => port.writes.filter((r) => r.type === 'motion'), stops: () => port.writes.filter((r) => r.type === 'stop') }
}

test('provisional shutdown budgets are 5000ms together plus 1000ms disconnect', () => {
  assert.equal(PROVISIONAL_STOP_TERMINAL_WAIT_MS, 5000)
  assert.equal(PROVISIONAL_DISCONNECT_WAIT_MS, 1000)
})

test('idle close freezes synchronously, disconnects once and exits without Stop', async (t) => {
  const c = await fixture(t)
  const close = event()
  c.shutdown.handleExit(close)
  assert.equal(close.prevented, 1)
  assert.equal(c.shutdown.isBlocked(), true)
  const done = c.shutdown.requestExit()
  const report = await done
  assert.equal(c.stops().length, 0)
  assert.equal(c.disconnects(), 1)
  assert.equal(c.exits(), 1)
  assert.deepEqual(report, { motionWait: 'settled', disconnect: 'done', physicalStopUnconfirmed: false, blocked: false })
  assert.equal(c.timer.jobs.every((job) => job.canceled), true)
})

test('already disconnected idle close does not issue a redundant disconnect or Stop', async (t) => {
  const c = await fixture(t, { connected: false })
  await c.shutdown.requestExit()
  assert.equal(c.disconnects(), 0)
  assert.equal(c.stops().length, 0)
  assert.equal(c.exits(), 1)
})

for (const accepted of [true, false]) {
  test(`${accepted ? 'active' : 'awaiting ACK'} motion close: Stop ACK cannot replace original terminal`, async (t) => {
    const c = await fixture(t)
    const look = c.look()
    const motion = c.motions()[0]
    if (accepted) ack(c, motion)
    const done = c.shutdown.requestExit()
    assert.equal(c.coordinator.getSnapshot().cancelRequested, true)
    const stop = c.stops()[0]
    assert.notEqual(stop.seq, motion.seq)
    ack(c, stop)
    await flush()
    assert.equal(c.exits(), 0)
    assert.equal(c.disconnects(), 0)
    assert.equal(c.coordinator.getSnapshot().motionPending, true)
    assert.equal(c.device.getState().positionUncertain, false)
    if (!accepted) ack(c, motion)
    terminal(c, motion)
    assert.equal((await done).physicalStopUnconfirmed, false)
    assert.equal((await look).outcome, 'stopped')
    assert.equal(c.device.getState().positionUncertain, true)
    assert.equal(c.exits(), 1)
    assert.equal(c.stops().length, 1)
    assert.equal(c.disconnects(), 1)
  })
}

test('original terminal first keeps ownership and delays disconnect until Stop settles', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  terminal(c, motion)
  await flush()
  assert.equal(c.coordinator.getSnapshot().stopPending, true)
  assert.equal(c.coordinator.getSnapshot().status, 'canceling')
  assert.equal(c.exits(), 0)
  assert.equal(c.disconnects(), 0)
  ack(c, c.stops()[0])
  await done
  await look
  assert.equal(c.exits(), 1)
  assert.equal(c.disconnects(), 1)
})

test('reaction hold close clears future steps without wire Stop, even queued callback cannot send center', async (t) => {
  const c = await fixture(t)
  const demo = c.demo()
  const motion = c.motions()[0]
  ack(c, motion)
  terminal(c, motion, 'completed', true)
  await flush()
  assert.equal(c.coordinator.getSnapshot().stage, 'reaction_hold')
  const oldCallback = c.timer.jobs.find((job) => job.ms === 500).callback
  const done = c.shutdown.requestExit()
  oldCallback()
  assert.equal((await demo).outcome, 'canceled')
  await done
  c.timer.advance(20_000)
  assert.equal(c.motions().length, 1)
  assert.equal(c.stops().length, 0)
})

test('pre-motion visual-cue close cancels before perform, no yaw and no unnecessary Stop', async (t) => {
  const c = await fixture(t)
  let done
  c.coordinator.subscribe((s) => {
    if (s.visualCue === 'look_left_start' && !s.cancelRequested) done = c.shutdown.requestExit()
  })
  assert.equal((await c.demo()).outcome, 'canceled')
  await done
  assert.equal(c.motions().length, 0)
  assert.equal(c.stops().length, 0)
  assert.equal(c.exits(), 1)
})

test('close during an existing user cancellation reuses the same Stop', async (t) => {
  const c = await fixture(t)
  const demo = c.demo()
  const motion = c.motions()[0]
  ack(c, motion)
  const stop = c.stop()
  const done = c.shutdown.requestExit()
  assert.equal(c.stops().length, 1)
  ack(c, c.stops()[0])
  terminal(c, motion)
  await stop
  await demo
  await done
  assert.equal(c.stops().length, 1)
  assert.equal(c.disconnects(), 1)
})

test('normal accepted motion is unaffected by shutdown budgets or constructor', async (t) => {
  const c = await fixture(t)
  const demo = c.demo()
  const motion = c.motions()[0]
  ack(c, motion)
  let resolved = false
  demo.then(() => { resolved = true })
  c.timer.advance(1_000_000)
  await flush()
  assert.equal(resolved, false)
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.coordinator.getSnapshot().status, 'active')
  assert.equal(c.shutdown.isBlocked(), false)
  terminal(c, motion, 'completed', true)
  await flush()
  c.timer.advance(500)
  const center = c.motions()[1]
  ack(c, center)
  terminal(c, center, 'completed', true)
  assert.equal((await demo).outcome, 'completed')
  await c.shutdown.requestExit()
  assert.equal(c.stops().length, 0)
})

test('original terminal never arrives: 5000ms fallback disconnects, resolves unknown and logs unconfirmed', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  ack(c, c.stops()[0])
  c.timer.advance(4999)
  await flush()
  assert.equal(c.disconnects(), 0)
  assert.equal(c.exits(), 0)
  c.timer.advance(1)
  const report = await done
  assert.equal(report.motionWait, 'timeout')
  assert.equal(report.physicalStopUnconfirmed, true)
  assert.equal((await look).outcome, 'unknown')
  assert.equal(c.device.getState().positionUncertain, true)
  assert.ok(c.logs.some((line) => line.includes('physical stop unconfirmed')))
  assert.equal(c.stops().length, 1)
  assert.equal(c.exits(), 1)
})

test('original stopped terminal first but Stop never settles still shares one 5000ms budget', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  terminal(c, motion)
  await flush()
  c.timer.advance(4999)
  assert.equal(c.disconnects(), 0)
  c.timer.advance(1)
  assert.equal((await done).motionWait, 'timeout')
  assert.equal((await look).outcome, 'stopped', 'only genuine original terminal supplies stopped')
  assert.equal(c.coordinator.getSnapshot().stopResult.outcome, 'unknown')
  assert.equal(c.stops().length, 1)
})

test('Stop rejection does not settle original or resume canceled sequence', async (t) => {
  const c = await fixture(t)
  const demo = c.demo()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  c.port.receive({ type: 'error', seq: c.stops()[0].seq, code: 'device_fault', message: 'fault' })
  await flush()
  assert.equal(c.disconnects(), 0)
  assert.equal(c.coordinator.getSnapshot().motionPending, true)
  terminal(c, motion, 'completed', true)
  assert.equal((await demo).outcome, 'canceled')
  await done
  c.timer.advance(20_000)
  assert.equal(c.motions().length, 1)
})

test('Stop ACK timeout remains independent; original genuine terminal still supplies shutdown barrier', async (t) => {
  const c = await fixture(t, { requestTimeoutMs: 3000 })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  t.mock.timers.tick(3000)
  await flush()
  assert.equal(c.coordinator.getSnapshot().stopResult.outcome, 'unknown')
  assert.equal(c.disconnects(), 0)
  terminal(c, motion)
  assert.equal((await done).motionWait, 'settled')
  await look
  assert.equal(c.stops().length, 1)
})

test('awaiting ACK loss resolves actual unknown, never fabricated stopped/completed or valid position', async (t) => {
  const c = await fixture(t, { requestTimeoutMs: 3000 })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const look = c.look()
  const done = c.shutdown.requestExit()
  t.mock.timers.tick(3000)
  await flush()
  const report = await done
  assert.equal((await look).outcome, 'unknown')
  assert.equal(report.physicalStopUnconfirmed, true)
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(c.coordinator.getSnapshot().terminal.outcome, 'unknown')
})

test('real failed terminal is retained and physical stop is not inferred from failed', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  ack(c, c.stops()[0])
  terminal(c, motion, 'failed', false)
  assert.equal((await done).physicalStopUnconfirmed, true)
  assert.equal((await look).outcome, 'failed')
  assert.equal(c.coordinator.getSnapshot().terminal.outcome, 'failed')
})

test('disconnect never returns: 1000ms bounded exit with unconfirmed record, no retry', async (t) => {
  const c = await fixture(t)
  c.port.closeMode = 'hang'
  const done = c.shutdown.requestExit()
  await flush()
  c.timer.advance(999)
  assert.equal(c.exits(), 0)
  c.timer.advance(1)
  const report = await done
  assert.equal(report.disconnect, 'timeout')
  assert.equal(report.physicalStopUnconfirmed, true)
  assert.equal(report.blocked, true)
  assert.equal(c.disconnects(), 1)
  assert.equal(c.exits(), 1)
  assert.equal(c.stops().length, 0)
  assert.equal(c.coordinator.getSnapshot().status, 'idle')
})

test('both budgets share a bounded 6000ms maximum, repeated exit does not reset deadline', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  ack(c, c.motions()[0])
  c.port.closeMode = 'hang'
  const done = c.shutdown.requestExit()
  c.timer.advance(2500)
  assert.equal(c.shutdown.requestExit(), done)
  c.timer.advance(2500)
  await flush()
  assert.equal(c.disconnects(), 1)
  c.timer.advance(999)
  assert.equal(c.exits(), 0)
  c.timer.advance(1)
  const report = await done
  assert.equal(report.motionWait, 'timeout')
  assert.equal(report.disconnect, 'timeout')
  assert.equal(report.physicalStopUnconfirmed, true)
  assert.equal((await look).outcome, 'unknown')
  assert.equal(c.exits(), 1)
  assert.equal(c.stops().length, 1)
})

for (const mode of ['throw', 'reject']) {
  test(`disconnect ${mode} is bounded and recorded without unhandled rejection`, async (t) => {
    const c = await fixture(t)
    c.port.closeMode = mode
    const report = await c.shutdown.requestExit()
    assert.equal(report.disconnect, 'error')
    assert.equal(report.physicalStopUnconfirmed, true)
    assert.equal(c.exits(), 1)
    assert.equal(c.disconnects(), 1)
  })
}

test('repeated close/before-quit share cleanup; nested exit events cannot recurse or duplicate requests', async (t) => {
  const nested = event()
  const c = await fixture(t, { onExit: (shutdown) => { shutdown.handleExit(nested); void shutdown.requestExit() } })
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const close = event(), quit = event()
  c.shutdown.handleExit(close)
  const done = c.shutdown.requestExit()
  c.shutdown.handleExit(quit)
  c.shutdown.handleExit(close)
  assert.equal(c.shutdown.requestDisconnect(), done)
  ack(c, c.stops()[0])
  terminal(c, motion)
  await done
  await look
  assert.equal(close.prevented, 2)
  assert.equal(quit.prevented, 1)
  assert.equal(nested.prevented, 0)
  assert.equal(c.exits(), 1)
  assert.equal(c.stops().length, 1)
  assert.equal(c.disconnects(), 1)
})

test('explicit Disconnect cancels active action but does not exit APP', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestDisconnect()
  assert.equal(c.shutdown.isBlocked(), true)
  ack(c, c.stops()[0])
  terminal(c, motion)
  const report = await done
  await look
  assert.equal(report.blocked, false)
  assert.equal(c.exits(), 0)
  assert.equal(c.shutdown.isBlocked(), false)
  assert.equal(c.device.getState().connection, 'disconnected')
  assert.equal(c.device.getState().positionUncertain, true)
  await c.shutdown.requestDisconnect()
  assert.equal(c.disconnects(), 1)
})

test('explicit Disconnect in hold cancels sequence with zero extra Stop or center', async (t) => {
  const c = await fixture(t)
  const demo = c.demo()
  const first = c.motions()[0]
  ack(c, first)
  terminal(c, first, 'completed', true)
  await flush()
  await c.shutdown.requestDisconnect()
  assert.equal((await demo).outcome, 'canceled')
  c.timer.advance(20_000)
  assert.equal(c.stops().length, 0)
  assert.equal(c.motions().length, 1)
  assert.equal(c.exits(), 0)
})

test('explicit Disconnect escalates to close using same budget and cleanup', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  ack(c, c.motions()[0])
  const done = c.shutdown.requestDisconnect()
  c.timer.advance(2500)
  c.shutdown.handleExit(event())
  assert.equal(c.shutdown.requestExit(), done)
  c.timer.advance(2500)
  await done
  await look
  assert.equal(c.exits(), 1)
  assert.equal(c.stops().length, 1)
  assert.equal(c.disconnects(), 1)
})

test('Main IPC rejects Look/Demo/extra Stop during cleanup, no runId or write side effects', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  const before = c.coordinator.getSnapshot()
  const writes = c.port.writes.length
  for (const type of ['look_left', 'look_center', 'stop']) assert.equal((await c.invoke(deviceIPC.performAction, { type })).errorCode, 'shutting_down')
  const demo = await c.demo()
  assert.equal(demo.reason, 'shutting_down')
  assert.equal(demo.runId, null)
  assert.deepEqual(c.coordinator.getSnapshot(), before)
  assert.equal(c.port.writes.length, writes)
  assert.throws(() => c.shutdown.assertAvailable(), /shutting_down/)
  assert.deepEqual(c.invoke(deviceIPC.getCharacterState), before)
  ack(c, c.stops()[0])
  terminal(c, motion)
  await done
  await look
  assert.equal((await c.look()).errorCode, 'shutting_down')
})

test('freeze precedes even synchronous shutdown logger reentry on idle connection', async (t) => {
  let context, attempt
  const c = await fixture(t, { onLog: (message) => {
    if (message.includes('new actions frozen')) attempt = context.look()
  } })
  context = c
  await c.shutdown.requestExit()
  assert.equal((await attempt).errorCode, 'shutting_down')
  assert.equal(c.coordinator.getSnapshot().runId, null)
  assert.equal(c.motions().length, 0)
})

for (const error of [null, new Error('late close rejection')]) {
  test(`manual disconnect fallback ignores late close ${error ? 'rejection' : 'fulfillment'} and remains blocked`, async (t) => {
    const c = await fixture(t)
    c.port.closeMode = 'hang'
    const done = c.shutdown.requestDisconnect()
    await flush()
    c.timer.advance(1000)
    const report = await done
    assert.equal(c.exits(), 0)
    assert.equal(c.shutdown.isBlocked(), true)
    c.port.finishClose(error)
    await flush()
    assert.deepEqual(c.shutdown.getLastReport(), report)
    assert.equal(c.shutdown.isBlocked(), true)
    assert.equal(c.shutdown.requestDisconnect(), done)
    assert.equal((await c.look()).errorCode, 'shutting_down')
    await c.shutdown.requestExit()
    assert.equal(c.exits(), 1)
    assert.equal(c.disconnects(), 1)
  })
}

test('fallback late protocol/timer callbacks cannot fabricate result, unfreeze or exit twice', async (t) => {
  const c = await fixture(t)
  const look = c.look()
  const motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  const stop = c.stops()[0]
  c.timer.advance(5000)
  const report = await done
  assert.equal((await look).outcome, 'unknown')
  const snapshot = c.coordinator.getSnapshot()
  ack(c, stop)
  terminal(c, motion, 'completed', true)
  for (const job of c.timer.jobs) job.callback()
  await flush()
  assert.deepEqual(c.coordinator.getSnapshot(), snapshot)
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(c.exits(), 1)
  assert.equal(c.motions().length, 1)
})

test('old cleared cleanup timer cannot disrupt a new manually connected run', async (t) => {
  const c = await fixture(t)
  await c.shutdown.requestDisconnect()
  const callbacks = c.timer.jobs.map((job) => job.callback)
  await c.shutdown.connect(c.port.path)
  await c.ping()
  const look = c.look()
  const motion = c.motions()[0]
  const snapshot = c.coordinator.getSnapshot()
  for (const callback of callbacks) callback()
  await flush()
  assert.deepEqual(c.coordinator.getSnapshot(), snapshot)
  assert.equal(c.shutdown.isBlocked(), false)
  assert.equal(c.exits(), 0)
  ack(c, motion)
  terminal(c, motion, 'completed', true)
  await look
})

test('logger exceptions cannot prevent bounded exit', async (t) => {
  const c = await fixture(t, { onLog: () => { throw new Error('logger failure') } })
  c.port.closeMode = 'hang'
  const done = c.shutdown.requestExit()
  await flush()
  c.timer.advance(1000)
  assert.equal((await done).disconnect, 'timeout')
  assert.equal(c.exits(), 1)
})

test('pending Connect is invalidated before disconnect; enumeration cannot authorize open', async (t) => {
  const enumeration = deferred()
  const c = await fixture(t, { connected: false, listPorts: () => enumeration.promise })
  const connected = c.shutdown.connect(c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  const done = c.shutdown.requestDisconnect()
  c.timer.advance(4999)
  await flush()
  assert.equal(c.shutdown.getLastReport(), null)
  enumeration.resolve([{ path: c.port.path }])
  await canceled
  const report = await done
  assert.equal(report.blocked, false)
  assert.equal(c.device.getState().connection, 'disconnected')
  assert.equal(c.createdPorts.length, 0)
  assert.equal(c.port.openCalls, 0)
  assert.equal(c.port.closeCalls, 0)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.states.some((s) => s.connection === 'connected'), false)
  assert.equal(c.disconnects(), 0)
  assert.equal(c.exits(), 0)
})

test('pending Connect budget fallback rejects late connect; zero open/connected or cleanup retry', async (t) => {
  const enumeration = deferred()
  const c = await fixture(t, { connected: false, listPorts: () => enumeration.promise })
  const connected = c.shutdown.connect(c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  const done = c.shutdown.requestDisconnect()
  c.timer.advance(5000)
  const report = await done
  assert.equal(report.blocked, true)
  assert.equal(report.physicalStopUnconfirmed, true)
  const budgetCount = c.timer.jobs.length
  enumeration.resolve([{ path: c.port.path }])
  await canceled
  await flush()
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal((await c.look()).errorCode, 'shutting_down')
  assert.equal(c.shutdown.isBlocked(), true)
  assert.equal(c.motions().length, 0)
  assert.equal(c.stops().length, 0)
  assert.equal(c.disconnects(), 0)
  assert.equal(c.createdPorts.length, 0)
  assert.equal(c.port.openCalls, 0)
  assert.equal(c.port.closeCalls, 0)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.device.getState().connection, 'disconnected')
  assert.equal(c.states.some((s) => s.connection === 'connected'), false)
  assert.equal(c.timer.jobs.length, budgetCount)
  await c.shutdown.requestExit()
  assert.equal(c.exits(), 1)
})

test('pending OS open success after shutdown closes its own port, never publishes connected', async (t) => {
  const c = await fixture(t, { connected: false })
  c.port.openMode = 'hang'
  const connected = c.shutdown.connect(c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  await flush()
  assert.equal(c.port.openCalls, 1)
  const done = c.shutdown.requestExit()
  assert.equal(c.shutdown.isBlocked(), true)
  c.port.finishOpen()
  await canceled
  const report = await done
  assert.equal(report.blocked, false)
  assert.equal(c.port.closeCalls, 1)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.device.getState().connection, 'disconnected')
  assert.equal(c.device.getState().portPath, null)
  assert.equal(c.states.some((s) => s.connection === 'connected'), false)
  assert.equal(c.shutdown.isBlocked(), true, 'exit intent stays frozen after successful cleanup')
  assert.equal(c.disconnects(), 0, 'old-port cleanup is part of Connect, not a second disconnect')
  assert.equal(c.exits(), 1)
})

test('late open after 5000ms fallback is closed without new cleanup, deadline or exit', async (t) => {
  const c = await fixture(t, { connected: false })
  c.port.openMode = 'hang'
  const connected = c.shutdown.connect(c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  await flush()
  const done = c.shutdown.requestDisconnect()
  c.timer.advance(5000)
  const report = await done
  assert.equal(report.blocked, true)
  assert.equal(report.physicalStopUnconfirmed, true)
  assert.equal(c.disconnects(), 1)
  const budgetCount = c.timer.jobs.length
  c.port.finishOpen()
  await canceled
  assert.equal(c.port.closeCalls, 1)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.states.some((s) => s.connection === 'connected'), false)
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.timer.jobs.length, budgetCount)
  assert.equal(c.shutdown.requestDisconnect(), done)
  assert.equal(c.shutdown.isBlocked(), true)
  assert.equal(c.exits(), 0)
})

for (const stage of ['enumeration', 'open']) {
  test(`invalidated Connect late ${stage} rejection is consumed and cannot overwrite fallback`, async (t) => {
    const enumeration = deferred()
    const c = await fixture(t, { connected: false,
      ...(stage === 'enumeration' ? { listPorts: () => enumeration.promise } : {}) })
    c.port.openMode = 'hang'
    const connected = c.shutdown.connect(c.port.path)
    // Shutdown attaches a rejection handler even when an abandoned caller does not.
    if (stage === 'open') await flush()
    const done = c.shutdown.requestDisconnect()
    c.timer.advance(5000)
    const report = await done
    if (stage === 'enumeration') enumeration.reject(new Error('late enumeration error'))
    else c.port.finishOpen(new Error('late open error'))
    await assert.rejects(connected, stage === 'enumeration' ? /late enumeration error/ : /连接已取消/)
    await flush()
    assert.deepEqual(c.shutdown.getLastReport(), report)
    assert.equal(c.device.getState().connection, 'disconnected')
    assert.equal(c.states.some((s) => s.connection === 'connected'), false)
    assert.equal(c.port.isOpen, false)
    assert.equal(c.shutdown.isBlocked(), true)
    assert.equal(c.exits(), 0)
  })
}

test('old OS open/close callbacks cannot close or overwrite a new legitimate connection', async (t) => {
  const old = new FakePort(), fresh = new FakePort()
  old.openMode = 'hang'
  old.closeMode = 'hang'
  let constructions = 0
  const c = await fixture(t, { connected: false, createPort: () => constructions++ === 0 ? old : fresh })
  const obsolete = c.device.connect(old.path)
  const canceled = assert.rejects(obsolete, /连接已取消/)
  await flush()
  await c.device.disconnect() // Also invalidates pending Connect synchronously.
  await c.shutdown.requestDisconnect()
  assert.equal(c.shutdown.isBlocked(), false)
  await c.shutdown.connect(fresh.path)
  const state = c.device.getState()
  old.finishOpen()
  await flush()
  assert.equal(old.closeCalls, 1)
  assert.equal(fresh.closeCalls, 0)
  assert.deepEqual(c.device.getState(), state)
  old.emit('error', new Error('old port error'))
  old.finishClose()
  await canceled
  assert.deepEqual(c.device.getState(), state)
  assert.equal(old.isOpen, false)
  assert.equal(fresh.isOpen, true)
  assert.equal(fresh.closeCalls, 0)
  assert.equal(c.states.filter((s) => s.connection === 'connected').length, 1)
  await c.device.disconnect()
})

test('obsolete enumeration cannot allocate a port or alter a newer connected snapshot', async (t) => {
  const enumeration = deferred()
  let lists = 0
  const c = await fixture(t, { connected: false,
    listPorts: () => lists++ === 0 ? enumeration.promise : Promise.resolve([{ path: 'SHUTDOWN_FAKE' }]) })
  const obsolete = c.device.connect(c.port.path)
  const canceled = assert.rejects(obsolete, /连接已取消/)
  await c.device.disconnect()
  await c.shutdown.requestDisconnect()
  await c.shutdown.connect(c.port.path)
  const state = c.device.getState()
  enumeration.resolve([{ path: c.port.path }])
  await canceled
  assert.deepEqual(c.device.getState(), state)
  assert.equal(c.createdPorts.length, 1)
  assert.equal(c.port.openCalls, 1)
  assert.equal(c.port.closeCalls, 0)
  assert.equal(c.port.isOpen, true)
})

test('normal Connect / Disconnect / explicit reconnect retains Ping and zero automatic yaw', async (t) => {
  const c = await fixture(t)
  assert.equal(c.device.getState().connection, 'connected')
  await c.shutdown.requestDisconnect()
  assert.equal(c.device.getState().connection, 'disconnected')
  assert.equal(c.port.isOpen, false)
  assert.equal(c.shutdown.isBlocked(), false)
  await c.shutdown.connect(c.port.path)
  await c.ping()
  assert.equal(c.device.getState().connection, 'connected')
  assert.equal(c.device.getState().protocolVersion, '0.2')
  assert.equal(c.port.openCalls, 2)
  assert.equal(c.port.closeCalls, 1)
  assert.equal(c.motions().length, 0)
  assert.equal(c.stops().length, 0)
  await c.shutdown.requestDisconnect()
  assert.equal(c.port.closeCalls, 2)
  assert.equal(c.exits(), 0)
})

test('pending Connect with Disconnect then window close shares one cleanup and exit', async (t) => {
  const enumeration = deferred()
  const c = await fixture(t, { connected: false, listPorts: () => enumeration.promise })
  const connected = c.shutdown.connect(c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  const done = c.shutdown.requestDisconnect()
  c.timer.advance(2500)
  c.shutdown.handleExit(event())
  assert.equal(c.shutdown.requestExit(), done)
  c.timer.advance(2500)
  const report = await done
  assert.equal(report.blocked, true)
  assert.equal(c.exits(), 1)
  const budgetCount = c.timer.jobs.length
  enumeration.resolve([{ path: c.port.path }])
  await canceled
  c.shutdown.handleExit(event())
  await c.shutdown.requestExit()
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.timer.jobs.length, budgetCount)
  assert.equal(c.createdPorts.length, 0)
  assert.equal(c.port.openCalls, 0)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.states.some((s) => s.connection === 'connected'), false)
  assert.equal(c.disconnects(), 0)
  assert.equal(c.exits(), 1)
})

test('shutdown invalidation precedes synchronous logger reentry that could finish OS open', async (t) => {
  let context
  const c = await fixture(t, { connected: false, onLog: (message) => {
    if (message.includes('new actions frozen')) context.port.finishOpen()
  } })
  context = c
  c.port.openMode = 'hang'
  const connected = c.shutdown.connect(c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  await flush()
  await c.shutdown.requestExit()
  await canceled
  assert.equal(c.states.some((s) => s.connection === 'connected'), false)
  assert.equal(c.port.closeCalls, 1)
  assert.equal(c.port.isOpen, false)
})

test('connecting-state synchronous invalidation blocks open authorization', async (t) => {
  const c = await fixture(t, { connected: false, onState: (state, device) => {
    if (state.connection === 'connecting') device.invalidatePendingConnect()
  } })
  await assert.rejects(c.shutdown.connect(c.port.path), /连接已取消/)
  assert.equal(c.createdPorts.length, 1)
  assert.equal(c.port.openCalls, 0)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.states.some((s) => s.connection === 'connected'), false)
  assert.equal(c.device.getState().connection, 'disconnected')
})

test('Connect cleanup close hang remains unconfirmed, joining disconnect does not close twice', async (t) => {
  const c = await fixture(t, { connected: false })
  c.port.openMode = 'hang'
  c.port.closeMode = 'hang'
  const connected = c.shutdown.connect(c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  await flush()
  const done = c.shutdown.requestDisconnect()
  c.port.finishOpen()
  await flush()
  assert.equal(c.port.closeCalls, 1)
  c.timer.advance(5000)
  await flush()
  assert.equal(c.disconnects(), 1)
  assert.equal(c.port.closeCalls, 1)
  c.timer.advance(1000)
  const report = await done
  assert.equal(report.motionWait, 'timeout')
  assert.equal(report.disconnect, 'timeout')
  assert.equal(report.physicalStopUnconfirmed, true)
  assert.equal(report.blocked, true)
  assert.equal(c.port.isOpen, true, 'OS resource is not falsely reported closed')
  c.port.finishClose()
  await canceled
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.shutdown.isBlocked(), true)
  assert.equal(c.port.closeCalls, 1)
  assert.equal(c.port.isOpen, false)
})

test('invalidation inside port construction cannot authorize open or connecting publication', async (t) => {
  let context
  const c = await fixture(t, { connected: false, createPort: () => {
    context.device.invalidatePendingConnect()
    return context.port
  } })
  context = c
  await assert.rejects(c.shutdown.connect(c.port.path), /连接已取消/)
  assert.equal(c.createdPorts.length, 1)
  assert.equal(c.port.openCalls, 0)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.states.length, 0)
})

test('concurrent Connect rejects before enumeration without stealing the first epoch', async (t) => {
  const enumeration = deferred()
  let lists = 0
  const c = await fixture(t, { connected: false, listPorts: () => { lists++; return enumeration.promise } })
  const first = c.device.connect(c.port.path)
  await assert.rejects(c.device.connect(c.port.path), /已有串口/)
  assert.equal(lists, 1)
  enumeration.resolve([{ path: c.port.path }])
  await first
  assert.equal(c.port.openCalls, 1)
  assert.equal(c.port.isOpen, true)
  assert.equal(c.device.getState().connection, 'connected')
})

test('invalidation between open success and final Connect Promise settlement rejects success', async (t) => {
  const c = await fixture(t, { connected: false })
  c.port.openMode = 'hang'
  const connected = c.shutdown.connect(c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  await flush()
  c.port.finishOpen() // Publishes connected while still legitimately owned.
  const stateIndex = c.states.length
  const done = c.shutdown.requestExit() // Invalidates before async connect resumes.
  await canceled
  await done
  assert.equal(c.states.slice(stateIndex).some((s) => s.connection === 'connected'), false)
  assert.equal(c.port.closeCalls, 1)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.shutdown.isBlocked(), true)
})

for (const mode of ['throw', 'reject']) {
  test(`late obsolete-port close ${mode} preserves unconfirmed report and does not retry`, async (t) => {
    const c = await fixture(t, { connected: false })
    c.port.openMode = 'hang'
    c.port.closeMode = mode
    const connected = c.shutdown.connect(c.port.path)
    const failure = assert.rejects(connected, /fake close/)
    await flush()
    const done = c.shutdown.requestDisconnect()
    c.timer.advance(5000)
    const report = await done
    c.port.finishOpen()
    await failure
    await flush()
    assert.equal(c.port.isOpen, true, 'failed cleanup cannot pretend the OS resource closed')
    assert.equal(c.port.closeCalls, 1)
    assert.equal(c.device.getState().connection, 'disconnected')
    assert.equal(c.states.some((s) => s.connection === 'connected'), false)
    assert.deepEqual(c.shutdown.getLastReport(), report)
    assert.equal(report.physicalStopUnconfirmed, true)
    assert.equal(c.shutdown.isBlocked(), true)
    assert.equal(c.disconnects(), 1)
    assert.equal(c.exits(), 0)
    assert.ok(c.deviceLogs.some((log) => log.text.includes('physical stop unconfirmed')))
  })
}

test('Electron production close/before-quit/Disconnect wiring shares one shutdown controller', async () => {
  const source = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
  assert.equal((source.match(/new CharacterShutdown\(/g) ?? []).length, 1)
  assert.match(source, /window\.on\('close', \(event\) => characterShutdown\.handleExit\(event, 'window_close'\)\)/)
  assert.match(source, /app\.on\('before-quit', \(event\) => \{\s*characterShutdown\.handleExit\(event, 'before_quit'\)/)
  assert.match(source, /characterShutdown\.requestDisconnect\(\)/)
  assert.match(source, /exit: \(\) => app\.exit\(0\)/)
  assert.match(source, /characterShutdown\.connect\(path\)/)
  assert.equal(source.includes('consoleDevice.disconnect('), false)
  assert.match(source, /mainWindow\.webContents\.isDestroyed\(\)/)
  assert.match(source, /try \{ mainWindow\.webContents\.send/)
})

// Execute the real Main module with only Electron/physical transport/timers
// replaced. No actual Electron process, BrowserWindow or COM is opened.
async function mainFixture(t, options = {}) {
  const timer = new FakeTimer(), port = new FakePort()
  const handlers = new Map(), sent = [], logs = [], windows = []
  let device, shutdown, exits = 0, disconnects = 0
  class HostSerial extends SerialConsole {
    constructor(onState, onLog) {
      super(onState, onLog, { createPort: () => port,
        listPorts: options.listPorts ?? (async () => [{ path: port.path }]), requestTimeoutMs: 20_000 })
      device = this
    }
    disconnect() { disconnects++; return super.disconnect() }
  }
  class HostCoordinator extends CharacterActionCoordinator { constructor(engine) { super(engine, timer) } }
  class HostShutdown extends CharacterShutdown {
    constructor(coordinator, device, options) { super(coordinator, device, { ...options, timer }); shutdown = this }
  }
  class HostWindow extends EventEmitter {
    destroyed = false
    webContents = new EventEmitter()
    constructor() {
      super()
      this.webContents.mainFrame = {}
      this.webContents.isDestroyed = () => this.destroyed
      this.webContents.send = (channel, value) => sent.push([channel, value])
      this.webContents.setWindowOpenHandler = () => {}
      windows.push(this)
    }
    isDestroyed() { return this.destroyed }
    loadFile() {}
    static getAllWindows() { return windows.filter((w) => !w.destroyed) }
  }
  const app = new EventEmitter()
  app.whenReady = () => Promise.resolve()
  app.quit = () => app.emit('before-quit', event())
  app.exit = () => {
    exits++
    for (const window of HostWindow.getAllWindows()) { window.destroyed = true; window.emit('closed') }
    app.emit('window-all-closed')
  }
  const source = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
  const executable = stripTypeScriptTypes(source).replace(/^import .* from .*\r?\n/gm, '')
  runInNewContext(executable, { join, app, BrowserWindow: HostWindow, ipcMain: { handle: (channel, handler) => {
    assert.equal(handlers.has(channel), false); handlers.set(channel, handler)
  } }, deviceIPC, ActionEngine, SerialConsole: HostSerial, CharacterActionCoordinator: HostCoordinator,
  CharacterShutdown: HostShutdown, registerCharacterIPC, process: { platform: 'win32', env: {} },
  __dirname: 'D:\\Des_Pet\\app\\out\\main', console: { warn: (...args) => logs.push(args.join(' ')) } })
  await flush()
  const window = windows[0]
  const invoke = (channel, ...args) => handlers.get(channel)({ sender: window.webContents, senderFrame: window.webContents.mainFrame }, ...args)
  if (options.connected !== false) {
    await invoke(deviceIPC.connect, port.path)
    const ping = invoke(deviceIPC.ping)
    port.receive({ type: 'pong', seq: port.writes.at(-1).seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
    await ping
  }
  t.after(async () => { port.closeMode = 'normal'; port.finishClose(); await SerialConsole.prototype.disconnect.call(device) })
  return { timer, port, device, shutdown, app, window, invoke, sent, logs, exits: () => exits, disconnects: () => disconnects }
}

test('real Main module: Disconnect IPC safely cancels without exiting, then idle window close exits once', async (t) => {
  const c = await mainFixture(t)
  const look = c.invoke(deviceIPC.performAction, { type: 'look_left' })
  const motion = c.port.writes.at(-1)
  ack(c, motion)
  const done = c.invoke(deviceIPC.disconnect)
  const stop = c.port.writes.at(-1)
  assert.equal(stop.type, 'stop')
  assert.throws(() => c.invoke(deviceIPC.connect, c.port.path), /shutting_down/)
  assert.throws(() => c.invoke(deviceIPC.ping), /shutting_down/)
  assert.equal((await c.invoke(deviceIPC.startCharacterDemo)).reason, 'shutting_down')
  ack(c, stop)
  await flush()
  assert.equal(c.disconnects(), 0)
  assert.equal(c.exits(), 0)
  terminal(c, motion)
  assert.equal(await done, undefined, 'public Disconnect API keeps Promise<void>')
  await look
  assert.equal(c.window.isDestroyed(), false)
  assert.equal(c.exits(), 0)
  assert.equal(c.disconnects(), 1)
  const close = event()
  c.window.emit('close', close)
  await c.shutdown.requestExit()
  assert.equal(close.prevented, 1)
  assert.equal(c.exits(), 1)
  assert.equal(c.disconnects(), 1)
  assert.equal(c.port.writes.filter((r) => r.type === 'stop').length, 1)
})

test('real Main module: repeated before-quit/close is bounded, logs fallback and guards IPC', async (t) => {
  const c = await mainFixture(t)
  const look = c.invoke(deviceIPC.performAction, { type: 'look_left' })
  const motion = c.port.writes.at(-1)
  ack(c, motion)
  c.port.closeMode = 'hang'
  const quit = event(), close = event()
  c.app.emit('before-quit', quit)
  c.window.emit('close', close)
  c.app.emit('before-quit', quit)
  const done = c.shutdown.requestExit()
  assert.equal((await c.invoke(deviceIPC.performAction, { type: 'look_center' })).errorCode, 'shutting_down')
  c.timer.advance(5000)
  await flush()
  c.timer.advance(1000)
  assert.equal((await done).physicalStopUnconfirmed, true)
  assert.equal((await look).outcome, 'unknown')
  assert.equal(c.exits(), 1)
  assert.equal(c.disconnects(), 1)
  assert.equal(c.port.writes.filter((r) => r.type === 'stop').length, 1)
  assert.ok(c.logs.some((line) => line.includes('physical stop unconfirmed')))
  assert.ok(c.sent.some(([channel, value]) => channel === deviceIPC.log && value.text.includes('physical stop unconfirmed')))
  c.port.finishClose()
  await flush()
  assert.equal(c.exits(), 1)
})

test('real Main module: pending Connect + Disconnect + window close cannot resurrect transport', async (t) => {
  const enumeration = deferred()
  const c = await mainFixture(t, { connected: false, listPorts: () => enumeration.promise })
  const connected = c.invoke(deviceIPC.connect, c.port.path)
  const canceled = assert.rejects(connected, /连接已取消/)
  const disconnect = c.invoke(deviceIPC.disconnect)
  const fallback = assert.rejects(disconnect, /安全清理未确认/)
  c.timer.advance(2500)
  c.window.emit('close', event())
  c.app.emit('before-quit', event())
  const done = c.shutdown.requestExit()
  c.timer.advance(2500)
  const report = await done
  await fallback
  assert.equal(c.exits(), 1)
  const budgetCount = c.timer.jobs.length
  enumeration.resolve([{ path: c.port.path }])
  await canceled
  await flush()
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.device.getState().connection, 'disconnected')
  assert.equal(c.port.openCalls, 0)
  assert.equal(c.port.closeCalls, 0)
  assert.equal(c.port.isOpen, false)
  assert.equal(c.port.writes.length, 0)
  assert.equal(c.sent.some(([channel, state]) => channel === deviceIPC.state && state.connection === 'connected'), false)
  assert.equal(c.timer.jobs.length, budgetCount)
  assert.equal(c.shutdown.isBlocked(), true)
  assert.equal(c.disconnects(), 0)
  assert.equal(c.exits(), 1)
})

test('observability: real Main close records Stop ACK separately while original terminal is still pending', async (t) => {
  const c = await mainFixture(t)
  const demo = c.invoke(deviceIPC.startCharacterDemo)
  const motion = c.port.writes.at(-1)
  ack(c, motion)
  c.window.emit('close', event())
  const done = c.shutdown.requestExit()
  const stop = c.port.writes.at(-1)
  assert.equal(stop.type, 'stop')
  assert.notEqual(stop.seq, motion.seq)
  const start = evidence(c, 'start')[0]
  assert.equal(start.trigger, 'window_close')
  assert.equal(start.active_motion, true)
  assert.equal(start.seq, motion.seq)
  assert.equal(start.motion_id, motion.motion_id)
  assert.equal(evidence(c, 'cancel')[0].submission, 'submitted')
  assert.equal(evidence(c, 'cancel')[0].stop, 'requested')
  ack(c, stop)
  await flush()
  assert.equal(c.exits(), 0)
  assert.equal(c.disconnects(), 0)
  assert.equal(evidence(c, 'finish').length, 0)
  assert.equal(evidence(c, 'original_motion').length, 0)
  assert.ok(wireEvidence(c).some(({ direction, message }) => direction === 'RX' &&
    message.type === 'ack' && message.seq === stop.seq && message.request_type === 'stop'))
  assert.equal(evidence(c).some((entry) => entry.physical_stop === 'confirmed'), false)
  terminal(c, motion)
  await done
  assert.equal((await demo).outcome, 'stopped')
  const stopResult = evidence(c, 'stop')[0], original = evidence(c, 'original_motion')[0]
  assert.equal(stopResult.status, 'accepted')
  assert.equal(stopResult.ack, 'accepted')
  assert.equal(stopResult.seq, stop.seq)
  assert.equal(stopResult.physical_stop, 'not_inferred_from_stop_ack')
  assert.equal(original.seq, motion.seq)
  assert.equal(original.motion_id, motion.motion_id)
  assert.equal(original.terminal, 'confirmed')
  assert.equal(original.outcome, 'stopped')
  assert.equal(original.position_valid, false)
  const finish = evidence(c, 'finish')[0]
  assert.equal(finish.completion, 'confirmed')
  assert.equal(finish.confirmation_scope, 'protocol_and_transport_only')
  assert.equal(finish.coordinator_outcome, 'stopped')
  assert.equal(finish.physical_stop, 'not_independently_measured')
  assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
  assert.equal(wireEvidence(c).filter(({ direction, message }) => direction === 'TX' && message.type === 'stop').length, 1)
  assert.ok(wireEvidence(c).every(({ timestamp }) => typeof timestamp === 'string'))
})

test('observability: original stopped terminal before Stop ACK preserves both identities and ownership', async (t) => {
  const c = await fixture(t)
  const demo = c.demo(), motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit('window_close'), stop = c.stops()[0]
  terminal(c, motion)
  await flush()
  assert.equal(c.coordinator.getSnapshot().status, 'canceling')
  assert.equal(c.disconnects(), 0)
  assert.equal(evidence(c, 'finish').length, 0)
  const rawTerminal = wireEvidence(c).find(({ message }) => message.type === 'motion_result').message
  assert.equal(rawTerminal.seq, motion.seq)
  assert.equal(rawTerminal.motion_id, motion.motion_id)
  ack(c, stop)
  await done
  assert.equal((await demo).outcome, 'stopped')
  assert.equal(evidence(c, 'stop')[0].seq, stop.seq)
  assert.equal(evidence(c, 'original_motion')[0].seq, motion.seq)
  assert.equal(evidence(c, 'original_motion')[0].position_valid, false)
  assert.equal(c.motions().length, 1)
})

test('observability: ACK-only 5000ms boundary remains unconfirmed and late terminal cannot rewrite evidence', async (t) => {
  const c = await fixture(t)
  const demo = c.demo(), motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit('window_close'), stop = c.stops()[0]
  ack(c, stop)
  await flush()
  c.timer.advance(4999)
  assert.equal(evidence(c, 'finish').length, 0)
  assert.equal(c.exits(), 0)
  c.timer.advance(1)
  const report = await done
  await demo
  assert.equal(report.physicalStopUnconfirmed, true)
  assert.equal(evidence(c, 'stop')[0].ack, 'accepted')
  assert.equal(evidence(c, 'original_motion')[0].terminal, 'not_confirmed')
  assert.equal(evidence(c, 'original_motion')[0].position_valid, 'not_exposed')
  const finish = evidence(c, 'finish')[0]
  assert.equal(finish.completion, 'timeout')
  assert.equal(finish.bounded_fallback, true)
  assert.equal(finish.physical_stop, 'unconfirmed')
  const saved = evidence(c)
  ack(c, stop)
  terminal(c, motion)
  c.timer.advance(20_000)
  await flush()
  assert.deepEqual(evidence(c), saved)
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.exits(), 1)
  assert.equal(c.motions().length, 1)
})

test('observability: idle Main close reports no_stop_required without invented wire evidence', async (t) => {
  const c = await mainFixture(t)
  c.window.emit('close', event())
  await c.shutdown.requestExit()
  assert.equal(evidence(c, 'start')[0].trigger, 'window_close')
  assert.equal(evidence(c, 'start')[0].active_motion, false)
  assert.equal(evidence(c, 'cancel')[0].submission, 'not_required')
  assert.equal(evidence(c, 'stop')[0].status, 'no_stop_required')
  assert.equal(evidence(c, 'stop')[0].seq, 'not_exposed')
  assert.equal(evidence(c, 'original_motion')[0].terminal, 'not_required')
  assert.equal(evidence(c, 'finish')[0].physical_stop, 'not_applicable')
  assert.equal(wireEvidence(c).length, 0)
  assert.equal(c.port.writes.filter((r) => r.type === 'stop').length, 0)
  assert.equal(c.exits(), 1)
})

test('observability: repeated before-quit and close share one trigger, deadline, Stop and exit', async (t) => {
  const c = await mainFixture(t)
  const demo = c.invoke(deviceIPC.startCharacterDemo), motion = c.port.writes.at(-1)
  ack(c, motion)
  c.app.emit('before-quit', event())
  c.window.emit('close', event())
  c.app.emit('before-quit', event())
  const done = c.shutdown.requestExit(), stop = c.port.writes.at(-1)
  assert.equal(evidence(c, 'start').length, 1)
  assert.equal(evidence(c, 'start')[0].trigger, 'before_quit')
  assert.equal(c.timer.jobs.filter((job) => job.ms === 5000).length, 1)
  ack(c, stop)
  terminal(c, motion)
  await done
  await demo
  assert.equal(evidence(c, 'finish').length, 1)
  assert.equal(evidence(c, 'finish')[0].trigger, 'before_quit')
  assert.equal(c.port.writes.filter((r) => r.type === 'stop').length, 1)
  assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
  assert.equal(c.disconnects(), 1)
  assert.equal(c.exits(), 1)
})

test('observability: pending Connect Disconnect escalates to close without epoch resurrection or late log changes', async (t) => {
  const enumeration = deferred()
  const c = await mainFixture(t, { connected: false, listPorts: () => enumeration.promise })
  const connected = c.invoke(deviceIPC.connect, c.port.path)
  const canceled = assert.rejects(connected)
  const disconnect = c.invoke(deviceIPC.disconnect)
  const fallback = assert.rejects(disconnect)
  assert.equal(evidence(c, 'start')[0].trigger, 'disconnect')
  c.window.emit('close', event())
  c.app.emit('before-quit', event())
  const done = c.shutdown.requestExit()
  c.timer.advance(5000)
  const report = await done
  await fallback
  const saved = evidence(c)
  assert.equal(evidence(c, 'finish')[0].completion, 'timeout')
  assert.equal(evidence(c, 'finish')[0].physical_stop, 'unconfirmed')
  assert.equal(evidence(c, 'stop')[0].status, 'no_stop_required')
  enumeration.resolve([{ path: c.port.path }])
  await canceled
  await flush()
  assert.deepEqual(evidence(c), saved)
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.port.openCalls, 0)
  assert.equal(c.port.writes.length, 0)
  assert.equal(c.device.getState().connection, 'disconnected')
  assert.equal(c.shutdown.isBlocked(), true)
  assert.equal(c.exits(), 1)
})

test('observability: reaction hold cancellation has no Stop and cannot misattribute previous terminal', async (t) => {
  const c = await fixture(t)
  const demo = c.demo(), motion = c.motions()[0]
  ack(c, motion)
  terminal(c, motion, 'completed', true)
  await flush()
  const oldCallback = c.timer.jobs.find((job) => job.ms === 500).callback
  await c.shutdown.requestExit('window_close')
  oldCallback()
  assert.equal((await demo).outcome, 'canceled')
  assert.equal(evidence(c, 'stop')[0].status, 'no_stop_required')
  assert.equal(evidence(c, 'original_motion')[0].terminal, 'not_required')
  assert.equal(evidence(c, 'original_motion')[0].seq, 'not_exposed')
  assert.equal(c.stops().length, 0)
  assert.equal(c.motions().length, 1)
})

test('observability: Stop rejection is failed evidence while original completed cannot revive Demo', async (t) => {
  const c = await fixture(t)
  const demo = c.demo(), motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit(), stop = c.stops()[0]
  c.port.receive({ type: 'error', seq: stop.seq, code: 'device_fault', message: 'fake Stop failure' })
  terminal(c, motion, 'completed', true)
  await done
  assert.equal((await demo).outcome, 'canceled')
  assert.equal(evidence(c, 'stop')[0].status, 'failed')
  assert.equal(evidence(c, 'stop')[0].ack, 'not_confirmed')
  assert.equal(evidence(c, 'stop')[0].seq, stop.seq)
  assert.equal(evidence(c, 'stop')[0].error_code, 'device_fault')
  assert.equal(evidence(c, 'original_motion')[0].outcome, 'completed')
  assert.equal(evidence(c, 'finish')[0].coordinator_outcome, 'canceled')
  assert.equal(c.motions().length, 1)
})

test('observability: missing Stop ACK is unknown even with an authentic original stopped terminal', async (t) => {
  const c = await fixture(t)
  const demo = c.demo(), motion = c.motions()[0]
  ack(c, motion)
  const done = c.shutdown.requestExit()
  terminal(c, motion)
  await flush()
  c.timer.advance(5000)
  await done
  await demo
  assert.equal(evidence(c, 'stop')[0].status, 'unknown')
  assert.equal(evidence(c, 'stop')[0].seq, 'not_exposed')
  assert.equal(evidence(c, 'stop')[0].ack, 'not_confirmed')
  assert.equal(evidence(c, 'original_motion')[0].outcome, 'stopped')
  assert.equal(evidence(c, 'original_motion')[0].position_valid, false)
  assert.equal(evidence(c, 'finish')[0].physical_stop, 'unconfirmed')
  assert.equal(wireEvidence(c).filter(({ direction, message }) => direction === 'TX' && message.type === 'stop').length, 1)
})

test('observability: disconnect timeout reports its separate 1000ms budget and ignores late completion', async (t) => {
  const c = await fixture(t)
  c.port.closeMode = 'hang'
  const done = c.shutdown.requestExit('window_close')
  await flush()
  c.timer.advance(999)
  assert.equal(evidence(c, 'finish').length, 0)
  c.timer.advance(1)
  const report = await done
  assert.equal(evidence(c, 'finish')[0].motion_wait, 'settled')
  assert.equal(evidence(c, 'finish')[0].disconnect, 'timeout')
  assert.equal(evidence(c, 'finish')[0].physical_stop, 'unconfirmed')
  const saved = evidence(c)
  c.port.finishClose()
  await flush()
  assert.deepEqual(evidence(c), saved)
  assert.deepEqual(c.shutdown.getLastReport(), report)
  assert.equal(c.disconnects(), 1)
  assert.equal(c.exits(), 1)
})
