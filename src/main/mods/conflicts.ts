import type { ModIssue, LoaderType } from '../../shared/types'
import type { ModMeta } from './jarmeta'
import { matchesFabricRange, matchesMavenRange } from '../semver'

export interface ModEntry { fileName: string; meta: ModMeta }

// Ids provided by the game / loader itself.
const PLATFORM_IDS = new Set(['minecraft', 'java', 'fabricloader', 'fabric-loader', 'quilt_loader', 'quilt_base', 'forge', 'neoforge', 'javafml', 'lowcodefml', 'mixinextras'])

/**
 * Detects: mods for a different loader, duplicate mod ids, Minecraft version mismatches,
 * missing required dependencies, version-range mismatches and declared incompatibilities.
 */
export function analyzeMods(mods: ModEntry[], loader: LoaderType, mcVersion: string, loaderVersion?: string): ModIssue[] {
  const issues: ModIssue[] = []
  if (loader === 'vanilla' && mods.length) {
    issues.push({ severity: 'error', message: 'This profile uses vanilla Minecraft, so mods in the mods folder will not load. Switch the profile to Fabric, Quilt, Forge or NeoForge.' })
    return issues
  }
  const present = new Map<string, { file: string; version?: string }>()
  for (const m of mods) {
    if (!m.meta.modId) continue
    const prev = present.get(m.meta.modId)
    if (prev && prev.file !== m.fileName) {
      issues.push({ severity: 'error', fileName: m.fileName, message: `Duplicate mod "${m.meta.modId}": also provided by ${prev.file}. Remove one of them.` })
    }
    present.set(m.meta.modId, { file: m.fileName, version: m.meta.version })
    for (const p of m.meta.provides) if (!present.has(p)) present.set(p, { file: m.fileName, version: m.meta.version })
  }
  if (present.has('fabric-api')) present.set('fabric', present.get('fabric-api')!) // legacy alias
  const hasFabricApi = present.has('fabric-api') || present.has('fabric') || present.has('qsl') || present.has('quilted_fabric_api')

  const loaderMatches = (l: string[]) => l.length === 0 || l.includes(loader)
  const isForgeLike = loader === 'forge' || loader === 'neoforge'

  for (const m of mods) {
    const meta = m.meta
    const name = meta.name ?? m.fileName
    if (!loaderMatches(meta.loaders)) {
      issues.push({ severity: 'error', fileName: m.fileName, message: `${name} is a ${meta.loaders.join('/')} mod and will not load on ${loader}.` })
      continue
    }
    for (const d of meta.depends) {
      if (d.id === 'minecraft') {
        const ok = isForgeLike || d.range?.startsWith('[') || d.range?.startsWith('(') ? matchesMavenRange(mcVersion, d.range) : matchesFabricRange(mcVersion, d.range)
        if (!ok) issues.push({ severity: 'error', fileName: m.fileName, message: `${name} requires Minecraft ${d.range}, but this profile uses ${mcVersion}.` })
        continue
      }
      if ((d.id === 'fabricloader' || d.id === 'neoforge' || d.id === 'forge') && loaderVersion && d.mandatory) {
        const relevant = (d.id === 'fabricloader' && loader === 'fabric') || d.id === loader
        if (relevant) {
          const lv = loader === 'forge' ? loaderVersion.replace(/^[^-]+-/, '') : loaderVersion
          const ok = d.id === 'fabricloader' ? matchesFabricRange(lv, d.range) : matchesMavenRange(lv, d.range)
          if (!ok) issues.push({ severity: 'warning', fileName: m.fileName, message: `${name} asks for ${d.id} ${d.range}; this profile uses ${loaderVersion}.` })
        }
        continue
      }
      if (PLATFORM_IDS.has(d.id) || !d.mandatory) continue
      if ((d.id.startsWith('fabric-') || d.id.startsWith('fabric_')) && hasFabricApi) continue
      const dep = present.get(d.id)
      if (!dep) {
        issues.push({ severity: 'error', fileName: m.fileName, message: `${name} needs "${d.id}"${d.range && d.range !== '*' ? ` (${d.range})` : ''}, which is not installed.` })
      } else if (dep.version && d.range) {
        const ok = isForgeLike ? matchesMavenRange(dep.version, d.range) : matchesFabricRange(dep.version, d.range)
        if (!ok) issues.push({ severity: 'warning', fileName: m.fileName, message: `${name} wants ${d.id} ${d.range}, but ${dep.version} is installed (${dep.file}).` })
      }
    }
    for (const b of meta.breaks) {
      const other = present.get(b.id)
      if (!other) continue
      const hit = !b.range || (isForgeLike ? matchesMavenRange(other.version ?? '0', b.range) : matchesFabricRange(other.version ?? '0', b.range))
      if (hit) issues.push({ severity: 'error', fileName: m.fileName, message: `${name} is incompatible with ${b.id}${b.range && b.range !== '*' ? ` ${b.range}` : ''} (${other.file}).` })
    }
  }
  return issues
}
