import type { DeviceConsoleAPI } from '../../shared/device'

declare global {
  interface Window {
    deviceConsole: DeviceConsoleAPI
  }
}
