export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="80 55 352 402" className="logo-mark" aria-label="NEE Launcher">
      <defs>
        <linearGradient id="nee-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5fe6ff" />
          <stop offset="0.55" stopColor="var(--accent)" />
          <stop offset="1" stopColor="#1b4dff" />
        </linearGradient>
      </defs>
      <path d="M256 70 L417 163 L417 349 L256 442 L95 349 L95 163 Z" fill="none" stroke="url(#nee-g)" strokeWidth="22" strokeLinejoin="round" />
      <path d="M176 352 V160 h46 l70 104 V160 h46 v192 h-46 l-70 -104 v104 z" fill="url(#nee-g)" />
      <path d="M338 160 l22 -22 v236 l-22 -22 z" fill="#5fe6ff" opacity="0.85" />
    </svg>
  )
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="logo">
      <LogoMark size={compact ? 34 : 38} />
      {!compact && (
        <div className="logo-text">
          <span className="logo-nee">NEE</span>
          <span className="logo-sub">LAUNCHER</span>
        </div>
      )}
    </div>
  )
}
