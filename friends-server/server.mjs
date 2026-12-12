// NEE Launcher Friends Server
// Run: node friends-server/server.mjs   (env: PORT=8787, DATA_FILE=./friends-data.json)
// Put it behind HTTPS (Caddy/nginx/Cloudflare) in production and set the URL in the launcher: Settings → Friends.
//
// Identity is verified the same way Minecraft servers do it: the launcher calls Mojang's
// session server "join" with its own token, and this server asks Mojang "hasJoined".
// Minecraft access tokens are NEVER sent to this server.

import http from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { WebSocketServer } from 'ws'

const PORT = Number(process.env.PORT || 8787)
const DATA_FILE = process.env.DATA_FILE || new URL('./friends-data.json', import.meta.url).pathname
const SESSION_TTL = 30 * 24 * 3600 * 1000
const MAX_FRIENDS = 200

// ---------- storage ----------
let db = { users: {}, sessions: {} }
if (existsSync(DATA_FILE)) { try { db = JSON.parse(readFileSync(DATA_FILE, 'utf8')) } catch (e) { console.error('Could not read data file', e) } }
let saveTimer = null
function save() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    writeFileSync(DATA_FILE + '.tmp', JSON.stringify(db))
    renameSync(DATA_FILE + '.tmp', DATA_FILE)
  }, 500)
}
const user = (uuid, name) => {
  db.users[uuid] ??= { name, friends: [], incoming: [], outgoing: [], recent: [] }
  if (name) db.users[uuid].name = name
  return db.users[uuid]
}
const sha = (s) => createHash('sha256').update(s).digest('hex')

// ---------- helpers ----------
const challenges = new Map() // name(lower) -> { serverId, exp }
const rate = new Map() // ip -> { n, reset }
function limited(ip, max = 30) {
  const now = Date.now()
  const r = rate.get(ip) ?? { n: 0, reset: now + 60_000 }
  if (now > r.reset) { r.n = 0; r.reset = now + 60_000 }
  r.n++; rate.set(ip, r)
  return r.n > max
}
function body(req) {
  return new Promise((res, rej) => {
    let d = ''
    req.on('data', (c) => { d += c; if (d.length > 4096) { rej(new Error('too large')); req.destroy() } })
    req.on('end', () => { try { res(JSON.parse(d || '{}')) } catch { rej(new Error('bad json')) } })
  })
}
function send(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)) }
const validName = (n) => typeof n === 'string' && /^[A-Za-z0-9_]{2,16}$/.test(n)

async function lookupUuid(name) {
  const r = await fetch(`https://api.minecraftservices.com/minecraft/profile/lookup/name/${encodeURIComponent(name)}`)
  if (!r.ok) return null
  const j = await r.json()
  return { uuid: j.id, name: j.name }
}

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress ?? ''
  if (limited(ip)) return send(res, 429, { error: 'Too many requests' })
  try {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, users: Object.keys(db.users).length })
    if (req.method === 'POST' && req.url === '/auth/challenge') {
      const { name } = await body(req)
      if (!validName(name)) return send(res, 400, { error: 'Invalid name' })
      const serverId = randomBytes(20).toString('hex')
      challenges.set(name.toLowerCase(), { serverId, exp: Date.now() + 60_000 })
      return send(res, 200, { serverId })
    }
    if (req.method === 'POST' && req.url === '/auth/verify') {
      const { name } = await body(req)
      const c = validName(name) && challenges.get(name.toLowerCase())
      if (!c || c.exp < Date.now()) return send(res, 400, { error: 'Challenge expired' })
      challenges.delete(name.toLowerCase())
      const r = await fetch(`https://sessionserver.mojang.com/session/minecraft/hasJoined?username=${encodeURIComponent(name)}&serverId=${c.serverId}`)
      if (r.status !== 200) return send(res, 401, { error: 'Mojang could not verify this account' })
      const prof = await r.json()
      user(prof.id, prof.name)
      const token = randomBytes(32).toString('hex')
      db.sessions[sha(token)] = { uuid: prof.id, created: Date.now() }
      save()
      return send(res, 200, { token, uuid: prof.id, name: prof.name })
    }
    send(res, 404, { error: 'Not found' })
  } catch (e) { send(res, 400, { error: String(e.message || e) }) }
})

// ---------- WebSocket ----------
const sockets = new Map() // uuid -> Set<ws>
const presence = new Map() // uuid -> { state, version, server, since }
const invites = new Map() // uuid -> invite[]

function stateFor(uuid) {
  const u = db.users[uuid]
  const name = (id) => db.users[id]?.name ?? id
  return {
    t: 'state',
    friends: u.friends.map((id) => ({ uuid: id, name: name(id), presence: presence.get(id) ?? { state: 'offline' }, lastPlayedTogether: u.recent.find((r) => r.uuid === id)?.at })),
    requests: [...u.incoming.map((r) => ({ uuid: r.uuid, name: name(r.uuid), direction: 'incoming', at: r.at })), ...u.outgoing.map((r) => ({ uuid: r.uuid, name: name(r.uuid), direction: 'outgoing', at: r.at }))],
    invites: invites.get(uuid) ?? [],
    recent: u.recent.slice(0, 20).map((r) => ({ ...r, name: name(r.uuid) }))
  }
}
function pushState(uuid) { for (const ws of sockets.get(uuid) ?? []) ws.send(JSON.stringify(stateFor(uuid))) }
function pushToFriends(uuid) { for (const f of db.users[uuid]?.friends ?? []) pushState(f) }

function recordPlayedTogether(uuid) {
  const me = presence.get(uuid)
  if (!me?.server) return
  for (const f of db.users[uuid].friends) {
    const p = presence.get(f)
    if (p?.state === 'in-game' && p.server === me.server) {
      for (const [a, b] of [[uuid, f], [f, uuid]]) {
        const u = db.users[a]
        u.recent = [{ uuid: b, at: Date.now(), server: me.server }, ...u.recent.filter((r) => r.uuid !== b)].slice(0, 50)
      }
      save()
    }
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 })
wss.on('connection', (ws, req) => {
  const auth = req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? ''
  const sess = db.sessions[sha(auth)]
  if (!sess || Date.now() - sess.created > SESSION_TTL) { ws.close(4001, 'unauthorized'); return }
  const uuid = sess.uuid
  if (!sockets.has(uuid)) sockets.set(uuid, new Set())
  sockets.get(uuid).add(ws)
  presence.set(uuid, presence.get(uuid) ?? { state: 'online', since: Date.now() })
  pushState(uuid); pushToFriends(uuid)
  let msgs = 0
  const resetT = setInterval(() => { msgs = 0 }, 10_000)

  ws.on('message', async (raw) => {
    if (++msgs > 40) return ws.send(JSON.stringify({ t: 'error', message: 'Slow down' }))
    let m
    try { m = JSON.parse(raw.toString()) } catch { return }
    const me = db.users[uuid]
    const err = (message) => ws.send(JSON.stringify({ t: 'error', message }))
    try {
      switch (m.t) {
        case 'presence': {
          const state = m.state === 'in-game' ? 'in-game' : 'online'
          const srv = typeof m.server === 'string' ? m.server.toLowerCase().slice(0, 255) : undefined
          presence.set(uuid, { state, version: typeof m.version === 'string' ? m.version.slice(0, 40) : undefined, server: state === 'in-game' ? srv : undefined, since: Date.now() })
          if (state === 'in-game') recordPlayedTogether(uuid)
          pushToFriends(uuid); pushState(uuid)
          break
        }
        case 'add': {
          if (!validName(m.name)) return err('Invalid username')
          const target = await lookupUuid(m.name)
          if (!target) return err(`No Minecraft player named ${m.name}`)
          if (target.uuid === uuid) return err('You cannot add yourself')
          if (me.friends.includes(target.uuid)) return err('Already friends')
          if (me.friends.length >= MAX_FRIENDS) return err('Friend limit reached')
          const t = user(target.uuid, target.name)
          if (me.incoming.some((r) => r.uuid === target.uuid)) { // they already asked → accept
            me.incoming = me.incoming.filter((r) => r.uuid !== target.uuid)
            t.outgoing = t.outgoing.filter((r) => r.uuid !== uuid)
            me.friends.push(target.uuid); t.friends.push(uuid)
          } else if (!me.outgoing.some((r) => r.uuid === target.uuid)) {
            me.outgoing.push({ uuid: target.uuid, at: Date.now() })
            t.incoming.push({ uuid, at: Date.now() })
          }
          save(); pushState(uuid); pushState(target.uuid)
          break
        }
        case 'respond': {
          const t = db.users[m.uuid]
          if (!t || !me.incoming.some((r) => r.uuid === m.uuid)) return err('No such request')
          me.incoming = me.incoming.filter((r) => r.uuid !== m.uuid)
          t.outgoing = t.outgoing.filter((r) => r.uuid !== uuid)
          if (m.accept) { me.friends.push(m.uuid); t.friends.push(uuid) }
          save(); pushState(uuid); pushState(m.uuid)
          break
        }
        case 'remove': {
          const t = db.users[m.uuid]
          me.friends = me.friends.filter((f) => f !== m.uuid)
          me.outgoing = me.outgoing.filter((r) => r.uuid !== m.uuid)
          if (t) { t.friends = t.friends.filter((f) => f !== uuid); t.incoming = t.incoming.filter((r) => r.uuid !== uuid) }
          save(); pushState(uuid); if (t) pushState(m.uuid)
          break
        }
        case 'invite': {
          if (!me.friends.includes(m.uuid)) return err('You can only invite friends')
          if (typeof m.address !== 'string' || !/^[A-Za-z0-9.\-_[\]:]{1,255}$/.test(m.address)) return err('Invalid address')
          const inv = { id: randomBytes(8).toString('hex'), fromUuid: uuid, fromName: me.name, address: m.address, at: Date.now() }
          const list = [inv, ...(invites.get(m.uuid) ?? [])].slice(0, 10)
          invites.set(m.uuid, list)
          pushState(m.uuid)
          break
        }
        case 'dismiss': {
          invites.set(uuid, (invites.get(uuid) ?? []).filter((i) => i.id !== m.id))
          pushState(uuid)
          break
        }
      }
    } catch (e) { err(String(e.message || e)) }
  })

  ws.on('close', () => {
    clearInterval(resetT)
    const set = sockets.get(uuid)
    set?.delete(ws)
    if (!set?.size) { sockets.delete(uuid); presence.delete(uuid); pushToFriends(uuid) }
  })
})

server.listen(PORT, () => console.log(`NEE Friends server listening on :${PORT}`))
