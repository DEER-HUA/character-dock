import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { ActionEngine } from '../src/main/action-engine.ts'
import { CharacterActionCoordinator, PROVISIONAL_REACTION_HOLD_MS } from '../src/main/character-action-coordinator.ts'
import { SerialConsole } from '../src/main/serial-console.ts'

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

class FakeTimer {
  now = 0
  jobs = []
  schedule(callback, delayMs) {
    const job = { callback, delayMs, due: this.now + delayMs, cleared: false, fired: false }
    this.jobs.push(job)
    return job
  }
  clear(job) { job.cleared = true }
  advance(ms) {
    this.now += ms
    for (const job of [...this.jobs]) {
      if (!job.cleared && !job.fired && job.due <= this.now) { job.fired = true; job.callback() }
    }
  }
}

function fixture() {
  const timer = new FakeTimer()
  const events = []
  const motions = [], stops = []
  let seq = 0
  const device = {
    getState: () => ({ positionUncertain: false }),
    sendMotion(targetDeg, speedDps) {
      const call = { ...deferred(), targetDeg, speedDps, seq: ++seq, motionId: `motion_${seq}` }
      motions.push(call)
      events.push(['motion', targetDeg, speedDps])
      return call.promise
    },
    sendStop() {
      const call = { ...deferred(), seq: ++seq }
      stops.push(call)
      events.push(['stop'])
      return call.promise
    },
  }
  const coordinator = new CharacterActionCoordinator(new ActionEngine(device), timer)
  const snapshots = []
  coordinator.subscribe((s) => { snapshots.push(s); events.push(['cue', s.visualCue, s.revision]) })
  return { coordinator, timer, motions, stops, device, events, snapshots }
}

function motionResult(call, outcome = 'completed', positionValid = true) {
  if (outcome === 'unknown') return { outcome, seq: call.seq, motionId: call.motionId,
    reason: 'disconnected', message: 'transport lost' }
  if (outcome === 'rejected') return { outcome, seq: call.seq, errorCode: 'busy', message: 'busy' }
  return { outcome, seq: call.seq, motionId: call.motionId, positionValid,
    ...(outcome === 'failed' ? { failureCode: 'device_fault' } : {}) }
}

async function finishMotion(c, index = 0, outcome = 'completed', valid = true) {
  const result = motionResult(c.motions[index], outcome, valid)
  c.motions[index].resolve(result)
  await flush()
  return result
}

test('construction/subscription is idle and never automatically runs the demo', () => {
  const c = fixture()
  assert.equal(c.coordinator.getSnapshot().status, 'idle')
  assert.deepEqual(c.events, [])
  c.timer.advance(1_000_000)
  assert.equal(c.motions.length, 0)
})

test('visual cue precedes the physical request in the same synchronous start call', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  assert.deepEqual(c.events.slice(0, 2).map((e) => e.slice(0, 2)),
    [['cue', 'look_left_start'], ['motion', 45]])
  assert.equal(c.motions[0].speedDps, 18)
  assert.equal(c.coordinator.getSnapshot().motionPending, true)
  await finishMotion(c)
  c.timer.advance(500)
  const requestIndex = c.events.findIndex((e) => e[0] === 'motion' && e[1] === 0)
  assert.equal(c.events[requestIndex - 1][1], 'look_center_start')
  await finishMotion(c, 1)
  assert.equal((await done).outcome, 'completed')
  assert.equal(c.motions.length, 2, 'no hidden third motion')
})

test('motion remains pending for arbitrarily delayed feedback terminal; no motion timer exists', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  c.timer.advance(3_600_000)
  await flush()
  assert.equal(c.coordinator.getSnapshot().stage, 'look_left')
  assert.equal(c.coordinator.getSnapshot().motionPending, true)
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.motions.length, 1)
  await finishMotion(c)
  assert.equal(c.timer.jobs[0].due, 3_600_500, 'hold starts at terminal, not at request/ACK')
  c.timer.advance(500)
  await finishMotion(c, 1)
  assert.equal((await done).outcome, 'completed')
})

test('500ms provisional hold is visual rhythm and center requires its end', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  await finishMotion(c)
  assert.equal(PROVISIONAL_REACTION_HOLD_MS, 500)
  assert.equal(c.coordinator.getSnapshot().stage, 'reaction_hold')
  assert.equal(c.coordinator.getSnapshot().visualCue, 'reaction')
  assert.equal(c.timer.jobs[0].delayMs, 500)
  c.timer.advance(499)
  assert.equal(c.motions.length, 1)
  c.timer.advance(1)
  assert.equal(c.motions.length, 2)
  await finishMotion(c, 1)
  assert.equal((await done).outcome, 'completed')
})

for (const [outcome, valid, expected] of [
  ['completed', false, 'failed'], ['stopped', true, 'stopped'], ['stopped', false, 'stopped'],
  ['failed', true, 'failed'], ['failed', false, 'failed'], ['unknown', null, 'unknown'],
  ['rejected', null, 'rejected'],
]) {
  for (const step of [0, 1]) {
    test(`step ${step}: ${outcome}/${valid} is terminal and cannot advance; ownership releases`, async () => {
      const c = fixture()
      const done = c.coordinator.startDemo()
      if (step === 1) { await finishMotion(c); c.timer.advance(500) }
      const result = await finishMotion(c, step, outcome, valid)
      const terminal = await done
      assert.equal(terminal.outcome, expected)
      assert.deepEqual(terminal.motionResult, result)
      assert.equal(c.coordinator.getSnapshot().status, 'terminal')
      c.timer.advance(10_000)
      assert.equal(c.motions.length, step + 1)
      const next = c.coordinator.startLook('look_center')
      assert.equal(c.motions.length, step + 2, 'no ownership leak')
      await finishMotion(c, step + 1)
      assert.equal((await next).outcome, 'completed')
    })
  }
}

test('cancel executing motion sends one Stop, ACK does not settle original motion', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  const canceled = c.coordinator.cancel('user_stop')
  assert.equal(canceled, done)
  assert.equal(c.coordinator.getSnapshot().status, 'canceling')
  assert.equal(c.stops.length, 1)
  assert.notEqual(c.stops[0].seq, c.motions[0].seq)
  const ack = { outcome: 'accepted', seq: c.stops[0].seq, requestType: 'stop' }
  c.stops[0].resolve(ack)
  await flush()
  const pending = c.coordinator.getSnapshot()
  assert.equal(pending.motionPending, true)
  assert.equal(pending.motionResult, null)
  assert.deepEqual(pending.stopResult, ack)
  assert.equal(pending.terminal, null)
  assert.equal('positionUncertain' in pending, false)
  const original = await finishMotion(c, 0, 'stopped', false)
  const result = await done
  assert.equal(result.outcome, 'stopped')
  assert.equal(result.cancelReason, 'user_stop')
  assert.deepEqual(result.motionResult, original)
  assert.deepEqual(result.stopResult, ack)
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.motions.length, 1)
})

test('repeated cancel is idempotent and keeps first reason', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  assert.equal(c.coordinator.cancel('first'), done)
  const revision = c.coordinator.getSnapshot().revision
  assert.equal(c.coordinator.cancel('second'), done)
  assert.equal(c.coordinator.getSnapshot().revision, revision)
  assert.equal(c.stops.length, 1)
  c.stops[0].resolve({ outcome: 'accepted', seq: c.stops[0].seq, requestType: 'stop' })
  await finishMotion(c, 0, 'stopped', true)
  assert.equal((await done).cancelReason, 'first')
  assert.equal(await c.coordinator.cancel(), null)
})

test('cancel wins even when original completed/true wins the firmware Stop race', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  c.coordinator.cancel()
  await finishMotion(c)
  assert.equal(c.coordinator.getSnapshot().status, 'canceling', 'pending Stop still owns run')
  assert.equal(c.coordinator.getSnapshot().motionResult.outcome, 'completed')
  assert.equal(c.timer.jobs.length, 0)
  assert.equal((await c.coordinator.startDemo()).reason, 'coordinator_busy')
  c.stops[0].resolve({ outcome: 'accepted', seq: c.stops[0].seq, requestType: 'stop' })
  assert.equal((await done).outcome, 'canceled')
  assert.equal(c.motions.length, 1)
})

test('cancel after promise resolved but before its continuation forbids future steps', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  c.motions[0].resolve(motionResult(c.motions[0]))
  c.coordinator.cancel()
  c.stops[0].resolve({ outcome: 'accepted', seq: c.stops[0].seq, requestType: 'stop' })
  assert.equal((await done).outcome, 'canceled')
  c.timer.advance(500)
  assert.equal(c.motions.length, 1)
})

test('cancel in reaction hold has no Stop; queued old timer cannot start center or pollute new run', async () => {
  const c = fixture()
  const first = c.coordinator.startDemo()
  await finishMotion(c)
  const oldJob = c.timer.jobs[0]
  const runId = c.coordinator.getSnapshot().runId
  await c.coordinator.cancel('hold_cancel')
  assert.equal((await first).outcome, 'canceled')
  assert.equal(oldJob.cleared, true)
  assert.equal(c.stops.length, 0)
  const next = c.coordinator.startDemo()
  const before = c.coordinator.getSnapshot()
  assert.ok(before.runId > runId)
  oldJob.callback() // Already queued despite clearTimeout.
  c.motions[0].resolve(motionResult(c.motions[0], 'failed', false)) // Late duplicate completion.
  await flush()
  assert.deepEqual(c.coordinator.getSnapshot(), before)
  assert.equal(c.motions.length, 2)
  await finishMotion(c, 1)
  c.timer.advance(500)
  await finishMotion(c, 2)
  assert.equal((await next).outcome, 'completed')
})

test('old hold callback cannot start an extra motion after its own center step began', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  await finishMotion(c)
  const job = c.timer.jobs[0]
  c.timer.advance(500)
  const before = c.coordinator.getSnapshot()
  job.callback()
  assert.deepEqual(c.coordinator.getSnapshot(), before)
  assert.equal(c.motions.length, 2)
  await finishMotion(c, 1)
  await done
})

test('second demo/manual Look is rejected with no queue, replacement or implicit cancel', async () => {
  const c = fixture()
  const first = c.coordinator.startDemo()
  const before = c.coordinator.getSnapshot()
  for (const start of [() => c.coordinator.startDemo(), () => c.coordinator.startLook('look_center')]) {
    assert.equal((await start()).reason, 'coordinator_busy')
    assert.deepEqual(c.coordinator.getSnapshot(), before)
  }
  assert.equal(c.stops.length, 0)
  await finishMotion(c)
  assert.equal((await c.coordinator.startLook('look_left')).outcome, 'rejected')
  c.timer.advance(500)
  await finishMotion(c, 1)
  await first
  c.timer.advance(10_000)
  assert.equal(c.motions.length, 2, 'rejected starts do not run later')
})

for (const action of ['look_left', 'look_center']) {
  test(`manual ${action} uses the same owner and remains one step`, async () => {
    const c = fixture()
    const done = c.coordinator.startLook(action)
    assert.equal(c.motions[0].targetDeg, action === 'look_left' ? 45 : 0)
    assert.equal((await c.coordinator.startDemo()).reason, 'coordinator_busy')
    await finishMotion(c)
    assert.equal((await done).outcome, 'completed')
    assert.equal(c.timer.jobs.length, 0)
    assert.equal(c.motions.length, 1)
  })
}

test('cancel second motion also waits its original terminal and never adds another motion', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  await finishMotion(c)
  c.timer.advance(500)
  c.coordinator.cancel()
  c.stops[0].resolve({ outcome: 'accepted', seq: c.stops[0].seq, requestType: 'stop' })
  await finishMotion(c, 1, 'stopped', true)
  assert.equal((await done).outcome, 'stopped')
  assert.equal(c.motions.length, 2)
})

for (const outcome of ['rejected', 'unknown']) {
  test(`Stop ${outcome} remains separate and cannot settle original motion`, async () => {
    const c = fixture()
    const done = c.coordinator.startDemo()
    c.coordinator.cancel()
    const stop = outcome === 'rejected'
      ? { outcome, seq: c.stops[0].seq, errorCode: 'device_fault', message: 'fault' }
      : { outcome, seq: c.stops[0].seq, reason: 'accept_timeout', message: 'timeout' }
    c.stops[0].resolve(stop)
    await flush()
    assert.equal(c.coordinator.getSnapshot().motionPending, true)
    const original = await finishMotion(c, 0, 'unknown')
    const result = await done
    assert.deepEqual(result.stopResult, stop)
    assert.deepEqual(result.motionResult, original)
    assert.equal(result.outcome, 'unknown')
  })
}

for (const mode of ['throw', 'reject']) {
  test(`motion adapter ${mode} becomes unknown and releases ownership`, async () => {
    const c = fixture()
    c.device.sendMotion = () => { if (mode === 'throw') throw new Error('fault'); return Promise.reject(new Error('fault')) }
    assert.equal((await c.coordinator.startDemo()).outcome, 'unknown')
    assert.equal(c.coordinator.getSnapshot().motionPending, false)
    assert.equal((await c.coordinator.startDemo()).reason, 'motion_action_error')
  })
  test(`Stop adapter ${mode} cannot end pending motion`, async () => {
    const c = fixture()
    const done = c.coordinator.startDemo()
    c.device.sendStop = () => { if (mode === 'throw') throw new Error('fault'); return Promise.reject(new Error('fault')) }
    c.coordinator.cancel()
    await flush()
    assert.equal(c.coordinator.getSnapshot().motionPending, true)
    assert.equal(c.coordinator.getSnapshot().stopResult.errorCode, 'stop_action_error')
    await finishMotion(c, 0, 'stopped', false)
    assert.equal((await done).outcome, 'stopped')
  })
}

test('unexpected motion acceptance is not success and cannot start hold', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  c.motions[0].resolve({ outcome: 'accepted', seq: 1, requestType: 'stop' })
  assert.equal((await done).outcome, 'unknown')
  assert.equal(c.timer.jobs.length, 0)
})

test('P1 C: synchronous visual-cue cancel prevents perform, yaw writes and idle Stop', async (t) => {
  const c = await serialFixture(t)
  const writes = [...c.port.writes]
  const states = []
  let cancelFlag
  c.coordinator.subscribe((s) => {
    states.push(s.status)
    if (s.visualCue === 'look_left_start') {
      c.coordinator.cancel('before_dispatch')
      cancelFlag = c.coordinator.getSnapshot().cancelRequested
    }
  })
  const result = await c.coordinator.startDemo()
  assert.equal(result.outcome, 'canceled')
  assert.equal(result.cancelReason, 'before_dispatch')
  assert.equal(cancelFlag, true, 'cancel intention is committed synchronously')
  assert.deepEqual(states, ['active', 'canceling', 'terminal'], 'nested cancel notifications fully drain')
  c.timer.advance(10_000)
  await flush()
  assert.deepEqual(c.performed, [], 'ActionEngine.perform never called')
  assert.deepEqual(c.port.writes, writes, 'no motion or Stop JSON written')
  assert.equal(c.timer.jobs.length, 0)
})

test('reentrant reaction-cue cancel cannot leave a scheduled hold or issue center', async () => {
  const c = fixture()
  c.coordinator.subscribe((s) => { if (s.stage === 'reaction_hold') c.coordinator.cancel('reaction') })
  const done = c.coordinator.startDemo()
  await finishMotion(c)
  assert.equal((await done).outcome, 'canceled')
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.motions.length, 1)
})

test('cancel is recorded before timer clear even if a queued callback resumes during clear', async () => {
  const c = fixture()
  const done = c.coordinator.startDemo()
  await finishMotion(c)
  c.timer.clear = (job) => { job.callback(); job.cleared = true }
  assert.equal((await c.coordinator.cancel()).outcome, 'canceled')
  await done
  assert.equal(c.motions.length, 1)
})

test('revision increases within each run; terminal reentrant start rejected, external start allowed', async () => {
  const c = fixture()
  let attempt
  c.coordinator.subscribe((s) => {
    if (s.status === 'terminal' && s.runId === 1) attempt = c.coordinator.startLook('look_center')
  })
  const first = c.coordinator.startLook('look_left')
  await finishMotion(c)
  await first
  assert.equal((await attempt).reason, 'coordinator_busy')
  assert.equal(c.coordinator.getSnapshot().runId, 1)
  assert.equal(c.coordinator.getSnapshot().status, 'terminal')
  assert.equal(c.motions.length, 1)
  const next = c.coordinator.startLook('look_center')
  assert.equal(c.coordinator.getSnapshot().runId, 2)
  await finishMotion(c, 1)
  await next
  for (const runId of [1, 2]) {
    const revisions = c.snapshots.filter((s) => s.runId === runId).map((s) => s.revision)
    assert.ok(revisions.every((value, i) => i === 0 || value > revisions[i - 1]))
  }
})

test('snapshots/results are isolated copies, not mutable internal ownership', async () => {
  const c = fixture()
  c.coordinator.subscribe((s) => { s.cancelRequested = true; if (s.motionResult) s.motionResult.positionValid = false })
  const done = c.coordinator.startLook('look_left')
  const snapshot = c.coordinator.getSnapshot()
  snapshot.runId = -1
  snapshot.cancelRequested = true
  await finishMotion(c)
  const result = await done
  result.motionResult.positionValid = false
  const terminal = c.coordinator.getSnapshot()
  terminal.terminal.motionResult.positionValid = false
  assert.equal(c.coordinator.getSnapshot().terminal.motionResult.positionValid, true)
  assert.equal(c.coordinator.getSnapshot().cancelRequested, false)
})

test('unsubscribe is idempotent; subscriber throws/reentrancy cannot duplicate notifications', async () => {
  const c = fixture()
  let count = 0
  const listener = () => count++
  const unsubscribe = c.coordinator.subscribe(listener)
  c.coordinator.subscribe(listener)
  const removeThrower = c.coordinator.subscribe(() => { throw new Error('subscriber fault') })
  const done = c.coordinator.startLook('look_left')
  assert.equal(count, 2, 'start cue and dispatched-pending notifications only once each')
  unsubscribe(); unsubscribe(); removeThrower()
  await finishMotion(c)
  await done
  assert.equal(count, 2)
})

test('synchronous dispatch-side cancel emits strictly increasing revisions and only one Stop', async () => {
  const c = fixture()
  const sendMotion = c.device.sendMotion
  c.device.sendMotion = (...args) => {
    const pending = sendMotion(...args)
    c.coordinator.cancel('dispatch_cancel')
    return pending
  }
  const done = c.coordinator.startDemo()
  assert.equal(c.stops.length, 1)
  c.stops[0].resolve({ outcome: 'accepted', seq: c.stops[0].seq, requestType: 'stop' })
  await finishMotion(c, 0, 'stopped', false)
  assert.equal((await done).outcome, 'stopped')
  const revisions = c.snapshots.map((s) => s.revision)
  assert.ok(revisions.every((value, i) => i === 0 || value > revisions[i - 1]))
})

test('old terminal continuation cannot create hold; nested start rejected then external new run allowed', async () => {
  const c = fixture()
  let attempt
  c.coordinator.subscribe((s) => {
    if (s.runId === 1 && s.status === 'active' && s.motionResult) c.coordinator.cancel('at_terminal')
    if (s.runId === 1 && s.status === 'terminal') attempt = c.coordinator.startLook('look_center')
  })
  const first = c.coordinator.startDemo()
  await finishMotion(c)
  assert.equal((await first).outcome, 'canceled')
  assert.equal((await attempt).reason, 'coordinator_busy')
  assert.equal(c.coordinator.getSnapshot().runId, 1)
  assert.equal(c.coordinator.getSnapshot().status, 'terminal')
  assert.equal(c.motions.length, 1)
  const next = c.coordinator.startLook('look_center')
  assert.equal(c.coordinator.getSnapshot().runId, 2)
  assert.equal(c.coordinator.getSnapshot().stage, 'look_center')
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.stops.length, 0)
  await finishMotion(c, 1)
  assert.equal((await next).outcome, 'completed')
})

for (const [outcome, valid, expected] of [
  ['completed', false, 'failed'], ['failed', true, 'failed'], ['failed', false, 'failed'], ['rejected', null, 'rejected'],
]) {
  test(`cancel preserves ${outcome}/${valid} classification and releases owner after both results`, async () => {
    const c = fixture()
    const done = c.coordinator.startDemo()
    c.coordinator.cancel()
    await finishMotion(c, 0, outcome, valid)
    assert.equal(c.coordinator.getSnapshot().status, 'canceling')
    c.stops[0].resolve({ outcome: 'accepted', seq: c.stops[0].seq, requestType: 'stop' })
    assert.equal((await done).outcome, expected)
    const next = c.coordinator.startLook('look_center')
    await finishMotion(c, 1)
    assert.equal((await next).outcome, 'completed')
  })
}

// Full production ActionEngine + SerialConsole lifecycle with only the physical port replaced.
class FakePort extends EventEmitter {
  path = 'HOST_FAKE'
  isOpen = false
  closing = false
  writes = []
  open(callback) { this.isOpen = true; callback(null) }
  close(callback) { this.isOpen = false; this.emit('close'); callback(null) }
  write(data, callback) { this.writes.push(JSON.parse(data)); callback(null); return true }
  receive(message) { this.emit('data', Buffer.from(JSON.stringify(message) + '\n')) }
}
async function serialFixture(t) {
  const port = new FakePort()
  const device = new SerialConsole(() => {}, () => {}, {
    listPorts: async () => [{ path: port.path }], createPort: () => port,
  })
  t.after(() => device.disconnect())
  await device.connect(port.path)
  const ping = device.ping()
  port.receive({ type: 'pong', seq: port.writes.at(-1).seq, device: 'character_dock',
    fw_version: '0.1.0', protocol_version: '0.2' })
  await ping
  const timer = new FakeTimer()
  const engine = new ActionEngine(device)
  const perform = engine.perform.bind(engine)
  const performed = []
  engine.perform = (action) => { performed.push({ ...action }); return perform(action) }
  return { port, device, timer, engine, performed, coordinator: new CharacterActionCoordinator(engine, timer) }
}
function ack(port, request) {
  port.receive({ type: 'ack', seq: request.seq, request_type: request.type,
    ...(request.type === 'motion' ? { motion_id: request.motion_id } : {}) })
}
function terminal(port, request, outcome = 'completed', positionValid = true) {
  port.receive({ type: 'motion_result', seq: request.seq, motion_id: request.motion_id,
    outcome, position_valid: positionValid })
}

for (const [label, start] of [
  ['A', (coordinator) => coordinator.startLook('look_left')],
  ['D', (coordinator) => coordinator.startDemo()],
]) {
  test(`P1 ${label}: terminal listener start rejected before any run or output side effect`, async (t) => {
    const c = await serialFixture(t)
    const snapshots = []
    let attempt, terminalSnapshot, immediateAfterAttempt
    c.coordinator.subscribe((s) => {
      snapshots.push(s)
      if (s.runId === 1 && s.status === 'terminal') {
        terminalSnapshot = c.coordinator.getSnapshot()
        attempt = start(c.coordinator)
        // Assert outside listeners: production deliberately isolates listener throws.
        immediateAfterAttempt = { snapshot: c.coordinator.getSnapshot(),
          writes: [...c.port.writes], performed: [...c.performed] }
      }
    })
    const first = c.coordinator.startLook('look_center')
    const request = c.port.writes.at(-1)
    ack(c.port, request)
    terminal(c.port, request)
    assert.equal((await first).outcome, 'completed')
    assert.deepEqual(immediateAfterAttempt.snapshot, terminalSnapshot, 'rejection is synchronous without changing revision/ownership')
    assert.deepEqual(immediateAfterAttempt.writes, c.port.writes.slice(0, 2), 'no immediate transport side effect')
    assert.deepEqual(immediateAfterAttempt.performed, [{ type: 'look_center' }])
    assert.deepEqual(c.coordinator.getSnapshot(), terminalSnapshot, 'terminal listener cannot create or replace a run')
    assert.deepEqual(c.performed, [{ type: 'look_center' }], 'reentrant start cannot dispatch')
    assert.deepEqual(await attempt, { runId: null, outcome: 'rejected', reason: 'coordinator_busy',
      cancelReason: null, motionResult: null, stopResult: null })
    c.timer.advance(10_000)
    await flush()
    assert.deepEqual(c.coordinator.getSnapshot(), terminalSnapshot)
    assert.ok(snapshots.every((s) => s.runId === 1), 'no new run visual cue')
    assert.equal(c.timer.jobs.length, 0)
    assert.deepEqual(c.performed, [{ type: 'look_center' }])
    assert.equal(c.port.writes.filter((r) => r.type === 'motion').length, 1, 'no queued motion')
    assert.equal(c.port.writes.filter((r) => r.type === 'stop').length, 0)
    const second = c.coordinator.startLook('look_left')
    assert.equal(c.coordinator.getSnapshot().runId, 2, 'rejected start did not consume runId')
    const next = c.port.writes.at(-1)
    assert.deepEqual(next.axes.yaw, { target_deg: 45, speed_dps: 18 })
    ack(c.port, next)
    terminal(c.port, next)
    assert.equal((await second).outcome, 'completed')
  })
}

test('P1 B: external start after terminal drain synchronously offers cue cancellation', async (t) => {
  const c = await serialFixture(t)
  const first = c.coordinator.startLook('look_left')
  const request = c.port.writes.at(-1)
  ack(c.port, request)
  terminal(c.port, request)
  await first
  const writes = [...c.port.writes]
  let cueSeen = false
  let cueWrites, cancelFlag
  c.coordinator.subscribe((s) => {
    if (s.runId === 2 && s.visualCue === 'look_center_start') {
      cueSeen = true
      cueWrites = [...c.port.writes]
      c.coordinator.cancel('new_run_cue')
      cancelFlag = c.coordinator.getSnapshot().cancelRequested
    }
  })
  const second = c.coordinator.startLook('look_center')
  assert.equal(cueSeen, true, 'cue delivered within startLook call')
  assert.deepEqual(cueWrites, writes, 'cue arrives before physical request')
  assert.equal(cancelFlag, true, 'cue listener cancel is synchronous')
  assert.deepEqual(c.performed, [{ type: 'look_left' }])
  assert.equal(c.coordinator.getSnapshot().runId, 2)
  assert.equal((await second).outcome, 'canceled')
  c.timer.advance(10_000)
  await flush()
  assert.deepEqual(c.performed, [{ type: 'look_left' }])
  assert.deepEqual(c.port.writes, writes, 'new run sent zero motion and zero Stop')
  assert.equal(c.timer.jobs.length, 0)
})

for (const mode of ['throw', 'cancel_then_throw']) {
  test(`P1 E: ${mode} listener drains notifications and permits later external start`, async (t) => {
    const c = await serialFixture(t)
    const seen = []
    c.coordinator.subscribe((s) => {
      if (s.runId === 1 && s.visualCue === 'look_left_start' && !s.motionPending) {
        if (mode === 'cancel_then_throw') c.coordinator.cancel('listener_cancel')
        throw new Error('synchronous listener error')
      }
    })
    c.coordinator.subscribe((s) => { seen.push(s) })
    const first = c.coordinator.startLook('look_left')
    if (mode === 'throw') {
      const request = c.port.writes.at(-1)
      assert.equal(request.type, 'motion')
      ack(c.port, request)
      terminal(c.port, request)
      assert.equal((await first).outcome, 'completed')
    } else {
      assert.equal((await first).outcome, 'canceled')
      assert.deepEqual(seen.map((s) => s.status), ['active', 'canceling', 'terminal'])
      assert.deepEqual(c.performed, [])
      assert.equal(c.port.writes.filter((r) => r.type !== 'ping').length, 0)
    }
    const before = c.port.writes.length
    const second = c.coordinator.startLook('look_center')
    assert.equal(c.coordinator.getSnapshot().runId, 2)
    assert.equal(c.port.writes.length, before + 1, 'notifying recovered; legal start dispatched')
    const next = c.port.writes.at(-1)
    assert.equal(next.type, 'motion')
    assert.deepEqual(next.axes.yaw, { target_deg: 0, speed_dps: 18 })
    ack(c.port, next)
    terminal(c.port, next)
    assert.equal((await second).outcome, 'completed')
    assert.equal(seen.at(-1).runId, 2)
    assert.equal(seen.at(-1).status, 'terminal')
    assert.equal(c.timer.jobs.length, 0)
    assert.equal(c.port.writes.filter((r) => r.type === 'stop').length, 0)
  })
}

for (const valid of [true, false]) {
  test(`Stop ownership: stopped/${valid} before delayed Stop ACK keeps run until both settle`, async (t) => {
    const c = await serialFixture(t)
    const done = c.coordinator.startDemo()
    const motion = c.port.writes.at(-1)
    ack(c.port, motion)
    assert.equal(c.coordinator.cancel('user_stop'), done)
    const stop = c.port.writes.at(-1)
    assert.equal(stop.type, 'stop')
    assert.notEqual(stop.seq, motion.seq)
    terminal(c.port, motion, 'stopped', valid)
    await flush()
    const pending = c.coordinator.getSnapshot()
    assert.equal(pending.status, 'canceling')
    assert.equal(pending.motionPending, false)
    assert.equal(pending.motionResult.outcome, 'stopped')
    assert.equal(pending.stopPending, true)
    assert.equal(pending.stopResult, null)
    assert.equal(pending.terminal, null)
    let settled = false
    done.then(() => { settled = true })
    const writes = [...c.port.writes]
    const performed = [...c.performed]
    assert.equal((await c.coordinator.startLook('look_center')).reason, 'coordinator_busy')
    c.timer.advance(10_000)
    await flush()
    assert.equal(settled, false)
    assert.deepEqual(c.coordinator.getSnapshot(), pending)
    assert.deepEqual(c.port.writes, writes, 'no next yaw while old Stop is pending')
    assert.deepEqual(c.performed, performed)
    assert.equal(c.timer.jobs.length, 0)
    ack(c.port, stop)
    const result = await done
    assert.equal(result.outcome, 'stopped')
    assert.equal(result.motionResult.seq, motion.seq)
    assert.equal(result.stopResult.seq, stop.seq)
    assert.equal(result.stopResult.outcome, 'accepted')
    assert.equal(c.coordinator.getSnapshot().status, 'terminal')
    const next = c.coordinator.startLook('look_center')
    assert.equal(c.coordinator.getSnapshot().runId, 2)
    await flush()
    const snapshot = c.coordinator.getSnapshot()
    ack(c.port, stop) // Late duplicate old ACK cannot affect new ownership or results.
    await flush()
    assert.deepEqual(c.coordinator.getSnapshot(), snapshot)
    assert.equal(c.coordinator.getSnapshot().stopResult, null)
    if (valid) {
      const request = c.port.writes.at(-1)
      assert.equal(request.type, 'motion')
      assert.deepEqual(request.axes.yaw, { target_deg: 0, speed_dps: 18 })
      ack(c.port, request)
      terminal(c.port, request)
      assert.equal((await next).outcome, 'completed')
    } else {
      assert.equal((await next).outcome, 'rejected', 'position truth still forbids absolute motion')
      assert.equal(c.port.writes.length, writes.length)
    }
    assert.equal(c.coordinator.getSnapshot().terminal.stopResult, null)
  })
}

test('production serial ACK/logs do not advance; matched feedback terminal alone starts hold', async (t) => {
  const c = await serialFixture(t)
  const done = c.coordinator.startDemo()
  const left = c.port.writes.at(-1)
  assert.deepEqual(left.axes.yaw, { target_deg: 45, speed_dps: 18 })
  ack(c.port, left)
  c.port.emit('data', Buffer.from('yaw transaction complete\ncorrection/reverify diagnostics\n'))
  c.timer.advance(600_000)
  await flush()
  assert.equal(c.coordinator.getSnapshot().motionPending, true)
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.port.writes.length, 2)
  terminal(c.port, { ...left, seq: left.seq + 100 })
  await flush()
  assert.equal(c.timer.jobs.length, 0, 'wrong terminal cannot progress')
  terminal(c.port, left)
  await flush()
  assert.equal(c.coordinator.getSnapshot().stage, 'reaction_hold')
  c.timer.advance(500)
  const center = c.port.writes.at(-1)
  assert.deepEqual(center.axes.yaw, { target_deg: 0, speed_dps: 18 })
  ack(c.port, center)
  terminal(c.port, center)
  assert.equal((await done).outcome, 'completed')
})

test('production Stop ACK preserves motion/trust; original stopped terminal ends canceled run', async (t) => {
  const c = await serialFixture(t)
  const done = c.coordinator.startDemo()
  const motion = c.port.writes.at(-1)
  ack(c.port, motion)
  c.coordinator.cancel('user')
  const stop = c.port.writes.at(-1)
  assert.equal(stop.type, 'stop')
  assert.notEqual(stop.seq, motion.seq)
  ack(c.port, stop)
  await flush()
  assert.equal(c.coordinator.getSnapshot().motionPending, true)
  assert.equal(c.coordinator.getSnapshot().stopResult.outcome, 'accepted')
  assert.equal(c.device.getState().positionUncertain, false)
  terminal(c.port, motion, 'stopped', false)
  const result = await done
  assert.equal(result.motionResult.seq, motion.seq)
  assert.equal(result.motionResult.motionId, motion.motion_id)
  assert.equal(result.stopResult.seq, stop.seq)
  assert.equal(result.outcome, 'stopped')
  assert.equal(c.device.getState().positionUncertain, true)
})

test('production disconnect resolves unknown and cannot advance sequence', async (t) => {
  const c = await serialFixture(t)
  const done = c.coordinator.startDemo()
  ack(c.port, c.port.writes.at(-1))
  await c.device.disconnect()
  assert.equal((await done).outcome, 'unknown')
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.port.writes.length, 2)
})

test('production COM error settles original/Stop independently and releases run without retry', async (t) => {
  const c = await serialFixture(t)
  const done = c.coordinator.startDemo()
  ack(c.port, c.port.writes.at(-1))
  c.coordinator.cancel()
  c.port.emit('error', new Error('host transport error'))
  const result = await done
  assert.equal(result.outcome, 'unknown')
  assert.equal(result.motionResult.reason, 'disconnected')
  assert.equal(result.stopResult.reason, 'disconnected')
  assert.notEqual(result.motionResult.seq, result.stopResult.seq)
  assert.equal(c.timer.jobs.length, 0)
  assert.equal(c.port.writes.length, 3)
  assert.equal((await c.coordinator.startDemo()).outcome, 'rejected')
})
