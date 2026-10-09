import React from 'react'
import type { DeviceState } from '../../shared/device'
import type { OrchestrationSnapshot } from '../../shared/orchestration'
import { characterControls, characterVisual } from './character-state'

interface StateProps {
  device: DeviceState
  character: OrchestrationSnapshot | null
  localBusy: boolean
}

export function DeviceSafetyPanel({ device, character, localBusy }: StateProps): React.JSX.Element {
  const controls = characterControls(device, character, localBusy)
  const motion = device.motion
  const result = motion?.result
  const disconnectedAfterState = device.positionUncertain || motion !== null || device.portPath !== null
  const connection = device.connection === 'connecting' ? '正在连接' :
    device.connection === 'connected' ? '已连接' : disconnectedAfterState ? '连接已断开' : '未连接'
  // A false uncertainty flag at startup is not evidence of a verified reference.
  const verifiedTerminal = result && (result.outcome === 'completed' || result.outcome === 'stopped') && result.positionValid
  const position = device.positionUncertain ? '无法确认' : verifiedTerminal ?
    '最近一次有效运动终态已确认参考' : '尚未取得有效运动终态，不能据此确认参考'
  const reason = device.positionUncertain ? '设备位置无法确认，为避免意外旋转，运动功能已暂时停用。' :
    device.connection !== 'connected' ? '请先连接设备。连接成功不代表位置参考已恢复。' :
    motion?.phase === 'awaiting_accept' ? '正在等待设备接受请求；接受前不会认定动作完成。' :
    motion?.phase === 'accepted' ? '请求已接受，正在等待原动作终态；尚不能确认动作结束。' :
    character?.status === 'canceling' ? '正在取消角色动作，请等待结果。' :
    character?.status === 'active' ? '角色动作尚未结束，请等待结果。' :
    device.protocolVersion !== '0.2' ? '请用 Ping 确认协议版本；Ping 不会恢复位置参考。' :
    controls.lookDisabled ? '正在处理请求或读取状态，请稍候。' :
    '可手动发送动作请求，位置参考的建立与校验仍由设备裁决。'
  const motionResult = motion?.phase === 'awaiting_accept' ? '等待接受' :
    motion?.phase === 'accepted' ? '等待动作终态' :
    result?.outcome === 'completed' ? '动作已完成' :
    result?.outcome === 'stopped' ? '动作已中断' :
    result?.outcome === 'failed' ? '动作执行失败' :
    result?.outcome === 'unknown' ? '动作结果无法确认；通信中断不代表实体已经停止' :
    result?.outcome === 'rejected' ? '动作请求被拒绝' : '本次尚无运动结果'

  return <section className="device-safety" aria-labelledby="device-safety-title">
    <h3 id="device-safety-title">设备与运动状态</h3>
    <dl className="state-summary">
      <div><dt>连接</dt><dd>{connection}</dd></div>
      <div><dt>运动控制</dt><dd>{controls.lookDisabled ? '暂不可用' : '可发送请求'}</dd></div>
      <div><dt>位置参考</dt><dd>{position}</dd></div>
      <div><dt>最近运动</dt><dd>{motionResult}</dd></div>
    </dl>
    <p role={device.positionUncertain ? 'alert' : 'status'}>{reason}</p>
    {device.connection === 'disconnected' && disconnectedAfterState && <p>
      当前没有设备通信。若断开时实体可能仍在运动，请先按现场安全措施确认静止；APP 无法通过断线确认物理停止。
    </p>}
    {device.lastAction?.label === 'Stop' && device.lastAction.status === 'accepted' && <p>
      停止请求已接受，但不等于原动作已结束，也不能单凭此消息确认实体停止。
    </p>}
    <details open={device.positionUncertain} className="recovery-guide">
      <summary>位置无法确认时，怎样安全恢复？</summary>
      <ol>
        <li>停止操作，按现场安全措施确认机构已经静止；不要继续发送动作。</li>
        <li>完全断开电机及控制器的所有供电后，才能进行必要的人工机械位置检查。</li>
        <li>由具备经验的人员按独立恢复流程确认机械位置，并建立本次启动参考；不要自行尝试回中。</li>
        <li>验证传感器反馈，并取得匹配的有效运动终态；仅有接受响应或稳定角度读数不够。</li>
        <li>确认参考可信、现场安全后，才能恢复运动控制。异常时保持位置无法确认，不重试。</li>
      </ol>
      <p>重新连接、Ping、Observer 角度和 APP 重启都不会自动恢复参考。
        Look Center 不是自动归零或通用恢复方法。本界面不执行恢复、校准或自动回中。</p>
    </details>
  </section>
}

export function CharacterActionButtons(props: StateProps & {
  stopBusy: boolean
  onLeft(): void
  onCenter(): void
  onStop(): void
  children: React.ReactNode
}): React.JSX.Element {
  const controls = characterControls(props.device, props.character, props.localBusy)
  return <div className="controls" aria-label="运动控制">
    <button disabled={controls.lookDisabled} onClick={props.onLeft}>Look Left</button>
    <button disabled={controls.lookDisabled} onClick={props.onCenter}>Look Center</button>
    {props.children}
    <button disabled={props.stopBusy || controls.stopDisabled} onClick={props.onStop}>Stop</button>
  </div>
}

export function characterCaption(state: OrchestrationSnapshot | null): string {
  const labels: Record<string, string> = {
    idle: '空闲', 'looking-left': '看左', reaction: '反应', 'looking-center': '看中',
    canceling: '正在取消', completed: '已完成', canceled: '已取消', stopped: '已中断',
    failed: '执行失败', rejected: '请求被拒绝', unknown: '结果无法确认',
  }
  return labels[characterVisual(state)] ?? '结果无法确认'
}
