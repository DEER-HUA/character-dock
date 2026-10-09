import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { deviceIPC } from '../shared/device-ipc'
import { ActionEngine } from './action-engine'
import { CharacterActionCoordinator } from './character-action-coordinator'
import { registerCharacterIPC } from './character-ipc'
import { CharacterShutdown } from './character-shutdown'
import { SerialConsole } from './serial-console'

let mainWindow: BrowserWindow | null = null
function sendToRenderer(channel: string, value: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return
  try { mainWindow.webContents.send(channel, value) } catch (error) { console.warn('Renderer event delivery failed', error) }
}
const consoleDevice = new SerialConsole(
  (state) => {
    // Transport has already revoked availability. Cancel synchronously so even
    // a reaction hold/queued callback cannot resume after a later reconnect.
    // Existing cancellation owns settlement; a lost port cannot transmit Stop.
    if (state.connection === 'disconnected') void characterCoordinator.cancel('transport_lost')
    sendToRenderer(deviceIPC.state, state)
  },
  (log) => {
    sendToRenderer(deviceIPC.log, log)
    characterShutdown.observeProtocolLog(log)
  },
)
const actionEngine = new ActionEngine(consoleDevice)
const characterCoordinator = new CharacterActionCoordinator(actionEngine)
characterCoordinator.subscribe((state) => {
  sendToRenderer(deviceIPC.characterState, state)
})
const characterShutdown = new CharacterShutdown(characterCoordinator, consoleDevice, {
  // app.exit skips another before-quit/close cycle after bounded cleanup.
  exit: () => app.exit(0),
  log: (text) => {
    console.warn(text)
    sendToRenderer(deviceIPC.log, { timestamp: new Date().toISOString(), kind: 'console', text })
  },
})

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
    characterShutdown.assertAvailable()
    if (typeof path !== 'string') throw new Error('串口路径必须是字符串')
    return characterShutdown.connect(path)
  })
  ipcMain.handle(deviceIPC.disconnect, (event) => {
    assertConsoleSender(event)
    return characterShutdown.requestDisconnect().then((report) => {
      if (report.blocked || report.physicalStopUnconfirmed) throw new Error(
        `安全清理未确认：${report.physicalStopUnconfirmed ? 'physical stop unconfirmed；' : ''}disconnect=${report.disconnect}`)
    })
  })
  ipcMain.handle(deviceIPC.ping, (event) => {
    assertConsoleSender(event)
    characterShutdown.assertAvailable()
    return consoleDevice.ping()
  })
  registerCharacterIPC(ipcMain, assertConsoleSender, characterCoordinator, actionEngine, characterShutdown)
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
  window.on('close', (event) => characterShutdown.handleExit(event, 'window_close'))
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
    if (!characterShutdown.isBlocked() && BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', (event) => {
  characterShutdown.handleExit(event, 'before_quit')
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
