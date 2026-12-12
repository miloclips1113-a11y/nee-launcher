import os from 'node:os'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { paths, osName } from '../paths'
import { getJson } from '../http'
import { downloads, sha1File, type FileTask } from '../download/manager'
import { libraryKey, mavenPath, rulesAllow, type ArgValue, type Env, type Rule } from './rules'
import type { InstalledVersion, VersionManifestEntry } from '../../shared/types'

export const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'

export interface Artifact { path?: string; url: string; sha1?: string; size?: number }
export interface Library {
  name: string
  url?: string // maven base (Fabric/Quilt style)
  sha1?: string
  size?: number
  downloads?: { artifact?: Artifact; classifiers?: Record<string, Artifact> }
  natives?: Partial<Record<'windows' | 'osx' | 'linux', string>>
  extract?: { exclude?: string[] }
  rules?: Rule[]
}
export interface VersionJson {
  id: string
  inheritsFrom?: string
  type?: string
  releaseTime?: string
  mainClass: string
  minecraftArguments?: string
  arguments?: { game?: ArgValue[]; jvm?: ArgValue[] }
  libraries: Library[]
  assetIndex?: { id: string; url: string; sha1: string; size: number; totalSize?: number }
  assets?: string
  downloads?: { client?: Artifact }
  javaVersion?: { component: string; majorVersion: number }
  logging?: { client?: { argument: string; file: { id: string; url: string; sha1: string; size: number }; type: string } }
  jar?: string
}

export function env(): Env {
  return { os: osName(), arch: process.arch, osVersion: os.release() }
}

// ---------- manifest ----------
let manifestCache: { at: number; data: { latest: { release: string; snapshot: string }; versions: VersionManifestEntry[] } } | null = null

export async function getManifest(refresh = false) {
  const cacheFile = join(paths.cache(), 'version_manifest_v2.json')
  if (!refresh && manifestCache && Date.now() - manifestCache.at < 10 * 60_000) return manifestCache.data
  try {
    const data = await getJson<{ latest: { release: string; snapshot: string }; versions: VersionManifestEntry[] }>(MANIFEST_URL)
    mkdirSync(paths.cache(), { recursive: true })
    writeFileSync(cacheFile, JSON.stringify(data))
    manifestCache = { at: Date.now(), data }
    return data
  } catch (e) {
    if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'))
    throw new Error(`Could not load the Minecraft version list (are you online?): ${(e as Error).message}`)
  }
}

export async function versionManifestWithInstalled(refresh = false): Promise<VersionManifestEntry[]> {
  const m = await getManifest(refresh)
  const installed = new Set(listInstalled().map((v) => v.id))
  return m.versions.map((v: VersionManifestEntry) => ({ ...v, installed: installed.has(v.id) }))
}

// ---------- local version files ----------
export const versionDir = (id: string) => join(paths.versions(), id)
export const versionJsonPath = (id: string) => join(versionDir(id), `${id}.json`)
export const versionJarPath = (id: string) => join(versionDir(id), `${id}.jar`)

export function readLocalJson(id: string): VersionJson | null {
  const p = versionJsonPath(id)
  if (!existsSync(p)) return null
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
}

function dirSize(dir: string): number {
  let t = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    t += e.isDirectory() ? dirSize(p) : statSync(p).size
  }
  return t
}

export function listInstalled(): InstalledVersion[] {
  const root = paths.versions()
  if (!existsSync(root)) return []
  const out: InstalledVersion[] = []
  for (const id of readdirSync(root)) {
    const j = readLocalJson(id)
    if (!j) continue
    out.push({ id, inheritsFrom: j.inheritsFrom, type: j.type, sizeBytes: dirSize(versionDir(id)) })
  }
  return out
}

/** Ensure the vanilla version JSON is present (downloaded from the official manifest) and return it. */
export async function ensureVanillaJson(id: string): Promise<VersionJson> {
  const local = readLocalJson(id)
  const m = await getManifest().catch(() => null)
  const entry = m?.versions.find((v: VersionManifestEntry) => v.id === id)
  if (local && (!entry || (await sha1File(versionJsonPath(id)).catch(() => '')) === entry.sha1)) return local
  if (!entry) {
    if (local) return local
    throw new Error(`Minecraft version ${id} was not found in the official version list.`)
  }
  const json = await getJson<VersionJson>(entry.url)
  mkdirSync(versionDir(id), { recursive: true })
  writeFileSync(versionJsonPath(id), JSON.stringify(json, null, 2))
  return json
}

/** Load a version JSON and merge its `inheritsFrom` chain (child entries take precedence). */
export async function resolveVersion(id: string): Promise<VersionJson> {
  let v = readLocalJson(id)
  if (!v) v = await ensureVanillaJson(id)
  if (!v.inheritsFrom) return v
  const parent = await resolveVersion(v.inheritsFrom)
  return mergeVersions(parent, v)
}

export function mergeVersions(parent: VersionJson, child: VersionJson): VersionJson {
  const seen = new Set<string>()
  const libs: Library[] = []
  for (const l of [...child.libraries, ...parent.libraries]) {
    let key: string
    try { key = libraryKey(l.name) } catch { key = l.name }
    // Keep native classifier entries distinct even when they share a coordinate.
    if (l.natives || l.rules) key += JSON.stringify(l.rules ?? '') + JSON.stringify(l.natives ?? '')
    if (seen.has(key)) continue
    seen.add(key)
    libs.push(l)
  }
  return {
    ...parent,
    ...child,
    id: child.id,
    inheritsFrom: undefined,
    mainClass: child.mainClass || parent.mainClass,
    libraries: libs,
    minecraftArguments: child.minecraftArguments ?? parent.minecraftArguments,
    arguments: (parent.arguments || child.arguments) ? {
      game: [...(parent.arguments?.game ?? []), ...(child.arguments?.game ?? [])],
      jvm: [...(parent.arguments?.jvm ?? []), ...(child.arguments?.jvm ?? [])]
    } : undefined,
    assetIndex: child.assetIndex ?? parent.assetIndex,
    assets: child.assets ?? parent.assets,
    downloads: child.downloads ?? parent.downloads,
    javaVersion: child.javaVersion ?? parent.javaVersion,
    logging: child.logging ?? parent.logging,
    // The game jar always comes from the root vanilla version.
    jar: child.jar ?? parent.jar ?? parent.id,
    type: child.type ?? parent.type,
    releaseTime: child.releaseTime ?? parent.releaseTime
  }
}

// ---------- libraries ----------
export interface ResolvedLib { name: string; path: string; task?: FileTask; native: boolean; exclude?: string[] }

export function nativeClassifier(lib: Library, e: Env): string | undefined {
  const c = lib.natives?.[e.os]
  if (!c) return undefined
  return c.replace('${arch}', e.arch === 'ia32' ? '32' : '64')
}

/** Turn library entries into concrete files (classpath jars + native jars) for this OS. */
export function resolveLibraries(v: VersionJson, e: Env = env()): ResolvedLib[] {
  const out: ResolvedLib[] = []
  const libRoot = paths.libraries()
  for (const lib of v.libraries) {
    if (!rulesAllow(lib.rules, e)) continue
    // Old-style natives (pre-1.19): classifier jar extracted at launch.
    const cls = nativeClassifier(lib, e)
    if (cls) {
      const a = lib.downloads?.classifiers?.[cls]
      const rel = a?.path ?? mavenPath(`${lib.name}:${cls}`)
      const url = a?.url ?? `${lib.url ?? 'https://libraries.minecraft.net/'}${mavenPath(`${lib.name}:${cls}`)}`
      out.push({ name: lib.name, path: join(libRoot, rel), native: true, exclude: lib.extract?.exclude, task: { url, path: join(libRoot, rel), sha1: a?.sha1, size: a?.size } })
      if (!lib.downloads?.artifact) continue
    } else if (lib.natives && !lib.downloads?.artifact) continue // natives-only library with nothing for this OS
    const art = lib.downloads?.artifact
    const rel = art?.path ?? mavenPath(lib.name)
    const full = join(libRoot, rel)
    let url = art?.url
    if (url === undefined) url = `${(lib.url ?? 'https://libraries.minecraft.net/').replace(/\/?$/, '/')}${mavenPath(lib.name)}`
    // New-style natives (1.19+) are normal libraries with a natives-* classifier; LWJGL also needs them extracted.
    const isNative = /:natives-/.test(lib.name)
    out.push({
      name: lib.name, path: full, native: isNative,
      // Empty URL = generated locally (e.g. Forge installer output); must already exist.
      task: url ? { url, path: full, sha1: art?.sha1 ?? lib.sha1, size: art?.size ?? lib.size } : undefined
    })
  }
  return out
}

// ---------- assets ----------
interface AssetIndex { objects: Record<string, { hash: string; size: number }>; virtual?: boolean; map_to_resources?: boolean }

export async function assetTasks(v: VersionJson): Promise<{ tasks: FileTask[]; index: AssetIndex | null }> {
  if (!v.assetIndex) return { tasks: [], index: null }
  const idxPath = join(paths.assets(), 'indexes', `${v.assetIndex.id}.json`)
  const indexTask: FileTask = { url: v.assetIndex.url, path: idxPath, sha1: v.assetIndex.sha1, size: v.assetIndex.size }
  await downloads.run(`Asset index ${v.assetIndex.id}`, [indexTask])
  const index = JSON.parse(readFileSync(idxPath, 'utf8')) as AssetIndex
  const tasks: FileTask[] = Object.values(index.objects).map((o) => ({
    url: `https://resources.download.minecraft.net/${o.hash.slice(0, 2)}/${o.hash}`,
    path: join(paths.assets(), 'objects', o.hash.slice(0, 2), o.hash),
    sha1: o.hash, size: o.size
  }))
  return { tasks, index }
}

/** Legacy (pre-1.7) versions read assets from a "virtual" folder or the instance's resources folder. */
export function materializeLegacyAssets(v: VersionJson, gameDir: string): string {
  const id = v.assetIndex?.id ?? 'legacy'
  const idxPath = join(paths.assets(), 'indexes', `${id}.json`)
  if (!existsSync(idxPath)) return paths.assets()
  const index = JSON.parse(readFileSync(idxPath, 'utf8')) as AssetIndex
  if (!index.virtual && !index.map_to_resources) return paths.assets()
  const target = index.map_to_resources ? join(gameDir, 'resources') : join(paths.assets(), 'virtual', id)
  for (const [name, o] of Object.entries(index.objects)) {
    const dest = join(target, name)
    if (existsSync(dest)) continue
    mkdirSync(join(dest, '..'), { recursive: true })
    copyFileSync(join(paths.assets(), 'objects', o.hash.slice(0, 2), o.hash), dest)
  }
  return target
}

// ---------- install ----------
/** Download everything a (merged) version needs. `deep` re-hashes every existing file to repair corruption. */
export async function installResolved(v: VersionJson, title: string, deep = false): Promise<number> {
  const tasks: FileTask[] = []
  const jarId = v.jar ?? v.id
  const client = v.downloads?.client
  if (client) tasks.push({ url: client.url, path: versionJarPath(jarId), sha1: client.sha1, size: client.size })
  for (const l of resolveLibraries(v)) {
    if (l.task) tasks.push(l.task)
    else if (!existsSync(l.path)) throw new Error(`Missing generated library ${l.name}. Reinstall the mod loader.`)
  }
  if (v.logging?.client?.file) {
    const f = v.logging.client.file
    tasks.push({ url: f.url, path: join(paths.assets(), 'log_configs', f.id), sha1: f.sha1, size: f.size })
  }
  const { tasks: assets } = await assetTasks(v)
  tasks.push(...assets)
  return downloads.run(title, tasks, { deep })
}

export async function installVersion(id: string, deep = false): Promise<number> {
  await ensureVanillaJson(id)
  const v = await resolveVersion(id)
  return installResolved(v, `Minecraft ${id}`, deep)
}

export async function uninstallVersion(id: string): Promise<void> {
  const dependents = listInstalled().filter((v) => v.inheritsFrom === id)
  if (dependents.length) throw new Error(`Cannot remove ${id}: ${dependents.map((d) => d.id).join(', ')} depend on it. Remove those first.`)
  await rm(versionDir(id), { recursive: true, force: true })
}
