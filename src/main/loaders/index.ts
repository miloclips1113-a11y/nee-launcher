import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataRoot, paths } from '../paths'
import { getJson, request } from '../http'
import { downloads } from '../download/manager'
import { readEntry } from '../zip'
import { ensureVanillaJson, installVersion, readLocalJson, versionDir, versionJsonPath, type VersionJson } from '../minecraft/version'
import { resolveJava } from '../java'
import { settings } from '../settings'
import { compareVersions } from '../semver'
import type { LoaderType, LoaderVersion } from '../../shared/types'

const FABRIC = 'https://meta.fabricmc.net/v2'
const QUILT = 'https://meta.quiltmc.org/v3'
const FORGE_MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge'
const NEO_MAVEN = 'https://maven.neoforged.net/releases/net/neoforged'

// ---------- version lists ----------
export async function loaderGameVersions(loader: LoaderType): Promise<string[]> {
  switch (loader) {
    case 'fabric': return (await getJson<{ version: string; stable: boolean }[]>(`${FABRIC}/versions/game`)).map((v) => v.version)
    case 'quilt': return (await getJson<{ version: string }[]>(`${QUILT}/versions/game`)).map((v) => v.version)
    case 'forge': {
      const promos = await getJson<{ promos: Record<string, string> }>('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')
      return [...new Set(Object.keys(promos.promos).map((k) => k.replace(/-(latest|recommended)$/, '')))].sort(compareVersions).reverse()
    }
    case 'neoforge': {
      const vs = await neoVersions()
      return [...new Set(vs.map(neoToMc))].sort(compareVersions).reverse()
    }
    default: return []
  }
}

async function neoVersions(): Promise<string[]> {
  const r = await getJson<{ versions: string[] }>('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge')
  return r.versions
}

/** NeoForge numbering: 21.1.x → MC 1.21.1, 20.4.x → 1.20.4, 21.0.x → 1.21; year-based MC (26.x+) keeps its own numbers. */
export function neoToMc(v: string): string {
  const nums = v.split(/[.-]/)
  const major = Number(nums[0]), minor = Number(nums[1])
  if (major >= 25) {
    // e.g. 26.1.0.12 → 26.1, 26.1.1.3 → 26.1.1
    const patch = Number(nums[2])
    return patch > 0 ? `${major}.${minor}.${patch}` : `${major}.${minor}`
  }
  return minor === 0 ? `1.${major}` : `1.${major}.${minor}`
}

export async function loaderVersions(loader: LoaderType, mc: string): Promise<LoaderVersion[]> {
  switch (loader) {
    case 'fabric': {
      const list = await getJson<{ loader: { version: string; stable: boolean } }[]>(`${FABRIC}/versions/loader/${encodeURIComponent(mc)}`)
      return list.map((x, i) => ({ version: x.loader.version, stable: x.loader.stable, recommended: i === list.findIndex((y) => y.loader.stable) }))
    }
    case 'quilt': {
      const list = await getJson<{ loader: { version: string } }[]>(`${QUILT}/versions/loader/${encodeURIComponent(mc)}`)
      return list.map((x) => ({ version: x.loader.version, stable: !/beta|alpha|pre|rc/i.test(x.loader.version) }))
        .map((x, i, a) => ({ ...x, recommended: i === a.findIndex((y) => y.stable) }))
    }
    case 'forge': {
      const xml = await (await request(`${FORGE_MAVEN}/maven-metadata.xml`)).text()
      const promos = await getJson<{ promos: Record<string, string> }>('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json').catch(() => ({ promos: {} as Record<string, string> }))
      const rec = promos.promos[`${mc}-recommended`]
      const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]).filter((v) => v.startsWith(`${mc}-`))
      return all.map((v) => v.slice(mc.length + 1)).sort(compareVersions).reverse()
        .map((v) => ({ version: v, stable: true, recommended: v === rec }))
    }
    case 'neoforge': {
      if (mc === '1.20.1') {
        const r = await getJson<{ versions: string[] }>('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/forge')
        return r.versions.filter((v) => v.startsWith('1.20.1-')).reverse().map((v) => ({ version: v, stable: !/beta/.test(v) }))
      }
      const vs = (await neoVersions()).filter((v) => neoToMc(v) === mc).reverse()
      return vs.map((v) => ({ version: v, stable: !/beta|alpha/.test(v) })).map((x, i, a) => ({ ...x, recommended: i === a.findIndex((y) => y.stable) }))
    }
    default: return []
  }
}

// ---------- install ----------
/** Installs the loader for a Minecraft version (if needed) and returns the version id to launch. */
export async function ensureLoader(loader: LoaderType, mc: string, loaderVersion?: string): Promise<{ id: string; loaderVersion?: string }> {
  await ensureVanillaJson(mc)
  if (loader === 'vanilla') return { id: mc }
  let lv = loaderVersion
  if (!lv) {
    const list = await loaderVersions(loader, mc)
    lv = (list.find((x) => x.recommended) ?? list.find((x) => x.stable) ?? list[0])?.version
    if (!lv) throw new Error(`${loader} is not available for Minecraft ${mc}.`)
  }
  let id: string
  switch (loader) {
    case 'fabric': id = await installProfileJson(`${FABRIC}/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(lv)}/profile/json`); break
    case 'quilt': id = await installProfileJson(`${QUILT}/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(lv)}/profile/json`); break
    case 'forge': id = await installViaInstaller('Forge', mc, `${FORGE_MAVEN}/${mc}-${lv}/forge-${mc}-${lv}-installer.jar`); break
    case 'neoforge': {
      const url = mc === '1.20.1'
        ? `${NEO_MAVEN}/forge/${lv}/forge-${lv}-installer.jar`
        : `${NEO_MAVEN}/neoforge/${lv}/neoforge-${lv}-installer.jar`
      id = await installViaInstaller('NeoForge', mc, url); break
    }
    default: throw new Error(`Unknown loader ${loader}`)
  }
  return { id, loaderVersion: lv }
}

/** Fabric & Quilt publish a ready version JSON that inherits from vanilla. */
async function installProfileJson(url: string): Promise<string> {
  const json = await getJson<VersionJson>(url)
  if (!readLocalJson(json.id)) {
    mkdirSync(versionDir(json.id), { recursive: true })
    writeFileSync(versionJsonPath(json.id), JSON.stringify(json, null, 2))
  }
  return json.id
}

/**
 * Forge and NeoForge must run their official installer, which downloads and patches ("processes") libraries.
 * We run it headless against the launcher's data directory.
 */
async function installViaInstaller(label: string, mc: string, installerUrl: string): Promise<string> {
  const cacheDir = join(paths.cache(), 'installers'); mkdirSync(cacheDir, { recursive: true })
  const jar = join(cacheDir, installerUrl.split('/').pop()!)
  await downloads.run(`${label} installer`, [{ url: installerUrl, path: jar }])

  const vj = await readEntry(jar, 'version.json')
  if (!vj) throw new Error(`${label} installer for ${mc} is too old for automatic installation (no version.json). Use ${label} 1.12.2 or newer.`)
  const id = (JSON.parse(vj.toString()) as VersionJson).id
  if (readLocalJson(id)) return id

  // The installer expects the vanilla files and a launcher_profiles.json in the target directory.
  await installVersion(mc)
  const root = dataRoot()
  const lp = join(root, 'launcher_profiles.json')
  if (!existsSync(lp)) writeFileSync(lp, JSON.stringify({ profiles: {}, selectedProfile: '', clientToken: '' }))

  const mcJson = (await ensureVanillaJson(mc)).javaVersion
  const java = await resolveJava({
    explicit: settings.get().defaultJavaPath, component: mcJson?.component ?? 'jre-legacy',
    major: mcJson?.majorVersion ?? 8, autoDownload: settings.get().autoDownloadJava
  })
  const javaCli = process.platform === 'win32' ? java.replace(/javaw\.exe$/i, 'java.exe') : java

  const run = (flag: string) => new Promise<{ code: number | null; log: string }>((res) => {
    let log = ''
    const p = spawn(javaCli, ['-jar', jar, flag, root], { cwd: cacheDir, windowsHide: true })
    p.stdout.on('data', (d) => { log += d })
    p.stderr.on('data', (d) => { log += d })
    p.on('error', (e) => res({ code: -1, log: String(e) }))
    p.on('close', (code) => res({ code, log }))
  })
  let r = await run('--installClient')
  if (r.code !== 0 && /not a recognized option|UnrecognizedOption/i.test(r.log)) r = await run('--install-client')
  if (r.code !== 0 || !readLocalJson(id)) {
    const tail = r.log.trim().split('\n').slice(-8).join('\n')
    throw new Error(`${label} installer failed (exit ${r.code}).\n${tail}`)
  }
  return id
}
