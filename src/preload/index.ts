import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { API_METHODS, type NeeBridge } from '../shared/api'
import type { PushEvent } from '../shared/types'

// Expose a narrow, typed API. The renderer never gets ipcRenderer or Node access.
const bridge: Record<string, unknown> = {}
for (const m of API_METHODS) {
  bridge[m] = (...args: unknown[]) => ipcRenderer.invoke(`nee:${m}`, ...args)
}
bridge.on = (listener: (e: PushEvent) => void) => {
  const h = (_e: IpcRendererEvent, ev: PushEvent) => listener(ev)
  ipcRenderer.on('nee:push', h)
  return () => ipcRenderer.removeListener('nee:push', h)
}
contextBridge.exposeInMainWorld('nee', bridge as unknown as NeeBridge)
