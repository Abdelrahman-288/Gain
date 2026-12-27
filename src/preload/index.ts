import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type Result } from '../shared/api'

const call = (channel: string) => async (...args: unknown[]) => {
  const result: Result<unknown> = await ipcRenderer.invoke(channel, ...args)
  if (!result.ok) throw new Error(result.error)
  return result.value
}

contextBridge.exposeInMainWorld('gain', {
  ...Object.fromEntries(CHANNELS.map((c) => [c, call(c)])),
  /** A clicked reminder asks for a screen. */
  onOpen: (open: (screen: string) => void) => void ipcRenderer.on('open', (_event, screen: string) => open(screen)),
  /** What the import is doing right now. */
  onScanStep: (show: (step: string) => void) => void ipcRenderer.on('scan-step', (_event, step: string) => show(step))
})
