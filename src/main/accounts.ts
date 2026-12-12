import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { JsonStore } from './store'
import { encrypt, decrypt } from './secure'
import { settings } from './settings'
import { exchangeCode, interactiveLogin, minecraftLogin, refreshMs, type McSession } from './auth/microsoft'
import { push } from './events'
import { paths } from './paths'
import { request } from './http'
import type { AccountPublic } from '../shared/types'

interface StoredAccount {
  id: string
  name: string
  xuid: string
  skinUrl?: string
  skinModel?: 'classic' | 'slim'
  capeUrl?: string
  refreshTokenEnc?: string // encrypted with OS keychain — never plain text
  active: boolean
}

let store: JsonStore<StoredAccount[]> | null = null
const st = () => (store ??= new JsonStore<StoredAccount[]>(join(app.getPath('userData'), 'accounts.json'), []))

// Live Minecraft sessions are kept only in memory.
const sessions = new Map<string, McSession>()
// If OS encryption is unavailable we keep refresh tokens in memory only (user re-logs next start).
const memRefresh = new Map<string, string>()

function toPublic(a: StoredAccount): AccountPublic {
  return {
    id: a.id, name: a.name, skinUrl: a.skinUrl, capeUrl: a.capeUrl, skinModel: a.skinModel, active: a.active,
    needsRelogin: !a.refreshTokenEnc && !memRefresh.has(a.id) && !sessions.has(a.id)
  }
}

export function listAccounts(): AccountPublic[] { return st().get().map(toPublic) }
const broadcast = () => push({ type: 'accounts', accounts: listAccounts() })

function clientId(): string {
  const id = settings.get().msClientId.trim()
  if (!id) throw new Error('No Microsoft application (client) ID set. Add yours in Settings → Accounts (see README: "Microsoft login setup").')
  return id
}

function saveSession(s: McSession, refreshToken: string): void {
  sessions.set(s.uuid, s)
  const enc = encrypt(refreshToken)
  if (!enc) memRefresh.set(s.uuid, refreshToken)
  st().update((list) => {
    const others = list.filter((a) => a.id !== s.uuid).map((a) => ({ ...a, active: false }))
    return [...others, {
      id: s.uuid, name: s.name, xuid: s.xuid, skinUrl: s.skinUrl, skinModel: s.skinModel, capeUrl: s.capeUrl,
      refreshTokenEnc: enc ?? undefined, active: true
    }]
  })
}

export async function loginMicrosoft(parent?: BrowserWindow): Promise<AccountPublic> {
  const id = clientId()
  const { code, verifier } = await interactiveLogin(id, parent)
  const ms = await exchangeCode(id, code, verifier)
  const mc = await minecraftLogin(ms.accessToken)
  saveSession(mc, ms.refreshToken)
  broadcast()
  return toPublic(st().get().find((a) => a.id === mc.uuid)!)
}

export function removeAccount(id: string): void {
  sessions.delete(id); memRefresh.delete(id)
  st().update((list) => {
    const next = list.filter((a) => a.id !== id)
    if (next.length && !next.some((a) => a.active)) next[0].active = true
    return next
  })
  broadcast()
}

export function setActiveAccount(id: string): void {
  st().update((list) => list.map((a) => ({ ...a, active: a.id === id })))
  broadcast()
}

export function activeAccount(): StoredAccount | undefined {
  return st().get().find((a) => a.active) ?? st().get()[0]
}

/** Returns a valid Minecraft session for the active account, refreshing tokens when needed. */
export async function getValidSession(): Promise<McSession> {
  const acc = activeAccount()
  if (!acc) throw new Error('Add a Microsoft account before playing (Accounts → Add account).')
  const cached = sessions.get(acc.id)
  if (cached && cached.expiresAt - Date.now() > 10 * 60 * 1000) return cached

  const refresh = acc.refreshTokenEnc ? decrypt(acc.refreshTokenEnc) : memRefresh.get(acc.id)
  if (!refresh) throw new Error(`Your session for ${acc.name} expired. Remove and re-add the account to sign in again.`)
  let ms
  try { ms = await refreshMs(clientId(), refresh) } catch (e) {
    throw new Error(`Could not refresh the Microsoft session for ${acc.name}: ${(e as Error).message}. Please sign in again.`)
  }
  const mc = await minecraftLogin(ms.accessToken)
  if (mc.uuid !== acc.id) throw new Error('Signed-in account does not match the selected profile.')
  saveSession(mc, ms.refreshToken)
  broadcast()
  return mc
}

/** Fetch a skin PNG (cached on disk) and return it as a data URL for the renderer. */
export async function getSkinDataUrl(uuid: string): Promise<{ dataUrl: string; model: 'classic' | 'slim' } | null> {
  let url: string | undefined
  let model: 'classic' | 'slim' = 'classic'
  const acc = st().get().find((a) => a.id === uuid)
  if (acc?.skinUrl) { url = acc.skinUrl; model = acc.skinModel ?? 'classic' }
  else {
    // Other players (friends): public session server profile.
    try {
      const r = await request(`https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`)
      if (r.ok) {
        const p = (await r.json()) as { properties: { name: string; value: string }[] }
        const tex = JSON.parse(Buffer.from(p.properties.find((x) => x.name === 'textures')!.value, 'base64').toString())
        url = tex.textures?.SKIN?.url
        model = tex.textures?.SKIN?.metadata?.model === 'slim' ? 'slim' : 'classic'
      }
    } catch { /* offline */ }
  }
  if (!url || !/^https?:\/\/textures\.minecraft\.net\//.test(url)) return null
  const dir = join(paths.cache(), 'skins'); mkdirSync(dir, { recursive: true })
  const file = join(dir, url.split('/').pop()! + '.png')
  let buf: Buffer
  if (existsSync(file)) buf = readFileSync(file)
  else {
    const r = await request(url)
    if (!r.ok) return null
    buf = Buffer.from(await r.arrayBuffer())
    writeFileSync(file, buf)
  }
  return { dataUrl: 'data:image/png;base64,' + buf.toString('base64'), model }
}
