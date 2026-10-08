import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { ActionEngine } from '../src/main/action-engine.ts'
import { CharacterActionCoordinator } from '../src/main/character-action-coordinator.ts'
import { registerCharacterIPC } from '../src/main/character-ipc.ts'
import { CharacterShutdown } from '../src/main/character-shutdown.ts'
import { SerialConsole } from '../src/main/serial-console.ts'
import { deviceIPC } from '../src/shared/device-ipc.ts'
import { characterControls, characterVisual, subscribeCharacterState } from '../src/renderer/src/character-state.ts'

const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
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
  path = 'INTEGRATION_FAKE'
  isOpen = false
  closing = false
  writes = []
  open(cb) { this.isOpen = true; cb(null) }
  close(cb) { this.isOpen = false; this.emit('close'); cb(null) }
  write(data, cb) { this.writes.push(JSON.parse(data)); cb(null); return true }
  receive(message) { this.emit('data', Buffer.from(JSON.stringify(message) + '\n')) }
}
const ack = (port, request) => port.receive({ type: 'ack', seq: request.seq, request_type: request.type,
  ...(request.type === 'motion' ? { motion_id: request.motion_id } : {}) })
const terminal = (port, request, outcome = 'completed', valid = true) => port.receive({
  type: 'motion_result', seq: request.seq, motion_id: request.motion_id, outcome, position_valid: valid,
  ...(outcome === 'failed' ? { failure_code: 'device_fault' } : {}),
})

async function fixture(t, connected = true) {
  const port = new FakePort()
  const device = new SerialConsole(() => {}, () => {}, { createPort: () => port, listPorts: async () => [{ path: port.path }] })
  t.after(() => device.disconnect())
  const engine = new ActionEngine(device)
  const timer = new FakeTimer()
  const coordinator = new CharacterActionCoordinator(engine, timer)
  const shutdown = new CharacterShutdown(coordinator, device, { exit: () => {}, log: () => {}, timer })
  const handlers = new Map()
  registerCharacterIPC({ handle: (channel, handler) => { assert.equal(handlers.has(channel), false); handlers.set(channel, handler) } },
    (event) => { if (event !== 'authorized') throw new Error('denied') }, coordinator, engine, shutdown)
  const invoke = (channel, ...args) => handlers.get(channel)('authorized', ...args)
  const events = []
  coordinator.subscribe((snapshot) => events.push(snapshot))
  if (connected) {
    await device.connect(port.path)
    const pong = device.ping()
    port.receive({ type: 'pong', seq: port.writes.at(-1).seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
    await pong
  }
  return { port, device, engine, timer, coordinator, handlers, invoke, events,
    look: (type = 'look_left') => invoke(deviceIPC.performAction, { type }),
    demo: () => invoke(deviceIPC.startCharacterDemo),
    stop: () => invoke(deviceIPC.performAction, { type: 'stop' }) }
}

test('A: Main creates exactly one coordinator on the existing engine and registers production IPC', async () => {
  const source = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
  assert.equal((source.match(/new CharacterActionCoordinator\(/g) ?? []).length, 1)
  assert.match(source, /new CharacterActionCoordinator\(actionEngine\)/)
  assert.match(source, /registerCharacterIPC\(ipcMain, assertConsoleSender, characterCoordinator, actionEngine, characterShutdown\)/)
  assert.match(source, /characterCoordinator\.subscribe/)
  assert.match(source, /sendToRenderer\(deviceIPC\.characterState, state\)/)
  assert.equal(source.includes('actionEngine.perform('), false)
})

test('B: manual IPC Look owns the coordinator and preserves frozen targets and terminal result', async (t) => {
  const c = await fixture(t)
  for (const [type, target] of [['look_left', 45], ['look_center', 0]]) {
    const done = c.look(type)
    const request = c.port.writes.at(-1)
    assert.equal(c.coordinator.getSnapshot().sequence, type)
    assert.deepEqual(request.axes, { yaw: { target_deg: target, speed_dps: 18 } })
    ack(c.port, request)
    assert.equal(c.coordinator.getSnapshot().status, 'active')
    terminal(c.port, request)
    assert.deepEqual(await done, { outcome: 'completed', seq: request.seq, motionId: request.motion_id, positionValid: true })
  }
})

test('C/D/F/G/H: demo IPC ownership spans ACK, valid terminal and the whole hold', async (t) => {
  const c = await fixture(t)
  const done = c.demo()
  const first = c.port.writes.at(-1)
  const before = c.port.writes.length
  for (const operation of [() => c.look(), () => c.demo()]) {
    const rejected = await operation()
    assert.equal(rejected.outcome, 'rejected')
    assert.equal(rejected.errorCode ?? rejected.reason, 'coordinator_busy')
  }
  ack(c.port, first)
  c.timer.advance(100_000)
  await flush()
  assert.equal(c.port.writes.length, before)
  assert.equal(c.timer.jobs.length, 0)
  terminal(c.port, first)
  await flush()
  assert.equal(c.coordinator.getSnapshot().stage, 'reaction_hold')
  assert.equal(characterVisual(c.coordinator.getSnapshot()), 'reaction')
  assert.equal((await c.look('look_center')).errorCode, 'coordinator_busy')
  assert.equal((await c.demo()).reason, 'coordinator_busy')
  assert.equal(characterControls(c.device.getState(), c.coordinator.getSnapshot(), false).lookDisabled, true)
  assert.equal(characterControls(c.device.getState(), c.coordinator.getSnapshot(), false).stopDisabled, false)
  c.timer.advance(499)
  assert.equal(c.port.writes.length, before)
  c.timer.advance(1)
  const second = c.port.writes.at(-1)
  assert.deepEqual(second.axes, { yaw: { target_deg: 0, speed_dps: 18 } })
  ack(c.port, second)
  terminal(c.port, second)
  assert.equal((await done).outcome, 'completed')
  c.timer.advance(100_000)
  assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 2)
})

test('E: registration, snapshot queries, connect and Ping never start a demo', async (t) => {
  const c = await fixture(t, false)
  assert.equal(c.port.writes.length, 0)
  assert.equal(c.invoke(deviceIPC.getCharacterState).status, 'idle')
  await c.device.connect(c.port.path)
  assert.equal(c.port.writes.length, 0)
  const ping = c.device.ping()
  c.port.receive({ type: 'pong', seq: c.port.writes.at(-1).seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
  await ping
  assert.deepEqual(c.port.writes.map((r) => r.type), ['ping'])
  assert.equal(c.coordinator.getSnapshot().runId, null)
})

for (const [outcome, valid] of [['stopped', true], ['stopped', false], ['failed', true], ['failed', false], ['completed', false], ['rejected', null], ['unknown', null]]) {
  test(`I: demo ${outcome}/${valid} never sends center`, async (t) => {
    const c = await fixture(t)
    const done = c.demo()
    const first = c.port.writes.at(-1)
    if (outcome === 'unknown') await c.device.disconnect()
    else if (outcome === 'rejected') c.port.receive({ type: 'error', seq: first.seq, code: 'busy', message: 'busy' })
    else { ack(c.port, first); terminal(c.port, first, outcome, valid) }
    assert.notEqual((await done).outcome, 'completed')
    c.timer.advance(100_000)
    assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
    assert.equal(c.timer.jobs.length, 0)
  })
}

for (const stopFirst of [true, false]) {
  test(`J: Stop IPC independent result and ownership, Stop ACK first=${stopFirst}`, async (t) => {
    const c = await fixture(t)
    const done = c.demo()
    const motion = c.port.writes.at(-1)
    ack(c.port, motion)
    const stop = c.stop()
    const repeated = c.stop()
    const request = c.port.writes.at(-1)
    assert.equal(request.type, 'stop')
    assert.notEqual(request.seq, motion.seq)
    assert.equal(c.port.writes.filter((r) => r.type === 'stop').length, 1)
    if (stopFirst) {
      ack(c.port, request)
      assert.deepEqual(await stop, { outcome: 'accepted', seq: request.seq, requestType: 'stop' })
      assert.equal(c.coordinator.getSnapshot().motionPending, true)
      assert.equal(c.device.getState().positionUncertain, false)
    } else {
      terminal(c.port, motion, 'stopped', false)
      await flush()
      assert.equal(c.coordinator.getSnapshot().stopPending, true)
    }
    assert.equal(c.coordinator.getSnapshot().status, 'canceling')
    assert.equal((await c.look()).errorCode, 'coordinator_busy')
    assert.equal(characterControls(c.device.getState(), c.coordinator.getSnapshot(), false).lookDisabled, true)
    if (stopFirst) terminal(c.port, motion, 'stopped', false)
    else ack(c.port, request)
    assert.equal((await stop).outcome, 'accepted')
    assert.deepEqual(await repeated, await stop)
    assert.equal((await done).outcome, 'stopped')
    assert.equal(c.device.getState().positionUncertain, true)
    c.timer.advance(100_000)
    assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
  })
}

test('K: Stop in hold cancels without wire Stop; even a queued old callback cannot send center', async (t) => {
  const c = await fixture(t)
  const done = c.demo()
  const first = c.port.writes.at(-1)
  ack(c.port, first)
  terminal(c.port, first)
  await flush()
  const oldCallback = c.timer.jobs[0].callback
  const before = c.port.writes.length
  assert.equal((await c.stop()).errorCode, 'no_stop_required')
  assert.equal((await done).outcome, 'canceled')
  assert.equal(c.port.writes.length, before)
  const next = c.look('look_center')
  const current = c.coordinator.getSnapshot()
  oldCallback()
  c.timer.advance(100_000)
  assert.deepEqual(c.coordinator.getSnapshot(), current)
  assert.equal(c.port.writes.length, before + 1)
  const request = c.port.writes.at(-1)
  ack(c.port, request)
  terminal(c.port, request)
  await next
})

test('K: IPC start visual cue can be synchronously canceled before any yaw or Stop', async (t) => {
  const c = await fixture(t)
  let cancel
  c.coordinator.subscribe((state) => { if (state.visualCue === 'look_left_start' && !state.cancelRequested) cancel = c.stop() })
  const before = c.port.writes.length
  assert.equal((await c.demo()).outcome, 'canceled')
  assert.equal((await cancel).errorCode, 'no_stop_required')
  c.timer.advance(100_000)
  assert.equal(c.port.writes.length, before)
})

test('idle manual Stop keeps existing structured wire ACK semantics', async (t) => {
  const c = await fixture(t)
  const done = c.stop()
  const request = c.port.writes.at(-1)
  ack(c.port, request)
  assert.deepEqual(await done, { outcome: 'accepted', seq: request.seq, requestType: 'stop' })
  assert.equal(c.coordinator.getSnapshot().status, 'idle')
})

test('Stop rejection is returned independently, cancellation cannot resume or release pending motion', async (t) => {
  const c = await fixture(t)
  const done = c.demo()
  const motion = c.port.writes.at(-1)
  ack(c.port, motion)
  const stop = c.stop()
  const request = c.port.writes.at(-1)
  c.port.receive({ type: 'error', seq: request.seq, code: 'device_fault', message: 'fault' })
  assert.equal((await stop).errorCode, 'device_fault')
  assert.equal(c.coordinator.getSnapshot().status, 'canceling')
  assert.equal(c.coordinator.getSnapshot().motionPending, true)
  assert.equal((await c.look()).errorCode, 'coordinator_busy')
  terminal(c.port, motion)
  assert.equal((await done).outcome, 'canceled')
  c.timer.advance(100_000)
  assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
  assert.equal(c.timer.jobs.length, 0)
})

test('IPC Stop and original motion settle independently on COM error without future yaw', async (t) => {
  const c = await fixture(t)
  const done = c.demo()
  ack(c.port, c.port.writes.at(-1))
  const stop = c.stop()
  c.port.emit('error', new Error('fake transport loss'))
  assert.equal((await stop).outcome, 'unknown')
  assert.equal((await done).outcome, 'unknown')
  assert.equal(c.coordinator.getSnapshot().status, 'terminal')
  c.timer.advance(100_000)
  assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
})

test('IPC Stop timeout returns unknown while original motion retains ownership, without real sleep', async (t) => {
  const c = await fixture(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const done = c.demo()
  const motion = c.port.writes.at(-1)
  ack(c.port, motion)
  const stop = c.stop()
  t.mock.timers.tick(10_000)
  assert.equal((await stop).outcome, 'unknown')
  assert.equal(c.coordinator.getSnapshot().status, 'canceling')
  assert.equal(c.coordinator.getSnapshot().motionPending, true)
  assert.equal(c.device.getState().positionUncertain, false)
  assert.equal((await c.look()).errorCode, 'coordinator_busy')
  terminal(c.port, motion, 'stopped', false)
  assert.equal((await done).outcome, 'stopped')
  c.timer.advance(10_000)
  assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
})

test('IPC validates sender and action before creating a run or writing transport', async (t) => {
  const c = await fixture(t)
  const before = c.port.writes.length
  for (const handler of c.handlers.values()) assert.throws(() => handler('unauthorized', { type: 'look_left' }), /denied/)
  assert.throws(() => c.invoke(deviceIPC.performAction, { type: 'look_left', target_deg: 90 }), /不支持/)
  assert.equal(c.port.writes.length, before)
  assert.equal(c.coordinator.getSnapshot().runId, null)
})

test('O/P: very late matching terminal alone advances; feedback internals stay transparent', async (t) => {
  const c = await fixture(t)
  const done = c.demo()
  const request = c.port.writes.at(-1)
  ack(c.port, request)
  c.port.emit('data', Buffer.from('yaw correction burst\nyaw transaction complete\n'))
  c.timer.advance(10_000_000)
  await flush()
  assert.equal(c.coordinator.getSnapshot().status, 'active')
  assert.equal(c.coordinator.getSnapshot().stage, 'look_left')
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
  terminal(c.port, request)
  await flush()
  assert.equal(c.coordinator.getSnapshot().stage, 'reaction_hold')
  const snapshot = c.coordinator.getSnapshot()
  assert.equal('correction' in snapshot, false)
  assert.equal('as5600' in snapshot, false)
  c.timer.advance(500)
  const center = c.port.writes.at(-1)
  ack(c.port, center)
  terminal(c.port, center)
  assert.equal((await done).outcome, 'completed')
})

test('Q: unknown disables renderer absolute controls and blocks IPC writes across reconnect/Ping', async (t) => {
  const c = await fixture(t)
  const done = c.look()
  const request = c.port.writes.at(-1)
  ack(c.port, request)
  terminal(c.port, request, 'stopped', false)
  await done
  const before = c.port.writes.length
  assert.equal(characterControls(c.device.getState(), c.coordinator.getSnapshot(), false).lookDisabled, true)
  for (const operation of [() => c.look(), () => c.demo()]) assert.equal((await operation()).outcome, 'rejected')
  assert.equal(c.port.writes.length, before)
  await c.device.disconnect()
  await c.device.connect(c.port.path)
  const ping = c.device.ping()
  c.port.receive({ type: 'pong', seq: c.port.writes.at(-1).seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
  await ping
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(characterControls(c.device.getState(), c.coordinator.getSnapshot(), false).lookDisabled, true)
  assert.equal((await c.look('look_center')).errorCode, 'position_unknown')
  assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1)
})

function rendererFixture() {
  const initial = deferred()
  let listener, removed = 0
  const applied = [], errors = []
  const cleanup = subscribeCharacterState({
    subscribeCharacterState: (fn) => { listener = fn; return () => { removed++ } },
    getCharacterState: () => initial.promise,
  }, (s) => applied.push(s), (e) => errors.push(e))
  return { initial, applied, errors, cleanup, emit: (s) => listener(s), removed: () => removed }
}
const snapshot = (runId, revision) => ({ runId, revision })

test('L/M: renderer subscription beats a stale initial snapshot and orders by runId plus revision', async () => {
  const c = rendererFixture()
  c.emit(snapshot(2, 9))
  c.initial.resolve(snapshot(1, 100))
  await flush()
  c.emit(snapshot(2, 9))
  c.emit(snapshot(2, 8))
  c.emit(snapshot(3, 1))
  c.emit(snapshot(2, 200))
  c.emit(snapshot(3, 2))
  assert.deepEqual(c.applied, [snapshot(2, 9), snapshot(3, 1), snapshot(3, 2)])
  c.cleanup()
})

test('L: initial snapshot first, later event still updates', async () => {
  const c = rendererFixture()
  c.initial.resolve(snapshot(null, 0))
  await flush()
  c.emit(snapshot(1, 1))
  assert.deepEqual(c.applied, [snapshot(null, 0), snapshot(1, 1)])
  c.cleanup()
})

test('N: renderer cleanup unsubscribes and ignores queued events and late initial snapshot', async () => {
  const c = rendererFixture()
  c.cleanup()
  c.emit(snapshot(1, 1))
  c.initial.resolve(snapshot(2, 2))
  await flush()
  assert.equal(c.removed(), 1)
  assert.deepEqual(c.applied, [])
})

test('N: late snapshot rejection after unmount is ignored', async () => {
  const c = rendererFixture()
  c.cleanup()
  c.initial.reject(new Error('late failure'))
  await flush()
  assert.deepEqual(c.errors, [])
})

test('renderer visual statuses and active/cancel controls use production helpers', () => {
  for (const [state, expected] of [
    [{ status: 'idle' }, 'idle'], [{ status: 'active', visualCue: 'look_left_start' }, 'looking-left'],
    [{ status: 'active', visualCue: 'look_center_start' }, 'looking-center'],
    [{ status: 'active', visualCue: 'reaction' }, 'reaction'], [{ status: 'canceling' }, 'canceling'],
    ...['completed', 'failed', 'unknown', 'stopped', 'canceled', 'rejected'].map((outcome) => [{ status: 'terminal', terminal: { outcome } }, outcome]),
  ]) assert.equal(characterVisual(state), expected)
  const device = { connection: 'connected', protocolVersion: '0.2', motion: null,
    requestPending: false, pingPending: false, positionUncertain: false, lastAction: null }
  for (const status of ['active', 'canceling']) {
    const controls = characterControls(device, { status, stopPending: false }, false)
    assert.equal(controls.lookDisabled, true)
    assert.equal(controls.stopDisabled, false)
  }
  assert.equal(characterControls(device, { status: 'terminal' }, false).lookDisabled, false)
})

test('production preload typed API relays IPC, hides Electron event and unsubscribes', async () => {
  const source = await readFile(new URL('../src/preload/index.ts', import.meta.url), 'utf8')
  const executable = stripTypeScriptTypes(source).replace(/^import .* from .*\r?\n/gm, '')
  const bus = new EventEmitter()
  const invokes = []
  bus.invoke = (channel, ...args) => { invokes.push([channel, ...args]); return Promise.resolve({}) }
  let api
  runInNewContext(executable, { ipcRenderer: bus, deviceIPC, contextBridge: { exposeInMainWorld: (name, value) => { assert.equal(name, 'deviceConsole'); api = value } } })
  await api.startCharacterDemo()
  await api.getCharacterState()
  await api.performAction({ type: 'look_left' })
  assert.deepEqual(invokes, [[deviceIPC.startCharacterDemo], [deviceIPC.getCharacterState], [deviceIPC.performAction, { type: 'look_left' }]])
  const received = []
  const remove = api.subscribeCharacterState((...args) => received.push(args))
  const state = snapshot(1, 5)
  bus.emit(deviceIPC.characterState, { secret: 'Electron event' }, state)
  assert.deepEqual(received, [[state]])
  remove()
  assert.equal(bus.listenerCount(deviceIPC.characterState), 0)
  bus.emit(deviceIPC.characterState, {}, state)
  assert.equal(received.length, 1)
  assert.equal('ipcRenderer' in api, false)
  assert.equal('send' in api, false)
})

test('React uses tested subscription cleanup and controls; only a click starts Demo', async () => {
  const source = await readFile(new URL('../src/renderer/src/main.tsx', import.meta.url), 'utf8')
  assert.match(source, /subscribeCharacterState\(window\.deviceConsole, setCharacter/)
  assert.match(source, /unsubscribeCharacter\(\)/)
  assert.match(source, /characterControls\(state, character,/)
  assert.match(source, /disabled=\{controls\.lookDisabled\} onClick=\{\(\) => void startDemo\(\)\}/)
  assert.equal((source.match(/deviceConsole\.startCharacterDemo\(/g) ?? []).length, 1)
  for (const forbidden of ['ipcRenderer', 'serialport', 'setTimeout', 'target_deg']) assert.equal(source.includes(forbidden), false)
})
