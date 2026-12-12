import WebSocket from 'ws'
import { app } from 'electron'
import { join } from 'node:path'
import { JsonStore } from '../store'
import { settings } from '../settings'
import { activeAccount, getValidSession } from '../accounts'
import { encrypt, decrypt } from '../secure'
import { postJson, request } from '../http'
import { push, notify } from '../events'
import type { FriendsState, LaunchState } from '../../shared/types'

/**
 * Client for the NEE Friends server (friends-server/server.mjs).
 * Login uses Mojang's session "join" handshake: the Minecraft token only ever goes to Mojang.
 */
let ws: WebSocket | null = null
let retry = 0
let retryTimer: NodeJS.Timeout | null = null
let connectedFor: string | null = null
let presence: { state: 'online' | 'in-game'; version?: string; server?: string } = { state: 'online' }
const state: FriendsState = { configured: false, connected: false, friends: [], requests: [], invites: [], recentlyPlayedWith: [] }
let knownIncoming = new Set<string>()

let tokens: JsonStore<Record<string, string>> | null = null
const tok = () => (tokens ??= new JsonStore<Record<string, string>>(join(app.getPath('userData'), 'friends-sessions.json'), {}))

const base = () => settings.get().friendsServerUrl.trim().replace(/\/+$/, '')
const emit = () => push({ type: 'friends', state: { ...state } })

export function friendsState(): FriendsState { state.configured = !!base(); return { ...state } }

async function sessionToken(force = false): Promise<string> {
  const acc = activeAccount()
  if (!acc) throw new Error('Sign in with a Microsoft account to use friends.')
  const key = `${base()}|${acc.id}`
  const stored = tok().get()[key]
  if (stored && !force) { const t = decrypt(stored); if (t) return t }
  const mc = await getValidSession()
  const { serverId } = await postJson<{ serverId: string }>(`${base()}/auth/challenge`, { name: mc.name })
  const join = await request('https://sessionserver.mojang.com/session/minecraft/join', {
    method: 'POST', retries: 0, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessToken: mc.accessToken, selectedProfile: mc.uuid, serverId })
  })
  if (join.status !== 204) throw new Error(`Mojang session join failed (${join.status}).`)
  const v = await postJson<{ token: string }>(`${base()}/auth/verify`, { name: mc.name })
  const enc = encrypt(v.token)
  if (enc) tok().update((d) => { d[key] = enc })
  return v.token
}

export async function connectFriends(force = false): Promise<void> {
  state.configured = !!base()
  if (!state.configured) { state.error = undefined; emit(); return }
  const acc = activeAccount()
  if (!acc) { state.error = 'Sign in to use friends.'; emit(); return }
  if (ws && connectedFor === acc.id && !force) return
  disconnect()
  try {
    const token = await sessionToken(force)
    const url = base().replace(/^http/, 'ws') + '/ws'
    const sock = new WebSocket(url, { headers: { Authorization: `Bearer ${token}` }, maxPayload: 1 << 20 })
    ws = sock
    connectedFor = acc.id
    sock.on('open', () => { retry = 0; state.connected = true; state.error = undefined; emit(); send({ t: 'presence', ...presence }) })
    sock.on('message', (raw) => {
      let m: Record<string, unknown>
      try { m = JSON.parse(raw.toString()) } catch { return }
      if (m.t === 'state') {
        state.friends = m.friends as FriendsState['friends']
        state.requests = m.requests as FriendsState['requests']
        const prevInvites = new Set(state.invites.map((i) => i.id))
        state.invites = m.invites as FriendsState['invites']
        state.recentlyPlayedWith = m.recent as FriendsState['recentlyPlayedWith']
        if (settings.get().notifyFriends) {
          for (const r of state.requests) if (r.direction === 'incoming' && !knownIncoming.has(r.uuid)) notify('Friend request', `${r.name} wants to be your friend`)
          for (const i of state.invites) if (!prevInvites.has(i.id)) notify('Server invite', `${i.fromName} invited you to ${i.address}`)
        }
        knownIncoming = new Set(state.requests.filter((r) => r.direction === 'incoming').map((r) => r.uuid))
        emit()
      } else if (m.t === 'error') push({ type: 'toast', level: 'error', message: String(m.message) })
    })
    sock.on('close', (code) => {
      state.connected = false; emit()
      if (ws !== sock) return
      ws = null
      if (code === 4001) { // stale session → redo the Mojang handshake once
        tok().update((d) => { delete d[`${base()}|${acc.id}`] })
        if (retry++ < 1) { void connectFriends(true); return }
      }
      scheduleReconnect()
    })
    sock.on('error', (e) => { state.error = `Friends server: ${e.message}`; emit() })
  } catch (e) {
    state.connected = false
    state.error = (e as Error).message
    emit()
    scheduleReconnect()
  }
}

function scheduleReconnect() {
  if (retryTimer || !base()) return
  const delay = Math.min(60_000, 2000 * 2 ** Math.min(retry++, 5))
  retryTimer = setTimeout(() => { retryTimer = null; void connectFriends() }, delay)
}

export function disconnect() {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
  const s = ws; ws = null; connectedFor = null
  s?.close()
  state.connected = false
}

function send(m: Record<string, unknown>) {
  if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('Not connected to the friends server.')
  ws.send(JSON.stringify(m))
}

export const friendsAdd = (name: string) => send({ t: 'add', name: name.trim() })
export const friendsRemove = (uuid: string) => send({ t: 'remove', uuid })
export const friendsRespond = (uuid: string, accept: boolean) => send({ t: 'respond', uuid, accept })
export const friendsInvite = (uuid: string, address: string) => send({ t: 'invite', uuid, address })
export const friendsDismissInvite = (id: string) => send({ t: 'dismiss', id })

/** Called by the launcher whenever a game starts/stops. */
export function onLaunchState(s: LaunchState, version: string, server?: string) {
  if (s.stage === 'running') presence = { state: 'in-game', version, server }
  else if (s.stage === 'exited' || s.stage === 'error') presence = { state: 'online' }
  else return
  try { send({ t: 'presence', ...presence }) } catch { /* offline */ }
}
