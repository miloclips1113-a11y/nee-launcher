import { execFile } from 'node:child_process'
import { existsSync, readdirSync, mkdirSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import os from 'node:os'
import { paths } from './paths'
import { getJson } from './http'
import { downloads, type FileTask } from './download/manager'
import type { JavaInstall } from '../shared/types'

const exe = process.platform === 'win32' ? 'javaw.exe' : 'java'
const exeCli = process.platform === 'win32' ? 'java.exe' : 'java'

/** Run `java -XshowSettings:properties -version` and parse version + architecture. */
export function probeJava(javaPath: string, source: JavaInstall['source'] = 'custom'): Promise<JavaInstall | null> {
  // Use java.exe (console) for probing on Windows; javaw has no stdout.
  const probe = process.platform === 'win32' ? javaPath.replace(/javaw\.exe$/i, 'java.exe') : javaPath
  return new Promise((resolve) => {
    execFile(probe, ['-XshowSettings:properties', '-version'], { timeout: 8000, windowsHide: true }, (err, stdout, stderr) => {
      const out = `${stdout}\n${stderr}`
      const ver = /java\.version = (\S+)/.exec(out)?.[1] ?? /version "([^"]+)"/.exec(out)?.[1]
      if (!ver) return resolve(null)
      const arch = /os\.arch = (\S+)/.exec(out)?.[1]
      const major = ver.startsWith('1.') ? Number(ver.split('.')[1]) : Number(ver.split(/[.+-]/)[0])
      resolve({ path: javaPath, version: ver, major, arch, source })
    })
  })
}

function candidateDirs(): string[] {
  const d: string[] = []
  const add = (p?: string) => { if (p && existsSync(p)) d.push(p) }
  const scan = (root: string, sub = '') => {
    if (!existsSync(root)) return
    for (const e of readdirSync(root)) add(join(root, e, sub))
  }
  if (process.env.JAVA_HOME) add(process.env.JAVA_HOME)
  if (process.platform === 'win32') {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean) as string[]) {
      for (const vendor of ['Java', 'Eclipse Adoptium', 'Eclipse Foundation', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto', 'Semeru']) scan(join(base, vendor))
    }
    // The official Minecraft launcher's bundled runtimes
    const mc = join(process.env.LOCALAPPDATA ?? '', 'Packages', 'Microsoft.4297127D64EC6_8wekyb3d8bbwe', 'LocalCache', 'Local', 'runtime')
    if (existsSync(mc)) for (const c of readdirSync(mc)) scan(join(mc, c))
  } else if (process.platform === 'darwin') {
    scan('/Library/Java/JavaVirtualMachines', 'Contents/Home')
    scan(join(os.homedir(), 'Library/Java/JavaVirtualMachines'), 'Contents/Home')
    scan('/opt/homebrew/opt', 'libexec/openjdk.jdk/Contents/Home')
  } else {
    scan('/usr/lib/jvm'); scan('/usr/java'); scan('/opt/java'); scan(join(os.homedir(), '.sdkman/candidates/java')); scan(join(os.homedir(), '.jdks'))
  }
  return d
}

export async function detectJava(): Promise<JavaInstall[]> {
  const found = new Map<string, JavaInstall>()
  const tryPath = async (p: string, src: JavaInstall['source']) => {
    if (!existsSync(p) || found.has(p)) return
    const j = await probeJava(p, src)
    if (j) found.set(p, j)
  }
  for (const dir of candidateDirs()) await tryPath(join(dir, 'bin', exe), 'system')
  // PATH lookup
  for (const dir of (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':')) {
    if (dir) await tryPath(join(dir, exe), 'system')
  }
  // Runtimes this launcher downloaded
  if (existsSync(paths.runtimes())) {
    for (const comp of readdirSync(paths.runtimes())) {
      const p = runtimeJavaPath(comp)
      if (p) await tryPath(p, 'mojang')
    }
  }
  return [...found.values()].sort((a, b) => b.major - a.major)
}

// ---------- Mojang Java runtime (same runtimes the official launcher uses) ----------
const RUNTIME_INDEX = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json'

function runtimePlatform(): string {
  const a = process.arch
  if (process.platform === 'win32') return a === 'arm64' ? 'windows-arm64' : a === 'ia32' ? 'windows-x86' : 'windows-x64'
  if (process.platform === 'darwin') return a === 'arm64' ? 'mac-os-arm64' : 'mac-os'
  return a === 'ia32' ? 'linux-i386' : 'linux'
}

export function runtimeJavaPath(component: string): string | null {
  const root = join(paths.runtimes(), component)
  const candidates = [join(root, 'bin', exe), join(root, 'jre.bundle', 'Contents', 'Home', 'bin', exe)]
  return candidates.find((p) => existsSync(p)) ?? null
}

interface RuntimeFile { type: 'file' | 'directory' | 'link'; executable?: boolean; target?: string; downloads?: { raw: { url: string; sha1: string; size: number } } }

export async function installRuntime(component: string): Promise<string> {
  const index = await getJson<Record<string, Record<string, { manifest: { url: string; sha1: string }; version: { name: string } }[]>>>(RUNTIME_INDEX)
  const plat = runtimePlatform()
  let entry = index[plat]?.[component]?.[0]
  // Older runtimes are not built for Apple Silicon; Rosetta can run the x64 build.
  if (!entry && plat === 'mac-os-arm64') entry = index['mac-os']?.[component]?.[0]
  if (!entry) throw new Error(`Mojang does not provide Java runtime "${component}" for ${plat}. Install Java manually and pick it in the profile settings.`)
  const manifest = await getJson<{ files: Record<string, RuntimeFile> }>(entry.manifest.url)
  const root = join(paths.runtimes(), component)
  const tasks: FileTask[] = []
  const links: [string, string][] = []
  for (const [rel, f] of Object.entries(manifest.files)) {
    const full = join(root, rel)
    if (f.type === 'directory') mkdirSync(full, { recursive: true })
    else if (f.type === 'file' && f.downloads) tasks.push({ url: f.downloads.raw.url, path: full, sha1: f.downloads.raw.sha1, size: f.downloads.raw.size, executable: f.executable })
    else if (f.type === 'link' && f.target) links.push([full, f.target])
  }
  await downloads.run(`Java runtime ${entry.version.name}`, tasks)
  if (process.platform !== 'win32') {
    for (const [p, target] of links) { try { if (!existsSync(p)) symlinkSync(target, p) } catch { /* ignore */ } }
  }
  writeFileSync(join(root, '.version'), entry.version.name)
  const java = runtimeJavaPath(component)
  if (!java) throw new Error('Java runtime installed but the java executable was not found.')
  return java
}

export function runtimeVersion(component: string): string | null {
  try { return readFileSync(join(paths.runtimes(), component, '.version'), 'utf8') } catch { return null }
}

/** Choose a Java for a version: explicit path → matching installed runtime → download Mojang runtime. */
export async function resolveJava(opts: { explicit?: string; component: string; major: number; autoDownload: boolean }): Promise<string> {
  if (opts.explicit) {
    const j = await probeJava(opts.explicit)
    if (!j) throw new Error(`The Java executable "${opts.explicit}" could not be run. Check the path in profile/performance settings.`)
    if (j.major < opts.major) throw new Error(`This Minecraft version needs Java ${opts.major}+, but the selected Java is ${j.version}.`)
    return opts.explicit
  }
  const managed = runtimeJavaPath(opts.component)
  if (managed) return managed
  if (opts.autoDownload) return installRuntime(opts.component)
  const sys = (await detectJava()).find((j) => j.major === opts.major) ?? (await detectJava()).find((j) => j.major > opts.major && opts.major >= 17)
  if (sys) return sys.path
  throw new Error(`Java ${opts.major} is required but was not found. Enable automatic Java downloads in Settings → Java, or install Java ${opts.major}.`)
}

export { exeCli }
