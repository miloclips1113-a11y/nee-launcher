import { getJson, postJson, request, HttpError } from '../http'
import { settings } from '../settings'
import type { ContentKind, ContentSearchHit, ContentSearchQuery, LoaderType } from '../../shared/types'

const MR = 'https://api.modrinth.com/v2'
const CF = 'https://api.curseforge.com/v1'
const CF_GAME = 432
const CF_CLASS: Record<ContentKind, number> = { mod: 6, resourcepack: 12, shader: 6552, datapack: 6945, modpack: 4471 }
const CF_LOADER: Partial<Record<LoaderType, number>> = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 }

export interface ResolvedFile {
  source: 'modrinth' | 'curseforge'
  projectId: string
  versionId: string
  versionNumber: string
  title: string
  fileName: string
  url: string | null // null = author disallows third-party downloads (CurseForge)
  sha1?: string
  size?: number
  iconUrl?: string
  dependencies: { source: 'modrinth' | 'curseforge'; projectId: string }[]
}

// ---------- Modrinth (https://docs.modrinth.com/api/) ----------
const mrType: Record<ContentKind, string> = { mod: 'mod', resourcepack: 'resourcepack', shader: 'shader', datapack: 'datapack', modpack: 'modpack' }

function mrLoaders(kind: ContentKind, loader?: LoaderType): string[] | undefined {
  if (kind === 'mod' && loader && loader !== 'vanilla') return loader === 'quilt' ? ['quilt', 'fabric'] : [loader]
  if (kind === 'datapack') return ['datapack']
  return undefined
}

async function mrSearch(q: ContentSearchQuery) {
  const facets: string[][] = [[`project_type:${mrType[q.kind]}`]]
  if (q.mcVersion && q.kind !== 'modpack') facets.push([`versions:${q.mcVersion}`])
  const loaders = mrLoaders(q.kind, q.loader)
  if (loaders && q.kind === 'mod') facets.push(loaders.map((l) => `categories:${l}`))
  if (q.category) facets.push([`categories:${q.category}`])
  const params = new URLSearchParams({
    query: q.query, facets: JSON.stringify(facets), limit: String(q.limit ?? 20), offset: String(q.offset ?? 0),
    index: q.sort === 'downloads' ? 'downloads' : q.sort === 'updated' ? 'updated' : q.sort === 'newest' ? 'newest' : 'relevance'
  })
  const r = await getJson<{ hits: Record<string, unknown>[]; total_hits: number }>(`${MR}/search?${params}`)
  const hits: ContentSearchHit[] = r.hits.map((h) => ({
    source: 'modrinth', projectId: h.project_id as string, slug: h.slug as string, title: h.title as string,
    description: h.description as string, author: h.author as string, iconUrl: (h.icon_url as string) || undefined,
    downloads: h.downloads as number, categories: (h.display_categories as string[]) ?? [], latestVersion: h.latest_version as string,
    url: `https://modrinth.com/${h.project_type}/${h.slug}`
  }))
  return { hits, total: r.total_hits }
}

interface MrVersion {
  id: string; project_id: string; version_number: string; name: string; version_type: string; date_published: string
  game_versions: string[]; loaders: string[]
  files: { url: string; filename: string; primary: boolean; size: number; hashes: { sha1: string } }[]
  dependencies: { project_id: string | null; version_id: string | null; dependency_type: string }[]
}

function mrToResolved(v: MrVersion, title: string, iconUrl?: string): ResolvedFile {
  const f = v.files.find((x) => x.primary) ?? v.files[0]
  return {
    source: 'modrinth', projectId: v.project_id, versionId: v.id, versionNumber: v.version_number, title, iconUrl,
    fileName: f.filename, url: f.url, sha1: f.hashes.sha1, size: f.size,
    dependencies: v.dependencies.filter((d) => d.dependency_type === 'required' && d.project_id).map((d) => ({ source: 'modrinth' as const, projectId: d.project_id! }))
  }
}

async function mrResolve(projectId: string, kind: ContentKind, mc?: string, loader?: LoaderType): Promise<ResolvedFile> {
  const project = await getJson<{ title: string; icon_url?: string }>(`${MR}/project/${encodeURIComponent(projectId)}`)
  const params = new URLSearchParams()
  const loaders = mrLoaders(kind, loader)
  if (loaders) params.set('loaders', JSON.stringify(loaders))
  if (mc && kind !== 'modpack') params.set('game_versions', JSON.stringify([mc]))
  const versions = await getJson<MrVersion[]>(`${MR}/project/${encodeURIComponent(projectId)}/version?${params}`)
  const pick = versions.find((v) => v.version_type === 'release') ?? versions[0]
  if (!pick) throw new Error(`${project.title} has no version for ${[mc, loader].filter(Boolean).join(' / ') || 'this profile'}.`)
  return mrToResolved(pick, project.title, project.icon_url)
}

/** Lookup by file hash → which Modrinth project/version a local file is. */
export async function mrIdentify(sha1s: string[]): Promise<Record<string, MrVersion>> {
  if (!sha1s.length) return {}
  return postJson(`${MR}/version_files`, { hashes: sha1s, algorithm: 'sha1' })
}

export async function mrUpdates(sha1s: string[], mc: string, loader: LoaderType): Promise<Record<string, MrVersion>> {
  if (!sha1s.length) return {}
  const loaders = loader === 'quilt' ? ['quilt', 'fabric'] : [loader]
  return postJson(`${MR}/version_files/update`, { hashes: sha1s, algorithm: 'sha1', loaders, game_versions: [mc] })
}
export { mrToResolved, type MrVersion }

// ---------- CurseForge (https://docs.curseforge.com/rest-api/) ----------
function cfKey(): string {
  const k = settings.get().curseforgeApiKey.trim()
  if (!k) throw new Error('CurseForge needs an API key. Get one free at console.curseforge.com and paste it in Settings → Downloads.')
  return k
}
async function cf<T>(path: string): Promise<T> {
  const r = await request(`${CF}${path}`, { headers: { 'x-api-key': cfKey(), Accept: 'application/json' } })
  if (r.status === 403) throw new Error('CurseForge rejected the API key. Check it in Settings → Downloads.')
  if (!r.ok) throw new HttpError(r.status, `${CF}${path}`, await r.text())
  return ((await r.json()) as { data: T }).data
}

async function cfSearch(q: ContentSearchQuery) {
  const p = new URLSearchParams({
    gameId: String(CF_GAME), classId: String(CF_CLASS[q.kind]), searchFilter: q.query, pageSize: String(q.limit ?? 20), index: String(q.offset ?? 0),
    sortField: q.sort === 'downloads' ? '6' : q.sort === 'updated' ? '3' : q.sort === 'newest' ? '11' : '2', sortOrder: 'desc'
  })
  if (q.mcVersion && q.kind !== 'modpack') p.set('gameVersion', q.mcVersion)
  const lt = q.kind === 'mod' && q.loader ? CF_LOADER[q.loader] : undefined
  if (lt) p.set('modLoaderType', String(lt))
  const r = await request(`${CF}/mods/search?${p}`, { headers: { 'x-api-key': cfKey() } })
  if (!r.ok) throw new HttpError(r.status, 'curseforge search', await r.text())
  const j = (await r.json()) as { data: Record<string, any>[]; pagination: { totalCount: number } } // eslint-disable-line @typescript-eslint/no-explicit-any
  const hits: ContentSearchHit[] = j.data.map((m) => ({
    source: 'curseforge', projectId: String(m.id), slug: m.slug, title: m.name, description: m.summary,
    author: m.authors?.[0]?.name ?? '', iconUrl: m.logo?.thumbnailUrl, downloads: m.downloadCount,
    categories: (m.categories ?? []).map((c: { name: string }) => c.name), url: m.links?.websiteUrl ?? `https://www.curseforge.com/minecraft/mc-mods/${m.slug}`
  }))
  return { hits, total: Math.min(j.pagination.totalCount, 10000) }
}

interface CfFile { id: number; modId: number; displayName: string; fileName: string; downloadUrl: string | null; fileLength: number; hashes: { value: string; algo: number }[]; releaseType: number; dependencies: { modId: number; relationType: number }[] }

export function cfFileToResolved(f: CfFile, title: string, iconUrl?: string): ResolvedFile {
  return {
    source: 'curseforge', projectId: String(f.modId), versionId: String(f.id), versionNumber: f.displayName, title, iconUrl,
    fileName: f.fileName, url: f.downloadUrl, sha1: f.hashes.find((h) => h.algo === 1)?.value, size: f.fileLength,
    dependencies: f.dependencies.filter((d) => d.relationType === 3).map((d) => ({ source: 'curseforge' as const, projectId: String(d.modId) }))
  }
}

async function cfResolve(projectId: string, kind: ContentKind, mc?: string, loader?: LoaderType): Promise<ResolvedFile> {
  const mod = await cf<{ name: string; logo?: { thumbnailUrl: string }; links?: { websiteUrl?: string } }>(`/mods/${projectId}`)
  const p = new URLSearchParams({ pageSize: '50' })
  if (mc && kind !== 'modpack') p.set('gameVersion', mc)
  const lt = kind === 'mod' && loader ? CF_LOADER[loader] : undefined
  if (lt) p.set('modLoaderType', String(lt))
  const files = await cf<CfFile[]>(`/mods/${projectId}/files?${p}`)
  const pick = files.find((f) => f.releaseType === 1) ?? files[0]
  if (!pick) throw new Error(`${mod.name} has no file for ${[mc, loader].filter(Boolean).join(' / ')}.`)
  const r = cfFileToResolved(pick, mod.name, mod.logo?.thumbnailUrl)
  if (!r.url) throw new Error(`The author of ${mod.name} does not allow downloads outside CurseForge. Download it from ${mod.links?.websiteUrl ?? 'curseforge.com'} and use "Add file".`)
  return r
}

export async function cfFiles(fileIds: number[]): Promise<CfFile[]> {
  const r = await request(`${CF}/mods/files`, { method: 'POST', headers: { 'x-api-key': cfKey(), 'Content-Type': 'application/json' }, body: JSON.stringify({ fileIds }) })
  if (!r.ok) throw new HttpError(r.status, 'curseforge files', await r.text())
  return ((await r.json()) as { data: CfFile[] }).data
}

// ---------- facade ----------
export function search(q: ContentSearchQuery) { return q.source === 'curseforge' ? cfSearch(q) : mrSearch(q) }
export function resolve(source: 'modrinth' | 'curseforge', projectId: string, kind: ContentKind, mc?: string, loader?: LoaderType) {
  return source === 'curseforge' ? cfResolve(projectId, kind, mc, loader) : mrResolve(projectId, kind, mc, loader)
}
