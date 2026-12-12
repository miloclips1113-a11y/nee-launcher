import { BrowserWindow, Notification } from 'electron'
import type { PushEvent } from '../shared/types'

/** Broadcast an event to every renderer window. */
export function push(ev: PushEvent): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('nee:push', ev)
  }
}
export function toast(level: 'info' | 'success' | 'error', message: string): void {
  push({ type: 'toast', level, message })
}
export function notify(title: string, body: string): void {
  try { if (Notification.isSupported()) new Notification({ title, body }).show() } catch { /* ignore */ }
}
