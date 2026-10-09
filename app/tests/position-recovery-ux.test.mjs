import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { EventEmitter } from 'node:events'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { build } from 'esbuild'
import { SerialConsole } from '../src/main/serial-console.ts'
import { ActionEngine } from '../src/main/action-engine.ts'
import { CharacterActionCoordinator } from '../src/main/character-action-coordinator.ts'
import { characterControls } from '../src/renderer/src/character-state.ts'

// Compile the actual TSX used by App in memory; no test-only status component.
const componentPath = fileURLToPath(new URL('../src/renderer/src/device-safety-panel.tsx', import.meta.url))
const compiled = await build({ entryPoints: [componentPath], bundle: true, write: false,
  platform: 'node', format: 'cjs', external: ['react', 'react/jsx-runtime'] })
const module = { exports: {} }
new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(componentPath), module, module.exports)
const { DeviceSafetyPanel, CharacterActionButtons, characterCaption } = module.exports
const idle = () => ({ status: 'idle', runId: null, revision: 0, sequence: null, stepIndex: null,
  stepId: null, stage: 'idle', visualCue: null, cancelRequested: false, cancelReason: null,
  motionPending: false, motionResult: null, stopPending: false, stopResult: null, terminal: null })
const disconnected = () => ({ revision: 0, connection: 'disconnected', portPath: null,
  pingPending: false, requestPending: false, lastAction: null, motion: null,
  protocolVersion: null, positionUncertain: false, pong: null, error: null })

function render(device, character = idle(), localBusy = false) {
  const props = { device, character, localBusy }
  const controls = characterControls(device, character, localBusy)
  return renderToStaticMarkup(React.createElement(React.Fragment, null,
    React.createElement(DeviceSafetyPanel, props),
    React.createElement(CharacterActionButtons, { ...props, stopBusy: false,
      onLeft() {}, onCenter() {}, onStop() {} },
      React.createElement('button', { disabled: controls.lookDisabled }, 'Look Demo'))))
}
function assertMotionDisabled(html) {
  for (const label of ['Look Left', 'Look Center', 'Look Demo']) {
    assert.match(html, new RegExp(`<button[^>]*disabled=""[^>]*>${label}</button>`))
  }
}
class FakePort extends EventEmitter {
  path = 'UX_FAKE'
  opened = false
  closing = false
  writes = []
  get isOpen() { return this.opened && !this.closing }
  open(cb) { this.opened = true; cb(null) }
  close(cb) { this.closing = true; this.opened = false; this.closing = false; this.emit('close'); cb(null) }
  write(line, cb) { this.writes.push(JSON.parse(line)); cb(null); return true }
  receive(message) { this.emit('data', Buffer.from(JSON.stringify(message) + '\n')) }
}
async function fixture(t) {
  const ports = []
  let coordinator
  const device = new SerialConsole(state => {
    if (state.connection === 'disconnected') void coordinator?.cancel('transport_lost')
  }, () => {}, { createPort: () => { const p = new FakePort(); ports.push(p); return p },
    listPorts: async () => [{ path: 'UX_FAKE' }] })
  coordinator = new CharacterActionCoordinator(new ActionEngine(device))
  t.after(() => device.disconnect())
  const connect = async () => {
    await device.connect('UX_FAKE')
    const port = ports.at(-1)
    const ping = device.ping()
    port.receive({ type: 'pong', seq: port.writes.at(-1).seq, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' })
    await ping
    return port
  }
  const port = await connect()
  return { device, coordinator, port, connect }
}
const ack = (port, r) => port.receive({ type: 'ack', seq: r.seq, request_type: r.type,
  ...(r.type === 'motion' ? { motion_id: r.motion_id } : {}) })
const terminal = (port, r, outcome, valid, extra = {}) => port.receive({ type: 'motion_result',
  seq: r.seq, motion_id: r.motion_id, outcome, position_valid: valid, ...extra })

test('initial disconnected UI has disabled motion and makes no calibrated/reference claim', () => {
  const html = render(disconnected())
  assert.match(html, /<dd>未连接<\/dd>/)
  assert.match(html, /尚未取得有效运动终态，不能据此确认参考/)
  assertMotionDisabled(html)
  assert.doesNotMatch(html, /<dd>最近一次有效运动终态已确认参考<\/dd>/)
})
test('production Stop ACK does not render physical completion; original stopped/false shows recovery lock', async t => {
  const c = await fixture(t)
  const motion = c.coordinator.startLook('look_left')
  const request = c.port.writes.at(-1)
  ack(c.port, request)
  const cancel = c.coordinator.cancel('user_stop')
  const stop = c.port.writes.at(-1)
  ack(c.port, stop)
  assert.match(render(c.device.getState(), c.coordinator.getSnapshot()), /停止请求已接受，但不等于原动作已结束/)
  terminal(c.port, request, 'stopped', false)
  await cancel; await motion
  const html = render(c.device.getState(), c.coordinator.getSnapshot())
  assert.match(html, /<dd>动作已中断<\/dd>/)
  assert.match(html, /设备位置无法确认，为避免意外旋转，运动功能已暂时停用/)
  assert.match(html, /<details open=""/)
  assertMotionDisabled(html)
  assert.equal(characterCaption(c.coordinator.getSnapshot()), '已中断')
})
test('production link loss shows disconnected separately from unknown result and retains lock through reconnect/Ping', async t => {
  const c = await fixture(t)
  const done = c.coordinator.startLook('look_left')
  const request = c.port.writes.at(-1)
  ack(c.port, request)
  c.port.emit('error', new Error('injected transport loss'))
  await done
  const before = render(c.device.getState(), c.coordinator.getSnapshot())
  assert.match(before, /<dd>连接已断开<\/dd>/)
  assert.match(before, /动作结果无法确认；通信中断不代表实体已经停止/)
  assertMotionDisabled(before)
  await c.connect()
  const after = render(c.device.getState(), c.coordinator.getSnapshot())
  assert.match(after, /<dd>已连接<\/dd>/)
  assert.match(after, /<dd>无法确认<\/dd>/)
  assertMotionDisabled(after)
})
test('accepted production motion remains pending and UI waits for terminal', async t => {
  const c = await fixture(t)
  const done = c.coordinator.startLook('look_left')
  const r = c.port.writes.at(-1)
  assert.match(render(c.device.getState(), c.coordinator.getSnapshot()), /正在等待设备接受请求/)
  ack(c.port, r)
  const html = render(c.device.getState(), c.coordinator.getSnapshot())
  assert.match(html, /请求已接受，正在等待原动作终态；尚不能确认动作结束/)
  assert.doesNotMatch(html, /<dd>动作已完成<\/dd>/)
  assertMotionDisabled(html)
  terminal(c.port, r, 'completed', true)
  await done
})
test('real completed/true terminal enables existing controls and shows confirmed reference', async t => {
  const c = await fixture(t)
  const done = c.coordinator.startLook('look_center')
  const r = c.port.writes.at(-1)
  ack(c.port, r); terminal(c.port, r, 'completed', true); await done
  const html = render(c.device.getState(), c.coordinator.getSnapshot())
  assert.match(html, /最近一次有效运动终态已确认参考/)
  assert.match(html, /<dd>可发送请求<\/dd>/)
  assert.match(html, /<button>Look Left<\/button>/)
  assert.equal(characterCaption(c.coordinator.getSnapshot()), '已完成')
})
test('failed firmware terminal is distinct from connection and position state', async t => {
  const c = await fixture(t)
  const done = c.coordinator.startLook('look_left')
  const r = c.port.writes.at(-1)
  ack(c.port, r); terminal(c.port, r, 'failed', false, { failure_code: 'device_fault' }); await done
  const html = render(c.device.getState(), c.coordinator.getSnapshot())
  assert.match(html, /<dd>已连接<\/dd>/)
  assert.match(html, /<dd>动作执行失败<\/dd>/)
  assert.match(html, /<dd>无法确认<\/dd>/)
  assertMotionDisabled(html)
  assert.equal(characterCaption(c.coordinator.getSnapshot()), '执行失败')
})
test('recovery instructions render all five steps without a recovery action', () => {
  const html = render({ ...disconnected(), positionUncertain: true })
  assert.equal((html.match(/<li>/g) ?? []).length, 5)
  for (const text of ['确认机构已经静止', '完全断开电机及控制器的所有供电', '独立恢复流程',
    '建立本次启动参考', '验证传感器反馈', '匹配的有效运动终态', '确认参考可信',
    '重新连接、Ping、Observer 角度和 APP 重启都不会自动恢复参考', 'Look Center 不是自动归零']) assert.ok(html.includes(text), text)
  assert.equal((html.match(/<button/g) ?? []).length, 4)
  assertMotionDisabled(html)
})
test('connection/Pong/default idle never claims verified reference; pending local work stays disabled', () => {
  const device = { ...disconnected(), connection: 'connected', protocolVersion: '0.2',
    pong: { seq: 1, device: 'character_dock', fw_version: '0.1.0', protocol_version: '0.2' } }
  const html = render(device)
  assert.match(html, /尚未取得有效运动终态/)
  assert.doesNotMatch(html, /<dd>最近一次有效运动终态已确认参考<\/dd>/)
  assertMotionDisabled(render(device, idle(), true))
})
test('App binds production safety panel/buttons to device and coordinator state and existing Demo guard', async () => {
  const source = await readFile(new URL('../src/renderer/src/main.tsx', import.meta.url), 'utf8')
  assert.match(source, /<DeviceSafetyPanel device=\{state\} character=\{character\}/)
  assert.match(source, /<CharacterActionButtons device=\{state\} character=\{character\}/)
  assert.match(source, /disabled=\{controls\.lookDisabled\} onClick=\{\(\) => void startDemo\(\)\}/)
})
