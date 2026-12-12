import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { gameDirOf, getProfile } from '../profiles'
import { downloads, sha1File } from '../download/manager'
import { readModMeta } from './jarmeta'
import { analyzeMods as analyze } from './conflicts'
import { mrToResolved, mrUpdates, resolve, type MrVersion, type ResolvedFile } from './sources'
import { getJson } from '../http'
import type { ContentKind, InstalledContent, ModIssue, ModUpdate, Profile } from '../../shared/types'

const DIRS: Record<Exclude<ContentKind, 'modpack' | 'datapack'>, string> = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' }
const EXT: Record<ContentKind, RegExp> = {
  mod: /\.jar$/i, resourcepack: /\.zip$/i, shader: /\.zip$/i, datapack: /\.zip$/i, modpack: /\.(mrpack|zip)$/i
}
const DISABLED = '.disabled'

export function contentDir(p: Profile, kind: ContentKind, world?: string): string {
  const g = gameDirOf(p)
  let d: string
  if (kind === 'datapack') {
    if (!world) throw new Error('Choose a world for datapacks.')
    if (world.includes('/') || world.includes('\\') || world.includes('..')) throw new Error('Invalid world name')
    d = join(g, 'saves', world, 'datapacks')
  } else if (kind === 'modpack') throw new Error('Modpacks are installed as profiles')
  else d = join(g, DIRS[kind])
  mkdirSync(d, { recursive: true })
  return d
}

// ---------- index of where files came from ----------
interface IndexEntry { source: 'modrinth' | 'curseforge'; projectId: string; versionId: string; version: string; title: string; iconUrl?: string; sha1?: string }
type Index = Record<string, IndexEntry> // key: `${kind}/${world ?? ''}/${fileName}` (fileName without .disabled)

const idxFile = (p: Profile) => join(gameDirOf(p), '.nee-index.json')
function readIndex(p: Profile): Index { try { return JSON.parse(readFileSync(idxFile(p), 'utf8')) } catch { return {} } }
function writeIndex(p: Profile, i: Index) { writeFileSync(idxFile(p), JSON.stringify(i, null, 2)) }
const key = (kind: ContentKind, name: string, world?: string) => `${kind}/${world ?? ''}/${name.replace(/\.disabled$/, '')}`

export function listWorlds(profileId: string): string[] {
  const saves = join(gameDirOf(getProfile(profileId)), 'saves')
  if (!existsSync(saves)) return []
  return readdirSync(saves).filter((w) => existsSync(join(saves, w, 'level.dat')))
}

const metaCache = new Map<string, Awaited<ReturnType<typeof readModMeta>> & { mtime: number }>()

export async function listContent(profileId: string, kind: ContentKind, world?: string): Promise<InstalledContent[]> {
  const p = getProfile(profileId)
  const dir = contentDir(p, kind, world)
  const index = readIndex(p)
  const out: InstalledContent[] = []
  for (const f of readdirSync(dir)) {
    const full = join(dir, f)
    const st = statSync(full)
    const base = f.replace(/\.disabled$/, '')
    // Shader packs and resource packs may also be folders.
    if (!st.isFile() && !(st.isDirectory() && kind !== 'mod')) continue
    if (st.isFile() && !EXT[kind].test(base)) continue
    const enabled = !f.endsWith(DISABLED)
    const idx = index[key(kind, base, world)]
    const item: InstalledContent = { fileName: f, kind, enabled, sizeBytes: st.size, world, source: idx?.source ?? 'local', projectId: idx?.projectId, versionId: idx?.versionId, version: idx?.version, displayName: idx?.title }
    if (kind === 'mod') {
      let meta = metaCache.get(full)
      if (!meta || meta.mtime !== st.mtimeMs) { meta = { ...(await readModMeta(full)), mtime: st.mtimeMs }; metaCache.set(full, meta) }
      item.modId = meta.modId
      item.displayName = idx?.title ?? meta.name ?? base
      item.version = meta.version ?? idx?.version
      item.loaders = meta.loaders
      item.iconDataUrl = meta.iconDataUrl
    }
    item.displayName ??= base.replace(/\.(jar|zip)$/i, '')
    out.push(item)
  }
  return out.sort((a, b) => (a.displayName ?? '').localeCompare(b.displayName ?? ''))
}

function safeName(dir: string, f: string): string {
  const n = basename(f)
  if (n !== f || n.startsWith('.')) throw new Error('Invalid file name')
  return join(dir, n)
}

export function toggleContent(profileId: string, kind: ContentKind, fileName: string, enabled: boolean, world?: string) {
  const dir = contentDir(getProfile(profileId), kind, world)
  const from = safeName(dir, fileName)
  const base = fileName.replace(/\.disabled$/, '')
  const to = join(dir, enabled ? base : base + DISABLED)
  if (from !== to) renameSync(from, to)
}

export async function removeContent(profileId: string, kind: ContentKind, fileName: string, world?: string) {
  const p = getProfile(profileId)
  await rm(safeName(contentDir(p, kind, world), fileName), { recursive: true, force: true })
  const i = readIndex(p); delete i[key(kind, fileName, world)]; writeIndex(p, i)
}

export function addLocalFiles(profileId: string, kind: ContentKind, files: string[], world?: string): string[] {
  const dir = contentDir(getProfile(profileId), kind, world)
  const added: string[] = []
  for (const f of files) {
    if (!EXT[kind].test(f)) throw new Error(`${basename(f)} is not a valid ${kind} file.`)
    copyFileSync(f, join(dir, basename(f)))
    added.push(basename(f))
  }
  return added
}

/** Download a resolved file into the profile and record it in the index. */
export async function installResolvedFile(p: Profile, kind: ContentKind, r: ResolvedFile, world?: string): Promise<void> {
  if (!r.url) throw new Error(`${r.title} cannot be downloaded automatically.`)
  const dir = contentDir(p, kind, world)
  const i = readIndex(p)
  // Replace an older file of the same project.
  for (const [k, v] of Object.entries(i)) {
    if (v.projectId === r.projectId && k.startsWith(`${kind}/${world ?? ''}/`)) {
      const old = k.split('/').slice(2).join('/')
      if (old !== r.fileName) {
        await rm(join(dir, old), { force: true }); await rm(join(dir, old + DISABLED), { force: true })
        delete i[k]
      }
    }
  }
  await downloads.run(r.title, [{ url: r.url, path: join(dir, r.fileName), sha1: r.sha1, size: r.size }])
  i[key(kind, r.fileName, world)] = { source: r.source, projectId: r.projectId, versionId: r.versionId, version: r.versionNumber, title: r.title, iconUrl: r.iconUrl, sha1: r.sha1 }
  writeIndex(p, i)
}

/** Install a project plus its required dependencies (mods only), skipping ones already installed. */
export async function installContent(profileId: string, source: 'modrinth' | 'curseforge', kind: ContentKind, projectId: string, world?: string): Promise<string[]> {
  const p = getProfile(profileId)
  const index = readIndex(p)
  const installedProjects = new Set(Object.values(index).map((e) => e.projectId))
  const done: string[] = []
  const queue = [{ source, projectId }]
  const seen = new Set<string>()
  while (queue.length) {
    const item = queue.shift()!
    if (seen.has(item.projectId)) continue
    seen.add(item.projectId)
    if (item.projectId !== projectId && installedProjects.has(item.projectId)) continue
    const r = await resolve(item.source, item.projectId, kind, p.mcVersion, p.loader)
    await installResolvedFile(p, kind, r, world)
    done.push(r.title)
    if (kind === 'mod') queue.push(...r.dependencies)
  }
  return done
}

// ---------- updates (Modrinth hash lookup works for files from any source if they are on Modrinth) ----------
export async function checkModUpdates(profileId: string): Promise<ModUpdate[]> {
  const p = getProfile(profileId)
  if (p.loader === 'vanilla') return []
  const dir = contentDir(p, 'mod')
  const files = readdirSync(dir).filter((f) => /\.jar(\.disabled)?$/i.test(f))
  const hashes = new Map<string, string>()
  for (const f of files) hashes.set(await sha1File(join(dir, f)), f)
  const updates = await mrUpdates([...hashes.keys()], p.mcVersion, p.loader)
  const out: ModUpdate[] = []
  for (const [hash, v] of Object.entries(updates)) {
    const f = v.files.find((x) => x.primary) ?? v.files[0]
    if (!f || f.hashes.sha1 === hash) continue
    const fileName = hashes.get(hash)!
    out.push({ fileName, newVersion: v.version_number, newVersionId: v.id, currentVersion: readIndex(p)[key('mod', fileName)]?.version })
  }
  return out
}

export async function applyModUpdates(profileId: string, updates: ModUpdate[]): Promise<number> {
  const p = getProfile(profileId)
  const dir = contentDir(p, 'mod')
  let n = 0
  for (const u of updates) {
    const v = await getJson<MrVersion>(`https://api.modrinth.com/v2/version/${u.newVersionId}`)
    const wasDisabled = u.fileName.endsWith(DISABLED)
    const r = mrToResolved(v, readIndex(p)[key('mod', u.fileName)]?.title ?? u.fileName)
    await rm(join(dir, basename(u.fileName)), { force: true })
    const i = readIndex(p); delete i[key('mod', u.fileName)]; writeIndex(p, i)
    await installResolvedFile(p, 'mod', r)
    if (wasDisabled) toggleContent(profileId, 'mod', r.fileName, false)
    n++
  }
  return n
}

export async function analyzeMods(profileId: string): Promise<ModIssue[]> {
  const p = getProfile(profileId)
  const dir = contentDir(p, 'mod')
  const mods = []
  for (const f of readdirSync(dir).filter((x) => /\.jar$/i.test(x))) mods.push({ fileName: f, meta: await readModMeta(join(dir, f), false) })
  return analyze(mods, p.loader, p.mcVersion, p.loaderVersion)
}
