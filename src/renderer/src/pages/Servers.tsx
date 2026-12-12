import { useCallback, useEffect, useState } from 'react'
import { api, attempt, fmtAgo, loaderLabel, toast, useStore } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Badge, Button, Card, Confirm, Empty, Field, IconButton, McText, Modal, Select, Spinner } from '@/components/ui'
import { Icon } from '@/components/Icon'
import type { SavedServer, ServerStatus } from '@shared/types'

export function PingBars({ ms }: { ms?: number }) {
  const bars = ms === undefined ? 0 : ms < 80 ? 5 : ms < 150 ? 4 : ms < 250 ? 3 : ms < 500 ? 2 : 1
  return <span className={`ping-bars ${bars <= 2 ? 'bad' : bars === 3 ? 'mid' : ''}`} title={ms !== undefined ? `${ms} ms` : 'Offline'}>{[4, 6, 8, 11, 14].map((h, i) => <i key={i} className={i < bars ? 'on' : ''} style={{ height: h }} />)}</span>
}

export function ServersPage() {
  const t = useT()
  const profiles = useStore((s) => s.profiles)
  const selectedId = useStore((s) => s.selectedProfileId)
  const [servers, setServers] = useState<SavedServer[] | null>(null)
  const [status, setStatus] = useState<Record<string, ServerStatus | 'loading'>>({})
  const [edit, setEdit] = useState<Partial<SavedServer> | null>(null)
  const [removing, setRemoving] = useState<SavedServer | null>(null)
  const [joining, setJoining] = useState<SavedServer | null>(null)
  const [joinProfile, setJoinProfile] = useState('')

  const pingOne = useCallback((s: SavedServer) => {
    setStatus((p) => ({ ...p, [s.id]: 'loading' }))
    api.pingServer(s.address).then((st) => setStatus((p) => ({ ...p, [s.id]: st }))).catch((e) => setStatus((p) => ({ ...p, [s.id]: { online: false, error: String(e.message), checkedAt: Date.now() } })))
  }, [])
  const load = useCallback(async (ping = true) => {
    const list = await api.listServers()
    setServers(list)
    if (ping) list.forEach(pingOne)
  }, [pingOne])
  useEffect(() => { void load() }, [load])

  async function save() {
    if (!edit?.address) return toast('error', 'Enter the server address.')
    const s = await attempt(api.saveServer({ ...edit, name: edit.name || edit.address, address: edit.address } as SavedServer), 'Server saved')
    if (s) { setEdit(null); await load(false); pingOne(s) }
  }
  async function join(s: SavedServer, profileId: string) {
    setJoining(null)
    await attempt(api.joinServer(s.id, profileId))
    void load(false)
  }
  const startJoin = (s: SavedServer) => {
    const pid = s.profileId && profiles.some((p) => p.id === s.profileId) ? s.profileId : selectedId ?? profiles[0]?.id
    if (!pid) return toast('error', 'Create a profile first.')
    setJoinProfile(pid); setJoining(s)
  }

  const recent = (servers ?? []).filter((s) => s.lastJoined).sort((a, b) => (b.lastJoined ?? 0) - (a.lastJoined ?? 0)).slice(0, 5)

  const card = (s: SavedServer) => {
    const st = status[s.id]
    const loading = st === 'loading' || st === undefined
    const ok = !loading && (st as ServerStatus).online
    const info = !loading ? (st as ServerStatus) : undefined
    return (
      <Card key={s.id} className="server-card">
        {info?.favicon ? <img className="server-icon" src={info.favicon} alt="" /> : <div className="server-icon"><Icon name="server" size={26} /></div>}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row gap-s">
            <h3 className="ellipsis" style={{ fontSize: 16 }}>{s.name}</h3>
            {loading ? <Spinner size={12} /> : ok ? <Badge tone="green">Online</Badge> : <Badge tone="red">Offline</Badge>}
            {info?.versionName && <Badge tone="gray">{info.versionName.slice(0, 24)}</Badge>}
          </div>
          <div className="muted mono" style={{ fontSize: 12 }}>{s.address}{s.lastJoined ? ` · joined ${fmtAgo(s.lastJoined)}` : ''}</div>
          <div style={{ marginTop: 4, minHeight: 20 }} className="ellipsis">{ok ? <McText text={(info!.motd ?? '').split('\n').slice(0, 2).join('  ')} /> : info?.error ? <span className="dim" style={{ fontSize: 12.5 }}>{info.error}</span> : null}</div>
        </div>
        <div className="col" style={{ alignItems: 'flex-end', gap: 6, minWidth: 110 }}>
          <div className="row gap-s"><PingBars ms={ok ? info!.pingMs : undefined} /><span className="muted" style={{ fontSize: 12 }}>{ok ? `${info!.pingMs} ms` : '—'}</span></div>
          <span style={{ fontSize: 13, fontWeight: 600 }} title={info?.playerSample?.join(', ')}>{ok ? `${info!.playersOnline ?? 0} / ${info!.playersMax ?? 0}` : '— / —'} <span className="muted" style={{ fontWeight: 400 }}>players</span></span>
        </div>
        <div className="row gap-s">
          <IconButton icon={s.favorite ? 'star-fill' : 'star'} title={s.favorite ? 'Unfavorite' : 'Favorite'} active={s.favorite} onClick={async () => { await attempt(api.saveServer({ ...s, favorite: !s.favorite })); void load(false) }} />
          <IconButton icon="refresh" title="Refresh status" onClick={() => pingOne(s)} />
          <IconButton icon="edit" title="Edit" onClick={() => setEdit(s)} />
          <IconButton icon="trash" title="Remove" danger onClick={() => setRemoving(s)} />
          <Button variant="primary" icon="play" onClick={() => startJoin(s)}>Join</Button>
        </div>
      </Card>
    )
  }

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('servers')}</h1><p>Live status straight from each server (Server List Ping). One click launches Minecraft and connects.</p></div>
        <div className="row gap-s"><Button icon="refresh" onClick={() => servers?.forEach(pingOne)}>Refresh all</Button><Button variant="primary" icon="plus" onClick={() => setEdit({ name: '', address: '' })}>Add server</Button></div>
      </div>
      {servers === null ? <Spinner /> : servers.length === 0 ? <Card><Empty icon="server" title="No servers saved">Add a server address to see its status and join in one click.</Empty></Card> : (
        <>
          {servers.some((s) => s.favorite) && <><div className="section-title" style={{ marginTop: 0 }}>Favorites</div><div className="col gap">{servers.filter((s) => s.favorite).map(card)}</div></>}
          {recent.length > 0 && <><div className="section-title">Recently joined</div><div className="col gap">{recent.filter((s) => !s.favorite).map(card)}</div></>}
          {servers.some((s) => !s.favorite && !recent.includes(s)) && <><div className="section-title">All servers</div>
          <div className="col gap">{servers.filter((s) => !s.favorite && !recent.includes(s)).map(card)}</div></>}
        </>
      )}

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit server' : 'Add server'}
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" icon="check" onClick={save}>Save</Button></>}>
        <div className="col gap">
          <Field label="Name"><input className="input" value={edit?.name ?? ''} maxLength={40} placeholder="NEE SMP" onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Address" hint="Domain or IP, with :port if it isn't 25565."><input className="input mono" value={edit?.address ?? ''} placeholder="play.example.com" onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
          {profiles.length > 0 && <Field label="Default profile" hint="Used for one-click joining.">
            <Select value={edit?.profileId ?? ''} onChange={(v) => setEdit({ ...edit, profileId: v || undefined })} options={[{ value: '', label: 'Currently selected profile' }, ...profiles.map((p) => ({ value: p.id, label: `${p.name} (${p.mcVersion})` }))]} />
          </Field>}
        </div>
      </Modal>
      <Modal open={!!joining} onClose={() => setJoining(null)} title={`Join ${joining?.name ?? ''}`}
        footer={<><Button onClick={() => setJoining(null)}>Cancel</Button><Button variant="primary" icon="play" onClick={() => joining && join(joining, joinProfile)}>Launch & join</Button></>}>
        <Field label="Profile" hint={(() => { const st = joining && status[joining.id]; return st && st !== 'loading' && st.versionName ? `Server reports version: ${st.versionName}` : undefined })()}>
          <Select value={joinProfile} onChange={setJoinProfile} options={profiles.map((p) => ({ value: p.id, label: `${p.name} — ${p.mcVersion} ${loaderLabel[p.loader]}` }))} />
        </Field>
      </Modal>
      <Confirm open={!!removing} onClose={() => setRemoving(null)} danger title={`Remove ${removing?.name}?`} message="The server will be removed from your list." confirmLabel="Remove"
        onConfirm={async () => { if (removing) { await attempt(api.removeServer(removing.id)); void load(false) } }} />
    </div>
  )
}
