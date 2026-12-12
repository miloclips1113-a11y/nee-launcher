import yauzl from 'yauzl'
import { createWriteStream, mkdirSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'

function open(file: string): Promise<yauzl.ZipFile> {
  return new Promise((res, rej) => yauzl.open(file, { lazyEntries: true, autoClose: false }, (e, z) => (e ? rej(e) : res(z!))))
}

/** Iterate entries; return a Buffer for the ones `want` selects. */
export async function readEntries(file: string, want: (name: string) => boolean, maxBytes = 8 * 1024 * 1024): Promise<Map<string, Buffer>> {
  const z = await open(file)
  const out = new Map<string, Buffer>()
  try {
    await new Promise<void>((res, rej) => {
      z.on('error', rej)
      z.on('end', () => res())
      z.on('entry', (e: yauzl.Entry) => {
        if (/\/$/.test(e.fileName) || !want(e.fileName) || e.uncompressedSize > maxBytes) { z.readEntry(); return }
        z.openReadStream(e, (err, rs) => {
          if (err || !rs) { rej(err); return }
          const chunks: Buffer[] = []
          rs.on('data', (c: Buffer) => chunks.push(c))
          rs.on('end', () => { out.set(e.fileName, Buffer.concat(chunks)); z.readEntry() })
          rs.on('error', rej)
        })
      })
      z.readEntry()
    })
  } finally { z.close() }
  return out
}

export async function readEntry(file: string, name: string): Promise<Buffer | null> {
  return (await readEntries(file, (n) => n === name)).get(name) ?? null
}

export async function listEntries(file: string): Promise<string[]> {
  const z = await open(file)
  const names: string[] = []
  try {
    await new Promise<void>((res, rej) => {
      z.on('error', rej); z.on('end', () => res())
      z.on('entry', (e: yauzl.Entry) => { names.push(e.fileName); z.readEntry() })
      z.readEntry()
    })
  } finally { z.close() }
  return names
}

/**
 * Extract entries (optionally remapping names) into `dest`. Rejects any path that would escape `dest` (zip-slip).
 * `map` returns the relative output path, or null to skip.
 */
export async function extract(file: string, dest: string, map: (name: string) => string | null = (n) => n): Promise<number> {
  const z = await open(file)
  const root = resolve(dest)
  let count = 0
  try {
    await new Promise<void>((res, rej) => {
      z.on('error', rej); z.on('end', () => res())
      z.on('entry', (e: yauzl.Entry) => {
        const rel = /\/$/.test(e.fileName) ? null : map(e.fileName)
        if (!rel) { z.readEntry(); return }
        const target = resolve(join(root, rel))
        if (target !== root && !target.startsWith(root + sep)) { rej(new Error(`Unsafe path in archive: ${e.fileName}`)); return }
        mkdirSync(dirname(target), { recursive: true })
        z.openReadStream(e, (err, rs) => {
          if (err || !rs) { rej(err); return }
          pipeline(rs, createWriteStream(target)).then(() => { count++; z.readEntry() }, rej)
        })
      })
      z.readEntry()
    })
  } finally { z.close() }
  return count
}

/** Same as readEntries but for an in-memory zip (used for jar-in-jar mod metadata). */
export async function readEntriesFromBuffer(buf: Buffer, want: (name: string) => boolean): Promise<Map<string, Buffer>> {
  const z = await new Promise<yauzl.ZipFile>((res, rej) => yauzl.fromBuffer(buf, { lazyEntries: true }, (e, zf) => (e ? rej(e) : res(zf!))))
  const out = new Map<string, Buffer>()
  await new Promise<void>((res, rej) => {
    z.on('error', rej); z.on('end', () => res())
    z.on('entry', (e: yauzl.Entry) => {
      if (!want(e.fileName)) { z.readEntry(); return }
      z.openReadStream(e, (err, rs) => {
        if (err || !rs) { rej(err); return }
        const chunks: Buffer[] = []
        rs.on('data', (c: Buffer) => chunks.push(c))
        rs.on('end', () => { out.set(e.fileName, Buffer.concat(chunks)); z.readEntry() })
        rs.on('error', rej)
      })
    })
    z.readEntry()
  })
  return out
}
