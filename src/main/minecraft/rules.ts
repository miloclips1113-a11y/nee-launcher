// Pure helpers for Mojang's version JSON format. No Electron imports, so they are unit-testable.

export interface OsSpec { name?: string; arch?: string; version?: string }
export interface Rule { action: 'allow' | 'disallow'; os?: OsSpec; features?: Record<string, boolean> }
export type Features = Record<string, boolean>

export interface Env { os: 'windows' | 'osx' | 'linux'; arch: string; osVersion: string }

export function ruleMatches(rule: Rule, env: Env, features: Features): boolean {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== env.os) return false
    if (rule.os.arch) {
      const is32 = env.arch === 'ia32' || env.arch === 'x86'
      if (rule.os.arch === 'x86' && !is32) return false
      if (rule.os.arch !== 'x86' && rule.os.arch !== env.arch) return false
    }
    if (rule.os.version) {
      try { if (!new RegExp(rule.os.version).test(env.osVersion)) return false } catch { return false }
    }
  }
  if (rule.features) {
    for (const [k, v] of Object.entries(rule.features)) if (!!features[k] !== v) return false
  }
  return true
}

/** Mojang semantics: no rules → allowed; otherwise the last matching rule decides (default disallow). */
export function rulesAllow(rules: Rule[] | undefined, env: Env, features: Features = {}): boolean {
  if (!rules || rules.length === 0) return true
  let allowed = false
  for (const r of rules) if (ruleMatches(r, env, features)) allowed = r.action === 'allow'
  return allowed
}

export interface MavenCoord { group: string; artifact: string; version: string; classifier?: string; ext: string }

export function parseMaven(name: string): MavenCoord {
  let ext = 'jar'
  let n = name
  const at = n.indexOf('@')
  if (at >= 0) { ext = n.slice(at + 1); n = n.slice(0, at) }
  const parts = n.split(':')
  if (parts.length < 3) throw new Error(`Invalid maven coordinate: ${name}`)
  return { group: parts[0], artifact: parts[1], version: parts[2], classifier: parts[3], ext }
}

/** group:artifact:version[:classifier][@ext] → relative repository path (always forward slashes). */
export function mavenPath(name: string): string {
  const c = parseMaven(name)
  const file = `${c.artifact}-${c.version}${c.classifier ? '-' + c.classifier : ''}.${c.ext}`
  return `${c.group.replace(/\./g, '/')}/${c.artifact}/${c.version}/${file}`
}

/** Key used to de-duplicate libraries across inherited version JSONs (child wins). */
export function libraryKey(name: string): string {
  const c = parseMaven(name)
  return `${c.group}:${c.artifact}${c.classifier ? ':' + c.classifier : ''}`
}

export type ArgValue = string | { rules?: Rule[]; value: string | string[] }

/** Expand modern `arguments.game` / `arguments.jvm` entries with rule filtering and ${var} substitution. */
export function expandArgs(args: ArgValue[] | undefined, env: Env, features: Features, vars: Record<string, string>): string[] {
  const out: string[] = []
  for (const a of args ?? []) {
    if (typeof a === 'string') { out.push(a); continue }
    if (!rulesAllow(a.rules, env, features)) continue
    if (Array.isArray(a.value)) out.push(...a.value); else out.push(a.value)
  }
  return out.map((s) => substitute(s, vars))
}

export function substitute(s: string, vars: Record<string, string>): string {
  return s.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (m, k: string) => (k in vars ? vars[k] : m))
}

/** Split a user-entered argument string, honouring double/single quotes. */
export function splitArgs(s: string | undefined): string[] {
  if (!s) return []
  const out: string[] = []
  let cur = '', q: string | null = null, has = false
  for (const ch of s) {
    if (q) { if (ch === q) q = null; else cur += ch; continue }
    if (ch === '"' || ch === "'") { q = ch; has = true; continue }
    if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ''; has = false; continue }
    cur += ch
  }
  if (cur || has) out.push(cur)
  return out
}

/** Hide secrets before logging a command line. */
export function redactArgs(args: string[], secrets: string[]): string[] {
  return args.map((a) => secrets.reduce((acc, s) => (s ? acc.split(s).join('********') : acc), a))
}
