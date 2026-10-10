import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import type { DeviceLog, DeviceState, SerialPortInfo } from '../../shared/device'
import type { CharacterAction } from '../../shared/actions'
import type { OrchestrationSnapshot } from '../../shared/orchestration'
import { characterControls, characterVisual, subscribeCharacterState } from './character-state'
import { CharacterActionButtons, DeviceSafetyPanel, characterCaption } from './device-safety-panel'
import './style.css'

function App(): React.JSX.Element {
  const [ports, setPorts] = useState<SerialPortInfo[]>([])
  const [selectedPort, setSelectedPort] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [action, setAction] = useState<string | null>(null)
  const [lookPending, setLookPending] = useState(false)
  const [stopPending, setStopPending] = useState(false)
  const [character, setCharacter] = useState<OrchestrationSnapshot | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [logs, setLogs] = useState<DeviceLog[]>([])
  const [state, setState] = useState<DeviceState>({
    revision: -1, connection: 'disconnected', portPath: null,
    pingPending: false, requestPending: false, lastAction: null, positionUncertain: false,
    motion: null, protocolVersion: null, pong: null, error: null,
  })

  useEffect(() => {
    let active = true
    const applyState = (next: DeviceState): void => {
      if (active) setState((current) => next.revision >= current.revision ? next : current)
    }
    const unsubscribeState = window.deviceConsole.subscribeDeviceState(applyState)
    const unsubscribeCharacter = subscribeCharacterState(window.deviceConsole, setCharacter,
      (reason) => setError(String(reason)))
    const unsubscribeLog = window.deviceConsole.subscribeDeviceLog((log) => {
      setLogs((current) => [...current.slice(-299), log])
    })
    window.deviceConsole.getState().then(applyState).catch((reason: unknown) => {
      if (active) setError(String(reason))
    })
    return () => {
      active = false
      unsubscribeState()
      unsubscribeCharacter()
      unsubscribeLog()
    }
  }, [])

  const refreshPorts = async (): Promise<void> => {
    setRefreshing(true)
    setError(null)
    try {
      const detected = await window.deviceConsole.listPorts()
      setPorts(detected)
      setSelectedPort((current) => detected.some((port) => port.path === current) ? current : '')
    } catch (reason) {
      setError(String(reason))
    } finally {
      setRefreshing(false)
    }
  }

  const perform = async (name: string, operation: () => Promise<unknown>): Promise<void> => {
    setAction(name)
    setError(null)
    try {
      await operation()
    } catch (reason) {
      setError(String(reason))
    } finally {
      setAction(null)
    }
  }

  const motionActive = state.motion !== null && state.motion.phase !== 'terminal'
  const controls = characterControls(state, character, action !== null || lookPending || stopPending)
  const visual = characterVisual(character)
  const busy = action !== null || state.connection === 'connecting' || state.requestPending || motionActive || lookPending || stopPending || controls.occupied
  const performCharacterAction = async (type: CharacterAction['type']): Promise<void> => {
    if (type === 'stop') setStopPending(true)
    else setLookPending(true)
    setError(null)
    setNotice(null)
    try {
      const result = await window.deviceConsole.performAction({ type })
      if (result.outcome === 'rejected' && result.errorCode === 'no_stop_required') setNotice(result.message)
      else if (result.outcome === 'rejected') setError(`${result.errorCode}: ${result.message}`)
      else if (result.outcome === 'failed') setError(result.failureCode)
      else if (result.outcome === 'unknown') setError(`${result.reason}: ${result.message}`)
    } catch (reason) {
      setError(String(reason))
    } finally {
      if (type === 'stop') setStopPending(false)
      else setLookPending(false)
    }
  }
  const startDemo = async (): Promise<void> => {
    setLookPending(true)
    setError(null)
    setNotice(null)
    try {
      const result = await window.deviceConsole.startCharacterDemo()
      if (result.outcome === 'failed' || result.outcome === 'unknown' || result.outcome === 'rejected') {
        setError(`Look Demo: ${result.outcome} (${result.reason})`)
      }
    } catch (reason) {
      setError(String(reason))
    } finally {
      setLookPending(false)
    }
  }
  const actionStatus = state.lastAction?.status === 'pending' ? '等待响应' :
    state.lastAction?.status === 'accepted' ?
      (state.lastAction.label === 'Stop' ? '停止请求已接受' : '运动命令已接受') :
    state.lastAction?.status === 'completed' ? '运动已完成' :
    state.lastAction?.status === 'stopped' ? '运动已中断（stopped）' :
    state.lastAction?.status === 'failed' ? '执行失败（failed）' :
    state.lastAction?.status === 'rejected' ? '请求被拒绝（rejected）' : '结果未知（unknown）'
  const terminal = state.motion?.result
  const motionStatus = state.motion?.phase === 'awaiting_accept' ? '等待 ACK' :
    state.motion?.phase === 'accepted' ? '命令已接受 / 执行中（等待 motion_result）' :
    terminal?.outcome === 'completed' ? '运动已完成（completed）' :
    terminal?.outcome === 'stopped' ? '运动已中断（stopped）' :
    terminal?.outcome === 'failed' ? `执行失败（${terminal.failureCode}）` :
    terminal?.outcome === 'rejected' ? `请求被拒绝（${terminal.errorCode}）` :
    terminal?.outcome === 'unknown' ? `结果未知（${terminal.reason}）` : '—'

  return (
    <main>
      <h1>Character Dock</h1>
      <p>桌面客户端开发中</p>
      <section aria-labelledby="console-title">
        <h2 id="console-title">Device Console V0.2</h2>
        <div className="controls">
          <label htmlFor="serial-port">串口：</label>
          <select id="serial-port" value={selectedPort}
            disabled={busy || state.connection !== 'disconnected'}
            onChange={(event) => setSelectedPort(event.target.value)}>
            <option value="">请选择串口</option>
            {ports.map((port) => <option key={port.path} value={port.path}>
              {[port.path, port.manufacturer, port.vendorId && `VID:${port.vendorId}`,
                port.productId && `PID:${port.productId}`].filter(Boolean).join(' · ')}
            </option>)}
          </select>
          <button disabled={refreshing} onClick={() => void refreshPorts()}>
            {refreshing ? '刷新中…' : '刷新串口'}
          </button>
        </div>
        <div className="controls">
          <button disabled={busy || !selectedPort || state.connection !== 'disconnected' || state.portPath !== null}
            onClick={() => void perform('connect', () => window.deviceConsole.connect(selectedPort))}>连接</button>
          <button disabled={action !== null || state.connection === 'connecting' || state.portPath === null}
            onClick={() => void perform('disconnect', () => window.deviceConsole.disconnect())}>断开</button>
          <button disabled={busy || state.connection !== 'connected' || state.pingPending}
            onClick={() => void perform('ping', () => window.deviceConsole.ping())}>
            {state.pingPending ? '等待 Pong…' : 'Ping'}
          </button>
        </div>
        <div role="status">
          {state.portPath && <p>串口：{state.portPath}</p>}
          <p>设备：{state.pong?.device ?? '—'}</p>
          <p>固件：{state.pong?.fw_version ?? '—'}</p>
          <p>协议：{state.protocolVersion ?? '未声明（请 Ping 确认）'}</p>
          {state.pong && <p>Pong seq：{state.pong.seq}</p>}
        </div>
        <DeviceSafetyPanel device={state} character={character}
          localBusy={action !== null || lookPending || stopPending} />
        <h3>动作控制</h3>
        <p>向右看：yaw +45°；回到正前方：yaw 0°。速度均为 18 deg/s，角度基于励磁后的 session 逻辑参考位置，并由独立反馈参考验证。</p>
        <p>方向文字以你正面对着桌宠时看到的方向描述。向右看对应角色自己的左侧；回到正前方使用本次可信参考位置，并非机械绝对零点校准。</p>
        <CharacterActionButtons device={state} character={character}
          localBusy={action !== null || lookPending || stopPending}
          stopBusy={stopPending || action !== null}
          onLeft={() => void performCharacterAction('look_left')}
          onCenter={() => void performCharacterAction('look_center')}
          onStop={() => void performCharacterAction('stop')}>
          <button disabled={controls.lookDisabled} onClick={() => void startDemo()}>Look Demo</button>
        </CharacterActionButtons>
        <div className="character-preview" data-visual={visual} role="status" aria-label="角色动作状态">
          <span className="character-symbol" aria-hidden="true">
            {visual === 'looking-left' ? '◉ →' : visual === 'looking-center' ? '◉ →' : visual === 'reaction' ? '◉ !' : '◉'}
          </span>
          <p>角色动作：{characterCaption(character)}</p>
          {character && <p>runId：{character.runId ?? '—'} · revision：{character.revision}
            {' · '}{character.status}{character.terminal ? ` · ${character.terminal.reason}` : ''}</p>}
        </div>
        <p>Look Demo 仅在点击后执行向右看（+45°） → 有效完成 → 500ms 暂定 reaction → 回到正前方（参考 0°）。视觉 cue 与 yaw 属于同一逻辑动作启动；不承诺屏幕绘制与电机物理同步。</p>
        <p>ACK 仅表示接受；look 等待匹配的 motion_result 才结束。Stop ACK 不代表物理停止，原动作继续等待终态。设备日志不作为完成依据。</p>
        {state.connection === 'connected' && state.protocolVersion !== '0.2' && <p role="alert">
          Protocol V0.2 required：Ping 可用；请确认设备明确声明协议 0.2 后再测试 look 动作。
        </p>}
        {state.motion && <div role="status">
          <p>Yaw 动作：{state.motion.label}</p>
          <p>生命周期：{motionStatus}</p>
          <p>seq：{state.motion.seq} · motion_id：{state.motion.motionId}</p>
          {terminal && 'positionValid' in terminal && <p>position_valid：{String(terminal.positionValid)}</p>}
        </div>}
        {state.lastAction && <div role="status">
          <p>动作：{state.lastAction.label}</p>
          <p>状态：{actionStatus}</p>
          <p>seq：{state.lastAction.seq}</p>
          {state.lastAction.error && <p>{state.lastAction.error}</p>}
        </div>}
        {notice && <p role="status">{notice}</p>}
        {(error || state.error) && <p role="alert">{error || state.error}</p>}
        <h3>设备日志（最近 300 条）</h3>
        <pre aria-label="设备日志">{logs.length ? logs.map((log) =>
          `[${new Date(log.timestamp).toLocaleTimeString()}] [${log.kind}] ${log.text}`
        ).join('\n') : '暂无日志'}</pre>
      </section>
    </main>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
