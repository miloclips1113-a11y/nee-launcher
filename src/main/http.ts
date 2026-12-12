import { app } from 'electron'

export class HttpError extends Error {
  constructor(public status: number, public url: string, public body: string) {
    super(`HTTP ${status} for ${redact(url)}${body ? ': ' + body.slice(0, 300) : ''}`)
  }
}

function redact(u: string): string { return u.replace(/(access_token|key)=[^&]+/gi, '$1=***') }

export function userAgent(): string {
  let v = '1.0.0'
  try { v = app.getVersion() } catch { /* tests */ }
  return `NEE-Launcher/${v} (+https://github.com/)`
}

export async function request(url: string, init: RequestInit & { timeoutMs?: number; retries?: number } = {}): Promise<Response> {
  const { timeoutMs = 30000, retries = 2, ...rest } = init
  let lastErr: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ac = new AbortController()
    const t = setTimeout(() => ac.abort(), timeoutMs)
    try {
      const res = await fetch(url, {
        ...rest,
        headers: { 'User-Agent': userAgent(), ...(rest.headers as Record<string, string> | undefined) },
        signal: rest.signal ?? ac.signal
      })
      if (res.status >= 500 && attempt < retries) { lastErr = new HttpError(res.status, url, ''); await sleep(500 * 2 ** attempt); continue }
      return res
    } catch (e) {
      lastErr = e
      if (attempt < retries) await sleep(500 * 2 ** attempt)
    } finally { clearTimeout(t) }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

export async function getJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const res = await request(url, init)
  if (!res.ok) throw new HttpError(res.status, url, await res.text().catch(() => ''))
  return (await res.json()) as T
}

export async function postJson<T>(url: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await request(url, {
    method: 'POST', retries: 0,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw new HttpError(res.status, url, await res.text().catch(() => ''))
  const txt = await res.text()
  return (txt ? JSON.parse(txt) : {}) as T
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
