import { describe, it, expect } from 'vitest'
import net from 'node:net'
import { ping, writeVarInt, readVarInt, chatToLegacy } from '../src/main/servers/slp'

// A tiny fake Minecraft server implementing the status protocol, to test our client end-to-end.
function fakeServer(status: object): Promise<{ port: number; close: () => void }> {
  return new Promise((res) => {
    const srv = net.createServer((s) => {
      let buf = Buffer.alloc(0)
      s.on('data', (c: Buffer) => {
        buf = Buffer.concat([buf, c])
        for (;;) {
          const len = readVarInt(buf, 0)
          if (!len || buf.length < len.size + len.value) return
          const body = buf.subarray(len.size, len.size + len.value)
          buf = buf.subarray(len.size + len.value)
          const id = readVarInt(body, 0)!.value
          const send = (pid: number, payload: Buffer) => { const b = Buffer.concat([writeVarInt(pid), payload]); s.write(Buffer.concat([writeVarInt(b.length), b])) }
          if (id === 0 && body.length === 1) { const j = Buffer.from(JSON.stringify(status)); send(0, Buffer.concat([writeVarInt(j.length), j])) }
          else if (id === 1) send(1, body.subarray(1))
        }
      })
    })
    srv.listen(0, '127.0.0.1', () => res({ port: (srv.address() as net.AddressInfo).port, close: () => srv.close() }))
  })
}

describe('server list ping', () => {
  it('varints round-trip', () => {
    for (const n of [0, 1, 127, 128, 255, 25565, 2097151, 767]) expect(readVarInt(writeVarInt(n), 0)!.value).toBe(n)
  })
  it('pings a real (local) server', async () => {
    const s = await fakeServer({ version: { name: 'Paper 1.21.4', protocol: 769 }, players: { online: 3, max: 50, sample: [{ name: 'neeiiznee', id: 'x' }] }, description: { text: 'NEE SMP', color: 'aqua', extra: [{ text: ' online', color: 'gray' }] } })
    const r = await ping('127.0.0.1', s.port)
    s.close()
    expect(r.status.players).toMatchObject({ online: 3, max: 50 })
    expect(r.status.version?.name).toBe('Paper 1.21.4')
    expect(r.latency).toBeGreaterThanOrEqual(0)
    expect(chatToLegacy(r.status.description)).toBe('§bNEE SMP§b§7 online')
  })
  it('reports offline servers honestly', async () => {
    await expect(ping('127.0.0.1', 1, 2000)).rejects.toBeTruthy()
  })
})
