// Version comparison and range matching used for mod compatibility checks. Pure, unit-tested.

function tokens(v: string): (number | string)[] {
  return v.replace(/^v/i, '').split(/[.\-+_]/).filter(Boolean).map((t) => (/^\d+$/.test(t) ? Number(t) : t.toLowerCase()))
}

/** Compare loosely-formatted versions ("1.21.4", "54.0.12", "0.16.9+build.2", "1.21-pre1"). */
export function compareVersions(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b)
  const n = Math.max(ta.length, tb.length)
  for (let i = 0; i < n; i++) {
    const x = ta[i], y = tb[i]
    if (x === undefined) return typeof y === 'string' ? 1 : -1 // "1.21" > "1.21-pre1"; "1.21" < "1.21.1"
    if (y === undefined) return typeof x === 'string' ? -1 : 1
    if (typeof x === 'number' && typeof y === 'number') { if (x !== y) return x - y; continue }
    if (typeof x === 'number') return 1
    if (typeof y === 'number') return -1
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/**
 * Fabric/Quilt-style predicate: "*", ">=1.21", "~1.21.4", "^1.20", "1.21.x", "1.21.4", ">=1.20 <1.21", or arrays (OR).
 * Unknown syntax → treated as compatible (we only warn on certain mismatches).
 */
export function matchesFabricRange(version: string, range: string | string[] | undefined): boolean {
  if (range === undefined) return true
  if (Array.isArray(range)) return range.length === 0 || range.some((r) => matchesFabricRange(version, r))
  const r = range.trim()
  if (r === '' || r === '*') return true
  return r.split(/\s+/).every((part) => matchOne(version, part))
}

function matchOne(v: string, p: string): boolean {
  const m = /^(>=|<=|>|<|=|~|\^)?(.+)$/.exec(p)
  if (!m) return true
  const [, op = '=', target] = m
  if (/[xX*]/.test(target)) {
    const prefix = target.replace(/\.?[xX*].*$/, '')
    return v === prefix || v.startsWith(prefix + '.') || v.startsWith(prefix + '-')
  }
  const c = compareVersions(v, target)
  switch (op) {
    case '>=': return c >= 0
    case '<=': return c <= 0
    case '>': return c > 0
    case '<': return c < 0
    case '=': return c === 0
    case '~': { // same major.minor, >= target
      const t = target.split('.')
      const prefix = t.slice(0, 2).join('.')
      return c >= 0 && (v === prefix || v.startsWith(prefix + '.'))
    }
    case '^': { // same major, >= target
      const major = target.split('.')[0]
      return c >= 0 && v.split('.')[0] === major
    }
  }
  return true
}

/** Maven ranges used by Forge/NeoForge mods.toml: "[1.21,1.22)", "[1.20.1]", "[47,)", "1.21" (soft = any). */
export function matchesMavenRange(version: string, range: string | undefined): boolean {
  if (!range || range === '*') return true
  const r = range.trim()
  if (!/^[[(]/.test(r)) return true // soft requirement
  // Multiple ranges separated by commas between brackets: "[1.0,2.0),[3.0,)"
  const parts = r.match(/[[(][^\])]*[\])]/g) ?? []
  return parts.some((part) => {
    const lo = part[0], hi = part[part.length - 1]
    const inner = part.slice(1, -1)
    if (!inner.includes(',')) return compareVersions(version, inner.trim()) === 0
    const [a, b] = inner.split(',').map((s) => s.trim())
    if (a) { const c = compareVersions(version, a); if (lo === '[' ? c < 0 : c <= 0) return false }
    if (b) { const c = compareVersions(version, b); if (hi === ']' ? c > 0 : c >= 0) return false }
    return true
  })
}
