import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { DeviceConsoleAPI, DeviceLog, DeviceState } from '../shared/device'
import { deviceIPC } from '../shared/device-ipc'

const api: DeviceConsoleAPI = {
  listPorts: () => ipcRenderer.invoke(deviceIPC.listPorts),
  getState: () => ipcRenderer.invoke(deviceIPC.getState),
  connect: (path) => ipcRenderer.invoke(deviceIPC.connect, path),
  disconnect: () => ipcRenderer.invoke(deviceIPC.disconnect),
  ping: () => ipcRenderer.invoke(deviceIPC.ping),
  sendMotion: (targetDeg) => ipcRenderer.invoke(deviceIPC.sendMotion, targetDeg),
  sendStop: () => ipcRenderer.invoke(deviceIPC.sendStop),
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
