import { useEffect, useState } from 'react'
import { api, attempt, fmtAgo, selectProfile, toast, updateSettings, useStore } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Badge, Button, Card, Confirm, Empty, Field, IconButton, Modal, Select, SkinHead } from '@/components/ui'
import { Icon } from '@/components/Icon'
import type { Friend, SavedServer } from '@shared/types'

export function FriendsPage() {
  const t = useT()
  const f = useStore((s) => s.friends)
  const accounts = useStore((s) => s.accounts)
  const profiles = useStore((s) => s.profiles)
  const selectedId = useStore((s) => s.selectedProfileId)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [servers, setServers] = useState<SavedServer[]>([])
  const [inviting, setInviting] = useState<Friend | null>(null)
  const [inviteAddr, setInviteAddr] = useState('')
  const [removing, setRemoving] = useState<Friend | null>(null)

  useEffect(() => { api.listServers().then(setServers).catch(() => {}) }, [])

  const joinAddress = async (address: string) => {
    const pid = selectedId ?? profiles[0]?.id
    if (!pid) return toast('error', 'Create a profile first.')
    // Save (or reuse) the server so status and history work, then launch.
    const existing = servers.find((s) => s.address.toLowerCase() === address.toLowerCase())
    const s = existing ?? await attempt(api.saveServer({ name: address, address }))
    if (s) { selectProfile(pid); await attempt(api.joinServer(s.id, pid)) }
  }

  if (!f.configured) {
    return (
      <div>
        <div className="page-head"><div><h1>{t('friends')}</h1><p>See who’s online, send friend requests and invite friends to servers.</p></div></div>
        <Card glow>
          <div className="col gap">
            <h3>Connect a friends server</h3>
            <p className="muted" style={{ margin: 0 }}>
              Friends need a small backend so launchers can find each other. NEE Launcher ships one: run <code>npm run friends-server</code> (or deploy <code>friends-server/server.mjs</code> to any Node host behind HTTPS) and paste its URL here. Everyone who should see each other uses the same URL.
              Accounts are verified through Mojang’s session server, the same check Minecraft servers use — your Minecraft token is never sent to the friends server.
            </p>
            <div className="row gap-s">
              <input className="input mono" placeholder="https://friends.your-domain.com" value={url} onChange={(e) => setUrl(e.target.value)} />
              <Button variant="primary" icon="wifi" onClick={() => { if (!/^https?:\/\/[^\s]+$/.test(url.trim())) return toast('error', 'Enter a full URL starting with https://'); void updateSettings({ friendsServerUrl: url.trim() }) }}>Connect</Button>
            </div>
          </div>
        </Card>
      </div>
    )
  }

  const incoming = f.requests.filter((r) => r.direction === 'incoming')
  const outgoing = f.requests.filter((r) => r.direction === 'outgoing')
  const sorted = [...f.friends].sort((a, b) => ['in-game', 'online', 'offline'].indexOf(a.presence.state) - ['in-game', 'online', 'offline'].indexOf(b.presence.state) || a.name.localeCompare(b.name))

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('friends')}</h1><p className="row gap-s"><span className={`dot ${f.connected ? 'dot-green' : 'dot-red'}`} />{f.connected ? 'Connected' : f.error ?? 'Connecting…'}</p></div>
        <div className="row gap-s">
          {!f.connected && <Button icon="refresh" onClick={() => attempt(api.friendsConnect())}>Reconnect</Button>}
          <form className="row gap-s" onSubmit={async (e) => { e.preventDefault(); if (!/^[A-Za-z0-9_]{2,16}$/.test(name)) return toast('error', 'Enter a valid Minecraft username'); await attempt(api.friendsAdd(name), `Friend request sent to ${name}`); setName('') }}>
            <input className="input" placeholder="Minecraft username" value={name} onChange={(e) => setName(e.target.value)} style={{ width: 210 }} disabled={!f.connected} />
            <Button variant="primary" icon="plus" disabled={!f.connected || !accounts.length}>Add friend</Button>
          </form>
        </div>
      </div>

      {f.invites.length > 0 && (
        <Card glow title={<><Icon name="send" size={16} /> Server invites</>} className="" >
          <div className="list">{f.invites.map((i) => (
            <div key={i.id} className="list-item">
              <SkinHead uuid={i.fromUuid} size={30} />
              <div className="grow"><span className="title">{i.fromName}</span> <span className="muted">invited you to</span> <span className="mono">{i.address}</span><br /><small className="dim">{fmtAgo(i.at)}</small></div>
              <Button onClick={() => attempt(api.friendsDismissInvite(i.id))}>Dismiss</Button>
              <Button variant="primary" icon="play" onClick={async () => { await joinAddress(i.address); void api.friendsDismissInvite(i.id) }}>Join</Button>
            </div>
          ))}</div>
        </Card>
      )}

      <div className="grid" style={{ gridTemplateColumns: '1fr 320px', marginTop: f.invites.length ? 16 : 0 }}>
        <Card title={`Friends (${f.friends.length})`}>
          {sorted.length === 0 ? <Empty icon="users" title="No friends yet">Add friends by their Minecraft username. They’ll see your request next time they open NEE Launcher.</Empty> : (
            <div className="list">{sorted.map((fr) => (
              <div key={fr.uuid} className="list-item">
                <SkinHead uuid={fr.uuid} size={36} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row gap-s"><span className="title">{fr.name}</span>
                    {fr.presence.state === 'in-game' ? <Badge>In game</Badge> : fr.presence.state === 'online' ? <Badge tone="green">Online</Badge> : <Badge tone="gray">Offline</Badge>}
                  </div>
                  <small className="muted ellipsis" style={{ display: 'block' }}>
                    {fr.presence.state === 'in-game' ? `Playing ${fr.presence.version ?? 'Minecraft'}${fr.presence.server ? ` on ${fr.presence.server}` : ' (singleplayer)'}` : fr.presence.state === 'online' ? 'In the launcher' : 'Offline'}
                    {fr.lastPlayedTogether ? ` · played together ${fmtAgo(fr.lastPlayedTogether)}` : ''}
                  </small>
                </div>
                {fr.presence.state === 'in-game' && fr.presence.server && <Button variant="primary" icon="play" onClick={() => joinAddress(fr.presence.server!)}>Join</Button>}
                <IconButton icon="send" title="Invite to a server" onClick={() => { setInviteAddr(servers[0]?.address ?? ''); setInviting(fr) }} />
                <IconButton icon="trash" title="Remove friend" danger onClick={() => setRemoving(fr)} />
              </div>
            ))}</div>
          )}
        </Card>
        <div className="col gap">
          <Card title={`Requests (${f.requests.length})`}>
            {f.requests.length === 0 ? <p className="muted" style={{ margin: 0 }}>No pending requests.</p> : (
              <div className="list">
                {incoming.map((r) => (
                  <div key={r.uuid} className="list-item"><SkinHead uuid={r.uuid} size={28} /><span className="grow title">{r.name}</span>
                    <IconButton icon="check" title="Accept" onClick={() => attempt(api.friendsRespond(r.uuid, true))} />
                    <IconButton icon="x" title="Decline" danger onClick={() => attempt(api.friendsRespond(r.uuid, false))} /></div>
                ))}
                {outgoing.map((r) => (
                  <div key={r.uuid} className="list-item"><SkinHead uuid={r.uuid} size={28} /><span className="grow"><span className="title">{r.name}</span><br /><small className="dim">Sent {fmtAgo(r.at)}</small></span>
                    <IconButton icon="x" title="Cancel request" onClick={() => attempt(api.friendsRemove(r.uuid))} /></div>
                ))}
              </div>
            )}
          </Card>
          <Card title="Recently played with">
            {f.recentlyPlayedWith.length === 0 ? <p className="muted" style={{ margin: 0 }}>Friends you play on the same server with will show up here.</p> : (
              <div className="list">{f.recentlyPlayedWith.slice(0, 8).map((r) => (
                <div key={r.uuid + r.at} className="list-item"><SkinHead uuid={r.uuid} size={28} /><div className="grow"><div className="title">{r.name}</div><small className="muted mono">{r.server} · {fmtAgo(r.at)}</small></div></div>
              ))}</div>
            )}
          </Card>
        </div>
      </div>

      <Modal open={!!inviting} onClose={() => setInviting(null)} title={`Invite ${inviting?.name ?? ''}`}
        footer={<><Button onClick={() => setInviting(null)}>Cancel</Button><Button variant="primary" icon="send" onClick={async () => { if (inviting && inviteAddr) { await attempt(api.friendsInvite(inviting.uuid, inviteAddr), 'Invite sent'); setInviting(null) } }}>Send invite</Button></>}>
        <div className="col gap">
          {servers.length > 0 && <Field label="Saved server"><Select value={inviteAddr} onChange={setInviteAddr} options={servers.map((s) => ({ value: s.address, label: `${s.name} (${s.address})` }))} /></Field>}
          <Field label="Or type an address"><input className="input mono" value={inviteAddr} onChange={(e) => setInviteAddr(e.target.value)} placeholder="play.example.com" /></Field>
        </div>
      </Modal>
      <Confirm open={!!removing} onClose={() => setRemoving(null)} danger title={`Remove ${removing?.name}?`} message="You’ll stop seeing each other’s status." confirmLabel="Remove friend"
        onConfirm={() => removing && attempt(api.friendsRemove(removing.uuid))} />
    </div>
  )
}
