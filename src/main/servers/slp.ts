import net from 'node:net'
import dns from 'node:dns/promises'

/**
 * Minecraft Server List Ping (https://minecraft.wiki/w/Java_Edition_protocol/Server_List_Ping).
 * Real status from the server itself — never fabricated.
 */
export function writeVarInt(n: number): Buffer {
  const bytes: number[] = []
  let v = n >>> 0
  do {
    let b = v & 0x7f
    v >>>= 7
    if (v !== 0) b |= 0x80
    bytes.push(b)
  } while (v !== 0)
  return Buffer.from(bytes)
}

export function readVarInt(buf: Buffer, offset: number): { value: number; size: number } | null {
  let value = 0, size = 0, b: number
  do {
    if (offset + size >= buf.length) return null
    b = buf[offset + size]
    value |= (b & 0x7f) << (7 * size)
    size++
    if (size > 5) throw new Error('VarInt too big')
  } while (b & 0x80)
  return { value: value | 0, size }
}

const str = (s: string) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([writeVarInt(b.length), b]) }
const packet = (id: number, payload: Buffer) => { const body = Buffer.concat([writeVarInt(id), payload]); return Buffer.concat([writeVarInt(body.length), body]) }

export interface RawStatus {
  version?: { name: string; protocol: number }
  players?: { online: number; max: number; sample?: { name: string; id: string }[] }
  description?: unknown
  favicon?: string
}

export async function resolveSrv(host: string, port: number): Promise<{ host: string; port: number }> {
  if (port !== 25565 || net.isIP(host)) return { host, port }
  try {
    const recs = await dns.resolveSrv(`_minecraft._tcp.${host}`)
    if (recs.length) { recs.sort((a, b) => a.priority - b.priority || b.weight - a.weight); return { host: recs[0].name, port: recs[0].port } }
  } catch { /* no SRV record */ }
  return { host, port }
}

export function ping(host: string, port: number, timeoutMs = 6000): Promise<{ status: RawStatus; latency: number }> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port })
    let buf = Buffer.alloc(0)
    let status: RawStatus | null = null
    let sentAt = 0
    const fail = (e: Error) => { sock.destroy(); reject(e) }
    const timer = setTimeout(() => fail(new Error('Timed out')), timeoutMs)
    sock.on('error', (e) => { clearTimeout(timer); fail(e) })
    sock.on('connect', () => {
      const port16 = Buffer.alloc(2); port16.writeUInt16BE(port)
      sock.write(packet(0x00, Buffer.concat([writeVarInt(767), str(host), port16, writeVarInt(1)])))
      sock.write(packet(0x00, Buffer.alloc(0)))
    })
    sock.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      for (;;) {
        const len = readVarInt(buf, 0)
        if (!len || buf.length < len.size + len.value) return
        const body = buf.subarray(len.size, len.size + len.value)
        buf = buf.subarray(len.size + len.value)
        const id = readVarInt(body, 0)!
        if (id.value === 0x00 && !status) {
          const sl = readVarInt(body, id.size)!
          const json = body.subarray(id.size + sl.size, id.size + sl.size + sl.value).toString('utf8')
          try { status = JSON.parse(json) } catch { clearTimeout(timer); fail(new Error('Invalid status response')); return }
          const payload = Buffer.alloc(8); payload.writeBigInt64BE(BigInt(Date.now()))
          sentAt = performance.now()
          sock.write(packet(0x01, payload))
        } else if (id.value === 0x01 && status) {
          clearTimeout(timer)
          const latency = Math.round(performance.now() - sentAt)
          sock.end()
          resolve({ status, latency })
          return
        }
      }
    })
    sock.on('close', () => {
      // Some servers close before answering the ping; still report status without latency.
      if (status && sentAt) { clearTimeout(timer); resolve({ status, latency: Math.round(performance.now() - sentAt) }) }
    })
  })
}

const COLORS: Record<string, string> = {
  black: '0', dark_blue: '1', dark_green: '2', dark_aqua: '3', dark_red: '4', dark_purple: '5', gold: '6', gray: '7',
  dark_gray: '8', blue: '9', green: 'a', aqua: 'b', red: 'c', light_purple: 'd', yellow: 'e', white: 'f'
}

/** Flatten a chat component (or legacy string) into §-formatted text. */
export function chatToLegacy(c: unknown): string {
  if (c == null) return ''
  if (typeof c === 'string') return c
  if (Array.isArray(c)) return c.map(chatToLegacy).join('')
  const o = c as Record<string, unknown>
  let prefix = ''
  if (typeof o.color === 'string') prefix += COLORS[o.color] ? `§${COLORS[o.color]}` : ''
  if (o.bold) prefix += '§l'
  if (o.italic) prefix += '§o'
  if (o.underlined) prefix += '§n'
  if (o.strikethrough) prefix += '§m'
  const text = (o.text as string) ?? (o.translate as string) ?? ''
  const extra = Array.isArray(o.extra) ? o.extra.map((e) => (prefix ? prefix : '') + chatToLegacy(e)).join('') : ''
  return prefix + text + extra
}
