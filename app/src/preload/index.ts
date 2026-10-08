import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { DeviceConsoleAPI, DeviceLog, DeviceState } from '../shared/device'
import { deviceIPC } from '../shared/device-ipc'
import type { OrchestrationSnapshot } from '../shared/orchestration'

const api: DeviceConsoleAPI = {
  listPorts: () => ipcRenderer.invoke(deviceIPC.listPorts),
  getState: () => ipcRenderer.invoke(deviceIPC.getState),
  connect: (path) => ipcRenderer.invoke(deviceIPC.connect, path),
  disconnect: () => ipcRenderer.invoke(deviceIPC.disconnect),
  ping: () => ipcRenderer.invoke(deviceIPC.ping),
  performAction: (action) => ipcRenderer.invoke(deviceIPC.performAction, action),
  startCharacterDemo: () => ipcRenderer.invoke(deviceIPC.startCharacterDemo),
  getCharacterState: () => ipcRenderer.invoke(deviceIPC.getCharacterState),
  subscribeCharacterState: (listener) => {
    const handler = (_event: IpcRendererEvent, state: OrchestrationSnapshot): void => listener(state)
    ipcRenderer.on(deviceIPC.characterState, handler)
    return () => { ipcRenderer.removeListener(deviceIPC.characterState, handler) }
  },
  subscribeDeviceState: (listener) => {
    const handler = (_event: IpcRendererEvent, state: DeviceState): void => listener(state)
    ipcRenderer.on(deviceIPC.state, handler)
    return () => { ipcRenderer.removeListener(deviceIPC.state, handler) }
  },
  subscribeDeviceLog: (listener) => {
    const handler = (_event: IpcRendererEvent, log: DeviceLog): void => listener(log)
    ipcRenderer.on(deviceIPC.log, handler)
    return () => { ipcRenderer.removeListener(deviceIPC.log, handler) }
  },
}

contextBridge.exposeInMainWorld('deviceConsole', api)
