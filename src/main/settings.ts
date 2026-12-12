import { app } from 'electron'
import { join } from 'node:path'
import os from 'node:os'
import { JsonStore } from './store'
import type { Settings } from '../shared/types'

export function recommendedRam(): { vanillaMb: number; moddedMb: number; maxSafeMb: number } {
  const total = Math.floor(os.totalmem() / 1024 / 1024)
  // Leave room for the OS and other apps: never suggest more than half of RAM, and cap at sensible values.
  const maxSafe = Math.max(1024, Math.floor((total * 0.6) / 512) * 512)
  const vanilla = total <= 4096 ? 1536 : total <= 8192 ? 2048 : total <= 16384 ? 3072 : 4096
  const modded = total <= 4096 ? 2048 : total <= 8192 ? 3584 : total <= 16384 ? 6144 : 8192
  return { vanillaMb: Math.min(vanilla, maxSafe), moddedMb: Math.min(modded, maxSafe), maxSafeMb: maxSafe }
}

const defaults = (): Settings => ({
  language: 'en',
  accentColor: '#1e90ff',
  glow: 0.7,
  animations: true,
  compactSidebar: false,
  concurrentDownloads: 8,
  downloadRetries: 3,
  autoDownloadJava: true,
  defaultRamMinMb: 512,
  defaultRamMaxMb: recommendedRam().vanillaMb,
  defaultJvmArgs: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20',
  notifyDownloads: true,
  notifyFriends: true,
  launchOnStartup: false,
  afterLaunch: 'keep',
  showGameConsole: false,
  checkUpdates: true,
  updateRepo: '',
  msClientId: process.env.NEE_MS_CLIENT_ID || '',
  curseforgeApiKey: process.env.NEE_CURSEFORGE_KEY || '',
  friendsServerUrl: ''
})

let store: JsonStore<Settings> | null = null
function s(): JsonStore<Settings> {
  if (!store) store = new JsonStore<Settings>(join(app.getPath('userData'), 'settings.json'), defaults())
  return store
}
export const settings = {
  get: (): Settings => s().get(),
  set: (patch: Partial<Settings>): Settings => {
    const next = s().update((d) => ({ ...d, ...patch }))
    if (patch.launchOnStartup !== undefined) {
      try { app.setLoginItemSettings({ openAtLogin: patch.launchOnStartup }) } catch { /* unsupported on some Linux setups */ }
    }
    return next
  }
}
