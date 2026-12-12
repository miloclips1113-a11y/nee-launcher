import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { Icon } from './Icon'
import { api } from '@/lib/store'

export function Button({ variant = 'ghost', icon, children, loading, className = '', ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'subtle'; icon?: string; loading?: boolean }) {
  return (
    <button className={`btn btn-${variant} ${className}`} disabled={loading || rest.disabled} {...rest}>
      {loading ? <Spinner /> : icon ? <Icon name={icon} size={16} /> : null}
      {children && <span>{children}</span>}
    </button>
  )
}
export function IconButton({ icon, title, onClick, active, danger, disabled }: { icon: string; title: string; onClick?: () => void; active?: boolean; danger?: boolean; disabled?: boolean }) {
  return <button className={`icon-btn ${active ? 'active' : ''} ${danger ? 'danger' : ''}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}><Icon name={icon} size={17} /></button>
}
export const Spinner = ({ size = 16 }: { size?: number }) => <span className="spinner" style={{ width: size, height: size }} />

export function Card({ children, className = '', title, actions, glow }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode; glow?: boolean }) {
  return (
    <section className={`card ${glow ? 'card-glow' : ''} ${className}`}>
      {(title || actions) && <header className="card-head"><h3>{title}</h3><div className="row gap-s">{actions}</div></header>}
      {children}
    </section>
  )
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal>
        <header className="modal-head"><h2>{title}</h2><IconButton icon="x" title="Close" onClick={onClose} /></header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  )
}

export function Confirm({ open, title, message, confirmLabel = 'Confirm', danger, onConfirm, onClose, children }: { open: boolean; title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void; children?: ReactNode }) {
  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} onClick={() => { onConfirm(); onClose() }}>{confirmLabel}</Button></>}>
      <p className="muted">{message}</p>
      {children}
    </Modal>
  )
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; hint?: ReactNode }) {
  return (
    <label className="toggle-row">
      <span className="toggle-text">{label}{hint && <small>{hint}</small>}</span>
      <button type="button" role="switch" aria-checked={checked} className={`toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><span /></button>
    </label>
  )
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{hint && <small className="field-hint">{hint}</small>}</label>
}

export function Select<T extends string>({ value, onChange, options, disabled }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; disabled?: boolean }) {
  return (
    <div className="select">
      <select value={value} onChange={(e) => onChange(e.target.value as T)} disabled={disabled}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <Icon name="chevronDown" size={14} />
    </div>
  )
}

export function Slider({ value, min, max, step = 1, onChange, format }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div className="slider">
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ ['--pct' as string]: `${pct}%` }} />
      <span className="slider-val">{format ? format(value) : value}</span>
    </div>
  )
}

export function Progress({ value, indeterminate, state }: { value: number; indeterminate?: boolean; state?: string }) {
  return <div className={`progress ${indeterminate ? 'indet' : ''} ${state ?? ''}`}><div style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
}

export const Badge = ({ children, tone = 'blue' }: { children: ReactNode; tone?: 'blue' | 'green' | 'red' | 'gray' | 'yellow' }) => <span className={`badge badge-${tone}`}>{children}</span>

export function Empty({ icon = 'info', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon"><Icon name={icon} size={26} /></div><h4>{title}</h4>{children && <div className="muted">{children}</div>}</div>
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; count?: number }[] }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={value === t.value ? 'active' : ''} onClick={() => onChange(t.value)}>
          {t.label}{t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

// ---------- profile icons (original pixel-style tiles) ----------
export const PROFILE_ICONS: Record<string, { bg: string; draw: ReactNode }> = {
  grass: { bg: 'linear-gradient(160deg,#4fbf5a 0 30%,#7a5230 30%)', draw: <path d="M4 9h4v2H4zM12 8h3v2h-3zM9 14h3v2H9zM15 15h3v2h-3z" fill="rgba(0,0,0,.25)" /> },
  gem: { bg: 'linear-gradient(160deg,#0b2740,#071222)', draw: <path d="M12 4l6 5-6 11-6-11z" fill="#5fe6ff" stroke="#b8f6ff" strokeWidth=".8" /> },
  chest: { bg: 'linear-gradient(160deg,#2a1a0b,#120a04)', draw: <g><rect x="5" y="7" width="14" height="11" rx="1" fill="#b07a3a" /><rect x="5" y="11" width="14" height="1.5" fill="#5a3a18" /><rect x="11" y="10" width="2" height="4" fill="#ffd36a" /></g> },
  flame: { bg: 'linear-gradient(160deg,#2b0c06,#120403)', draw: <path d="M12 3c3 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 3-6 0 2 1 3 2 3 0-3-1-5 1-8z" fill="#ff7a2f" /> },
  bolt: { bg: 'linear-gradient(160deg,#0a1a3a,#050a18)', draw: <path d="M13 3L6 14h5l-1 7 8-11h-5z" fill="var(--accent)" /> },
  sword: { bg: 'linear-gradient(160deg,#1a1f2b,#0a0d14)', draw: <g><path d="M16 4h4v4L10 18l-4-4z" fill="#cfe3ff" /><path d="M5 15l4 4-2 2-4-4zM7 13l4 4" stroke="#8a5a2b" strokeWidth="2" /></g> },
  leaf: { bg: 'linear-gradient(160deg,#0c2a14,#04120a)', draw: <path d="M5 19c0-9 6-14 14-14 0 8-5 14-14 14zM5 19l8-8" fill="#5be37a" stroke="#0c2a14" strokeWidth="1.2" /> },
  star: { bg: 'linear-gradient(160deg,#2a2208,#120e03)', draw: <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" fill="#ffd36a" /> },
  rocket: { bg: 'linear-gradient(160deg,#1b0d33,#0a0516)', draw: <g><path d="M12 3c3 2 4 6 4 10l-4 3-4-3c0-4 1-8 4-10z" fill="#e6e0ff" /><circle cx="12" cy="9" r="1.6" fill="var(--accent)" /><path d="M10 17l2 4 2-4z" fill="#ff7a2f" /></g> },
  potion: { bg: 'linear-gradient(160deg,#250b2b,#100414)', draw: <g><path d="M10 4h4v4l4 7a3 3 0 0 1-3 5H9a3 3 0 0 1-3-5l4-7z" fill="#c45bff" opacity=".9" /><rect x="9" y="3" width="6" height="2" fill="#d9c7a3" /></g> }
}

export function ProfileIcon({ icon, size = 44 }: { icon: string; size?: number }) {
  if (icon?.startsWith('data:')) return <img className="profile-icon" src={icon} width={size} height={size} alt="" />
  const def = PROFILE_ICONS[icon] ?? PROFILE_ICONS.grass
  return (
    <div className="profile-icon" style={{ width: size, height: size, background: def.bg }}>
      <svg viewBox="0 0 24 24" width={size * 0.72} height={size * 0.72}>{def.draw}</svg>
    </div>
  )
}

// ---------- skins ----------
const skinCache = new Map<string, Promise<{ dataUrl: string; model: 'classic' | 'slim' } | null>>()
export function useSkin(uuid?: string) {
  const [skin, setSkin] = useState<{ dataUrl: string; model: 'classic' | 'slim' } | null>(null)
  useEffect(() => {
    if (!uuid) { setSkin(null); return }
    let alive = true
    if (!skinCache.has(uuid)) skinCache.set(uuid, api.getSkinDataUrl(uuid).catch(() => null))
    skinCache.get(uuid)!.then((s) => { if (alive) setSkin(s) })
    return () => { alive = false }
  }, [uuid])
  return skin
}

/** 2D face (base + hat layer) cut from the player's real skin. */
export function SkinHead({ uuid, size = 32 }: { uuid?: string; size?: number }) {
  const skin = useSkin(uuid)
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, 8, 8)
    if (!skin) { ctx.fillStyle = '#1a2235'; ctx.fillRect(0, 0, 8, 8); return }
    const img = new Image()
    img.onload = () => { ctx.imageSmoothingEnabled = false; ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8); ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8) }
    img.src = skin.dataUrl
  }, [skin])
  return <canvas ref={ref} width={8} height={8} className="skin-head" style={{ width: size, height: size }} />
}

/** Format § color codes from server MOTDs. */
const MC_COLORS: Record<string, string> = { '0': '#000', '1': '#0000AA', '2': '#00AA00', '3': '#00AAAA', '4': '#AA0000', '5': '#AA00AA', '6': '#FFAA00', '7': '#AAAAAA', '8': '#555555', '9': '#5555FF', a: '#55FF55', b: '#55FFFF', c: '#FF5555', d: '#FF55FF', e: '#FFFF55', f: '#FFFFFF' }
export function McText({ text }: { text: string }) {
  const parts: ReactNode[] = []
  let color = '#c8d3ea', bold = false, italic = false, buf = '', key = 0
  const flush = () => { if (buf) parts.push(<span key={key++} style={{ color, fontWeight: bold ? 700 : undefined, fontStyle: italic ? 'italic' : undefined }}>{buf}</span>); buf = '' }
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '§' && i + 1 < text.length) {
      flush()
      const c = text[++i].toLowerCase()
      if (MC_COLORS[c]) { color = MC_COLORS[c]; bold = false; italic = false } else if (c === 'l') bold = true; else if (c === 'o') italic = true; else if (c === 'r') { color = '#c8d3ea'; bold = false; italic = false }
      continue
    }
    if (text[i] === '\n') { flush(); parts.push(<br key={key++} />); continue }
    buf += text[i]
  }
  flush()
  return <span className="mc-text">{parts}</span>
}
