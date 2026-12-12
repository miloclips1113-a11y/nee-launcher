import { useStore, navigate } from '@/lib/store'
import { useT } from '@/lib/i18n'
import { Icon } from './Icon'
import { Logo } from './Logo'
import { SkinHead } from './ui'

const NAV: { id: string; icon: string; key: Parameters<ReturnType<typeof useT>>[0] }[] = [
  { id: 'home', icon: 'home', key: 'home' },
  { id: 'library', icon: 'library', key: 'library' },
  { id: 'versions', icon: 'cube', key: 'versions' },
  { id: 'mods', icon: 'puzzle', key: 'mods' },
  { id: 'servers', icon: 'server', key: 'servers' },
  { id: 'friends', icon: 'users', key: 'friends' },
  { id: 'downloads', icon: 'download', key: 'downloads' },
  { id: 'performance', icon: 'gauge', key: 'performance' }
]

export function Sidebar() {
  const t = useT()
  const page = useStore((s) => s.page)
  const compact = useStore((s) => s.settings?.compactSidebar ?? false)
  const accounts = useStore((s) => s.accounts)
  const active = accounts.find((a) => a.active) ?? accounts[0]
  const runningDownloads = useStore((s) => s.downloads.filter((d) => d.state === 'running' || d.state === 'failed').length)
  const friendBadge = useStore((s) => s.friends.requests.filter((r) => r.direction === 'incoming').length + s.friends.invites.length)

  const badge = (id: string) => (id === 'downloads' ? runningDownloads : id === 'friends' ? friendBadge : 0)
  return (
    <aside className={`sidebar ${compact ? 'compact' : ''}`}>
      <Logo compact={compact} />
      {NAV.map((n) => (
        <button key={n.id} className={`nav-item ${page === n.id ? 'active' : ''}`} onClick={() => navigate(n.id)} title={t(n.key)}>
          <Icon name={n.icon} />
          {!compact && <span>{t(n.key)}</span>}
          {badge(n.id) > 0 && <span className="nav-badge">{badge(n.id)}</span>}
        </button>
      ))}
      <div className="sidebar-spacer" />
      <button className={`nav-item ${page === 'settings' ? 'active' : ''}`} onClick={() => navigate('settings')} title={t('settings')}>
        <Icon name="settings" />{!compact && <span>{t('settings')}</span>}
      </button>
      <button className="account-chip" onClick={() => { sessionStorage.setItem('nee.settingsTab', 'accounts'); navigate('settings') }} title="Accounts">
        {active ? <SkinHead uuid={active.id} size={32} /> : <span className="empty-icon" style={{ width: 32, height: 32, margin: 0, borderRadius: 8 }}><Icon name="user" size={16} /></span>}
        {!compact && (
          <span className="grow">
            <span className="name ellipsis" style={{ display: 'block' }}>{active?.name ?? t('addAccount')}</span>
            <small>{active ? (active.needsRelogin ? 'Sign in again' : 'Microsoft account') : 'Not signed in'}</small>
          </span>
        )}
      </button>
    </aside>
  )
}
