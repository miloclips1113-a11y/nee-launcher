import { useSyncExternalStore } from 'react'
import type { AccountPublic, DownloadJobInfo, FriendsState, LaunchState, Profile, Settings, SystemInfo } from '@shared/types'

export const api = window.nee

export interface Toast { id: number; level: 'info' | 'success' | 'error'; message: string }

interface State {
  ready: boolean
  settings: Settings | null
  system: SystemInfo | null
  accounts: AccountPublic[]
  profiles: Profile[]
  selectedProfileId: string | null
  downloads: DownloadJobInfo[]
  launches: Record<string, LaunchState>
  logs: Record<string, string[]>
  friends: FriendsState
  toasts: Toast[]
  page: string
}

let state: State = {
  ready: false, settings: null, system: null, accounts: [], profiles: [], selectedProfileId: localStorage.getItem('nee.selected'),
  downloads: [], launches: {}, logs: {}, page: 'home', toasts: [],
  friends: { configured: false, connected: false, friends: [], requests: [], invites: [], recentlyPlayedWith: [] }
}
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
  emit()
}
export const getState = () => state

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb) }, () => sel(state))
}

let toastId = 0
export function toast(level: Toast['level'], message: string) {
  const id = ++toastId
  setState((s) => ({ toasts: [...s.toasts, { id, level, message }].slice(-4) }))
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), level === 'error' ? 8000 : 4000)
}

/** Run an API call, toast on error, and return undefined on failure. */
export async function attempt<T>(p: Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const r = await p
    if (success) toast('success', success)
    return r
  } catch (e) {
    toast('error', cleanError(e))
    return undefined
  }
}
export function cleanError(e: unknown): string {
  return String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export async function refreshProfiles() {
  const profiles = await api.listProfiles()
  setState((s) => ({ profiles, selectedProfileId: profiles.some((p) => p.id === s.selectedProfileId) ? s.selectedProfileId : profiles[0]?.id ?? null }))
}
export function selectProfile(id: string) { localStorage.setItem('nee.selected', id); setState({ selectedProfileId: id }) }
export const navigate = (page: string) => setState({ page })

export async function init() {
  api.on((ev) => {
    switch (ev.type) {
      case 'downloads': setState({ downloads: ev.jobs }); break
      case 'accounts': setState({ accounts: ev.accounts }); break
      case 'friends': setState({ friends: ev.state }); break
      case 'toast': toast(ev.level, ev.message); break
      case 'launch':
        setState((s) => ({ launches: { ...s.launches, [ev.state.profileId]: ev.state } }))
        if (ev.state.stage === 'exited' || ev.state.stage === 'running') void refreshProfiles()
        break
      case 'gameLog':
        setState((s) => ({ logs: { ...s.logs, [ev.profileId]: [...(s.logs[ev.profileId] ?? []), ...ev.lines].slice(-800) } }))
        break
    }
  })
  const [settings, system, accounts, downloads, launches, friends] = await Promise.all([
    api.getSettings(), api.systemInfo(), api.listAccounts(), api.listDownloads(), api.launchStates(), api.friendsState()
  ])
  setState({ settings, system, accounts, downloads, friends, launches: Object.fromEntries(launches.map((l) => [l.profileId, l])) })
  await refreshProfiles()
  setState({ ready: true })
  if (settings.checkUpdates && settings.updateRepo) {
    api.checkForUpdates().then((u) => { if (u.available) toast('info', `NEE Launcher ${u.latest} is available — Settings → Updates.`) }).catch(() => {})
  }
}

export async function updateSettings(patch: Partial<Settings>) {
  const s = await attempt(api.setSettings(patch))
  if (s) setState({ settings: s })
}

// ---------- formatting ----------
export function fmtBytes(n: number): string {
  if (!n) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`
}
export function fmtEta(s: number | null): string {
  if (s === null || !isFinite(s)) return '—'
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
export function fmtAgo(t?: number): string {
  if (!t) return 'Never'
  const d = (Date.now() - t) / 1000
  if (d < 60) return 'Just now'
  if (d < 3600) return `${Math.floor(d / 60)} min ago`
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`
  if (d < 86400 * 30) return `${Math.floor(d / 86400)} days ago`
  return new Date(t).toLocaleDateString()
}
export function fmtNum(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n)
}
export const loaderLabel: Record<string, string> = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' }
