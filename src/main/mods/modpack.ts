import yazl from 'yazl'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join, normalize, isAbsolute, relative } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { paths } from '../paths'
import { downloads, type FileTask } from '../download/manager'
import { extract, readEntry } from '../zip'
import { createProfile, gameDirOf, getProfile } from '../profiles'
import { cfFiles, mrIdentify, resolve } from './sources'
import { request } from '../http'
import { settings } from '../settings'
import { toast } from '../events'
import type { LoaderType, Profile } from '../../shared/types'

// Spec: https://support.modrinth.com/en/articles/8802351-modrinth-modpack-format-mrpack
const ALLOWED_HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com']

interface MrIndex {
  formatVersion: number; game: string; versionId: string; name: string; summary?: string
  files: { path: string; hashes: { sha1: string; sha512?: string }; env?: { client?: string }; downloads: string[]; fileSize?: number }[]
  dependencies: Record<string, string>
}

function safeRel(p: string): string {
  const n = normalize(p).replace(/\\/g, '/')
  if (isAbsolute(n) || n.startsWith('../') || n.includes('/../') || n === '..') throw new Error(`Unsafe path in modpack: ${p}`)
  return n
}

function loaderFromDeps(d: Record<string, string>): { loader: LoaderType; version?: string } {
  if (d['fabric-loader']) return { loader: 'fabric', version: d['fabric-loader'] }
  if (d['quilt-loader']) return { loader: 'quilt', version: d['quilt-loader'] }
  if (d.neoforge) return { loader: 'neoforge', version: d.neoforge }
  if (d.forge) return { loader: 'forge', version: d.forge }
  return { loader: 'vanilla' }
}

export async function importMrpack(file: string, iconUrl?: string): Promise<Profile> {
  const raw = await readEntry(file, 'modrinth.index.json')
  if (!raw) throw new Error('Not a Modrinth modpack (.mrpack): modrinth.index.json missing.')
  const idx = JSON.parse(raw.toString()) as MrIndex
  if (idx.game !== 'minecraft') throw new Error('This modpack is not for Minecraft.')
  const mc = idx.dependencies.minecraft
  if (!mc) throw new Error('Modpack does not declare a Minecraft version.')
  const { loader, version } = loaderFromDeps(idx.dependencies)
  const profile = createProfile({ name: idx.name, mcVersion: mc, loader, loaderVersion: version, icon: iconUrl ? await iconToData(iconUrl) : 'chest' })
  const dir = gameDirOf(profile)

  const tasks: FileTask[] = []
  for (const f of idx.files) {
    if (f.env?.client === 'unsupported') continue
    const url = f.downloads.find((u) => { try { return ALLOWED_HOSTS.includes(new URL(u).hostname) } catch { return false } })
    if (!url) throw new Error(`Modpack file ${f.path} uses a download host that is not allowed by the .mrpack spec.`)
    tasks.push({ url, path: join(dir, safeRel(f.path)), sha1: f.hashes.sha1, size: f.fileSize })
  }
  await downloads.run(`Modpack ${idx.name}`, tasks)
  for (const prefix of ['overrides/', 'client-overrides/']) {
    await extract(file, dir, (n) => (n.startsWith(prefix) ? safeRel(n.slice(prefix.length)) : null))
  }
  return getProfile(profile.id)
}

/** CurseForge modpack zip (manifest.json). Files whose authors block third-party downloads are listed for manual download. */
export async function importCurseforgeZip(file: string, iconUrl?: string): Promise<Profile> {
  const raw = await readEntry(file, 'manifest.json')
  if (!raw) throw new Error('Not a CurseForge modpack: manifest.json missing.')
  const m = JSON.parse(raw.toString()) as { name: string; minecraft: { version: string; modLoaders: { id: string; primary: boolean }[] }; files: { projectID: number; fileID: number; required: boolean }[]; overrides?: string }
  const ml = (m.minecraft.modLoaders.find((x) => x.primary) ?? m.minecraft.modLoaders[0])?.id ?? ''
  const [lname, ...rest] = ml.split('-')
  const loader = (['forge', 'neoforge', 'fabric', 'quilt'].includes(lname) ? lname : 'vanilla') as LoaderType
  const profile = createProfile({ name: m.name, mcVersion: m.minecraft.version, loader, loaderVersion: rest.join('-') || undefined, icon: iconUrl ? await iconToData(iconUrl) : 'chest' })
  const dir = gameDirOf(profile)

  const ids = m.files.filter((f) => f.required).map((f) => f.fileID)
  const files = ids.length ? await cfFiles(ids) : []
  // Find each project's class (mod / resource pack / shader) to place it in the right folder.
  const classOf = new Map<number, number>()
  if (files.length) {
    const r = await request('https://api.curseforge.com/v1/mods', { method: 'POST', headers: { 'x-api-key': settings.get().curseforgeApiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ modIds: [...new Set(files.map((f) => f.modId))] }) })
    if (r.ok) for (const mod of ((await r.json()) as { data: { id: number; classId: number }[] }).data) classOf.set(mod.id, mod.classId)
  }
  const folder = (cls?: number) => (cls === 12 ? 'resourcepacks' : cls === 6552 ? 'shaderpacks' : 'mods')
  const blocked: string[] = []
  const tasks: FileTask[] = []
  for (const f of files) {
    if (!f.downloadUrl) { blocked.push(f.displayName); continue }
    tasks.push({ url: f.downloadUrl, path: join(dir, folder(classOf.get(f.modId)), f.fileName), sha1: f.hashes.find((h) => h.algo === 1)?.value, size: f.fileLength })
  }
  await downloads.run(`Modpack ${m.name}`, tasks)
  const ov = (m.overrides ?? 'overrides') + '/'
  await extract(file, dir, (n) => (n.startsWith(ov) ? safeRel(n.slice(ov.length)) : null))
  if (blocked.length) toast('error', `${blocked.length} file(s) must be downloaded manually from CurseForge (author disabled third-party downloads): ${blocked.slice(0, 5).join(', ')}${blocked.length > 5 ? '…' : ''}`)
  return getProfile(profile.id)
}

export async function importModpackFile(file: string): Promise<Profile> {
  if (await readEntry(file, 'modrinth.index.json')) return importMrpack(file)
  return importCurseforgeZip(file)
}

export async function installModpack(source: 'modrinth' | 'curseforge', projectId: string): Promise<Profile> {
  const r = await resolve(source, projectId, 'modpack')
  if (!r.url) throw new Error('This modpack cannot be downloaded automatically.')
  const file = join(paths.cache(), 'modpacks', r.fileName)
  mkdirSync(join(paths.cache(), 'modpacks'), { recursive: true })
  await downloads.run(`${r.title} (pack)`, [{ url: r.url, path: file, sha1: r.sha1, size: r.size }])
  return source === 'modrinth' ? importMrpack(file, r.iconUrl) : importCurseforgeZip(file, r.iconUrl)
}

async function iconToData(url: string): Promise<string> {
  try {
    const r = await request(url)
    if (!r.ok) return 'chest'
    const type = r.headers.get('content-type') ?? 'image/png'
    return `data:${type};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`
  } catch { return 'chest' }
}

// ---------- export ----------
async function hashes(file: string) {
  const s1 = createHash('sha1'), s5 = createHash('sha512')
  await pipeline(createReadStream(file), async function* (src) { for await (const c of src) { s1.update(c); s5.update(c) } })
  return { sha1: s1.digest('hex'), sha512: s5.digest('hex') }
}

function walk(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    return e.isDirectory() ? walk(p, base) : [relative(base, p).replace(/\\/g, '/')]
  })
}

/** Export a profile to .mrpack. Files known to Modrinth are referenced by URL; everything else goes in overrides. */
export async function exportMrpack(profileId: string, outFile: string): Promise<string> {
  const p = getProfile(profileId)
  const dir = gameDirOf(p)
  const zip = new yazl.ZipFile()
  const files: MrIndex['files'] = []
  const candidates: { rel: string; full: string; sha1: string; sha512: string; size: number }[] = []
  for (const sub of ['mods', 'resourcepacks', 'shaderpacks']) {
    for (const rel of walk(join(dir, sub))) {
      if (rel.endsWith('.disabled')) continue
      const full = join(dir, sub, rel)
      candidates.push({ rel: `${sub}/${rel}`, full, size: statSync(full).size, ...(await hashes(full)) })
    }
  }
  const known = await mrIdentify(candidates.map((c) => c.sha1)).catch(() => ({} as Awaited<ReturnType<typeof mrIdentify>>))
  for (const c of candidates) {
    const v = known[c.sha1]
    const mf = v?.files.find((f) => f.hashes.sha1 === c.sha1)
    if (mf) files.push({ path: c.rel, hashes: { sha1: c.sha1, sha512: c.sha512 }, env: { client: 'required' }, downloads: [mf.url], fileSize: c.size })
    else zip.addFile(c.full, `overrides/${c.rel}`)
  }
  for (const rel of walk(join(dir, 'config'))) zip.addFile(join(dir, 'config', rel), `overrides/config/${rel}`)
  if (existsSync(join(dir, 'options.txt'))) zip.addFile(join(dir, 'options.txt'), 'overrides/options.txt')

  const deps: Record<string, string> = { minecraft: p.mcVersion }
  const key = { fabric: 'fabric-loader', quilt: 'quilt-loader', forge: 'forge', neoforge: 'neoforge', vanilla: '' }[p.loader]
  if (key && p.loaderVersion) deps[key] = p.loaderVersion
  const index: MrIndex = { formatVersion: 1, game: 'minecraft', versionId: '1.0.0', name: p.name, summary: 'Exported from NEE Launcher', files, dependencies: deps }
  zip.addBuffer(Buffer.from(JSON.stringify(index, null, 2)), 'modrinth.index.json')
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(outFile))
  if (key && !p.loaderVersion) toast('info', 'Tip: set an exact loader version on the profile so the exported pack pins it.')
  return outFile
}
