import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate as nextTurn } from 'node:timers/promises'
import test from 'node:test'
import { SerialConsole } from '../src/main/serial-console.ts'
import { ActionEngine } from '../src/main/action-engine.ts'

// Only replace the physical transport. Tests exercise the production NDJSON and state machine.
class FakePort extends EventEmitter {
  path = 'TEST_PORT'
  isOpen = false
  closing = false
  writes = []
  onWrite = null
  writeError = null
  open(callback) { this.isOpen = true; callback(null) }
  close(callback) { this.isOpen = false; this.emit('close'); callback(null) }
  write(data, callback) {
    assert.ok(data.endsWith('\n'))
    const request = JSON.parse(data)
    this.writes.push(request)
    this.onWrite?.(request)
    callback(this.writeError)
    return true
  }
  receive(...messages) { this.emit('data', Buffer.from(messages.map(JSON.stringify).join('\n') + '\n')) }
}

async function fixture(t, { capability = '0.2', initialPing = true, ...options } = {}) {
  const ports = []
  const logs = []
  const states = []
  const device = new SerialConsole((s) => states.push(s), (l) => logs.push(l), {
    listPorts: async () => [{ path: 'TEST_PORT' }],
    createPort: () => { const port = new FakePort(); ports.push(port); return port },
    requestTimeoutMs: 1000, ...options,
  })
  t.after(() => device.disconnect())
  await device.connect('TEST_PORT')
  const context = { device, engine: new ActionEngine(device), ports, logs, states,
    get port() { return ports.at(-1) } }
  if (initialPing) await ping(context, capability)
  return context
}

async function ping(c, ...versions) {
  const version = versions.length ? versions[0] : '0.2'
  const promise = c.device.ping()
  const { seq } = c.port.writes.at(-1)
  c.port.receive({ type: 'pong', seq, device: 'character_dock', fw_version: '0.1.0',
    ...(version === undefined ? {} : { protocol_version: version }) })
  return promise
}

function look(c, type = 'look_left') {
  const promise = c.engine.perform({ type })
  const request = c.port.writes.at(-1)
  return { promise, request }
}
function ack(request) { return { type: 'ack', seq: request.seq, request_type: 'motion', motion_id: request.motion_id } }
function terminal(request, outcome = 'completed', positionValid = true, failureCode) {
  return { type: 'motion_result', seq: request.seq, motion_id: request.motion_id, outcome,
    position_valid: positionValid, ...(failureCode === undefined ? {} : { failure_code: failureCode }) }
}
function watch(promise) {
  const tracker = { count: 0 }
  promise.then(() => tracker.count++)
  return tracker
}

test('matching pong saves explicit 0.2 capability without inspecting fw_version', async (t) => {
  const c = await fixture(t, { initialPing: false })
  const result = await ping(c)
  assert.equal(result.protocol_version, '0.2')
  assert.equal(c.device.getState().protocolVersion, '0.2')
  assert.equal(c.device.getState().pong.fw_version, '0.1.0')
  assert.equal(c.port.writes.length, 1, 'connect never sends automatically')
})

for (const version of [undefined, '0.1', '0.3', null, 2]) {
  test(`legacy/unknown pong ${version}: Ping succeeds, look has no ACK-as-completion fallback`, async (t) => {
    const c = await fixture(t, { initialPing: false })
    await ping(c, version)
    for (const type of ['look_left', 'look_center']) {
      assert.equal((await c.engine.perform({ type })).errorCode, 'unsupported_capability')
    }
    assert.equal(c.port.writes.length, 1)
  })
}

test('fw_version never grants V0.2 capability when pong omits protocol_version', async (t) => {
  const c = await fixture(t, { initialPing: false })
  const promise = c.device.ping()
  c.port.receive({ type: 'pong', seq: c.port.writes.at(-1).seq, device: 'character_dock', fw_version: '99.2.0' })
  await promise
  assert.equal(c.device.getState().protocolVersion, null)
  assert.equal((await c.engine.perform({ type: 'look_left' })).errorCode, 'unsupported_capability')
})

test('motion ACK updates accepted but leaves action Promise unresolved', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  const tracker = watch(promise)
  c.port.receive(ack(request))
  await nextTurn()
  assert.equal(tracker.count, 0)
  assert.equal(c.device.getState().motion.phase, 'accepted')
  assert.equal(c.device.getState().lastAction.status, 'accepted')
  c.port.receive(terminal(request))
  assert.equal((await promise).outcome, 'completed')
})

test('ACK then matching completed finishes action and releases the next look immediately', async (t) => {
  const c = await fixture(t)
  const first = look(c)
  c.port.receive(ack(first.request), terminal(first.request))
  assert.deepEqual(await first.promise, { outcome: 'completed', seq: first.request.seq,
    motionId: first.request.motion_id, positionValid: true })
  const second = look(c, 'look_center')
  c.port.receive(ack(second.request), terminal(second.request))
  assert.equal((await second.promise).outcome, 'completed')
})

test('ACK and terminal delivered synchronously during write in one chunk are not lost', async (t) => {
  const c = await fixture(t)
  c.port.onWrite = (request) => c.port.receive(ack(request), terminal(request))
  assert.equal((await c.engine.perform({ type: 'look_left' })).outcome, 'completed')
  assert.equal(c.device.getState().motion.phase, 'terminal')
})

for (const code of ['busy', 'position_unknown', 'unrepresentable_motion', 'device_fault']) {
  test(`pre-accept ${code} is structured rejection with no terminal wait`, async (t) => {
    const c = await fixture(t)
    const { request, promise } = look(c)
    c.port.receive({ type: 'error', seq: request.seq, code, message: 'not used to classify the error' })
    assert.deepEqual(await promise, { outcome: 'rejected', seq: request.seq, errorCode: code,
      message: 'not used to classify the error' })
    assert.equal(c.device.getState().positionUncertain, code === 'position_unknown')
    assert.equal(c.device.getState().motion.phase, 'terminal')
    assert.equal(c.device.getState().requestPending, false)
  })
}

test('concurrent Stop ACK returns accepted; original accepted look still waits; position unchanged', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  const tracker = watch(promise)
  c.port.receive(ack(request))
  const stop = c.engine.perform({ type: 'stop' })
  const stopRequest = c.port.writes.at(-1)
  assert.deepEqual(stopRequest, { type: 'stop', seq: request.seq + 1 })
  assert.equal(c.device.getState().positionUncertain, false, 'sending stop does not invalidate trust')
  c.port.receive({ type: 'ack', seq: stopRequest.seq, request_type: 'stop' })
  assert.deepEqual(await stop, { outcome: 'accepted', seq: stopRequest.seq, requestType: 'stop' })
  await nextTurn()
  assert.equal(tracker.count, 0)
  assert.equal(c.device.getState().positionUncertain, false)
  c.port.receive(terminal(request, 'stopped', false))
  assert.equal((await promise).outcome, 'stopped')
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(c.device.getState().lastAction.label, 'Stop', 'motion terminal cannot overwrite Stop status')
  assert.equal(c.device.getState().motion.result.outcome, 'stopped')
})

test('Stop can also be sent while motion awaits its acceptance ACK', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  const stop = c.engine.perform({ type: 'stop' })
  const stopSeq = c.port.writes.at(-1).seq
  c.port.receive(ack(request), { type: 'ack', seq: stopSeq, request_type: 'stop' }, terminal(request, 'stopped', false))
  assert.equal((await stop).outcome, 'accepted')
  assert.equal((await promise).outcome, 'stopped')
})

test('idle Stop ACK is acceptance only and leaves position trust unchanged', async (t) => {
  const c = await fixture(t)
  const stop = c.engine.perform({ type: 'stop' })
  c.port.receive({ type: 'ack', seq: c.port.writes.at(-1).seq, request_type: 'stop' })
  assert.equal((await stop).outcome, 'accepted')
  assert.equal(c.device.getState().positionUncertain, false)
  assert.equal(c.device.getState().motion, null)
})

for (const outcome of ['completed', 'stopped']) {
  for (const valid of [true, false]) {
    test(`${outcome} uses position_valid=${valid} rather than guessing from outcome`, async (t) => {
      const c = await fixture(t)
      const { request, promise } = look(c)
      c.port.receive(ack(request))
      c.port.receive(terminal(request, outcome, valid))
      assert.equal((await promise).positionValid, valid)
      assert.equal(c.device.getState().positionUncertain, !valid)
    })
  }
}

for (const code of ['device_fault', 'execution_timeout']) {
  for (const valid of [true, false]) {
    test(`failed/${code} preserves typed failureCode and position_valid=${valid}`, async (t) => {
      const c = await fixture(t)
      const { request, promise } = look(c)
      c.port.receive(ack(request), terminal(request, 'failed', valid, code))
      assert.deepEqual(await promise, { outcome: 'failed', seq: request.seq, motionId: request.motion_id,
        positionValid: valid, failureCode: code })
      assert.equal(c.device.getState().positionUncertain, !valid)
    })
  }
}

for (const method of ['disconnect', 'close', 'error']) {
  test(`accepted motion then ${method} becomes unknown and clears lifecycle`, async (t) => {
    const c = await fixture(t)
    const { request, promise } = look(c)
    c.port.receive(ack(request))
    if (method === 'disconnect') await c.device.disconnect()
    else if (method === 'close') { c.port.isOpen = false; c.port.emit('close') }
    else c.port.emit('error', new Error('transport failure'))
    const result = await promise
    assert.equal(result.outcome, 'unknown')
    assert.equal(result.reason, 'disconnected')
    assert.equal(c.device.getState().positionUncertain, true)
    assert.equal(c.device.getState().motion.phase, 'terminal')
    assert.equal(c.device.getState().requestPending, false)
    assert.equal(c.device.getState().protocolVersion, null)
  })
}

test('reconnect/Ping cannot clear unknown; old port events cannot affect the new session', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  c.port.receive(ack(request))
  const oldPort = c.port
  await c.device.disconnect()
  assert.equal((await promise).outcome, 'unknown')
  await c.device.connect('TEST_PORT')
  await ping(c)
  oldPort.receive(terminal(request))
  c.port.receive(terminal(request))
  assert.equal(c.device.getState().protocolVersion, '0.2')
  assert.equal(c.device.getState().positionUncertain, true)
  const count = c.port.writes.length
  assert.equal((await c.engine.perform({ type: 'look_center' })).errorCode, 'position_unknown')
  assert.equal(c.port.writes.length, count)
  const stop = c.engine.perform({ type: 'stop' })
  c.port.receive({ type: 'ack', seq: c.port.writes.at(-1).seq, request_type: 'stop' })
  await stop
  assert.equal(c.device.getState().positionUncertain, true, 'idle Stop does not clear unknown either')
})

test('wrong motion_id and wrong seq cannot settle or change position of pending motion', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  const tracker = watch(promise)
  c.port.receive(ack(request), { ...terminal(request, 'stopped', false), motion_id: 'wrong' },
    { ...terminal(request, 'stopped', false), seq: request.seq + 100 })
  await nextTurn()
  assert.equal(tracker.count, 0)
  assert.equal(c.device.getState().positionUncertain, false)
  c.port.receive(terminal(request))
  await promise
})

test('duplicate terminal cannot double resolve or change position after completion', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  const tracker = watch(promise)
  c.port.receive(ack(request), terminal(request), terminal(request, 'stopped', false))
  await promise
  await nextTurn()
  assert.equal(tracker.count, 1)
  assert.equal(c.device.getState().positionUncertain, false)
  assert.equal(c.device.getState().motion.result.outcome, 'completed')
})

test('orphan terminal does not affect Ping or subsequent lifecycle', async (t) => {
  const c = await fixture(t, { initialPing: false })
  const pendingPing = c.device.ping()
  const seq = c.port.writes.at(-1).seq
  c.port.receive({ type: 'motion_result', seq, motion_id: 'orphan', outcome: 'stopped', position_valid: false })
  assert.equal(c.device.getState().pingPending, true)
  assert.equal(c.device.getState().positionUncertain, false)
  c.port.receive({ type: 'pong', seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
  await pendingPing
  const { request, promise } = look(c)
  c.port.receive(ack(request), terminal(request))
  assert.equal((await promise).outcome, 'completed')
})

test('terminal-before-ACK is an explicit protocol violation, never completed', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  c.port.receive(terminal(request), ack(request))
  const result = await promise
  assert.equal(result.outcome, 'unknown')
  assert.equal(result.reason, 'protocol_violation')
  assert.match(result.message, /terminal before ACK/)
  assert.equal(c.device.getState().positionUncertain, true)
})

for (const fields of [
  { position_valid: 'true' }, { outcome: 'failed' },
  { outcome: 'failed', failure_code: 'other' }, { failure_code: 'device_fault' }, { outcome: 'other' },
]) {
  test(`invalid terminal fields ${JSON.stringify(fields)} never report completion`, async (t) => {
    const c = await fixture(t)
    const { request, promise } = look(c)
    c.port.receive(ack(request), { ...terminal(request), ...fields })
    assert.equal((await promise).reason, 'protocol_violation')
    assert.equal(c.device.getState().positionUncertain, true)
  })
}

test('production look mappings, motion ids, seq and frozen wire shapes remain bounded', async (t) => {
  const c = await fixture(t)
  for (const [type, target, id, seq] of [
    ['look_left', 45, 'desktop_yaw_45', 2], ['look_center', 0, 'desktop_yaw_zero', 3],
  ]) {
    const { request, promise } = look(c, type)
    assert.deepEqual(request, { type: 'motion', seq, motion_id: id,
      axes: { yaw: { target_deg: target, speed_dps: 18 } } })
    c.port.receive(ack(request), terminal(request))
    await promise
  }
})

test('second look rejected while first awaits terminal; no request queue', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  c.port.receive(ack(request))
  assert.equal((await c.engine.perform({ type: 'look_center' })).errorCode, 'client_busy')
  assert.equal(c.port.writes.length, 2)
  c.port.receive(terminal(request))
  await promise
})

test('UTF-8 split chunks, CRLF, ESP logs and combined lines use production receiver', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  const data = Buffer.from(`I (123) 电机日志\r\n${JSON.stringify(ack(request))}\r\nyaw transaction complete\n${JSON.stringify(terminal(request))}\r\n`)
  const split = Buffer.from('I (123) ').length + 1 // split in the middle of a UTF-8 character
  c.port.emit('data', data.subarray(0, split))
  c.port.emit('data', data.subarray(split, data.length - 4))
  assert.equal(c.device.getState().motion.phase, 'accepted')
  c.port.emit('data', data.subarray(data.length - 4))
  assert.equal((await promise).outcome, 'completed')
  assert.ok(c.logs.some((l) => l.kind === 'device' && l.text === 'I (123) 电机日志'))
  assert.ok(c.logs.some((l) => l.kind === 'device' && l.text === 'yaw transaction complete'))
})

test('device completion logs alone never settle action', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  c.port.receive(ack(request))
  const tracker = watch(promise)
  c.port.emit('data', Buffer.from('yaw transaction complete\n'))
  await nextTurn()
  assert.equal(tracker.count, 0)
  c.port.receive(terminal(request))
  await promise
})

test('accepted motion stays pending beyond 30 seconds of fake time until real completed', async (t) => {
  const c = await fixture(t, { requestTimeoutMs: 3000 })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { request, promise } = look(c)
  const tracker = watch(promise)
  c.port.receive(ack(request))
  for (const elapsed of [30001, 3600000]) {
    t.mock.timers.tick(elapsed)
    await Promise.resolve()
    assert.equal(tracker.count, 0, 'accepted action cannot end because time passed')
    assert.equal(c.device.getState().motion.phase, 'accepted')
    assert.equal(c.device.getState().motion.result, null)
    assert.equal(c.device.getState().connection, 'connected')
    assert.equal(c.device.getState().positionUncertain, false)
  }
  c.port.receive(terminal(request))
  assert.equal((await promise).outcome, 'completed')
  assert.equal(c.device.getState().motion.phase, 'terminal')
  assert.equal(c.device.getState().positionUncertain, false)
})

test('accepted motion remains pending past 30 seconds then disconnect resolves unknown immediately', async (t) => {
  const c = await fixture(t, { requestTimeoutMs: 3000 })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { request, promise } = look(c)
  const tracker = watch(promise)
  c.port.receive(ack(request))
  t.mock.timers.tick(40000)
  await Promise.resolve()
  assert.equal(tracker.count, 0)
  assert.equal(c.device.getState().positionUncertain, false)
  await c.device.disconnect()
  const result = await promise
  assert.equal(result.outcome, 'unknown')
  assert.equal(result.reason, 'disconnected')
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(c.device.getState().motion.phase, 'terminal')
  assert.equal(c.device.getState().requestPending, false)
})

for (const uncertain of [false, true]) {
  test(`V0.2 capability cleared across disconnect/reconnect/legacy pong independently of uncertainty=${uncertain}`, async (t) => {
    const c = await fixture(t)
    if (uncertain) {
      const { request, promise } = look(c)
      c.port.receive(ack(request), terminal(request, 'stopped', false))
      await promise
    }
    assert.equal(c.device.getState().protocolVersion, '0.2')
    assert.equal(c.device.getState().positionUncertain, uncertain)
    const oldPort = c.port
    await c.device.disconnect()
    assert.equal(c.device.getState().protocolVersion, null)
    assert.equal(c.device.getState().positionUncertain, uncertain)
    await c.device.connect('TEST_PORT')
    assert.equal(c.device.getState().protocolVersion, null)
    assert.equal(c.device.getState().pong, null)
    assert.equal(c.device.getState().positionUncertain, uncertain)
    // Exercise the serial API too: its own capability guard must block unconfirmed motion.
    assert.equal((await c.device.sendMotion(45, 18)).errorCode, 'unsupported_capability')
    assert.equal(c.port.writes.length, 0)
    const pendingPing = c.device.ping()
    const seq = c.port.writes.at(-1).seq
    // Neither an old transport's pong nor a current transport's old seq confirms this device.
    oldPort.receive({ type: 'pong', seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
    c.port.receive({ type: 'pong', seq: seq - 1, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
    assert.equal(c.device.getState().protocolVersion, null)
    assert.equal((await c.device.sendMotion(45, 18)).errorCode, 'unsupported_capability')
    for (const type of ['look_left', 'look_center']) {
      assert.equal((await c.engine.perform({ type })).outcome, 'rejected')
    }
    c.port.receive({ type: 'pong', seq, device: 'character_dock', fw_version: '0.1.0' })
    assert.equal((await pendingPing).type, 'pong')
    assert.equal(c.device.getState().protocolVersion, null)
    assert.equal(c.device.getState().positionUncertain, uncertain)
    assert.equal((await c.device.sendMotion(0, 18)).errorCode, 'unsupported_capability')
    for (const type of ['look_left', 'look_center']) {
      assert.equal((await c.engine.perform({ type })).outcome, 'rejected')
    }
    assert.equal(c.port.writes.length, 1, 'only current Ping was sent, no look request')
  })
}

test('ACK timeout is conservative unknown; does not disconnect', async (t) => {
  const c = await fixture(t, { requestTimeoutMs: 15 })
  const { promise } = look(c)
  assert.equal((await promise).reason, 'accept_timeout')
  assert.equal(c.device.getState().positionUncertain, true)
  assert.equal(c.device.getState().connection, 'connected')
})

test('write failure settles unknown and Stop remains independently available', async (t) => {
  const c = await fixture(t)
  c.port.writeError = new Error('write failed')
  assert.equal((await c.engine.perform({ type: 'look_left' })).reason, 'write_error')
  assert.equal(c.device.getState().positionUncertain, true)
  c.port.writeError = null
  const stop = c.engine.perform({ type: 'stop' })
  c.port.receive({ type: 'ack', seq: c.port.writes.at(-1).seq, request_type: 'stop' })
  assert.equal((await stop).outcome, 'accepted')
})

test('Stop timeout is unknown, never changes position or settles accepted look', async (t) => {
  const c = await fixture(t, { requestTimeoutMs: 15 })
  const { request, promise } = look(c)
  c.port.receive(ack(request))
  const stop = c.engine.perform({ type: 'stop' })
  const result = await stop
  assert.equal(result.outcome, 'unknown')
  assert.equal(result.reason, 'accept_timeout')
  assert.equal(c.device.getState().positionUncertain, false)
  assert.equal(c.device.getState().motion.phase, 'accepted')
  c.port.receive(terminal(request))
  await promise
})

test('device_fault Stop rejection is typed and does not settle the accepted motion', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  c.port.receive(ack(request))
  const stop = c.engine.perform({ type: 'stop' })
  c.port.receive({ type: 'error', seq: c.port.writes.at(-1).seq, code: 'device_fault', message: 'controller unavailable' })
  const result = await stop
  assert.equal(result.outcome, 'rejected')
  assert.equal(result.errorCode, 'device_fault')
  assert.equal(c.device.getState().positionUncertain, false)
  assert.equal(c.device.getState().motion.phase, 'accepted')
  c.port.receive(terminal(request, 'failed', false, 'device_fault'))
  assert.equal((await promise).failureCode, 'device_fault')
})

test('completed position_valid=true clears uncertainty set by an explicit device rejection', async (t) => {
  const c = await fixture(t)
  const { request, promise } = look(c)
  c.port.receive(ack(request))
  const stop = c.engine.perform({ type: 'stop' })
  c.port.receive({ type: 'error', seq: c.port.writes.at(-1).seq, code: 'position_unknown', message: 'unknown' })
  await stop
  assert.equal(c.device.getState().positionUncertain, true)
  c.port.receive(terminal(request, 'completed', true))
  await promise
  assert.equal(c.device.getState().positionUncertain, false)
})
