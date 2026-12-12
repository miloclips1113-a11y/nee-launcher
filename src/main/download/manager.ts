import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { chmod, rename, rm, stat } from 'node:fs/promises'
import { dirname, basename } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { userAgent } from '../http'
import { push, notify } from '../events'
import { settings } from '../settings'
import type { DownloadJobInfo, JobState } from '../../shared/types'

export interface FileTask {
  url: string
  path: string
  sha1?: string
  size?: number
  executable?: boolean
}

type FileState = 'pending' | 'active' | 'done' | 'failed'
interface FileEntry extends FileTask { state: FileState; attempts: number; got: number; error?: string; ctrl?: AbortController }

interface Job {
  info: DownloadJobInfo
  files: FileEntry[]
  resolve: () => void
  reject: (e: Error) => void
  samples: { t: number; b: number }[]
}

export async function sha1File(p: string): Promise<string> {
  const h = createHash('sha1')
  await pipeline(createReadStream(p), h)
  return h.digest('hex')
}

/** Is the file already present and valid? `deep` forces a full SHA-1 check. */
export async function isValid(f: FileTask, deep: boolean): Promise<boolean> {
  try {
    const s = await stat(f.path)
    if (!s.isFile()) return false
    if (f.size !== undefined && s.size !== f.size) return false
    if (f.sha1 && (deep || f.size === undefined)) return (await sha1File(f.path)) === f.sha1.toLowerCase()
    return true
  } catch { return false }
}

class DownloadManager {
  private jobs: Job[] = []
  private active = 0
  private lastPush = 0
  private pushTimer: NodeJS.Timeout | null = null

  list(): DownloadJobInfo[] { return this.jobs.map((j) => ({ ...j.info })) }

  /**
   * Queue a set of files as one visible job. Files already valid on disk are skipped.
   * Resolves when every file is downloaded and verified; rejects if the user cancels.
   * If files fail after retries the job is marked failed and waits for Retry or Cancel.
   */
  async run(title: string, tasks: FileTask[], opts: { deep?: boolean } = {}): Promise<number> {
    const unique = new Map<string, FileTask>()
    for (const t of tasks) unique.set(t.path, t)
    const needed: FileTask[] = []
    const list = [...unique.values()]
    // Validate in small parallel batches.
    for (let i = 0; i < list.length; i += 64) {
      const batch = list.slice(i, i + 64)
      const ok = await Promise.all(batch.map((t) => isValid(t, !!opts.deep)))
      batch.forEach((t, k) => { if (!ok[k]) needed.push(t) })
    }
    if (needed.length === 0) return 0

    return new Promise<number>((resolve, reject) => {
      const job: Job = {
        info: {
          id: randomUUID(), title, state: 'queued', totalFiles: needed.length, doneFiles: 0, failedFiles: 0,
          totalBytes: needed.reduce((a, f) => a + (f.size ?? 0), 0), doneBytes: 0, speedBps: 0, etaSec: null,
          startedAt: Date.now()
        },
        files: needed.map((f) => ({ ...f, state: 'pending', attempts: 0, got: 0 })),
        resolve: () => resolve(needed.length), reject, samples: []
      }
      this.jobs.push(job)
      this.setState(job, 'running')
      this.pump()
    })
  }

  private setState(job: Job, s: JobState) { job.info.state = s; this.emit(true) }

  private pump(): void {
    const max = Math.max(1, Math.min(32, settings.get().concurrentDownloads || 8))
    while (this.active < max) {
      const next = this.nextFile()
      if (!next) break
      this.active++
      this.download(next.job, next.file).finally(() => { this.active--; this.pump() })
    }
  }

  private nextFile(): { job: Job; file: FileEntry } | null {
    for (const job of this.jobs) {
      if (job.info.state !== 'running') continue
      const file = job.files.find((f) => f.state === 'pending')
      if (file) return { job, file }
    }
    return null
  }

  private async download(job: Job, f: FileEntry): Promise<void> {
    f.state = 'active'
    f.attempts++
    f.ctrl = new AbortController()
    job.info.currentFile = basename(f.path)
    const part = f.path + '.part'
    try {
      mkdirSync(dirname(f.path), { recursive: true })
      let start = 0
      if (existsSync(part)) start = statSync(part).size
      const headers: Record<string, string> = { 'User-Agent': userAgent() }
      if (start > 0) headers.Range = `bytes=${start}-`
      const res = await fetch(f.url, { headers, signal: f.ctrl.signal })
      if (res.status === 416) { await rm(part, { force: true }); throw new Error('Range not satisfiable') }
      if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`)
      if (res.status !== 206) start = 0 // server ignored Range; restart
      if (!res.body) throw new Error('Empty response body')
      if (f.size === undefined) {
        const len = Number(res.headers.get('content-length'))
        if (len > 0) { f.size = len + start; job.info.totalBytes += f.size }
      }
      f.got = start
      job.info.doneBytes += start
      const counter = new Transform({
        transform: (chunk: Buffer, _enc, cb) => { f.got += chunk.length; job.info.doneBytes += chunk.length; this.emit(); cb(null, chunk) }
      })
      await pipeline(Readable.fromWeb(res.body as never), counter, createWriteStream(part, { flags: start > 0 ? 'a' : 'w' }), { signal: f.ctrl.signal })

      if (f.sha1) {
        const got = await sha1File(part)
        if (got !== f.sha1.toLowerCase()) {
          await rm(part, { force: true })
          throw new Error(`Checksum mismatch (expected ${f.sha1.slice(0, 8)}…, got ${got.slice(0, 8)}…)`)
        }
      }
      await rename(part, f.path)
      if (f.executable && process.platform !== 'win32') await chmod(f.path, 0o755)
      f.state = 'done'
      job.info.doneFiles++
    } catch (e) {
      job.info.doneBytes -= f.got
      f.got = 0
      const st = job.info.state as JobState
      if (st === 'paused') { f.state = 'pending'; return } // keep .part so resume continues with a Range request
      if (st === 'cancelled') { await rm(part, { force: true }).catch(() => {}); f.state = 'failed'; return }
      f.error = (e as Error).message
      if (f.attempts < Math.max(1, settings.get().downloadRetries)) { f.state = 'pending'; return }
      f.state = 'failed'
      job.info.failedFiles++
      job.info.error = `${basename(f.path)}: ${f.error}`
    } finally {
      f.ctrl = undefined
      this.checkJob(job)
      this.emit()
    }
  }

  private checkJob(job: Job) {
    if (job.info.state !== 'running') return
    const pending = job.files.some((f) => f.state === 'pending' || f.state === 'active')
    if (pending) return
    if (job.info.failedFiles > 0) {
      this.setState(job, 'failed')
      if (settings.get().notifyDownloads) notify('Download failed', `${job.info.title}: ${job.info.error}`)
      return
    }
    job.info.finishedAt = Date.now()
    job.info.currentFile = undefined
    job.info.speedBps = 0; job.info.etaSec = 0
    this.setState(job, 'done')
    if (settings.get().notifyDownloads && job.info.totalFiles > 20) notify('Download complete', job.info.title)
    job.resolve()
  }

  private find(id: string) { const j = this.jobs.find((x) => x.info.id === id); if (!j) throw new Error('Download not found'); return j }

  pause(id: string) {
    const j = this.find(id)
    if (j.info.state !== 'running') return
    this.setState(j, 'paused')
    j.files.forEach((f) => f.ctrl?.abort())
  }
  resume(id: string) {
    const j = this.find(id)
    if (j.info.state !== 'paused') return
    this.setState(j, 'running'); this.pump()
  }
  cancel(id: string) {
    const j = this.find(id)
    if (['done', 'cancelled'].includes(j.info.state)) return
    this.setState(j, 'cancelled')
    j.files.forEach((f) => f.ctrl?.abort())
    j.info.finishedAt = Date.now()
    j.reject(new Error('Download cancelled'))
  }
  retry(id: string) {
    const j = this.find(id)
    if (j.info.state !== 'failed') return
    for (const f of j.files) if (f.state === 'failed') { f.state = 'pending'; f.attempts = 0; f.error = undefined }
    j.info.failedFiles = 0; j.info.error = undefined
    this.setState(j, 'running'); this.pump()
  }
  clearFinished() {
    this.jobs = this.jobs.filter((j) => !['done', 'cancelled'].includes(j.info.state))
    this.emit(true)
  }

  private emit(force = false) {
    const now = Date.now()
    if (!force && now - this.lastPush < 250) {
      if (!this.pushTimer) this.pushTimer = setTimeout(() => { this.pushTimer = null; this.emit(true) }, 260)
      return
    }
    this.lastPush = now
    for (const j of this.jobs) {
      if (j.info.state !== 'running') { j.info.speedBps = 0; continue }
      j.samples.push({ t: now, b: j.info.doneBytes })
      while (j.samples.length > 2 && now - j.samples[0].t > 4000) j.samples.shift()
      const a = j.samples[0], b = j.samples[j.samples.length - 1]
      const dt = (b.t - a.t) / 1000
      j.info.speedBps = dt > 0.2 ? Math.max(0, (b.b - a.b) / dt) : j.info.speedBps
      const left = j.info.totalBytes - j.info.doneBytes
      j.info.etaSec = j.info.speedBps > 0 && left > 0 ? Math.round(left / j.info.speedBps) : null
    }
    push({ type: 'downloads', jobs: this.list() })
  }
}

export const downloads = new DownloadManager()
