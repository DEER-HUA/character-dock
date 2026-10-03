import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { ActionEngine } from '../src/main/action-engine.ts'
import { isCharacterAction } from '../src/shared/actions.ts'

function fakeDevice(positionUncertain = false) {
  const calls = []
  return {
    calls,
    getState: () => ({ positionUncertain }),
    sendMotion: async (targetDeg, speedDps) => {
      calls.push(['motion', targetDeg, speedDps])
      return { type: 'ack', seq: 7, request_type: 'motion', motion_id: 'test' }
    },
    sendStop: async () => {
      calls.push(['stop'])
      return { type: 'ack', seq: 8, request_type: 'stop' }
    },
  }
}

test('look_left and look_center use the existing bounded motion API', async () => {
  const device = fakeDevice()
  const engine = new ActionEngine(device)
  const left = await engine.perform({ type: 'look_left' })
  const center = await engine.perform({ type: 'look_center' })
  assert.deepEqual(device.calls, [['motion', 45, 18], ['motion', 0, 18]])
  assert.equal(left.type, 'ack')
  assert.equal(center.type, 'ack')
  assert.equal('completed' in left, false)
})

test('stop uses the existing stop API and returns only its acceptance ack', async () => {
  const device = fakeDevice(true)
  const result = await new ActionEngine(device).perform({ type: 'stop' })
  assert.deepEqual(device.calls, [['stop']])
  assert.deepEqual(result, { type: 'ack', seq: 8, request_type: 'stop' })
})

test('unknown position blocks both absolute actions without calling the device', async () => {
  const device = fakeDevice(true)
  const engine = new ActionEngine(device)
  await assert.rejects(engine.perform({ type: 'look_left' }), /位置已不可确认/)
  await assert.rejects(engine.perform({ type: 'look_center' }), /位置已不可确认/)
  assert.deepEqual(device.calls, [])
})

test('pending request rejection is propagated without a second request or queue', async () => {
  const device = fakeDevice()
  device.sendMotion = async () => { throw new Error('已有请求正在等待响应') }
  await assert.rejects(new ActionEngine(device).perform({ type: 'look_left' }), /已有请求/)
  assert.deepEqual(device.calls, [])
})

test('IPC action validation allows only the three payload-free actions', () => {
  for (const type of ['look_left', 'look_center', 'stop']) {
    assert.equal(isCharacterAction({ type }), true)
  }
  for (const value of [null, 'look_left', { type: 'look_right' },
    { type: 'look_left', target_deg: 90 }, { type: 'stop', extra: true }]) {
    assert.equal(isCharacterAction(value), false)
  }
})

test('action layer has no wire JSON or serialport implementation', async () => {
  const source = await readFile(new URL('../src/main/action-engine.ts', import.meta.url), 'utf8')
  assert.equal(source.includes('JSON.stringify'), false)
  assert.equal(source.includes('serialport'), false)
})
