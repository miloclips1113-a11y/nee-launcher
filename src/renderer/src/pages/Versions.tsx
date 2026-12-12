import { useEffect, useMemo, useState } from 'react'
import { api, attempt, cleanError, fmtBytes, toast } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Badge, Button, Card, Confirm, Empty, IconButton, Modal, Spinner, Tabs } from '@/components/ui'
import { ProfileEditor } from '@/components/ProfileEditor'
import type { InstalledVersion, VersionManifestEntry } from '@shared/types'

type Tab = 'release' | 'snapshot' | 'old' | 'installed'

export function VersionsPage() {
  const t = useT()
  const [manifest, setManifest] = useState<VersionManifestEntry[] | null>(null)
  const [installed, setInstalled] = useState<InstalledVersion[]>([])
  const [tab, setTab] = useState<Tab>('release')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<Record<string, string>>({})
  const [info, setInfo] = useState<{ id: string; javaMajor?: number; mainClass: string; releaseTime?: string; type?: string; libraries: number } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [newFrom, setNewFrom] = useState<string | undefined>()
  const [err, setErr] = useState('')

  const load = async (refresh = false) => {
    try { setManifest(await api.versionManifest(refresh)); setErr('') } catch (e) { setErr(String((e as Error).message)); setManifest([]) }
    setInstalled(await api.installedVersions().catch(() => []))
  }
  useEffect(() => { void load() }, [])

  const rows = useMemo(() => {
    if (!manifest) return []
    const inst = new Map(installed.map((v) => [v.id, v]))
    if (tab === 'installed') {
      return installed.map((v) => ({ id: v.id, type: (manifest.find((m) => m.id === v.id)?.type ?? (v.inheritsFrom ? 'modded' : v.type)) as string, releaseTime: manifest.find((m) => m.id === v.id)?.releaseTime, installed: true, size: v.sizeBytes, inherits: v.inheritsFrom }))
        .filter((r) => r.id.toLowerCase().includes(q.toLowerCase()))
    }
    return manifest
      .filter((v) => (tab === 'old' ? v.type === 'old_alpha' || v.type === 'old_beta' : v.type === tab))
      .filter((v) => v.id.toLowerCase().includes(q.toLowerCase()))
      .map((v) => ({ id: v.id, type: v.type as string, releaseTime: v.releaseTime, installed: inst.has(v.id), size: inst.get(v.id)?.sizeBytes, inherits: undefined as string | undefined }))
  }, [manifest, installed, tab, q])

  async function run(id: string, label: string, fn: () => Promise<unknown>, done?: string) {
    setBusy((b) => ({ ...b, [id]: label }))
    try { await fn(); if (done) toast('success', done) } catch (e) { toast('error', cleanError(e)) }
    setBusy((b) => { const n = { ...b }; delete n[id]; return n })
    await load()
  }

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('versions')}</h1><p>Every version comes straight from Mojang’s official version list and is verified with SHA-1 checksums.</p></div>
        <div className="row gap-s">
          <div className="input-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5" /></svg><input className="input" placeholder="Search versions" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} /></div>
          <Button icon="refresh" onClick={() => load(true)}>Refresh</Button>
        </div>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'release', label: 'Releases' }, { value: 'snapshot', label: 'Snapshots' },
        { value: 'old', label: 'Beta & Alpha' }, { value: 'installed', label: 'Installed', count: installed.length }
      ]} />
      {tab === 'snapshot' && <div className="notice warn" style={{ marginBottom: 14 }}>Snapshots are experimental. Back up your worlds before opening them in a snapshot.</div>}
      {err && <div className="notice error" style={{ marginBottom: 14 }}>{err}</div>}
      <Card>
        {manifest === null ? <Spinner /> : rows.length === 0 ? <Empty icon="cube" title="No versions here">{tab === 'installed' ? 'Install a version, or just press Play on a profile and it will be installed automatically.' : ''}</Empty> : (
          <div className="list">
            {rows.slice(0, 300).map((r) => (
              <div key={r.id} className="list-item">
                <div className="grow">
                  <div className="row gap-s"><span className="title">{r.id}</span>
                    <Badge tone={r.type === 'release' ? 'blue' : r.type === 'snapshot' ? 'yellow' : 'gray'}>{r.type.replace('_', ' ')}</Badge>
                    {r.installed && <Badge tone="green">Installed</Badge>}
                  </div>
                  <small className="muted">{r.releaseTime ? new Date(r.releaseTime).toLocaleDateString() : r.inherits ? `Based on ${r.inherits}` : ''}{r.size ? ` · ${fmtBytes(r.size)}` : ''}</small>
                </div>
                {busy[r.id] ? <span className="row gap-s muted"><Spinner /> {busy[r.id]}…</span> : <>
                  <IconButton icon="info" title="Details" onClick={async () => { const d = await attempt(api.versionDetails(r.id)); if (d) setInfo(d) }} />
                  {r.installed ? <>
                    <IconButton icon="shield" title="Verify & repair files" onClick={() => run(r.id, 'Verifying', async () => { const x = await api.verifyVersion(r.id); toast('info', x.repaired ? `Repaired ${x.repaired} file(s)` : 'All files are valid'); return x })} />
                    <IconButton icon="trash" title="Uninstall" danger onClick={() => setRemoving(r.id)} />
                  </> : <Button icon="download" onClick={() => run(r.id, 'Installing', () => api.installVersion(r.id), `${r.id} installed`)}>Install</Button>}
                  {!r.inherits && <Button variant="subtle" icon="plus" onClick={() => setNewFrom(r.id)}>Profile</Button>}
                </>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={!!info} onClose={() => setInfo(null)} title={`Minecraft ${info?.id ?? ''}`}>
        {info && <dl className="kv">
          <dt>Type</dt><dd>{info.type}</dd>
          <dt>Released</dt><dd>{info.releaseTime ? new Date(info.releaseTime).toLocaleString() : '—'}</dd>
          <dt>Java required</dt><dd>Java {info.javaMajor ?? 8} (downloaded automatically if needed)</dd>
          <dt>Libraries</dt><dd>{info.libraries}</dd>
          <dt>Main class</dt><dd className="mono">{info.mainClass}</dd>
        </dl>}
      </Modal>
      <Confirm open={!!removing} onClose={() => setRemoving(null)} danger title={`Uninstall ${removing}?`} confirmLabel="Uninstall"
        message="The version files are removed. Shared libraries and assets stay so other versions keep working. Profiles using it will reinstall it when played."
        onConfirm={() => removing && run(removing, 'Removing', () => api.uninstallVersion(removing), `${removing} removed`)} />
      <ProfileEditor open={!!newFrom} onClose={() => setNewFrom(undefined)} initialVersion={newFrom} />
    </div>
  )
}
