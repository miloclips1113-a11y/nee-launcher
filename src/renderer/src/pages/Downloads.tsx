import { api, attempt, fmtBytes, fmtEta, useStore } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Badge, Button, Card, Empty, IconButton, Progress } from '@/components/ui'

const TONE = { running: 'blue', queued: 'gray', paused: 'yellow', done: 'green', failed: 'red', cancelled: 'gray' } as const

export function DownloadsPage() {
  const t = useT()
  const jobs = useStore((s) => s.downloads)
  const active = jobs.filter((j) => !['done', 'cancelled'].includes(j.state))
  const finished = jobs.filter((j) => ['done', 'cancelled'].includes(j.state)).reverse()
  const totalSpeed = active.reduce((a, j) => a + j.speedBps, 0)

  const row = (j: (typeof jobs)[number]) => {
    const pct = j.totalBytes ? (j.doneBytes / j.totalBytes) * 100 : (j.doneFiles / Math.max(1, j.totalFiles)) * 100
    return (
      <div key={j.id} className="list-item" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 8 }}>
        <div className="row gap-s" style={{ width: '100%' }}>
          <span className="title grow ellipsis">{j.title}</span>
          <Badge tone={TONE[j.state]}>{j.state}</Badge>
          {j.state === 'running' && <IconButton icon="pause" title="Pause" onClick={() => attempt(api.pauseDownload(j.id))} />}
          {j.state === 'paused' && <IconButton icon="play" title="Resume" onClick={() => attempt(api.resumeDownload(j.id))} />}
          {j.state === 'failed' && <Button icon="refresh" onClick={() => attempt(api.retryDownload(j.id))}>Retry</Button>}
          {!['done', 'cancelled'].includes(j.state) && <IconButton icon="x" title="Cancel" danger onClick={() => attempt(api.cancelDownload(j.id))} />}
        </div>
        <div style={{ width: '100%' }}><Progress value={j.state === 'done' ? 100 : pct} state={j.state} /></div>
        <div className="row gap wrap muted" style={{ fontSize: 12, width: '100%' }}>
          <span>{Math.floor(j.state === 'done' ? 100 : pct)}%</span>
          <span>{fmtBytes(j.doneBytes)} / {j.totalBytes ? fmtBytes(j.totalBytes) : '?'}</span>
          <span>{j.doneFiles} / {j.totalFiles} files</span>
          {j.state === 'running' && <><span>{fmtBytes(j.speedBps)}/s</span><span>{fmtEta(j.etaSec)} left</span></>}
          {j.state === 'running' && j.currentFile && <span className="ellipsis mono" style={{ maxWidth: 320 }}>{j.currentFile}</span>}
          {j.finishedAt && <span>Finished {new Date(j.finishedAt).toLocaleTimeString()}</span>}
        </div>
        {j.error && <div className="notice error" style={{ width: '100%' }}>{j.failedFiles} file(s) failed after retries. Last error: {j.error}</div>}
      </div>
    )
  }

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('downloads')}</h1><p>Every file is checked against its official SHA-1 hash. Paused downloads continue where they stopped.</p></div>
        <div className="row gap">
          {active.length > 0 && <span className="muted">{fmtBytes(totalSpeed)}/s total</span>}
          <Button icon="trash" disabled={!finished.length} onClick={() => attempt(api.clearFinishedDownloads())}>Clear finished</Button>
        </div>
      </div>
      <Card title={`Queue (${active.length})`}>
        {active.length ? <div className="list">{active.map(row)}</div> : <Empty icon="download" title="Nothing downloading">Installs start automatically when you press Play, install a version, or add mods.</Empty>}
      </Card>
      {finished.length > 0 && <><div className="section-title">History</div><Card><div className="list">{finished.map(row)}</div></Card></>}
    </div>
  )
}
