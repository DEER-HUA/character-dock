import type { CharacterAction } from '../shared/actions'
import type { CharacterActionResult } from '../shared/device'
import type { SerialConsole } from './serial-console'

type ActionDevice = Pick<SerialConsole, 'getState' | 'sendMotion' | 'sendStop'>

export class ActionEngine {
  private readonly device: ActionDevice

  constructor(device: ActionDevice) {
    this.device = device
  }

  perform(action: CharacterAction): Promise<CharacterActionResult> {
    if (action.type === 'stop') return this.device.sendStop()
    if (this.device.getState().positionUncertain) {
      return Promise.resolve({ outcome: 'rejected', seq: null, errorCode: 'position_unknown',
        message: '设备位置已不可确认；重新建立 session zero 后才能发送绝对 yaw' })
    }
    if (action.type === 'look_left') return this.device.sendMotion(45, 18)
    return this.device.sendMotion(0, 18)
  }
}
