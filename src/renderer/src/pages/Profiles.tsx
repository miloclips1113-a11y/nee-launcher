import { useState } from 'react'
import { api, attempt, fmtAgo, loaderLabel, refreshProfiles, selectProfile, useStore, navigate, toast } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Badge, Button, Card, Confirm, Empty, IconButton, ProfileIcon, Toggle } from '@/components/ui'
import { ProfileEditor } from '@/components/ProfileEditor'
import type { Profile } from '@shared/types'

export function ProfilesPage() {
  const t = useT()
  const profiles = useStore((s) => s.profiles)
  const selected = useStore((s) => s.selectedProfileId)
  const launches = useStore((s) => s.launches)
  const [editing, setEditing] = useState<Profile | undefined>()
  const [editorOpen, setEditorOpen] = useState(false)
  const [deleting, setDeleting] = useState<Profile | null>(null)
  const [deleteFiles, setDeleteFiles] = useState(true)
  const [query, setQuery] = useState('')
  const [importing, setImporting] = useState(false)

  const list = profiles.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
  const hours = (ms?: number) => (ms ? `${(ms / 3600000).toFixed(1)} h played` : 'Not played yet')

  return (
    <div>
      <div className="page-head">
        <div><h1>{t('library')}</h1><p>Each profile has its own version, mod loader, mods, settings and game folder.</p></div>
        <div className="row gap-s">
          <div className="input-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5" /></svg><input className="input" placeholder="Search profiles" value={query} onChange={(e) => setQuery(e.target.value)} style={{ width: 220 }} /></div>
          <Button icon="upload" loading={importing} onClick={async () => { setImporting(true); const p = await attempt(api.importModpack()); setImporting(false); if (p) { await refreshProfiles(); selectProfile(p.id) } }}>Import modpack</Button>
          <Button variant="primary" icon="plus" onClick={() => { setEditing(undefined); setEditorOpen(true) }}>{t('newProfile')}</Button>
        </div>
      </div>

      {list.length === 0 ? (
        <Card><Empty icon="library" title={profiles.length ? 'No matching profiles' : 'No profiles yet'}>
          {!profiles.length && <><p>Create a profile to choose a Minecraft version and mod loader, or import a .mrpack / CurseForge modpack.</p><Button variant="primary" icon="plus" onClick={() => { setEditing(undefined); setEditorOpen(true) }}>{t('newProfile')}</Button></>}
        </Empty></Card>
      ) : (
        <div className="grid grid-auto">
          {list.map((p) => {
            const running = launches[p.id]?.stage === 'running'
            return (
              <Card key={p.id} className={`profile-card ${p.id === selected ? 'selected' : ''}`}>
                <div className="row gap" onClick={() => selectProfile(p.id)} style={{ cursor: 'pointer' }}>
                  <ProfileIcon icon={p.icon} size={54} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <h3 className="ellipsis" style={{ fontSize: 17 }}>{p.name}</h3>
                    <div className="row gap-s wrap" style={{ marginTop: 4 }}>
                      <Badge>{p.mcVersion}</Badge>
                      <Badge tone="gray">{loaderLabel[p.loader]}{p.loaderVersion ? ` ${p.loaderVersion}` : ''}</Badge>
                      {running && <Badge tone="green">Running</Badge>}
                    </div>
                  </div>
                </div>
                <div className="row between muted" style={{ fontSize: 12 }}>
                  <span>{fmtAgo(p.lastPlayed)}</span><span>{hours(p.totalPlayMs)}</span><span>{((p.ramMaxMb ?? 0) / 1024).toFixed(1)} GB RAM</span>
                </div>
                <div className="profile-actions">
                  <Button variant="primary" icon="play" disabled={running} onClick={() => { selectProfile(p.id); void attempt(api.launchProfile(p.id)) }}>{running ? t('playing') : t('play')}</Button>
                  <IconButton icon="edit" title="Edit" onClick={() => { setEditing(p); setEditorOpen(true) }} />
                  <IconButton icon="puzzle" title="Mods" onClick={() => { selectProfile(p.id); navigate('mods') }} />
                  <IconButton icon="copy" title="Duplicate" onClick={async () => { if (await attempt(api.duplicateProfile(p.id), 'Profile duplicated')) await refreshProfiles() }} />
                  <IconButton icon="folder" title="Open game folder" onClick={async () => api.openPath(await api.profileGameDir(p.id))} />
                  <IconButton icon="upload" title="Export as .mrpack" onClick={async () => { const f = await attempt(api.exportModpack(p.id)); if (f) toast('success', `Exported to ${f}`) }} />
                  <IconButton icon="trash" title="Delete" danger onClick={() => { setDeleteFiles(!p.gameDir); setDeleting(p) }} />
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <ProfileEditor open={editorOpen} onClose={() => setEditorOpen(false)} profile={editing} />
      <Confirm open={!!deleting} onClose={() => setDeleting(null)} danger confirmLabel="Delete profile" title={`Delete ${deleting?.name}?`}
        message="The profile will be removed from the launcher."
        onConfirm={async () => { if (deleting) { await attempt(api.deleteProfile(deleting.id, deleteFiles), 'Profile deleted'); await refreshProfiles() } }}>
        {deleting && !deleting.gameDir
          ? <Toggle label="Also delete its game folder" hint="Worlds, mods, screenshots and settings in this profile's folder." checked={deleteFiles} onChange={setDeleteFiles} />
          : <p className="dim" style={{ fontSize: 12 }}>This profile uses a custom folder, which will be left untouched.</p>}
      </Confirm>
    </div>
  )
}
