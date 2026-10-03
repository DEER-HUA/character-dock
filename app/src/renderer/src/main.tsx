import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import type { DeviceLog, DeviceState, SerialPortInfo } from '../../shared/device'
import './style.css'

function App(): React.JSX.Element {
  const [ports, setPorts] = useState<SerialPortInfo[]>([])
  const [selectedPort, setSelectedPort] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [action, setAction] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [logs, setLogs] = useState<DeviceLog[]>([])
  const [state, setState] = useState<DeviceState>({
    revision: -1, connection: 'disconnected', portPath: null,
    pingPending: false, requestPending: false, lastAction: null, positionUncertain: false,
    pong: null, error: null,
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
  const busy = action !== null || state.connection === 'connecting' || state.requestPending
  const actionStatus = state.lastAction?.status === 'pending' ? '等待响应' :
    state.lastAction?.status === 'accepted' ?
      (state.lastAction.label === 'Stop' ? '停止请求已接受' : '运动命令已接受') :
    state.lastAction?.status === 'timeout' ? '请求超时（接受情况无法确认）' : '请求失败'

  return (
    <main>
      <h1>Character Dock</h1>
      <p>桌面客户端开发中</p>
      <section aria-labelledby="console-title">
        <h2 id="console-title">Device Console V0.1</h2>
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
          <button disabled={busy || state.portPath === null}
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
          {state.pong && <p>Pong seq：{state.pong.seq}</p>}
        </div>
        <h3>动作测试</h3>
        <p>Look Left：yaw +45°；Look Center：yaw 0°。速度均为 18 deg/s，角度基于人工 session zero。</p>
        <div className="controls">
          <button disabled={busy || state.connection !== 'connected' || state.positionUncertain}
            onClick={() => void perform('look_left', () => window.deviceConsole.performAction({ type: 'look_left' }))}>Look Left</button>
          <button disabled={busy || state.connection !== 'connected' || state.positionUncertain}
            onClick={() => void perform('look_center', () => window.deviceConsole.performAction({ type: 'look_center' }))}>Look Center</button>
          <button disabled={busy || state.connection !== 'connected'}
            onClick={() => void perform('stop', () => window.deviceConsole.performAction({ type: 'stop' }))}>Stop</button>
        </div>
        <p>ack 仅表示请求已接受；当前协议没有运动完成通知。下一次动作需人工确认电机已停稳。Stop 在其他请求等待响应期间不可发送。</p>
        {state.lastAction && <div role="status">
          <p>动作：{state.lastAction.label}</p>
          <p>状态：{actionStatus}</p>
          <p>seq：{state.lastAction.seq}</p>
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
