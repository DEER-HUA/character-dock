import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { build } from 'esbuild'
import { ActionEngine } from '../src/main/action-engine.ts'
import { characterControls } from '../src/renderer/src/character-state.ts'

// Render the actual App, supplying hook snapshots without running IPC effects.
// No test-only visual component, device terminal or motion handler is injected.
const path = fileURLToPath(new URL('../src/renderer/src/main.tsx', import.meta.url))
const compiled = await build({ entryPoints: [path], bundle: true, write: false,
  platform: 'node', format: 'cjs', loader: { '.css': 'empty' },
  external: ['react', 'react/jsx-runtime', 'react-dom/client'] })
const css = await readFile(new URL('../src/renderer/src/style.css', import.meta.url), 'utf8')
const idle = { status: 'idle', runId: null, revision: 0, visualCue: null,
  motionPending: false, stopPending: false, terminal: null }
const connected = { revision: 1, connection: 'connected', portPath: 'FAKE',
  pingPending: false, requestPending: false, lastAction: null, positionUncertain: false,
  motion: null, protocolVersion: '0.2', pong: null, error: null }

function render(character = idle, device = connected) {
  let hook = 0
  let App
  const mockReact = { ...React, useEffect() {}, useState(initial) {
    const index = hook++
    return [index === 6 ? character : index === 10 ? device : initial, () => {}]
  } }
  const require = createRequire(path)
  const localRequire = name => name === 'react' ? mockReact : name === 'react-dom/client' ? {
    createRoot() { return { render(element) { App = element.props.children.type } } },
  } : require(name)
  const module = { exports: {} }
  new Function('require', 'module', 'exports', 'document', compiled.outputFiles[0].text)(
    localRequire, module, module.exports, { getElementById() { return {} } })
  return renderToStaticMarkup(App())
}
function preview(html) {
  return html.match(/<div class="character-preview"[\s\S]*?<\/div>/)[0]
}
function symbol(html) {
  return preview(html).match(/<span class="character-symbol"[^>]*>(.*?)<\/span>/)[1]
}
const active = cue => ({ ...idle, status: 'active', runId: 1, visualCue: cue, motionPending: true })

test('production Look Left remains +45/18 and Look Center remains 0/18', async () => {
  const calls = []
  const engine = new ActionEngine({ getState: () => connected,
    sendMotion: async (...args) => { calls.push(args); return {} }, sendStop: async () => ({}) })
  await engine.perform({ type: 'look_left' }); await engine.perform({ type: 'look_center' })
  assert.deepEqual(calls, [[45, 18], [0, 18]])
})

test('actual App retains looking-left name and points toward viewer right', () => {
  const html = render(active('look_left_start'))
  assert.match(preview(html), /data-visual="looking-left"/)
  assert.equal(symbol(html), '◉ →')
  assert.match(html, /角色动作：向右看/)
  assert.match(html, />向右看<\/button>/)
})

test('production CSS moves looking-left right and looking-center to center', () => {
  assert.match(css, /\[data-visual="looking-left"\] \.character-symbol\s*\{\s*transform:\s*translateX\(16px\)/)
  assert.match(css, /\[data-visual="looking-center"\] \.character-symbol\s*\{\s*transform:\s*translateX\(0\)/)
})

test('actual looking-center cue and caption retain their existing center behavior', () => {
  const html = render(active('look_center_start'))
  assert.match(preview(html), /data-visual="looking-center"/)
  assert.equal(symbol(html), '◉ →')
  assert.match(html, /角色动作：回到正前方/)
})

test('reaction and all terminal cues retain their symbols and final captions', () => {
  assert.equal(symbol(render(active('reaction'))), '◉ !')
  for (const [outcome, caption] of [['completed', '已完成'], ['stopped', '已中断'],
    ['canceled', '已取消'], ['unknown', '结果无法确认'], ['failed', '执行失败']]) {
    const html = render({ ...idle, status: 'terminal', terminal: { outcome, reason: 'test' } })
    assert.match(preview(html), new RegExp(`data-visual="${outcome}"`))
    assert.equal(symbol(html), '◉')
    assert.ok(preview(html).includes(`角色动作：${caption}`))
  }
})

test('visual direction preserves actual App button permissions and UNKNOWN lock', () => {
  for (const [state, device] of [[idle, connected], [active('look_left_start'), connected],
    [active('look_center_start'), connected], [idle, { ...connected, positionUncertain: true }],
    [idle, { ...connected, connection: 'disconnected' }]]) {
    const html = render(state, device)
    const disabled = characterControls(device, state, false).lookDisabled
    for (const label of ['向右看', '回到正前方', 'Look Demo']) {
      const button = html.match(new RegExp(`<button[^>]*>${label}<\\/button>`))[0]
      assert.equal(button.includes('disabled=""'), disabled)
    }
  }
})

test('actual App explains character perspective; render performs no IPC or automatic actions', () => {
  // Rendering above supplies no window or device API. Any render-time IPC would throw.
  const html = render()
  assert.match(html, /方向文字以你正面对着桌宠时看到的方向描述/)
  assert.match(html, /向右看对应角色自己的左侧/)
  assert.match(html, /回到正前方使用本次可信参考位置/)
  assert.equal((html.match(/>Look Demo<\/button>/g) ?? []).length, 1)
  assert.match(html, /Look Demo 仅在点击后执行/)
})

test('user direction copy agrees across actual buttons, action descriptions and Demo stages', () => {
  for (const cue of ['look_left_start', 'look_center_start']) {
    const html = render(active(cue))
    assert.match(html, />向右看<\/button>/)
    assert.match(html, />回到正前方<\/button>/)
    assert.match(html, /向右看：yaw \+45°；回到正前方：yaw 0°/)
    assert.match(html, /向右看（\+45°） → 有效完成 → 500ms 暂定 reaction → 回到正前方（参考 0°）/)
    assert.doesNotMatch(html, /看左|看中|Look Left|Look Center/)
  }
})

test('UNKNOWN recovery copy names the actual center button without suggesting automatic homing', () => {
  const html = render(idle, { ...connected, positionUncertain: true })
  assert.match(html, /“回到正前方”不是自动归零或通用恢复方法/)
  assert.match(html, /回到正前方使用本次可信参考位置，并非机械绝对零点校准/)
  assert.match(html, /运动功能已暂时停用/)
  assert.match(html, /<button disabled="">回到正前方<\/button>/)
  assert.doesNotMatch(html, /看左|看中|Look Left|Look Center/)
})
