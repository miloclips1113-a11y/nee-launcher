import { spawn, type ChildProcess } from 'node:child_process'
import { app, BrowserWindow } from 'electron'
import { createWriteStream, existsSync, mkdirSync, rmSync, type WriteStream } from 'node:fs'
import { basename, join } from 'node:path'
import { paths, classpathSep } from '../paths'
import { settings } from '../settings'
import { getValidSession } from '../accounts'
import { ensureLoader } from '../loaders'
import { resolveJava } from '../java'
import { gameDirOf, getProfile, touchProfile } from '../profiles'
import { push, toast } from '../events'
import { extract } from '../zip'
import { compareVersions } from '../semver'
import { env, installResolved, materializeLegacyAssets, resolveLibraries, resolveVersion, versionJarPath } from './version'
import { expandArgs, redactArgs, splitArgs, substitute, type Features } from './rules'
import type { LaunchState } from '../../shared/types'

const states = new Map<string, LaunchState>()
const procs = new Map<string, ChildProcess>()
const meta = new Map<string, { version: string; server?: string }>()
type Listener = (s: LaunchState, version: string, server?: string) => void
const listeners: Listener[] = []
export const addLaunchListener = (l: Listener) => listeners.push(l)

function set(profileId: string, s: Omit<LaunchState, 'profileId'>) {
  const prev = states.get(profileId)
  const next: LaunchState = { ...prev, ...s, profileId }
  states.set(profileId, next)
  push({ type: 'launch', state: next })
  const m = meta.get(profileId)
  for (const l of listeners) { try { l(next, m?.version ?? '', m?.server) } catch { /* ignore */ } }
}
export const launchStates = () => [...states.values()]

export function parseAddress(addr: string): { host: string; port: number } {
  const a = addr.trim()
  const v6 = /^\[(.+)\](?::(\d+))?$/.exec(a)
  if (v6) return { host: v6[1], port: Number(v6[2] ?? 25565) }
  const i = a.lastIndexOf(':')
  if (i > 0 && a.indexOf(':') === i) return { host: a.slice(0, i), port: Number(a.slice(i + 1)) || 25565 }
  return { host: a, port: 25565 }
}

async function extractNatives(libs: ReturnType<typeof resolveLibraries>, dir: string) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const l of libs.filter((x) => x.native)) {
    if (!existsSync(l.path)) continue
    await extract(l.path, dir, (name) => {
      if (name.startsWith('META-INF/')) return null
      if (l.exclude?.some((ex) => name.startsWith(ex))) return null
      if (!/\.(dll|so|dylib|jnilib)$/i.test(name)) return null
      return basename(name) // flatten LWJGL 3 platform folders
    })
  }
}

export async function launchProfile(profileId: string, opts: { server?: string } = {}): Promise<void> {
  if (procs.has(profileId)) throw new Error('This profile is already running.')
  const profile = getProfile(profileId)
  const s = settings.get()
  meta.set(profileId, { version: profile.mcVersion, server: opts.server })
  try {
    set(profileId, { stage: 'auth', message: 'Checking your Microsoft account…', logTail: [] })
    const session = await getValidSession()

    set(profileId, { stage: 'installing', message: `Preparing ${profile.loader === 'vanilla' ? 'Minecraft' : profile.loader} ${profile.mcVersion}…` })
    const loaded = await ensureLoader(profile.loader, profile.mcVersion, profile.loaderVersion)
    const versionId = loaded.id
    // Pin the loader version that was auto-selected so mod checks and exports stay consistent.
    if (!profile.loaderVersion && loaded.loaderVersion) touchProfile(profileId, { loaderVersion: loaded.loaderVersion })
    const v = await resolveVersion(versionId)
    await installResolved(v, `${profile.name} — ${versionId}`)

    set(profileId, { stage: 'java', message: 'Finding Java…' })
    const java = await resolveJava({
      explicit: profile.javaPath || s.defaultJavaPath || undefined,
      component: v.javaVersion?.component ?? 'jre-legacy',
      major: v.javaVersion?.majorVersion ?? 8,
      autoDownload: s.autoDownloadJava
    })

    set(profileId, { stage: 'starting', message: 'Starting Minecraft…' })
    const gameDir = gameDirOf(profile)
    const e = env()
    const libs = resolveLibraries(v, e)
    const nativesDir = join(paths.natives(), versionId)
    await extractNatives(libs, nativesDir)
    const assetsDir = materializeLegacyAssets(v, gameDir)

    const jarId = v.jar ?? v.id
    const cp = [...new Set([...libs.filter((l) => !l.native || /:natives-/.test(l.name)).map((l) => l.path), versionJarPath(jarId)])]
      .filter((p) => existsSync(p))

    const res = profile.resolution ?? { width: 1280, height: 720, fullscreen: false }
    const server = opts.server ? parseAddress(opts.server) : null
    const quickPlay = !!server && !!v.arguments?.game && compareVersions(profile.mcVersion, '1.20') >= 0
    const features: Features = {
      is_demo_user: false,
      has_custom_resolution: !res.fullscreen,
      has_quick_plays_support: false,
      is_quick_play_singleplayer: false,
      is_quick_play_multiplayer: quickPlay,
      is_quick_play_realms: false
    }
    const vars: Record<string, string> = {
      auth_player_name: session.name,
      version_name: versionId,
      game_directory: gameDir,
      assets_root: paths.assets(),
      game_assets: assetsDir,
      assets_index_name: v.assetIndex?.id ?? v.assets ?? 'legacy',
      auth_uuid: session.uuid,
      auth_access_token: session.accessToken,
      auth_session: `token:${session.accessToken}:${session.uuid}`,
      auth_xuid: session.xuid || '0',
      clientid: settings.get().msClientId,
      user_type: 'msa',
      user_properties: '{}',
      version_type: v.type ?? 'release',
      natives_directory: nativesDir,
      launcher_name: 'nee-launcher',
      launcher_version: app.getVersion(),
      classpath: cp.join(classpathSep),
      classpath_separator: classpathSep,
      library_directory: paths.libraries(),
      resolution_width: String(res.width),
      resolution_height: String(res.height),
      quickPlayMultiplayer: server ? `${server.host}:${server.port}` : '',
      quickPlayPath: join(gameDir, 'quickPlay', 'log.json')
    }

    const jvm: string[] = []
    if (profile.ramMinMb) jvm.push(`-Xms${profile.ramMinMb}M`)
    jvm.push(`-Xmx${profile.ramMaxMb ?? s.defaultRamMaxMb}M`)
    jvm.push(...splitArgs(profile.jvmArgs ?? s.defaultJvmArgs))
    if (v.arguments?.jvm) {
      jvm.push(...expandArgs(v.arguments.jvm, e, features, vars))
    } else {
      if (e.os === 'osx') jvm.push('-XstartOnFirstThread')
      if (e.os === 'windows') jvm.push('-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump')
      jvm.push(`-Djava.library.path=${nativesDir}`, '-Dminecraft.launcher.brand=nee-launcher', `-Dminecraft.launcher.version=${app.getVersion()}`, '-cp', vars.classpath)
    }
    if (v.logging?.client?.argument && v.logging.client.file) {
      jvm.push(substitute(v.logging.client.argument, { path: join(paths.assets(), 'log_configs', v.logging.client.file.id) }))
    }

    let game: string[]
    if (v.arguments?.game) game = expandArgs(v.arguments.game, e, features, vars)
    else game = splitArgs(v.minecraftArguments).map((a) => substitute(a, vars))
    if (res.fullscreen) game.push('--fullscreen')
    else if (!v.arguments?.game) game.push('--width', String(res.width), '--height', String(res.height))
    if (server && !quickPlay) game.push('--server', server.host, '--port', String(server.port))
    game.push(...splitArgs(profile.gameArgs))

    const args = [...jvm, v.mainClass, ...game]
    const secrets = [session.accessToken]
    mkdirSync(paths.logs(), { recursive: true })
    const logFile: WriteStream = createWriteStream(join(paths.logs(), `${profile.id}-latest.log`))
    logFile.write(`[NEE] ${java} ${redactArgs(args, secrets).join(' ')}\n`)

    const detached = s.afterLaunch === 'close'
    const child = spawn(java, args, { cwd: gameDir, detached, windowsHide: false, env: { ...process.env, JAVA_TOOL_OPTIONS: undefined } as NodeJS.ProcessEnv })
    procs.set(profileId, child)
    const started = Date.now()
    touchProfile(profileId, { lastPlayed: started })

    const tail: string[] = []
    let buffer: string[] = []
    let flushT: NodeJS.Timeout | null = null
    const onData = (d: Buffer) => {
      const text = redactArgs([d.toString()], secrets)[0]
      logFile.write(text)
      for (const line of text.split(/\r?\n/)) if (line) { tail.push(line); buffer.push(line) }
      while (tail.length > 200) tail.shift()
      if (!flushT) flushT = setTimeout(() => { flushT = null; push({ type: 'gameLog', profileId, lines: buffer }); buffer = [] }, 200)
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.on('error', (err) => { set(profileId, { stage: 'error', message: `Could not start Java: ${err.message}` }); procs.delete(profileId) })
    child.on('spawn', () => set(profileId, { stage: 'running', pid: child.pid, message: `Playing as ${session.name}` }))
    child.on('exit', (code) => {
      procs.delete(profileId)
      logFile.end()
      const p = getProfile(profileId)
      touchProfile(profileId, { totalPlayMs: (p.totalPlayMs ?? 0) + (Date.now() - started) })
      const crashed = code !== 0 && code !== null && Date.now() - started > 0
      set(profileId, {
        stage: crashed ? 'error' : 'exited', exitCode: code, logTail: tail.slice(-40),
        message: crashed ? `Minecraft exited with code ${code}. Check the log below (or ${join(paths.logs(), `${profile.id}-latest.log`)}).` : 'Game closed'
      })
      const w = BrowserWindow.getAllWindows()[0]
      if (w && !w.isDestroyed() && s.afterLaunch === 'minimize') w.restore()
    })

    const w = BrowserWindow.getAllWindows()[0]
    if (s.afterLaunch === 'minimize') w?.minimize()
    if (s.afterLaunch === 'close') { child.unref(); setTimeout(() => app.quit(), 1500) }
  } catch (err) {
    procs.delete(profileId)
    const msg = (err as Error).message
    set(profileId, { stage: 'error', message: msg })
    toast('error', msg)
    throw err
  }
}

export function killGame(profileId: string): void {
  const p = procs.get(profileId)
  if (p && !p.killed) p.kill()
}
export const isRunning = (profileId: string) => procs.has(profileId)
