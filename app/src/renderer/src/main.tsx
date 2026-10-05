import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import type { DeviceLog, DeviceState, SerialPortInfo } from '../../shared/device'
import type { CharacterAction } from '../../shared/actions'
import './style.css'

function App(): React.JSX.Element {
  const [ports, setPorts] = useState<SerialPortInfo[]>([])
  const [selectedPort, setSelectedPort] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [action, setAction] = useState<string | null>(null)
  const [lookPending, setLookPending] = useState(false)
  const [stopPending, setStopPending] = useState(false)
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
    const unsubscribeLog = window.deviceConsole.subscribeDeviceLog((log) => {
      setLogs((current) => [...current.slice(-299), log])
    })
    window.deviceConsole.getState().then(applyState).catch((reason: unknown) => {
      if (active) setError(String(reason))
    })
    return () => {
      active = false
      unsubscribeState()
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

  const status = state.connection === 'connecting' ? '连接中' :
    state.connection === 'disconnected' ? '未连接' : state.pong ? '在线' : '已连接（未验证设备）'
  const motionActive = state.motion !== null && state.motion.phase !== 'terminal'
  const busy = action !== null || state.connection === 'connecting' || state.requestPending || motionActive || lookPending || stopPending
  const performCharacterAction = async (type: CharacterAction['type']): Promise<void> => {
    if (type === 'stop') setStopPending(true)
    else setLookPending(true)
    setError(null)
    try {
      const result = await window.deviceConsole.performAction({ type })
      if (result.outcome === 'rejected') setError(`${result.errorCode}: ${result.message}`)
      else if (result.outcome === 'failed') setError(result.failureCode)
      else if (result.outcome === 'unknown') setError(`${result.reason}: ${result.message}`)
    } catch (reason) {
      setError(String(reason))
    } finally {
      if (type === 'stop') setStopPending(false)
      else setLookPending(false)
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
          <p>状态：{status}{state.portPath ? ` · ${state.portPath}` : ''}</p>
          <p>设备：{state.pong?.device ?? '—'}</p>
          <p>固件：{state.pong?.fw_version ?? '—'}</p>
          <p>协议：{state.protocolVersion ?? '未声明（请 Ping 确认）'}</p>
          {state.pong && <p>Pong seq：{state.pong.seq}</p>}
        </div>
        <h3>动作测试</h3>
        <p>Look Left：yaw +45°；Look Center：yaw 0°。速度均为 18 deg/s，角度基于人工 session zero。</p>
        <div className="controls">
          <button disabled={busy || state.connection !== 'connected' || state.positionUncertain || state.protocolVersion !== '0.2'}
            onClick={() => void performCharacterAction('look_left')}>Look Left</button>
          <button disabled={busy || state.connection !== 'connected' || state.positionUncertain || state.protocolVersion !== '0.2'}
            onClick={() => void performCharacterAction('look_center')}>Look Center</button>
          <button disabled={stopPending || (state.lastAction?.label === 'Stop' && state.lastAction.status === 'pending') ||
              action !== null || state.connection !== 'connected' || (state.requestPending && !motionActive)}
            onClick={() => void performCharacterAction('stop')}>Stop</button>
        </div>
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
        {state.positionUncertain && <p role="alert">
          设备位置已不可确认；重新建立 session zero 并重启客户端后再测试绝对 yaw。断开重连或 Ping 不会建立 session zero。
        </p>}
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
