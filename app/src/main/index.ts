import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { isCharacterAction } from '../shared/actions'
import { deviceIPC } from '../shared/device-ipc'
import { ActionEngine } from './action-engine'
import { SerialConsole } from './serial-console'

let mainWindow: BrowserWindow | null = null
let quitting = false
const consoleDevice = new SerialConsole(
  (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(deviceIPC.state, state)
  },
  (log) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(deviceIPC.log, log)
  },
)
const actionEngine = new ActionEngine(consoleDevice)

function assertConsoleSender(event: IpcMainInvokeEvent): void {
  if (!mainWindow || event.sender !== mainWindow.webContents ||
      event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('不允许的 IPC 来源')
  }
}

function registerDeviceIPC(): void {
  ipcMain.handle(deviceIPC.listPorts, (event) => {
    assertConsoleSender(event)
    return consoleDevice.listPorts()
  })
  ipcMain.handle(deviceIPC.getState, (event) => {
    assertConsoleSender(event)
    return consoleDevice.getState()
  })
  ipcMain.handle(deviceIPC.connect, (event, path: unknown) => {
    assertConsoleSender(event)
    if (typeof path !== 'string') throw new Error('串口路径必须是字符串')
    return consoleDevice.connect(path)
  })
  ipcMain.handle(deviceIPC.disconnect, (event) => {
    assertConsoleSender(event)
    return consoleDevice.disconnect()
  })
  ipcMain.handle(deviceIPC.ping, (event) => {
    assertConsoleSender(event)
    return consoleDevice.ping()
  })
  ipcMain.handle(deviceIPC.performAction, (event, action: unknown) => {
    assertConsoleSender(event)
    if (!isCharacterAction(action)) throw new Error('不支持的动作')
    return actionEngine.perform(action)
  })
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 900,
    height: 620,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  mainWindow = window
  window.on('closed', () => { mainWindow = null })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())

  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  registerDeviceIPC()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', (event) => {
  if (quitting) return
  event.preventDefault()
  quitting = true
  void consoleDevice.disconnect().catch((error: unknown) => console.error(error)).finally(() => app.quit())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
