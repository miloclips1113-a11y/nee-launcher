import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { JsonStore } from '../store'
import { chatToLegacy, ping, resolveSrv } from './slp'
import { parseAddress } from '../minecraft/launch'
import type { SavedServer, ServerStatus } from '../../shared/types'

let store: JsonStore<SavedServer[]> | null = null
const st = () => (store ??= new JsonStore<SavedServer[]>(join(app.getPath('userData'), 'servers.json'), []))

export const listServers = () => [...st().get()].sort((a, b) => Number(b.favorite) - Number(a.favorite) || (b.lastJoined ?? 0) - (a.lastJoined ?? 0) || a.name.localeCompare(b.name))

function validAddress(a: string): string {
  const t = a.trim()
  if (!/^[A-Za-z0-9.\-_[\]:]+$/.test(t) || t.length > 255) throw new Error('Enter a valid server address, like play.example.com or 1.2.3.4:25565')
  const { port } = parseAddress(t)
  if (!(port > 0 && port < 65536)) throw new Error('Port must be between 1 and 65535')
  return t
}

export function saveServer(s: Partial<SavedServer> & { name: string; address: string }): SavedServer {
  const address = validAddress(s.address)
  const name = s.name.trim().slice(0, 40) || address
  let saved!: SavedServer
  st().update((list) => {
    const existing = s.id ? list.find((x) => x.id === s.id) : undefined
    saved = { favorite: false, added: Date.now(), ...existing, ...s, id: existing?.id ?? randomUUID(), name, address } as SavedServer
    return existing ? list.map((x) => (x.id === saved.id ? saved : x)) : [...list, saved]
  })
  return saved
}
export function removeServer(id: string) { st().update((l) => l.filter((x) => x.id !== id)) }
export function getServer(id: string): SavedServer {
  const s = st().get().find((x) => x.id === id)
  if (!s) throw new Error('Server not found')
  return s
}
export function markJoined(id: string, profileId: string) {
  st().update((l) => l.map((x) => (x.id === id ? { ...x, lastJoined: Date.now(), profileId } : x)))
}

export async function pingServer(address: string): Promise<ServerStatus> {
  const { host, port } = parseAddress(validAddress(address))
  const target = await resolveSrv(host, port)
  try {
    const { status, latency } = await ping(target.host, target.port)
    return {
      online: true, pingMs: latency, versionName: status.version?.name, protocol: status.version?.protocol,
      playersOnline: status.players?.online, playersMax: status.players?.max,
      playerSample: status.players?.sample?.map((p) => p.name).filter((n) => !n.includes('§')).slice(0, 12),
      motd: chatToLegacy(status.description), favicon: status.favicon?.startsWith('data:image/png;base64,') ? status.favicon : undefined,
      checkedAt: Date.now()
    }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    const msg = code === 'ENOTFOUND' ? 'Unknown host' : code === 'ECONNREFUSED' ? 'Connection refused' : (e as Error).message
    return { online: false, error: msg, checkedAt: Date.now() }
  }
}
