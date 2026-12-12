import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'

/** Small JSON document store with atomic writes (write temp file, then rename). */
export class JsonStore<T> {
  private data: T
  constructor(private file: string, private defaults: T) {
    this.data = this.load()
  }
  private load(): T {
    try {
      if (existsSync(this.file)) {
        const parsed = JSON.parse(readFileSync(this.file, 'utf8'))
        if (Array.isArray(this.defaults)) return (Array.isArray(parsed) ? parsed : this.defaults) as T
        return { ...structuredClone(this.defaults), ...parsed }
      }
    } catch (e) {
      // Keep a copy of a corrupt file rather than silently losing it.
      try { renameSync(this.file, this.file + '.corrupt-' + Date.now()) } catch { /* ignore */ }
      console.error('[store] corrupt file, reset:', this.file, e)
    }
    return structuredClone(this.defaults)
  }
  get(): T { return this.data }
  set(next: T): void { this.data = next; this.flush() }
  update(fn: (d: T) => T | void): T {
    const r = fn(this.data)
    if (r !== undefined) this.data = r as T
    this.flush()
    return this.data
  }
  private flush(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = this.file + '.tmp'
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 })
    renameSync(tmp, this.file)
  }
}
