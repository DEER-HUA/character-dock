// Internal to main/preload. Renderer uses DeviceConsoleAPI only.
export const deviceIPC = {
  listPorts: 'device:list-ports',
  getState: 'device:get-state',
  connect: 'device:connect',
  disconnect: 'device:disconnect',
  ping: 'device:ping',
  performAction: 'device:perform-action',
  startCharacterDemo: 'character:start-demo',
  getCharacterState: 'character:get-state',
  characterState: 'character:state',
  state: 'device:state',
  log: 'device:log',
} as const
