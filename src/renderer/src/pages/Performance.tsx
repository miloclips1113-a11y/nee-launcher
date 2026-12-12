import { useEffect, useState } from 'react'
import { api, attempt, loaderLabel, refreshProfiles, selectProfile, useStore, navigate, toast } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Button, Card, Empty, Field, Select, Slider, Spinner, Toggle } from '@/components/ui'
import { Icon } from '@/components/Icon'
import type { GameOptions, JavaInstall, Profile } from '@shared/types'

const PRESETS: Record<string, string> = {
  recommended: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20',
  zgc: '-XX:+UseZGC -XX:+ZGenerational',
  none: ''
}

export function PerformancePage() {
  const t = useT()
  const profiles = useStore((s) => s.profiles)
  const selectedId = useStore((s) => s.selectedProfileId)
  const system = useStore((s) => s.system)
  const stored = profiles.find((p) => p.id === selectedId)
  const [p, setP] = useState<Profile | null>(null)
  const [opts, setOpts] = useState<GameOptions>({})
  const [javas, setJavas] = useState<JavaInstall[] | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!stored) return
    setP({ ...stored }); setDirty(false)
    api.getGameOptions(stored.id).then(setOpts).catch(() => setOpts({}))
  }, [stored?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.detectJava().then(setJavas).catch(() => setJavas([])) }, [])

  if (!stored || !p) return <Card><Empty icon="gauge" title="No profile selected">Performance settings are per profile. <a onClick={() => navigate('library')}>Create a profile</a>.</Empty></Card>

  const rec = system?.recommendedRam
  const recMb = p.loader === 'vanilla' ? rec?.vanillaMb : rec?.moddedMb
  const set = (patch: Partial<Profile>) => { setP({ ...p, ...patch }); setDirty(true) }
  const setO = (patch: GameOptions) => { setOpts({ ...opts, ...patch }); setDirty(true) }
  const res = p.resolution ?? { width: 1280, height: 720, fullscreen: false }

  async function save() {
    setSaving(true)
    const r = await attempt(api.saveProfile(p!))
    if (r) await attempt(api.setGameOptions(p!.id, opts), 'Performance settings saved')
    setSaving(false); setDirty(false); void refreshProfiles()
  }

  const fps = opts.maxFps ?? 120
  return (
    <div>
      <div className="page-head">
        <div><h1>{t('performance')}</h1><p>Memory, Java and in-game video options for one profile. Changes apply the next time you launch.</p></div>
        <div className="row gap-s" style={{ minWidth: 380 }}>
          <div className="grow"><Select value={p.id} onChange={(id) => { if (!dirty || confirm('Discard unsaved changes?')) selectProfile(id) }} options={profiles.map((x) => ({ value: x.id, label: `${x.name} — ${x.mcVersion} ${loaderLabel[x.loader]}` }))} /></div>
          <Button variant="primary" icon="check" disabled={!dirty} loading={saving} onClick={save}>Save</Button>
        </div>
      </div>

      <div className="notice" style={{ marginBottom: 18 }}><Icon name="info" /><span>Your PC: <b>{Math.round((system?.totalMemMb ?? 0) / 1024)} GB RAM</b>, {system?.cpus} CPU threads. Suggested allocation: <b>{((recMb ?? 2048) / 1024).toFixed(1)} GB</b> for this {p.loader === 'vanilla' ? 'vanilla' : 'modded'} profile. Settings here can reduce stutter and crashes; real FPS gains depend on your hardware and mods.</span></div>

      <div className="grid grid-2">
        <Card title={<><Icon name="memory" size={16} /> Memory</>} actions={recMb && <Button variant="subtle" onClick={() => set({ ramMaxMb: recMb, ramMinMb: Math.min(p.ramMinMb ?? 512, recMb) })}>Use recommended</Button>}>
          <div className="col gap">
            <Field label="Maximum RAM (-Xmx)" hint={(p.ramMaxMb ?? 0) > (rec?.maxSafeMb ?? Infinity) ? 'Above the safe limit for this PC — the system may start swapping.' : 'Giving Minecraft much more than it needs makes garbage-collection pauses longer.'}>
              <Slider value={p.ramMaxMb ?? 2048} min={1024} max={Math.max(rec?.maxSafeMb ?? 8192, p.ramMaxMb ?? 0)} step={256} onChange={(v) => set({ ramMaxMb: v, ramMinMb: Math.min(p.ramMinMb ?? 512, v) })} format={(v) => `${(v / 1024).toFixed(2).replace(/\.?0+$/, '')} GB`} />
            </Field>
            <Field label="Minimum RAM (-Xms)"><Slider value={p.ramMinMb ?? 512} min={256} max={p.ramMaxMb ?? 2048} step={256} onChange={(v) => set({ ramMinMb: v })} format={(v) => `${v} MB`} /></Field>
          </div>
        </Card>

        <Card title={<><Icon name="java" size={16} /> Java</>} actions={<Button variant="subtle" icon="refresh" onClick={() => { setJavas(null); api.detectJava().then(setJavas) }}>Detect</Button>}>
          <div className="col gap">
            <Field label="Java executable" hint="Automatic uses the exact Java version Mojang specifies for this Minecraft version and downloads it if missing.">
              {javas === null ? <Spinner /> : <Select value={p.javaPath ?? ''} onChange={(v) => set({ javaPath: v || undefined })}
                options={[{ value: '', label: 'Automatic (recommended)' }, ...javas.map((j) => ({ value: j.path, label: `Java ${j.version} ${j.arch ?? ''} — ${j.source === 'mojang' ? 'Mojang runtime' : j.path}` })), ...(p.javaPath && !javas.some((j) => j.path === p.javaPath) ? [{ value: p.javaPath, label: p.javaPath }] : [])]} />}
            </Field>
            <Button icon="folder" onClick={async () => { const f = await api.pickFile({ title: 'Choose java / javaw executable' }); if (f) { const j = await attempt(api.testJava(f)); if (j) set({ javaPath: f }); else if (j === null) toast('error', 'That file is not a working Java executable.') } }}>Browse for Java…</Button>
          </div>
        </Card>

        <Card title={<><Icon name="terminal" size={16} /> JVM arguments</>} className="">
          <div className="col gap">
            <div className="row gap-s wrap">
              <Button onClick={() => set({ jvmArgs: PRESETS.recommended })}>G1 tuned (recommended)</Button>
              <Button onClick={() => set({ jvmArgs: PRESETS.zgc })}>ZGC (Java 21+, lots of RAM)</Button>
              <Button onClick={() => set({ jvmArgs: PRESETS.none })}>None</Button>
            </div>
            <textarea className="input" rows={4} value={p.jvmArgs ?? ''} onChange={(e) => set({ jvmArgs: e.target.value })} spellCheck={false} />
            <small className="dim">Don’t add -Xmx/-Xms here; the sliders control memory.</small>
          </div>
        </Card>

        <Card title={<><Icon name="max" size={16} /> Window</>}>
          <div className="col gap">
            <div className="seg"><button className={!res.fullscreen ? 'active' : ''} onClick={() => set({ resolution: { ...res, fullscreen: false } })}>Windowed</button><button className={res.fullscreen ? 'active' : ''} onClick={() => set({ resolution: { ...res, fullscreen: true } })}>Fullscreen</button></div>
            <Field label="Window size">
              <div className="row gap-s">
                <input className="input" type="number" min={640} value={res.width} disabled={res.fullscreen} onChange={(e) => set({ resolution: { ...res, width: Number(e.target.value) } })} />
                <span className="muted">×</span>
                <input className="input" type="number" min={480} value={res.height} disabled={res.fullscreen} onChange={(e) => set({ resolution: { ...res, height: Number(e.target.value) } })} />
              </div>
            </Field>
            <div className="row gap-s wrap">{[[1280, 720], [1600, 900], [1920, 1080], [2560, 1440]].map(([w, h]) => <Button key={w} variant="subtle" disabled={res.fullscreen} onClick={() => set({ resolution: { ...res, width: w, height: h } })}>{w}×{h}</Button>)}</div>
          </div>
        </Card>
      </div>

      <div className="section-title">In-game video settings (options.txt)</div>
      <Card>
        <div className="form-grid">
          <Field label="FPS limit" hint="260 = Unlimited. Capping near your monitor’s refresh rate lowers heat and power use.">
            <Slider value={fps} min={10} max={260} step={10} onChange={(v) => setO({ maxFps: v })} format={(v) => (v >= 260 ? 'Unlimited' : `${v} FPS`)} />
          </Field>
          <Field label="Render distance"><Slider value={opts.renderDistance ?? 12} min={2} max={32} onChange={(v) => setO({ renderDistance: v })} format={(v) => `${v} chunks`} /></Field>
          <Field label="Simulation distance"><Slider value={opts.simulationDistance ?? 12} min={5} max={32} onChange={(v) => setO({ simulationDistance: v })} format={(v) => `${v} chunks`} /></Field>
          <Field label="Biome blend"><Slider value={opts.biomeBlendRadius ?? 2} min={0} max={7} onChange={(v) => setO({ biomeBlendRadius: v })} format={(v) => (v === 0 ? 'Off' : `${v * 2 + 1}×${v * 2 + 1}`)} /></Field>
          <Field label="Mipmap levels"><Slider value={opts.mipmapLevels ?? 4} min={0} max={4} onChange={(v) => setO({ mipmapLevels: v })} /></Field>
          <Field label="GUI scale"><Slider value={opts.guiScale ?? 0} min={0} max={6} onChange={(v) => setO({ guiScale: v })} format={(v) => (v === 0 ? 'Auto' : `${v}`)} /></Field>
          <Field label="Graphics"><div className="seg">{(['Fast', 'Fancy', 'Fabulous'] as const).map((l, i) => <button key={l} className={(opts.graphicsMode ?? 1) === i ? 'active' : ''} onClick={() => setO({ graphicsMode: i as 0 | 1 | 2 })}>{l}</button>)}</div></Field>
          <Field label="Particles"><div className="seg">{(['All', 'Decreased', 'Minimal'] as const).map((l, i) => <button key={l} className={(opts.particles ?? 0) === i ? 'active' : ''} onClick={() => setO({ particles: i as 0 | 1 | 2 })}>{l}</button>)}</div></Field>
          <div><Toggle label="VSync" hint="Prevents tearing; limits FPS to your refresh rate." checked={opts.enableVsync ?? true} onChange={(v) => setO({ enableVsync: v })} /></div>
          <div><Toggle label="Entity shadows" checked={opts.entityShadows ?? true} onChange={(v) => setO({ entityShadows: v })} /></div>
        </div>
        <p className="dim" style={{ fontSize: 12, marginBottom: 0 }}>Values are written to this profile’s options.txt. Some versions or mods (e.g. Sodium) keep their own video settings in-game.</p>
      </Card>
    </div>
  )
}
