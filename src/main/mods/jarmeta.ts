import { readEntries, readEntriesFromBuffer } from '../zip'

export interface ModMeta {
  modId?: string
  name?: string
  version?: string
  loaders: string[] // fabric | quilt | forge | neoforge
  depends: { id: string; range?: string; mandatory: boolean }[]
  breaks: { id: string; range?: string }[]
  provides: string[]
  iconDataUrl?: string
}

/** Minimal TOML reader for mods.toml / neoforge.mods.toml (only what mod metadata uses). */
export function parseModsToml(src: string): { top: Record<string, unknown>; mods: Record<string, unknown>[]; deps: Record<string, Record<string, unknown>[]> } {
  const top: Record<string, unknown> = {}
  const mods: Record<string, unknown>[] = []
  const deps: Record<string, Record<string, unknown>[]> = {}
  let cur: Record<string, unknown> | null = top
  const lines = src.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const arr = /^\[\[\s*([^\]]+?)\s*\]\]/.exec(line)
    if (arr) {
      const name = arr[1]
      const obj: Record<string, unknown> = {}
      if (name === 'mods') mods.push(obj)
      else if (name.startsWith('dependencies.')) {
        const id = name.slice('dependencies.'.length).replace(/^"|"$/g, '')
        ;(deps[id] ??= []).push(obj)
      }
      cur = obj
      continue
    }
    if (/^\[[^[]/.test(line)) { cur = null; continue } // plain tables we do not need
    const kv = /^([A-Za-z0-9_."-]+)\s*=\s*(.*)$/.exec(line)
    if (!kv || !cur) continue
    let [, key, raw] = kv
    key = key.replace(/^"|"$/g, '')
    if (raw.startsWith('"""') || raw.startsWith("'''")) {
      const q = raw.slice(0, 3)
      let body = raw.slice(3)
      while (!body.includes(q) && i + 1 < lines.length) body += '\n' + lines[++i]
      cur[key] = body.slice(0, body.indexOf(q))
      continue
    }
    line = raw.replace(/\s+#.*$/, '').trim()
    let val: unknown = line
    const str = /^"((?:[^"\\]|\\.)*)"|^'([^']*)'/.exec(line)
    if (str) val = str[1] !== undefined ? str[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\') : str[2]
    else if (line === 'true' || line === 'false') val = line === 'true'
    else if (/^-?\d+(\.\d+)?$/.test(line)) val = Number(line)
    cur[key] = val
  }
  return { top, mods, deps }
}

type FabricDeps = Record<string, string | string[]>

function fromFabric(j: Record<string, unknown>, loader: 'fabric' | 'quilt'): Partial<ModMeta> {
  const depends = Object.entries((j.depends ?? {}) as FabricDeps).map(([id, r]) => ({ id, range: Array.isArray(r) ? r.join(' || ') : r, mandatory: true }))
  const breaks = Object.entries((j.breaks ?? {}) as FabricDeps).map(([id, r]) => ({ id, range: Array.isArray(r) ? r.join(' || ') : r }))
  const provides = (j.provides as string[] | undefined) ?? []
  return { modId: j.id as string, name: (j.name as string) ?? (j.id as string), version: j.version as string, loaders: [loader], depends, breaks, provides }
}

function fromQuilt(j: Record<string, unknown>): Partial<ModMeta> {
  const q = (j.quilt_loader ?? {}) as Record<string, unknown>
  const meta = (q.metadata ?? {}) as Record<string, unknown>
  const norm = (d: unknown) => (typeof d === 'string' ? { id: d } : (d as { id: string; versions?: string | string[]; optional?: boolean }))
  const depends = ((q.depends as unknown[]) ?? []).map(norm).map((d: { id: string; versions?: string | string[]; optional?: boolean }) => ({
    id: d.id, range: Array.isArray(d.versions) ? d.versions.join(' || ') : d.versions, mandatory: !d.optional
  }))
  const breaks = ((q.breaks as unknown[]) ?? []).map(norm).map((d: { id: string; versions?: string | string[] }) => ({ id: d.id, range: Array.isArray(d.versions) ? d.versions.join(' || ') : d.versions }))
  const provides = ((q.provides as unknown[]) ?? []).map((p) => (typeof p === 'string' ? p : (p as { id: string }).id))
  return { modId: q.id as string, name: (meta.name as string) ?? (q.id as string), version: q.version as string, loaders: ['quilt'], depends, breaks, provides }
}

function fromToml(src: string, loader: 'forge' | 'neoforge', jarVersion?: string): Partial<ModMeta> {
  const t = parseModsToml(src)
  const m = t.mods[0] ?? {}
  const modId = m.modId as string | undefined
  let version = m.version as string | undefined
  if (version === '${file.jarVersion}') version = jarVersion
  const depends: ModMeta['depends'] = []
  const breaks: ModMeta['breaks'] = []
  for (const d of (modId && t.deps[modId]) || []) {
    const id = d.modId as string
    const type = (d.type as string | undefined)?.toLowerCase()
    const mandatory = type ? type === 'required' : d.mandatory !== false
    if (type === 'incompatible') breaks.push({ id, range: d.versionRange as string })
    else depends.push({ id, range: d.versionRange as string, mandatory })
  }
  return { modId, name: (m.displayName as string) ?? modId, version, loaders: [loader], depends, breaks, provides: t.mods.slice(1).map((x) => x.modId as string).filter(Boolean), iconPath: m.logoFile as string } as Partial<ModMeta> & { iconPath?: string }
}

/** Read loader metadata from a mod jar. Never throws: unreadable jars return an empty meta. */
export async function readModMeta(jarPath: string, withIcon = true): Promise<ModMeta> {
  const empty: ModMeta = { loaders: [], depends: [], breaks: [], provides: [] }
  let files: Map<string, Buffer>
  const wanted = new Set(['fabric.mod.json', 'quilt.mod.json', 'META-INF/mods.toml', 'META-INF/neoforge.mods.toml', 'mcmod.info', 'META-INF/MANIFEST.MF'])
  const nested = (n: string) => /^META-INF\/(jars|jarjar)\/[^/]+\.jar$/.test(n)
  try { files = await readEntries(jarPath, (n) => wanted.has(n) || nested(n)) } catch { return empty }

  const loaders = new Set<string>()
  let meta: Partial<ModMeta> & { iconPath?: string } = {}
  const txt = (n: string) => files.get(n)?.toString('utf8')
  const jarVersion = /Implementation-Version:\s*(\S+)/.exec(txt('META-INF/MANIFEST.MF') ?? '')?.[1]

  try {
    if (files.has('quilt.mod.json')) { const q = fromQuilt(JSON.parse(txt('quilt.mod.json')!)); meta = { ...meta, ...q }; loaders.add('quilt') }
    if (files.has('fabric.mod.json')) {
      const j = JSON.parse(txt('fabric.mod.json')!.replace(/[\u0000-\u001f]+/g, ' '))
      const f = fromFabric(j, 'fabric')
      if (!meta.modId) meta = { ...f, iconPath: typeof j.icon === 'string' ? j.icon : j.icon ? Object.values(j.icon as Record<string, string>).pop() : undefined }
      loaders.add('fabric'); loaders.add('quilt') // Quilt loads Fabric mods
    }
    if (files.has('META-INF/neoforge.mods.toml')) { const n = fromToml(txt('META-INF/neoforge.mods.toml')!, 'neoforge', jarVersion); if (!meta.modId) meta = n; loaders.add('neoforge') }
    if (files.has('META-INF/mods.toml')) {
      const f = fromToml(txt('META-INF/mods.toml')!, 'forge', jarVersion)
      if (!meta.modId) meta = f
      loaders.add('forge')
      // NeoForge for 1.20.1–1.20.4 still reads mods.toml with loaderVersion/forge deps
      if (f.depends?.some((d) => d.id === 'neoforge')) loaders.add('neoforge')
    }
    if (!meta.modId && files.has('mcmod.info')) {
      const arr = JSON.parse(txt('mcmod.info')!)
      const m = Array.isArray(arr) ? arr[0] : arr.modList?.[0]
      if (m) meta = { modId: m.modid, name: m.name, version: m.version, depends: [], breaks: [], provides: [] }
      loaders.add('forge')
    }
  } catch { /* malformed metadata: keep what we have */ }

  // Jar-in-jar: bundled libraries/modules also satisfy dependencies (e.g. Fabric API modules).
  const provides = new Set(meta.provides ?? [])
  for (const [name, buf] of files) {
    if (!nested(name)) continue
    try {
      const inner = await readEntriesFromBuffer(buf, (n) => n === 'fabric.mod.json' || n === 'quilt.mod.json' || n === 'META-INF/mods.toml' || n === 'META-INF/neoforge.mods.toml')
      const fj = inner.get('fabric.mod.json')
      if (fj) { const j = JSON.parse(fj.toString().replace(/[\u0000-\u001f]+/g, ' ')); if (j.id) provides.add(j.id); (j.provides ?? []).forEach((p: string) => provides.add(p)) }
      const qj = inner.get('quilt.mod.json')
      if (qj) { const id = JSON.parse(qj.toString()).quilt_loader?.id; if (id) provides.add(id) }
      for (const t of ['META-INF/mods.toml', 'META-INF/neoforge.mods.toml']) {
        const tb = inner.get(t)
        if (tb) parseModsToml(tb.toString()).mods.forEach((m) => m.modId && provides.add(m.modId as string))
      }
    } catch { /* not a mod jar */ }
  }
  meta.provides = [...provides]

  let iconDataUrl: string | undefined
  if (withIcon && meta.iconPath) {
    try {
      const icon = (await readEntries(jarPath, (n) => n === meta.iconPath!.replace(/^\//, ''), 512 * 1024)).values().next().value
      if (icon) iconDataUrl = 'data:image/png;base64,' + icon.toString('base64')
    } catch { /* ignore */ }
  }
  return { modId: meta.modId, name: meta.name, version: meta.version, loaders: [...loaders], depends: meta.depends ?? [], breaks: meta.breaks ?? [], provides: meta.provides ?? [], iconDataUrl }
}
