import { useCallback, useEffect, useRef, useState } from 'react'
import { api, attempt, cleanError, fmtBytes, fmtNum, loaderLabel, navigate, refreshProfiles, selectProfile, toast, useStore } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Badge, Button, Card, Empty, IconButton, Modal, Select, Spinner, Tabs, Toggle } from '@/components/ui'
import { Icon } from '@/components/Icon'
import type { ContentKind, ContentSearchHit, InstalledContent, ModIssue, ModUpdate } from '@shared/types'

const KINDS: { value: ContentKind; label: string; icon: string }[] = [
  { value: 'mod', label: 'Mods', icon: 'puzzle' }, { value: 'modpack', label: 'Modpacks', icon: 'layers' },
  { value: 'resourcepack', label: 'Resource packs', icon: 'palette' }, { value: 'shader', label: 'Shaders', icon: 'bolt' },
  { value: 'datapack', label: 'Data packs', icon: 'cube' }
]

export function ModsPage() {
  const t = useT()
  const profiles = useStore((s) => s.profiles)
  const selectedId = useStore((s) => s.selectedProfileId)
  const hasCfKey = useStore((s) => !!s.settings?.curseforgeApiKey)
  const profile = profiles.find((p) => p.id === selectedId)
  const [tab, setTab] = useState<'browse' | 'installed'>('browse')
  const [kind, setKind] = useState<ContentKind>('mod')
  const [worlds, setWorlds] = useState<string[]>([])
  const [world, setWorld] = useState('')

  useEffect(() => {
    if (!profile) return
    api.listWorlds(profile.id).then((w) => { setWorlds(w); setWorld((cur) => (w.includes(cur) ? cur : w[0] ?? '')) }).catch(() => setWorlds([]))
  }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!profile) return <Card><Empty icon="puzzle" title="Create a profile first">Mods are installed per profile. <a onClick={() => navigate('library')}>Create one</a>.</Empty></Card>

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('mods')}</h1><p>Browse Modrinth and CurseForge, or manage what’s installed in a profile.</p></div>
        <div className="row gap-s" style={{ minWidth: 320 }}>
          <span className="muted" style={{ fontSize: 12 }}>Profile</span>
          <div className="grow"><Select value={profile.id} onChange={selectProfile} options={profiles.map((p) => ({ value: p.id, label: `${p.name} — ${p.mcVersion} ${loaderLabel[p.loader]}` }))} /></div>
        </div>
      </div>
      <div className="row between wrap gap" style={{ marginBottom: 6 }}>
        <div className="seg">{KINDS.map((k) => <button key={k.value} className={kind === k.value ? 'active' : ''} onClick={() => { setKind(k.value); if (k.value === 'modpack') setTab('browse') }}><Icon name={k.icon} size={15} />{k.label}</button>)}</div>
        {kind === 'datapack' && (worlds.length
          ? <div className="row gap-s"><span className="muted" style={{ fontSize: 12 }}>World</span><Select value={world} onChange={setWorld} options={worlds.map((w) => ({ value: w, label: w }))} /></div>
          : <span className="muted" style={{ fontSize: 12 }}>Play once and create a world to add data packs.</span>)}
      </div>
      {kind !== 'modpack' && <Tabs value={tab} onChange={setTab} tabs={[{ value: 'browse', label: 'Browse' }, { value: 'installed', label: 'Installed' }]} />}
      {kind === 'mod' && profile.loader === 'vanilla' && <div className="notice warn" style={{ marginBottom: 14 }}><Icon name="warning" />This profile is vanilla. Edit it and choose Fabric, Quilt, Forge or NeoForge to use mods.</div>}
      {kind === 'modpack' && <div className="notice" style={{ margin: '14px 0' }}><Icon name="info" />Installing a modpack creates a new profile with the pack’s Minecraft version, loader and mods.</div>}
      {tab === 'browse' || kind === 'modpack'
        ? <Browse key={`${kind}-${profile.id}`} kind={kind} profileId={profile.id} mc={profile.mcVersion} loader={profile.loader} world={world} hasCfKey={hasCfKey} />
        : <Installed key={`${kind}-${profile.id}-${world}`} kind={kind} profileId={profile.id} world={world} />}
    </div>
  )
}

function Browse({ kind, profileId, mc, loader, world, hasCfKey }: { kind: ContentKind; profileId: string; mc: string; loader: string; world: string; hasCfKey: boolean }) {
  const [source, setSource] = useState<'modrinth' | 'curseforge'>('modrinth')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'relevance' | 'downloads' | 'updated' | 'newest'>('relevance')
  const [filterVersion, setFilterVersion] = useState(true)
  const [hits, setHits] = useState<ContentSearchHit[] | null>(null)
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [err, setErr] = useState('')
  const [installing, setInstalling] = useState<Record<string, boolean>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const search = useCallback(async (off = 0) => {
    setErr('')
    if (source === 'curseforge' && !hasCfKey) { setHits([]); setErr('CurseForge needs a free API key: Settings → Downloads.'); return }
    try {
      const r = await api.searchContent({ source, kind, query, sort, offset: off, limit: 24, mcVersion: filterVersion ? mc : undefined, loader: loader as never })
      setHits((prev) => (off ? [...(prev ?? []), ...r.hits] : r.hits)); setTotal(r.total); setOffset(off)
    } catch (e) { setErr(cleanError(e)); if (!off) setHits([]) }
  }, [source, kind, query, sort, filterVersion, mc, loader, hasCfKey])

  useEffect(() => { clearTimeout(timer.current); timer.current = setTimeout(() => void search(0), query ? 350 : 0); return () => clearTimeout(timer.current) }, [search, query])

  async function install(h: ContentSearchHit) {
    if (kind === 'datapack' && !world) return toast('error', 'Choose a world first.')
    setInstalling((s) => ({ ...s, [h.projectId]: true }))
    if (kind === 'modpack') {
      const p = await attempt(api.installModpack(h.source, h.projectId), `${h.title} installed as a new profile`)
      if (p) { await refreshProfiles(); selectProfile(p.id) }
    } else {
      const done = await attempt(api.installContent(profileId, h.source, kind, h.projectId, world || undefined))
      if (done) toast('success', done.length > 1 ? `Installed ${done[0]} + ${done.length - 1} required dependenc${done.length > 2 ? 'ies' : 'y'}` : `Installed ${h.title}`)
    }
    setInstalling((s) => ({ ...s, [h.projectId]: false }))
  }

  return (
    <div>
      <div className="toolbar">
        <div className="seg"><button className={source === 'modrinth' ? 'active' : ''} onClick={() => setSource('modrinth')}>Modrinth</button><button className={source === 'curseforge' ? 'active' : ''} onClick={() => setSource('curseforge')}>CurseForge</button></div>
        <div className="input-icon grow"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5" /></svg><input className="input" placeholder={`Search ${KINDS.find((k) => k.value === kind)?.label.toLowerCase()}…`} value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        <div style={{ width: 170 }}><Select value={sort} onChange={setSort} options={[{ value: 'relevance', label: 'Relevance' }, { value: 'downloads', label: 'Most downloaded' }, { value: 'updated', label: 'Recently updated' }, { value: 'newest', label: 'Newest' }]} /></div>
        {kind !== 'modpack' && <label className="row gap-s muted" style={{ fontSize: 12.5, cursor: 'pointer' }}><input type="checkbox" checked={filterVersion} onChange={(e) => setFilterVersion(e.target.checked)} /> Only {mc}{kind === 'mod' ? ` · ${loaderLabel[loader]}` : ''}</label>}
      </div>
      {err && <div className="notice error" style={{ marginBottom: 14 }}><Icon name="warning" />{err}</div>}
      {hits === null ? <Spinner /> : hits.length === 0 && !err ? <Card><Empty icon="search" title="No results">Try another search{filterVersion ? ` or turn off the ${mc} filter` : ''}.</Empty></Card> : (
        <>
          <div className="grid grid-2">
            {hits.map((h) => (
              <Card key={`${h.source}-${h.projectId}`} className="mod-card">
                {h.iconUrl ? <img src={h.iconUrl} alt="" loading="lazy" /> : <div className="mod-icon"><Icon name="puzzle" /></div>}
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row between gap-s">
                    <h4 className="ellipsis">{h.title}</h4>
                    <Button variant={kind === 'modpack' ? 'primary' : 'ghost'} icon="download" loading={installing[h.projectId]} onClick={() => install(h)}>Install</Button>
                  </div>
                  <small className="muted">by {h.author} · {fmtNum(h.downloads)} downloads</small>
                  <p>{h.description}</p>
                  <div className="row gap-s wrap">{h.categories.slice(0, 4).map((c) => <Badge key={c} tone="gray">{c}</Badge>)}<a style={{ fontSize: 12, marginLeft: 'auto' }} onClick={() => api.openExternal(h.url)}>View page ↗</a></div>
                </div>
              </Card>
            ))}
          </div>
          {hits.length < total && <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}><Button onClick={() => search(offset + 24)}>Load more</Button></div>}
        </>
      )}
    </div>
  )
}

function Installed({ kind, profileId, world }: { kind: ContentKind; profileId: string; world: string }) {
  const [items, setItems] = useState<InstalledContent[] | null>(null)
  const [updates, setUpdates] = useState<ModUpdate[] | null>(null)
  const [issues, setIssues] = useState<ModIssue[] | null>(null)
  const [busy, setBusy] = useState('')
  const [q, setQ] = useState('')
  const load = useCallback(async () => {
    if (kind === 'datapack' && !world) { setItems([]); return }
    try { setItems(await api.listContent(profileId, kind, world || undefined)) } catch (e) { toast('error', cleanError(e)); setItems([]) }
  }, [kind, profileId, world])
  useEffect(() => { void load() }, [load])

  const list = (items ?? []).filter((i) => (i.displayName ?? i.fileName).toLowerCase().includes(q.toLowerCase()))
  const w = world || undefined

  return (
    <div>
      <div className="toolbar">
        <div className="input-icon grow"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5" /></svg><input className="input" placeholder="Filter installed" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Button icon="plus" onClick={async () => { const a = await attempt(api.addLocalContent(profileId, kind, w)); if (a?.length) { toast('success', `Added ${a.length} file(s)`); void load() } }}>Add file</Button>
        {kind === 'mod' && <>
          <Button icon="refresh" loading={busy === 'updates'} onClick={async () => { setBusy('updates'); const u = await attempt(api.checkModUpdates(profileId)); setBusy(''); if (u) { setUpdates(u); if (!u.length) toast('success', 'All mods are up to date') } }}>Check updates</Button>
          <Button icon="shield" loading={busy === 'analyze'} onClick={async () => { setBusy('analyze'); const r = await attempt(api.analyzeMods(profileId)); setBusy(''); if (r) setIssues(r) }}>Check compatibility</Button>
        </>}
        <IconButton icon="folder" title="Open folder" onClick={async () => api.openPath(await api.profileGameDir(profileId))} />
      </div>
      <Card>
        {items === null ? <Spinner /> : list.length === 0 ? <Empty icon="puzzle" title="Nothing installed">Use Browse, or “Add file” for a .{kind === 'mod' ? 'jar' : 'zip'} you already have.</Empty> : (
          <div className="list">
            {list.map((i) => (
              <div key={i.fileName} className="list-item" style={{ opacity: i.enabled ? 1 : 0.55 }}>
                {i.iconDataUrl ? <img src={i.iconDataUrl} width={38} height={38} style={{ borderRadius: 8, imageRendering: 'pixelated' }} alt="" /> : <div className="mod-icon" style={{ width: 38, height: 38 }}><Icon name="puzzle" size={16} /></div>}
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row gap-s"><span className="title ellipsis">{i.displayName}</span>{i.version && <Badge tone="gray">{i.version}</Badge>}{i.source !== 'local' && <Badge>{i.source}</Badge>}</div>
                  <small className="muted ellipsis" style={{ display: 'block' }}>{i.fileName} · {fmtBytes(i.sizeBytes)}{i.loaders?.length ? ` · ${i.loaders.join('/')}` : ''}</small>
                </div>
                <Toggle checked={i.enabled} onChange={async (v) => { await attempt(api.toggleContent(profileId, kind, i.fileName, v, w)); void load() }} />
                <IconButton icon="trash" title="Remove" danger onClick={async () => { await attempt(api.removeContent(profileId, kind, i.fileName, w), `Removed ${i.displayName}`); void load() }} />
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={!!updates?.length} onClose={() => setUpdates(null)} title={`${updates?.length ?? 0} update(s) available`}
        footer={<><Button onClick={() => setUpdates(null)}>Later</Button><Button variant="primary" icon="download" loading={busy === 'apply'} onClick={async () => { setBusy('apply'); const n = await attempt(api.applyModUpdates(profileId, updates!)); setBusy(''); if (n !== undefined) toast('success', `Updated ${n} mod(s)`); setUpdates(null); void load() }}>Update all</Button></>}>
        <div className="list">{updates?.map((u) => <div key={u.fileName} className="list-item"><span className="grow ellipsis">{u.fileName}</span><span className="muted">{u.currentVersion ?? 'current'}</span><Icon name="chevron" size={14} /><Badge tone="green">{u.newVersion}</Badge></div>)}</div>
      </Modal>
      <Modal open={!!issues} onClose={() => setIssues(null)} title="Compatibility check">
        {issues?.length === 0 ? <Empty icon="check" title="No problems found">Loaders, Minecraft versions, dependencies and declared incompatibilities all check out.</Empty> : (
          <div className="col gap-s">{issues?.map((i, k) => (
            <div key={k} className={`notice ${i.severity === 'error' ? 'error' : 'warn'}`}><Icon name="warning" /><div><strong>{i.fileName ?? 'Profile'}</strong><div>{i.message}</div></div></div>
          ))}</div>
        )}
      </Modal>
    </div>
  )
}
