// Internal to main/preload. Renderer uses DeviceConsoleAPI only.
export const deviceIPC = {
  listPorts: 'device:list-ports',
  getState: 'device:get-state',
  connect: 'device:connect',
  disconnect: 'device:disconnect',
  ping: 'device:ping',
  sendMotion: 'device:send-motion',
  sendStop: 'device:send-stop',
  state: 'device:state',
  log: 'device:log',
} as const
