import { useEffect, useMemo, useState } from 'react'
import { api, attempt, refreshProfiles, selectProfile, toast, useStore, loaderLabel } from '@/lib/store'
import { Button, Field, Modal, PROFILE_ICONS, ProfileIcon, Select, Slider, Spinner, Toggle } from './ui'
import type { LoaderType, LoaderVersion, Profile, VersionManifestEntry } from '@shared/types'

const LOADERS: LoaderType[] = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge']

export function ProfileEditor({ open, onClose, profile, initialVersion }: { open: boolean; onClose: () => void; profile?: Profile; initialVersion?: string }) {
  const settings = useStore((s) => s.settings)
  const system = useStore((s) => s.system)
  const [p, setP] = useState<Partial<Profile>>({})
  const [manifest, setManifest] = useState<VersionManifestEntry[]>([])
  const [showSnapshots, setShowSnapshots] = useState(false)
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersion[] | null>(null)
  const [loaderGameVersions, setLoaderGameVersions] = useState<string[] | null>(null)
  const [loaderErr, setLoaderErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [advanced, setAdvanced] = useState(false)

  useEffect(() => {
    if (!open) return
    setP(profile ? { ...profile } : {
      name: '', icon: 'grass', loader: 'vanilla', mcVersion: initialVersion ?? '',
      ramMinMb: settings?.defaultRamMinMb ?? 512, ramMaxMb: settings?.defaultRamMaxMb ?? 2048,
      jvmArgs: settings?.defaultJvmArgs, resolution: { width: 1280, height: 720, fullscreen: false }
    })
    setAdvanced(false)
    api.versionManifest().then((m) => {
      setManifest(m)
      if (!profile && !initialVersion) setP((x) => ({ ...x, mcVersion: x.mcVersion || m.find((v) => v.type === 'release')?.id || '' }))
    }).catch((e) => toast('error', String(e.message ?? e)))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const loader = (p.loader ?? 'vanilla') as LoaderType
  useEffect(() => {
    if (!open || loader === 'vanilla') { setLoaderGameVersions(null); return }
    setLoaderGameVersions(null)
    api.loaderGameVersions(loader).then(setLoaderGameVersions).catch(() => setLoaderGameVersions([]))
  }, [open, loader])
  useEffect(() => {
    if (!open || loader === 'vanilla' || !p.mcVersion) { setLoaderVersions(null); return }
    setLoaderVersions(null); setLoaderErr('')
    api.loaderVersions(loader, p.mcVersion).then(setLoaderVersions).catch((e) => { setLoaderVersions([]); setLoaderErr(String(e.message ?? e)) })
  }, [open, loader, p.mcVersion])

  const versionOptions = useMemo(() => {
    let list = manifest.filter((v) => showSnapshots || v.type === 'release' || v.id === p.mcVersion)
    if (loaderGameVersions) { const ok = new Set(loaderGameVersions); list = list.filter((v) => ok.has(v.id) || v.id === p.mcVersion) }
    return list.map((v) => ({ value: v.id, label: `${v.id}${v.type !== 'release' ? ` (${v.type.replace('_', ' ')})` : ''}${v.installed ? '  ✓' : ''}` }))
  }, [manifest, showSnapshots, loaderGameVersions, p.mcVersion])

  const maxRam = system?.recommendedRam.maxSafeMb ?? 8192
  const rec = loader === 'vanilla' ? system?.recommendedRam.vanillaMb : system?.recommendedRam.moddedMb
  const set = (patch: Partial<Profile>) => setP((x) => ({ ...x, ...patch }))

  async function save() {
    if (!p.mcVersion) return toast('error', 'Choose a Minecraft version.')
    setSaving(true)
    const name = p.name?.trim() || `${loaderLabel[loader]} ${p.mcVersion}`
    const r = profile ? await attempt(api.saveProfile({ ...(p as Profile), name }), 'Profile saved') : await attempt(api.createProfile({ ...p, name }), 'Profile created')
    setSaving(false)
    if (r) { await refreshProfiles(); selectProfile(r.id); onClose() }
  }

  async function customIcon() {
    const input = document.createElement('input')
    input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp,image/gif'
    input.onchange = () => {
      const f = input.files?.[0]
      if (!f) return
      if (f.size > 512 * 1024) return toast('error', 'Icon images must be under 512 KB.')
      const r = new FileReader()
      r.onload = () => set({ icon: String(r.result) })
      r.readAsDataURL(f)
    }
    input.click()
  }

  return (
    <Modal open={open} onClose={onClose} wide title={profile ? `Edit ${profile.name}` : 'New profile'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="check" loading={saving} onClick={save}>{profile ? 'Save' : 'Create profile'}</Button></>}>
      <div className="form-grid">
        <Field label="Name"><input className="input" value={p.name ?? ''} maxLength={48} placeholder={`${loaderLabel[loader]} ${p.mcVersion ?? ''}`} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Icon">
          <div className="icon-picker">
            {Object.keys(PROFILE_ICONS).map((k) => <button key={k} type="button" className={p.icon === k ? 'active' : ''} onClick={() => set({ icon: k })}><ProfileIcon icon={k} size={34} /></button>)}
            <button type="button" className={p.icon?.startsWith('data:') ? 'active' : ''} onClick={customIcon} title="Custom image">
              {p.icon?.startsWith('data:') ? <ProfileIcon icon={p.icon} size={34} /> : <div className="profile-icon" style={{ width: 34, height: 34, background: 'var(--panel-2)', fontSize: 18 }}>+</div>}
            </button>
          </div>
        </Field>
        <Field label="Mod loader">
          <div className="seg">{LOADERS.map((l) => <button key={l} type="button" className={loader === l ? 'active' : ''} onClick={() => set({ loader: l, loaderVersion: undefined })}>{loaderLabel[l]}</button>)}</div>
        </Field>
        <Field label="Minecraft version" hint={<label className="row gap-s" style={{ cursor: 'pointer' }}><input type="checkbox" checked={showSnapshots} onChange={(e) => setShowSnapshots(e.target.checked)} /> Show snapshots & old versions</label>}>
          {manifest.length ? <Select value={p.mcVersion ?? ''} onChange={(v) => set({ mcVersion: v, loaderVersion: undefined })} options={versionOptions} /> : <Spinner />}
        </Field>
        {loader !== 'vanilla' && (
          <Field label={`${loaderLabel[loader]} version`} hint={loaderErr || (loaderVersions?.length === 0 ? `${loaderLabel[loader]} isn't available for ${p.mcVersion}.` : 'Leave on "Recommended" to use the latest stable build.')}>
            {loaderVersions === null ? <Spinner /> : (
              <Select value={p.loaderVersion ?? ''} onChange={(v) => set({ loaderVersion: v || undefined })}
                options={[{ value: '', label: 'Recommended (latest stable)' }, ...loaderVersions.slice(0, 80).map((v) => ({ value: v.version, label: `${v.version}${v.recommended ? ' ★' : ''}${v.stable ? '' : ' (beta)'}` }))]} />
            )}
          </Field>
        )}
        <Field label="Game directory" hint={p.gameDir ? 'Mods, worlds and settings for this profile live here.' : 'Each profile gets its own isolated folder by default.'}>
          <div className="row gap-s">
            <input className="input" readOnly value={p.gameDir ?? 'Default (isolated instance folder)'} />
            <Button icon="folder" onClick={async () => { const d = await api.pickFolder('Choose game directory'); if (d) set({ gameDir: d }) }} />
            {p.gameDir && <Button icon="x" onClick={() => set({ gameDir: undefined })} />}
          </div>
        </Field>

        <div className="full">
          <Field label={`Maximum RAM`} hint={`Your PC has ${Math.round((system?.totalMemMb ?? 0) / 1024)} GB. Recommended for this profile: ${((rec ?? 2048) / 1024).toFixed(1)} GB. More RAM than needed does not raise FPS and can cause longer pauses.`}>
            <Slider value={p.ramMaxMb ?? 2048} min={1024} max={Math.max(maxRam, p.ramMaxMb ?? 0)} step={256} onChange={(v) => set({ ramMaxMb: v, ramMinMb: Math.min(p.ramMinMb ?? 512, v) })} format={(v) => `${(v / 1024).toFixed(2).replace(/\.?0+$/, '')} GB`} />
          </Field>
        </div>

        <div className="full"><Button variant="subtle" icon={advanced ? 'chevronDown' : 'chevron'} onClick={() => setAdvanced(!advanced)}>Advanced: Java, arguments & resolution</Button></div>
        {advanced && <>
          <Field label="Minimum RAM"><Slider value={p.ramMinMb ?? 512} min={256} max={p.ramMaxMb ?? 2048} step={256} onChange={(v) => set({ ramMinMb: v })} format={(v) => `${v} MB`} /></Field>
          <Field label="Java executable" hint="Leave empty to use the correct Java automatically.">
            <div className="row gap-s">
              <input className="input" value={p.javaPath ?? ''} placeholder="Automatic" onChange={(e) => set({ javaPath: e.target.value || undefined })} />
              <Button icon="folder" onClick={async () => { const f = await api.pickFile({ title: 'Choose java executable' }); if (f) set({ javaPath: f }) }} />
            </div>
          </Field>
          <Field label="JVM arguments" hint="-Xmx/-Xms are set from the RAM sliders."><textarea className="input" value={p.jvmArgs ?? ''} onChange={(e) => set({ jvmArgs: e.target.value })} /></Field>
          <Field label="Extra game arguments"><textarea className="input" value={p.gameArgs ?? ''} placeholder="Optional" onChange={(e) => set({ gameArgs: e.target.value })} /></Field>
          <Field label="Window size">
            <div className="row gap-s">
              <input className="input" type="number" min={640} max={7680} value={p.resolution?.width ?? 1280} onChange={(e) => set({ resolution: { ...(p.resolution ?? { width: 1280, height: 720, fullscreen: false }), width: Number(e.target.value) } })} />
              <span className="muted">×</span>
              <input className="input" type="number" min={480} max={4320} value={p.resolution?.height ?? 720} onChange={(e) => set({ resolution: { ...(p.resolution ?? { width: 1280, height: 720, fullscreen: false }), height: Number(e.target.value) } })} />
            </div>
          </Field>
          <Field label="Display"><Toggle label="Start in fullscreen" checked={!!p.resolution?.fullscreen} onChange={(v) => set({ resolution: { ...(p.resolution ?? { width: 1280, height: 720, fullscreen: false }), fullscreen: v } })} /></Field>
        </>}
      </div>
    </Modal>
  )
}
