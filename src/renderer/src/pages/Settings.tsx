import { useEffect, useState } from 'react'
import { api, attempt, setState, toast, updateSettings, useStore } from '@/lib/store'
import { LANGUAGES, useT } from '@/lib/i18n'
import { Badge, Button, Card, Confirm, Field, IconButton, Select, SkinHead, Slider, Spinner, Toggle } from '@/components/ui'
import { Icon } from '@/components/Icon'
import { LogoMark } from '@/components/Logo'
import type { JavaInstall, Settings, UpdateInfo } from '@shared/types'

const SECTIONS = [
  { id: 'general', label: 'General', icon: 'settings' }, { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'accounts', label: 'Accounts', icon: 'user' }, { id: 'downloads', label: 'Downloads', icon: 'download' },
  { id: 'java', label: 'Java', icon: 'java' }, { id: 'memory', label: 'Memory', icon: 'memory' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' }, { id: 'startup', label: 'Startup', icon: 'power' },
  { id: 'friends', label: 'Friends', icon: 'users' }, { id: 'updates', label: 'Updates', icon: 'refresh' }, { id: 'about', label: 'About', icon: 'info' }
]
let glowTimer: ReturnType<typeof setTimeout> | undefined
const ACCENTS = ['#1e90ff', '#00b7ff', '#3d5afe', '#00e5ff', '#7c4dff', '#00e676']

export function SettingsPage() {
  const t = useT()
  const s = useStore((x) => x.settings)!
  const system = useStore((x) => x.system)
  const [section, setSection] = useState(() => { const v = sessionStorage.getItem('nee.settingsTab'); sessionStorage.removeItem('nee.settingsTab'); return v ?? 'general' })
  const set = (patch: Partial<Settings>) => updateSettings(patch)

  return (
    <div>
      <div className="page-head"><div><h1>{t('settings')}</h1><p>Everything is saved instantly.</p></div></div>
      <div className="settings-layout">
        <nav className="settings-nav">
          {SECTIONS.map((x) => <button key={x.id} className={`nav-item ${section === x.id ? 'active' : ''}`} onClick={() => setSection(x.id)}><Icon name={x.icon} size={16} />{x.label}</button>)}
        </nav>
        <div className="settings-section page-enter" key={section}>
          {section === 'general' && <Card title="General">
            <div className="col gap">
              <Field label="Launcher language"><Select value={s.language} onChange={(v) => set({ language: v as Settings['language'] })} options={LANGUAGES.map((l) => ({ value: l.id, label: l.label }))} /></Field>
              <Field label="When Minecraft starts"><Select value={s.afterLaunch} onChange={(v) => set({ afterLaunch: v })} options={[{ value: 'keep', label: 'Keep the launcher open' }, { value: 'minimize', label: 'Minimize the launcher' }, { value: 'close', label: 'Close the launcher' }]} /></Field>
              <Toggle label="Open the game console automatically" hint="Shows Minecraft’s log output while it runs." checked={s.showGameConsole} onChange={(v) => set({ showGameConsole: v })} />
              <Field label="Game data folder" hint="Versions, libraries, assets, Java runtimes and instances. Takes effect after restarting the launcher.">
                <div className="row gap-s">
                  <input className="input mono" readOnly value={s.dataDir ?? system?.dataDir ?? ''} />
                  <Button icon="folder" onClick={async () => { const d = await api.pickFolder('Choose game data folder'); if (d) { await set({ dataDir: d }); toast('info', 'Restart NEE Launcher to use the new folder.') } }}>Change</Button>
                  <IconButton icon="external" title="Open" onClick={() => api.openPath(s.dataDir ?? system?.dataDir ?? '')} />
                </div>
              </Field>
            </div>
          </Card>}

          {section === 'appearance' && <Card title="Appearance">
            <div className="col gap">
              <Field label="Accent color">
                <div className="color-swatches">
                  {ACCENTS.map((c) => <button key={c} className={s.accentColor === c ? 'active' : ''} style={{ background: c, color: c }} onClick={() => set({ accentColor: c })} aria-label={c} />)}
                  <input type="color" value={s.accentColor} onChange={(e) => setState({ settings: { ...s, accentColor: e.target.value } })} onBlur={(e) => set({ accentColor: e.target.value })} />
                </div>
              </Field>
              <Field label="Glow intensity"><Slider value={Math.round(s.glow * 100)} min={0} max={100} onChange={(v) => { setState({ settings: { ...s, glow: v / 100 } }); clearTimeout(glowTimer); glowTimer = setTimeout(() => set({ glow: v / 100 }), 400) }} format={(v) => `${v}%`} /></Field>
              <Toggle label="Animations" hint="Page transitions, the background grid and button effects." checked={s.animations} onChange={(v) => set({ animations: v })} />
              <Toggle label="Compact sidebar" checked={s.compactSidebar} onChange={(v) => set({ compactSidebar: v })} />
              <Button onClick={() => set({ accentColor: '#1e90ff', glow: 0.7, animations: true, compactSidebar: false })}>Reset to NEE defaults</Button>
            </div>
          </Card>}

          {section === 'accounts' && <AccountsSection />}

          {section === 'downloads' && <Card title="Downloads">
            <div className="col gap">
              <Field label="Parallel downloads" hint="Higher is faster on good connections."><Slider value={s.concurrentDownloads} min={1} max={32} onChange={(v) => set({ concurrentDownloads: v })} /></Field>
              <Field label="Retries per file"><Slider value={s.downloadRetries} min={1} max={10} onChange={(v) => set({ downloadRetries: v })} /></Field>
              <Field label="CurseForge API key" hint={<>Required to browse CurseForge (their terms require a personal key). Get one free at <a onClick={() => api.openExternal('https://console.curseforge.com/')}>console.curseforge.com</a>. Stored on this PC only.</>}>
                <SecretInput value={s.curseforgeApiKey} onSave={(v) => set({ curseforgeApiKey: v })} />
              </Field>
            </div>
          </Card>}

          {section === 'java' && <JavaSection />}

          {section === 'memory' && <Card title="Default memory for new profiles">
            <div className="col gap">
              <div className="notice"><Icon name="info" />This PC has {Math.round((system?.totalMemMb ?? 0) / 1024)} GB. Recommended: {((system?.recommendedRam.vanillaMb ?? 2048) / 1024).toFixed(1)} GB vanilla, {((system?.recommendedRam.moddedMb ?? 4096) / 1024).toFixed(1)} GB modded.</div>
              <Field label="Maximum"><Slider value={s.defaultRamMaxMb} min={1024} max={system?.recommendedRam.maxSafeMb ?? 8192} step={256} onChange={(v) => set({ defaultRamMaxMb: v })} format={(v) => `${(v / 1024).toFixed(2).replace(/\.?0+$/, '')} GB`} /></Field>
              <Field label="Minimum"><Slider value={s.defaultRamMinMb} min={256} max={s.defaultRamMaxMb} step={256} onChange={(v) => set({ defaultRamMinMb: v })} format={(v) => `${v} MB`} /></Field>
              <Field label="Default JVM arguments"><textarea className="input" defaultValue={s.defaultJvmArgs} onBlur={(e) => set({ defaultJvmArgs: e.target.value })} spellCheck={false} /></Field>
            </div>
          </Card>}

          {section === 'notifications' && <Card title="Notifications">
            <Toggle label="Download finished / failed" checked={s.notifyDownloads} onChange={(v) => set({ notifyDownloads: v })} />
            <Toggle label="Friend requests and server invites" checked={s.notifyFriends} onChange={(v) => set({ notifyFriends: v })} />
          </Card>}

          {section === 'startup' && <Card title="Startup">
            <Toggle label="Start NEE Launcher when I sign in to my computer" checked={s.launchOnStartup} onChange={(v) => set({ launchOnStartup: v })} />
          </Card>}

          {section === 'friends' && <Card title="Friends server">
            <div className="col gap">
              <p className="muted" style={{ margin: 0 }}>The URL of a NEE friends server (see <code>friends-server/</code> in the source). Leave empty to turn friends off.</p>
              <Field label="Server URL"><UrlInput value={s.friendsServerUrl} onSave={(v) => set({ friendsServerUrl: v })} /></Field>
            </div>
          </Card>}

          {section === 'updates' && <UpdatesSection />}

          {section === 'about' && <Card>
            <div className="row gap-l">
              <LogoMark size={84} />
              <div className="col gap-s">
                <h2 style={{ fontSize: 26 }}>NEE Launcher</h2>
                <span className="muted">Version {system?.appVersion} · {system?.platform} {system?.arch}</span>
                <span className="dim" style={{ fontSize: 12 }}>Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.</span>
              </div>
            </div>
          </Card>}
        </div>
      </div>
    </div>
  )
}

function SecretInput({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  const [show, setShow] = useState(false)
  return (
    <div className="row gap-s">
      <input className="input mono" type={show ? 'text' : 'password'} value={v} onChange={(e) => setV(e.target.value)} placeholder="Not set" />
      <IconButton icon="search" title={show ? 'Hide' : 'Show'} onClick={() => setShow(!show)} />
      <Button variant="primary" disabled={v === value} onClick={() => onSave(v.trim())}>Save</Button>
    </div>
  )
}
function UrlInput({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  return (
    <div className="row gap-s">
      <input className="input mono" value={v} onChange={(e) => setV(e.target.value)} placeholder="https://friends.example.com" />
      <Button variant="primary" disabled={v === value} onClick={() => { if (v && !/^https?:\/\/\S+$/.test(v.trim())) return toast('error', 'Enter a full URL'); onSave(v.trim()) }}>Save</Button>
    </div>
  )
}

function AccountsSection() {
  const accounts = useStore((x) => x.accounts)
  const s = useStore((x) => x.settings)!
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  return (
    <>
      <Card title="Minecraft accounts" actions={<Button variant="primary" icon="plus" loading={busy} onClick={async () => { setBusy(true); const a = await attempt(api.loginMicrosoft()); setBusy(false); if (a) toast('success', `Signed in as ${a.name}`) }}>Add Microsoft account</Button>}>
        {accounts.length === 0 ? <p className="muted" style={{ margin: 0 }}>No accounts yet. You sign in on Microsoft’s own page — the launcher never sees your password. Ownership of Minecraft: Java Edition is verified with Microsoft.</p> : (
          <div className="list">{accounts.map((a) => (
            <div key={a.id} className="list-item">
              <SkinHead uuid={a.id} size={40} />
              <div className="grow"><div className="row gap-s"><span className="title">{a.name}</span>{a.active && <Badge tone="green">Active</Badge>}{a.needsRelogin && <Badge tone="yellow">Sign in again</Badge>}</div><small className="muted mono">{a.id}</small></div>
              {!a.active && <Button onClick={() => attempt(api.setActiveAccount(a.id))}>Use</Button>}
              <IconButton icon="trash" title="Remove" danger onClick={() => setRemoving(a.id)} />
            </div>
          ))}</div>
        )}
      </Card>
      <Card title="Microsoft login setup">
        <div className="col gap">
          <p className="muted" style={{ margin: 0 }}>
            Microsoft requires every third-party launcher to use its own Azure application ID, approved by Mojang for Minecraft. Paste yours here (see the README section “Microsoft login setup”).
          </p>
          <Field label="Azure application (client) ID"><SecretInput value={s.msClientId} onSave={(v) => updateSettings({ msClientId: v })} /></Field>
        </div>
      </Card>
      <Confirm open={!!removing} onClose={() => setRemoving(null)} danger title="Remove account?" confirmLabel="Remove" message="The stored sign-in for this account is deleted from this PC." onConfirm={() => removing && attempt(api.removeAccount(removing))} />
    </>
  )
}

function JavaSection() {
  const s = useStore((x) => x.settings)!
  const [javas, setJavas] = useState<JavaInstall[] | null>(null)
  const detect = () => { setJavas(null); api.detectJava().then(setJavas).catch(() => setJavas([])) }
  useEffect(detect, [])
  return (
    <Card title="Java" actions={<Button icon="refresh" onClick={detect}>Detect</Button>}>
      <div className="col gap">
        <Toggle label="Download the correct Java automatically" hint="Uses Mojang’s official Java runtimes, the same ones the official launcher installs." checked={s.autoDownloadJava} onChange={(v) => updateSettings({ autoDownloadJava: v })} />
        <Field label="Default Java (overrides automatic for all profiles)">
          {javas === null ? <Spinner /> : <Select value={s.defaultJavaPath ?? ''} onChange={(v) => updateSettings({ defaultJavaPath: v || undefined })}
            options={[{ value: '', label: 'Automatic per version (recommended)' }, ...javas.map((j) => ({ value: j.path, label: `Java ${j.version} — ${j.path}` }))]} />}
        </Field>
        <div className="section-title" style={{ margin: '8px 0 0' }}>Found on this PC</div>
        {javas?.length === 0 && <p className="muted" style={{ margin: 0 }}>No Java found. That’s fine — it will be downloaded when needed.</p>}
        <div className="list">{javas?.map((j) => <div key={j.path} className="list-item"><Badge>Java {j.major}</Badge><span className="grow mono ellipsis">{j.path}</span><Badge tone="gray">{j.source === 'mojang' ? 'Mojang runtime' : j.arch ?? 'system'}</Badge></div>)}</div>
      </div>
    </Card>
  )
}

function UpdatesSection() {
  const s = useStore((x) => x.settings)!
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Card title="Launcher updates">
      <div className="col gap">
        <Toggle label="Check for updates on startup" checked={s.checkUpdates} onChange={(v) => updateSettings({ checkUpdates: v })} />
        <Field label="GitHub repository for releases" hint="owner/name — releases there are compared with this version. Nothing installs without you."><UrlLike value={s.updateRepo} onSave={(v) => updateSettings({ updateRepo: v })} /></Field>
        <div className="row gap">
          <Button icon="refresh" loading={busy} onClick={async () => { setBusy(true); setInfo(await api.checkForUpdates()); setBusy(false) }}>Check now</Button>
          {info && (info.error ? <span className="muted">{info.error}</span> : info.available ? <span className="row gap-s"><Badge tone="green">v{info.latest} available</Badge><a onClick={() => info.url && api.openExternal(info.url)}>Download ↗</a></span> : <span className="muted">You’re on the latest version ({info.current}).</span>)}
        </div>
      </div>
    </Card>
  )
}
function UrlLike({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  return <div className="row gap-s"><input className="input mono" value={v} onChange={(e) => setV(e.target.value)} placeholder="your-name/nee-launcher" /><Button variant="primary" disabled={v === value} onClick={() => onSave(v.trim())}>Save</Button></div>
}
