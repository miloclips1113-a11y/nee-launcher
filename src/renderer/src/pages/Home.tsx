import { useEffect, useState } from 'react'
import { api, attempt, fmtAgo, loaderLabel, navigate, selectProfile, useStore, fmtBytes } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Badge, Button, Card, Empty, ProfileIcon, Progress, SkinHead, Spinner, McText } from '@/components/ui'
import { SkinViewer } from '@/components/SkinViewer'
import { Icon } from '@/components/Icon'
import type { InstalledVersion, NewsItem, SavedServer, ServerStatus } from '@shared/types'

export function HomePage() {
  const t = useT()
  const accounts = useStore((s) => s.accounts)
  const profiles = useStore((s) => s.profiles)
  const selectedId = useStore((s) => s.selectedProfileId)
  const launches = useStore((s) => s.launches)
  const downloads = useStore((s) => s.downloads)
  const friends = useStore((s) => s.friends)
  const account = accounts.find((a) => a.active) ?? accounts[0]
  const profile = profiles.find((p) => p.id === selectedId)
  const [news, setNews] = useState<NewsItem[] | null>(null)
  const [newsErr, setNewsErr] = useState('')
  const [versions, setVersions] = useState<InstalledVersion[]>([])
  const [servers, setServers] = useState<SavedServer[]>([])
  const [status, setStatus] = useState<Record<string, ServerStatus>>({})

  useEffect(() => {
    api.news().then(setNews).catch((e) => { setNews([]); setNewsErr(String(e.message ?? e)) })
    api.installedVersions().then(setVersions).catch(() => {})
    api.listServers().then((list) => {
      const favs = list.filter((s) => s.favorite).slice(0, 4)
      setServers(favs)
      favs.forEach((s) => api.pingServer(s.address).then((st) => setStatus((p) => ({ ...p, [s.id]: st }))).catch(() => {}))
    }).catch(() => {})
  }, [])

  const launch = profile ? launches[profile.id] : undefined
  const recent = profiles.filter((p) => p.lastPlayed).slice(0, 4)
  const online = friends.friends.filter((f) => f.presence.state !== 'offline')

  return (
    <div className="col gap-l">
      <div className="hero">
        <Card glow className="hero-main">
          <div style={{ position: 'relative', zIndex: 1 }}>
            <div className="hero-kicker">NEE Launcher · Java Edition</div>
            <h1>{account ? <>{t('welcome')}, <span>{account.name}</span></> : <span>{t('welcomeNew')}</span>}</h1>
            <p className="muted" style={{ margin: 0, maxWidth: 520 }}>
              {account ? 'Pick a profile and jump in. Everything — versions, mods, Java — is installed and verified for you.' : 'Sign in with your Microsoft account to play Minecraft: Java Edition. Your password is entered on Microsoft’s own page and never seen by the launcher.'}
            </p>
          </div>
          {!account ? (
            <div style={{ position: 'relative', zIndex: 1 }}>
              <Button variant="primary" icon="user" onClick={async () => { await attempt(api.loginMicrosoft(), 'Signed in') }}>Sign in with Microsoft</Button>
            </div>
          ) : profile ? (
            <div className="hero-profile">
              <ProfileIcon icon={profile.icon} size={64} />
              <div className="grow">
                <h2 style={{ fontSize: 22 }}>{profile.name}</h2>
                <div className="row gap-s" style={{ marginTop: 6 }}>
                  <Badge>{profile.mcVersion}</Badge><Badge tone="gray">{loaderLabel[profile.loader]}{profile.loaderVersion ? ` ${profile.loaderVersion}` : ''}</Badge>
                  <span className="dim" style={{ fontSize: 12 }}>Last played {fmtAgo(profile.lastPlayed)}</span>
                </div>
              </div>
              {launch?.stage === 'running'
                ? <Button variant="primary" className="play-btn running" icon="stop" onClick={() => api.killGame(profile.id)}>{t('stop')}</Button>
                : <Button variant="primary" className="play-btn" icon="play" loading={!!launch && ['auth', 'installing', 'java', 'starting'].includes(launch.stage)} onClick={() => void attempt(api.launchProfile(profile.id))}>{t('play')}</Button>}
            </div>
          ) : (
            <div style={{ position: 'relative', zIndex: 1 }}><Button variant="primary" icon="plus" onClick={() => navigate('library')}>{t('newProfile')}</Button></div>
          )}
        </Card>
        <Card className="skin-card">
          <SkinViewer uuid={account?.id} width={240} height={250} />
          <div style={{ textAlign: 'center', position: 'relative' }}>
            <div style={{ fontWeight: 700, fontFamily: 'var(--display)', fontSize: 17 }}>{account?.name ?? 'Your skin'}</div>
            <small className="muted">{account ? 'Drag to rotate · your current skin' : 'Sign in to see it here'}</small>
          </div>
        </Card>
      </div>

      <div>
        <div className="section-title">{t('recentlyPlayed')}</div>
        {recent.length ? (
          <div className="grid grid-auto">
            {recent.map((p) => (
              <Card key={p.id} className="recent-card">
                <div className="row gap grow" onClick={() => selectProfile(p.id)} style={{ minWidth: 0 }}>
                  <ProfileIcon icon={p.icon} size={46} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="ellipsis" style={{ fontWeight: 600 }}>{p.name}</div>
                    <small className="muted">{p.mcVersion} · {loaderLabel[p.loader]} · {fmtAgo(p.lastPlayed)}</small>
                  </div>
                </div>
                <Button variant="ghost" icon="play" onClick={() => { selectProfile(p.id); void attempt(api.launchProfile(p.id)) }} />
              </Card>
            ))}
          </div>
        ) : <Card><Empty icon="library" title={profiles.length ? 'Nothing played yet' : t('noProfile')}>{profiles.length ? 'Profiles you launch will show up here.' : <Button variant="primary" icon="plus" onClick={() => navigate('library')}>{t('newProfile')}</Button>}</Empty></Card>}
      </div>

      <div className="grid grid-3">
        <Card title={<><Icon name="users" size={16} /> {t('friendsOnline')}</>} actions={<Button variant="subtle" onClick={() => navigate('friends')}>View all</Button>}>
          {!friends.configured ? <p className="muted" style={{ margin: 0 }}>Connect a friends server in Settings → Friends to see who’s online.</p>
            : online.length ? <div className="list">{online.slice(0, 5).map((f) => (
              <div key={f.uuid} className="list-item"><SkinHead uuid={f.uuid} size={28} /><div className="grow"><div className="title">{f.name}</div><small className="muted">{f.presence.state === 'in-game' ? `Playing ${f.presence.version ?? ''}${f.presence.server ? ' on ' + f.presence.server : ''}` : 'Online'}</small></div><span className={`dot ${f.presence.state === 'in-game' ? 'dot-blue' : 'dot-green'}`} /></div>
            ))}</div> : <p className="muted" style={{ margin: 0 }}>{friends.connected ? 'No friends online right now.' : friends.error ?? 'Connecting…'}</p>}
        </Card>
        <Card title={<><Icon name="star" size={16} /> {t('favoriteServers')}</>} actions={<Button variant="subtle" onClick={() => navigate('servers')}>Manage</Button>}>
          {servers.length ? <div className="list">{servers.map((s) => {
            const st = status[s.id]
            return (
              <div key={s.id} className="list-item">
                {st?.favicon ? <img src={st.favicon} width={28} height={28} style={{ imageRendering: 'pixelated', borderRadius: 6 }} /> : <Icon name="server" />}
                <div className="grow" style={{ minWidth: 0 }}><div className="title ellipsis">{s.name}</div>
                  <small className="muted">{!st ? 'Checking…' : st.online ? `${st.playersOnline}/${st.playersMax} players · ${st.pingMs} ms` : st.error}</small></div>
                <span className={`dot ${!st ? 'dot-gray' : st.online ? 'dot-green' : 'dot-red'}`} />
              </div>
            )
          })}</div> : <p className="muted" style={{ margin: 0 }}>Star a server on the Servers page to pin it here.</p>}
        </Card>
        <Card title={<><Icon name="download" size={16} /> {t('downloadActivity')}</>} actions={<Button variant="subtle" onClick={() => navigate('downloads')}>Open</Button>}>
          {downloads.length ? <div className="col gap">{downloads.slice(-4).reverse().map((d) => (
            <div key={d.id} className="col gap-s">
              <div className="row between" style={{ fontSize: 12.5 }}><span className="ellipsis">{d.title}</span><span className="muted">{d.state === 'done' ? fmtBytes(d.totalBytes) : d.state}</span></div>
              <Progress value={d.totalBytes ? (d.doneBytes / d.totalBytes) * 100 : (d.doneFiles / Math.max(1, d.totalFiles)) * 100} state={d.state} />
            </div>
          ))}</div> : <p className="muted" style={{ margin: 0 }}>No downloads this session.</p>}
        </Card>
      </div>

      <div>
        <div className="section-title">{t('installedVersions')}</div>
        {versions.length ? <div className="chips">{versions.map((v) => <span key={v.id} className="chip">{v.id}</span>)}</div> : <p className="muted">Nothing installed yet — versions download automatically the first time you press Play.</p>}
      </div>

      <div>
        <div className="section-title">{t('news')}</div>
        {news === null ? <Spinner /> : news.length ? (
          <div className="grid grid-3">
            {news.slice(0, 6).map((n) => (
              <Card key={n.id} className="news-card">
                <div onClick={() => n.url && api.openExternal(n.url)}>
                  {n.imageUrl && <img src={n.imageUrl} alt="" loading="lazy" />}
                  <div className="nc-body">
                    <div className="row gap-s"><Badge>{n.category ?? n.tag ?? 'News'}</Badge><small className="dim">{new Date(n.date).toLocaleDateString()}</small></div>
                    <h4>{n.title}</h4>
                    <p><McText text={n.text} /></p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : <p className="muted">Couldn’t load news{newsErr ? ` (${newsErr})` : ''}.</p>}
      </div>
    </div>
  )
}
