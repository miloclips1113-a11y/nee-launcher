import type React from 'react'
import { useEffect } from 'react'
import { init, useStore, api } from './lib/store'
import { Sidebar } from './components/Sidebar'
import { PlayBar } from './components/PlayBar'
import { Icon } from './components/Icon'
import { Spinner } from './components/ui'
import { LogoMark } from './components/Logo'
import { HomePage } from './pages/Home'
import { ProfilesPage } from './pages/Profiles'
import { VersionsPage } from './pages/Versions'
import { ModsPage } from './pages/Mods'
import { ServersPage } from './pages/Servers'
import { FriendsPage } from './pages/Friends'
import { DownloadsPage } from './pages/Downloads'
import { PerformancePage } from './pages/Performance'
import { SettingsPage } from './pages/Settings'
import { ErrorBoundary } from './components/ErrorBoundary'

const PAGES: Record<string, () => React.ReactElement> = {
  home: HomePage, library: ProfilesPage, versions: VersionsPage, mods: ModsPage, servers: ServersPage,
  friends: FriendsPage, downloads: DownloadsPage, performance: PerformancePage, settings: SettingsPage
}

function TitleBar() {
  return (
    <div className="titlebar">
      <span className="tb-title">NEE LAUNCHER</span>
      {navigator.platform.startsWith('Mac') ? <span /> : (
        <div className="win-ctrl">
          <button onClick={() => api.winMinimize()} aria-label="Minimize"><Icon name="min" size={14} /></button>
          <button onClick={() => api.winMaximize()} aria-label="Maximize"><Icon name="max" size={12} /></button>
          <button className="close" onClick={() => api.winClose()} aria-label="Close"><Icon name="close" size={14} /></button>
        </div>
      )}
    </div>
  )
}

function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.level}`}>
          <Icon name={t.level === 'success' ? 'check' : t.level === 'error' ? 'warning' : 'info'} />
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  )
}

export function App() {
  const ready = useStore((s) => s.ready)
  const page = useStore((s) => s.page)
  const settings = useStore((s) => s.settings)

  useEffect(() => { void init() }, [])
  useEffect(() => {
    if (!settings) return
    const r = document.documentElement
    r.style.setProperty('--accent', settings.accentColor)
    r.style.setProperty('--glow', String(settings.glow))
    document.body.classList.toggle('no-anim', !settings.animations)
    document.documentElement.lang = settings.language
  }, [settings])

  const Page = PAGES[page] ?? HomePage
  return (
    <>
      <div className="app-bg" />
      {!ready ? (
        <div style={{ height: '100%', display: 'grid', placeItems: 'center' }}>
          <div className="col gap" style={{ alignItems: 'center' }}><LogoMark size={72} /><Spinner size={22} /></div>
        </div>
      ) : (
        <div className="shell">
          <TitleBar />
          <Sidebar />
          <main className="page"><div key={page} className="page-enter"><ErrorBoundary resetKey={page}><Page /></ErrorBoundary></div></main>
          <PlayBar />
        </div>
      )}
      <Toasts />
    </>
  )
}
