import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { JsonStore } from './store'
import { paths } from './paths'
import { settings } from './settings'
import type { GameOptions, Profile } from '../shared/types'

let store: JsonStore<Profile[]> | null = null
const st = () => (store ??= new JsonStore<Profile[]>(join(app.getPath('userData'), 'profiles.json'), []))

export function listProfiles(): Profile[] {
  return [...st().get()].sort((a, b) => (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created))
}
export function getProfile(id: string): Profile {
  const p = st().get().find((x) => x.id === id)
  if (!p) throw new Error('Profile not found')
  return p
}
export function gameDirOf(p: Profile): string {
  const dir = p.gameDir?.trim() || join(paths.instances(), p.id)
  mkdirSync(dir, { recursive: true })
  return dir
}

function sanitize(p: Profile): Profile {
  const name = (p.name ?? '').trim().slice(0, 48) || 'New profile'
  const clampRam = (n?: number) => (n === undefined ? undefined : Math.max(256, Math.min(65536, Math.round(n))))
  return { ...p, name, ramMinMb: clampRam(p.ramMinMb), ramMaxMb: clampRam(p.ramMaxMb) }
}

export function createProfile(partial: Partial<Profile>): Profile {
  const s = settings.get()
  const p = sanitize({
    id: randomUUID(), name: partial.name ?? 'New profile', icon: partial.icon ?? 'grass',
    mcVersion: partial.mcVersion ?? '', loader: partial.loader ?? 'vanilla', loaderVersion: partial.loaderVersion,
    gameDir: partial.gameDir, ramMinMb: partial.ramMinMb ?? s.defaultRamMinMb, ramMaxMb: partial.ramMaxMb ?? s.defaultRamMaxMb,
    javaPath: partial.javaPath, jvmArgs: partial.jvmArgs ?? s.defaultJvmArgs, gameArgs: partial.gameArgs,
    resolution: partial.resolution ?? { width: 1280, height: 720, fullscreen: false }, created: Date.now()
  })
  if (!p.mcVersion) throw new Error('Choose a Minecraft version for the profile.')
  st().update((l) => [...l, p])
  gameDirOf(p)
  return p
}

export function saveProfile(p: Profile): Profile {
  const clean = sanitize(p)
  if ((clean.ramMinMb ?? 0) > (clean.ramMaxMb ?? Infinity)) clean.ramMinMb = clean.ramMaxMb
  st().update((l) => l.map((x) => (x.id === p.id ? clean : x)))
  return clean
}

export function touchProfile(id: string, patch: Partial<Profile>): void {
  st().update((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)))
}

/** Duplicate settings and copy the instance's mods/config/packs (not worlds) into a new game dir. */
export function duplicateProfile(id: string): Profile {
  const src = getProfile(id)
  const copy = createProfile({ ...src, name: `${src.name} (copy)`, gameDir: undefined })
  const from = gameDirOf(src), to = gameDirOf(copy)
  for (const sub of ['mods', 'config', 'resourcepacks', 'shaderpacks', 'options.txt', '.nee-index.json']) {
    const a = join(from, sub)
    if (existsSync(a)) cpSync(a, join(to, sub), { recursive: true })
  }
  return copy
}

export async function deleteProfile(id: string, deleteFiles: boolean): Promise<void> {
  const p = getProfile(id)
  st().update((l) => l.filter((x) => x.id !== id))
  // Only ever delete launcher-managed instance folders, never a custom directory the user pointed at.
  if (deleteFiles && !p.gameDir) await rm(join(paths.instances(), p.id), { recursive: true, force: true })
}

// ---------- options.txt (FPS limit, VSync, graphics...) ----------
const OPT_KEYS: Record<keyof GameOptions, string> = {
  maxFps: 'maxFps', enableVsync: 'enableVsync', fullscreen: 'fullscreen', renderDistance: 'renderDistance',
  simulationDistance: 'simulationDistance', graphicsMode: 'graphicsMode', particles: 'particles',
  entityShadows: 'entityShadows', biomeBlendRadius: 'biomeBlendRadius', mipmapLevels: 'mipmapLevels', guiScale: 'guiScale'
}

function readOptions(dir: string): Map<string, string> {
  const m = new Map<string, string>()
  const f = join(dir, 'options.txt')
  if (!existsSync(f)) return m
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i > 0) m.set(line.slice(0, i), line.slice(i + 1))
  }
  return m
}

export function getGameOptions(profileId: string): GameOptions {
  const m = readOptions(gameDirOf(getProfile(profileId)))
  const out: GameOptions = {}
  for (const [k, key] of Object.entries(OPT_KEYS) as [keyof GameOptions, string][]) {
    const v = m.get(key)
    if (v === undefined) continue
    ;(out as Record<string, unknown>)[k] = v === 'true' ? true : v === 'false' ? false : Number(v.replace(/"/g, ''))
  }
  return out
}

/** Merge values into options.txt, preserving every other line the game wrote. */
export function setGameOptions(profileId: string, opts: GameOptions): void {
  const dir = gameDirOf(getProfile(profileId))
  const m = readOptions(dir)
  for (const [k, v] of Object.entries(opts) as [keyof GameOptions, unknown][]) {
    if (v === undefined || v === null || (typeof v === 'number' && Number.isNaN(v))) continue
    m.set(OPT_KEYS[k], String(v))
  }
  writeFileSync(join(dir, 'options.txt'), [...m].map(([k, v]) => `${k}:${v}`).join('\n') + '\n')
}
