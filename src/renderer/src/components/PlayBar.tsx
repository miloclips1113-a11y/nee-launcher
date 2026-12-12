import { useEffect, useRef, useState } from 'react'
import { api, attempt, loaderLabel, navigate, selectProfile, useStore, fmtBytes, fmtEta } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Button, IconButton, ProfileIcon, Progress, Badge } from './ui'
import { Icon } from './Icon'

export function PlayBar() {
  const t = useT()
  const profiles = useStore((s) => s.profiles)
  const selectedId = useStore((s) => s.selectedProfileId)
  const launches = useStore((s) => s.launches)
  const downloads = useStore((s) => s.downloads)
  const logs = useStore((s) => s.logs)
  const showConsoleDefault = useStore((s) => s.settings?.showGameConsole ?? false)
  const [menu, setMenu] = useState(false)
  const [console, setConsole] = useState(false)
  const pre = useRef<HTMLPreElement>(null)

  const profile = profiles.find((p) => p.id === selectedId)
  const launch = profile ? launches[profile.id] : undefined
  const busy = launch && ['auth', 'installing', 'java', 'starting', 'preparing'].includes(launch.stage)
  const running = launch?.stage === 'running'
  const activeJob = downloads.find((d) => d.state === 'running' || d.state === 'failed' || d.state === 'paused')
  const lines = profile ? logs[profile.id] ?? [] : []

  useEffect(() => { if (running && showConsoleDefault) setConsole(true) }, [running, showConsoleDefault])
  useEffect(() => { if (pre.current) pre.current.scrollTop = pre.current.scrollHeight }, [lines.length, console])
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [menu])

  return (
    <footer className="playbar">
      <button className="playbar-profile" onClick={(e) => { e.stopPropagation(); setMenu(!menu) }} disabled={!profiles.length}>
        {profile ? <ProfileIcon icon={profile.icon} size={44} /> : <div className="profile-icon" style={{ width: 44, height: 44, background: 'var(--panel-2)' }}><Icon name="plus" /></div>}
        <div style={{ minWidth: 0 }}>
          <div className="ellipsis" style={{ fontWeight: 700, maxWidth: 220 }}>{profile?.name ?? t('noProfile')}</div>
          {profile && <div className="row gap-s"><Badge>{profile.mcVersion}</Badge><Badge tone="gray">{loaderLabel[profile.loader]}</Badge></div>}
        </div>
        {profiles.length > 0 && <Icon name="chevronDown" size={16} style={{ color: 'var(--muted)' }} />}
        {menu && (
          <div className="profile-menu" onClick={(e) => e.stopPropagation()}>
            {profiles.map((p) => (
              <div key={p.id} className={`pm-item ${p.id === selectedId ? 'active' : ''}`} onClick={() => { selectProfile(p.id); setMenu(false) }}>
                <ProfileIcon icon={p.icon} size={34} />
                <div className="grow"><div className="ellipsis" style={{ fontWeight: 600 }}>{p.name}</div><small className="muted">{p.mcVersion} · {loaderLabel[p.loader]}</small></div>
              </div>
            ))}
            <div className="pm-item" onClick={() => { setMenu(false); navigate('library') }}><Icon name="plus" /> <span>{t('newProfile')}</span></div>
          </div>
        )}
      </button>

      <div className="playbar-status">
        {activeJob ? (
          <>
            <div className="row between" style={{ fontSize: 12.5 }}>
              <span className="ellipsis">{activeJob.state === 'failed' ? <span style={{ color: 'var(--red)' }}>Download failed — open Downloads to retry</span> : `${activeJob.title} · ${activeJob.currentFile ?? ''}`}</span>
              <span className="muted">{activeJob.totalBytes ? `${Math.round((activeJob.doneBytes / activeJob.totalBytes) * 100)}%` : ''} · {fmtBytes(activeJob.speedBps)}/s · {fmtEta(activeJob.etaSec)}</span>
            </div>
            <Progress value={activeJob.totalBytes ? (activeJob.doneBytes / activeJob.totalBytes) * 100 : (activeJob.doneFiles / Math.max(1, activeJob.totalFiles)) * 100} state={activeJob.state} />
          </>
        ) : launch?.message ? (
          <div className="row gap-s" style={{ fontSize: 13, color: launch.stage === 'error' ? 'var(--red)' : 'var(--muted)' }}>
            {busy && <span className="spinner" style={{ width: 14, height: 14 }} />}
            {running && <span className="dot dot-green" />}
            <span className="ellipsis">{launch.message}</span>
          </div>
        ) : <span className="dim" style={{ fontSize: 13 }}>{profile ? 'Ready to play' : ''}</span>}
      </div>

      {profile && (launch?.logTail?.length || lines.length) ? <IconButton icon="terminal" title="Game console" active={console} onClick={() => setConsole(!console)} /> : null}
      {!profile ? (
        <Button variant="primary" className="play-btn" icon="plus" onClick={() => navigate('library')}>{t('newProfile')}</Button>
      ) : running ? (
        <Button variant="primary" className="play-btn running" icon="stop" onClick={() => api.killGame(profile.id)}>{t('stop')}</Button>
      ) : (
        <Button variant="primary" className="play-btn" icon="play" loading={!!busy} onClick={() => void attempt(api.launchProfile(profile.id))}>{t('play')}</Button>
      )}

      {console && profile && (
        <div className="console">
          <div className="row between" style={{ padding: '8px 10px 8px 14px', borderBottom: '1px solid var(--line)' }}>
            <strong style={{ fontSize: 13 }}>Game output — {profile.name}</strong>
            <IconButton icon="x" title="Close" onClick={() => setConsole(false)} />
          </div>
          <pre ref={pre}>
            {(lines.length ? lines : launch?.logTail ?? []).map((l, i) => (
              <div key={i} className={/ERROR|Exception|FATAL/.test(l) ? 'err' : /WARN/.test(l) ? 'warn' : ''}>{l}</div>
            ))}
          </pre>
        </div>
      )}
    </footer>
  )
}
