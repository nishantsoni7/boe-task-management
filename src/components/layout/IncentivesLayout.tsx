'use client'

import { PageBackButton } from '@/components/layout/PageBackButton'
import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { BookOpen, CheckCheck, Coins, HandHelping, Home, Lock, UserCog, Users } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { fetchMe, incentiveMeKey } from '@/components/incentive/incentiveClient'
import { useUnreadIncentiveNotifications } from '@/hooks/queries/useUnreadNotifications'
import { NotificationsNavItem } from './NotificationsNavItem'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useOwnerTools } from '@/hooks/useOwnerTools'
import type { UserProfile } from '@/lib/types'
import { BoeBrandIcon } from './BoeBrandIcon'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import { SidebarPinButton, railShellClass, useSidebarPinned } from './RailControls'

// The Incentives module shell, the BOE Module Layout Standard: two columns, a module header with Home -> /modules,
// module-only navigation, and the shared user area at the bottom. Same build as QuotationsLayout.
// View As: the database doors read the signed-in person, so an administrator previewing somebody sees THEIR OWN
// incentive here; the notice below says so (the doors cannot answer as another person).

export const INCENTIVES_BASE = '/my-incentive'

type Props = {
  profile: UserProfile | null
  title: string
  subtitle?: string
  actions?: React.ReactNode
  onSignOut: () => void
  children: React.ReactNode
}

export function IncentivesLayout({ profile, title, subtitle, actions, onSignOut, children }: Props) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [railPinned, toggleRailPinned] = useSidebarPinned()
  const router = useRouter()
  const pathname = usePathname()

  // What the menu offers is decided by the database: the approver's queue refuses everybody else, and the help read
  // says "not a senior" to the rest. A failed read simply offers nothing extra.
  const me = useQuery({ queryKey: incentiveMeKey, queryFn: fetchMe, enabled: !!profile, staleTime: 30_000, refetchInterval: 60_000, retry: false })

  // Display only: the Team and pods doors check the manage grant themselves. The signed-in person's own grants, never a previewed person's.
  const holdsManage = (usePermissionContext().permissionsByModule.get('incentives') ?? []).some(p => p.actionKey === 'manage' && p.allowed)

  // Display only: the owner's private pages are refused by the database for everybody else, and the item is hidden during View As.
  const ownerTools = useOwnerTools().offered

  const unreadNotifications = useUnreadIncentiveNotifications(!!profile)

  const items: { href: string; label: string; icon: typeof Coins; active: boolean; badge?: number }[] = [
    { href: INCENTIVES_BASE, label: 'My Incentive', icon: Coins, active: pathname === INCENTIVES_BASE || pathname.startsWith(`${INCENTIVES_BASE}/orders`) },
    ...(me.data?.canApprove ? [{ href: `${INCENTIVES_BASE}/approvals`, label: 'Approvals', icon: CheckCheck, active: pathname.startsWith(`${INCENTIVES_BASE}/approvals`), badge: me.data.approvalsWaiting }] : []),
    ...(me.data?.isSenior ? [{ href: `${INCENTIVES_BASE}/help`, label: 'Help requests', icon: HandHelping, active: pathname.startsWith(`${INCENTIVES_BASE}/help`), badge: me.data.helpWaiting }] : []),
    ...(me.data?.isSenior ? [{ href: `${INCENTIVES_BASE}/pod`, label: 'My pod', icon: Users, active: pathname.startsWith(`${INCENTIVES_BASE}/pod`) }] : []),
    ...(holdsManage ? [{ href: `${INCENTIVES_BASE}/team`, label: 'Team and pods', icon: UserCog, active: pathname.startsWith(`${INCENTIVES_BASE}/team`) }] : []),
    ...(ownerTools ? [{ href: `${INCENTIVES_BASE}/owner`, label: 'Owner only', icon: Lock, active: pathname.startsWith(`${INCENTIVES_BASE}/owner`) }] : []),
    { href: `${INCENTIVES_BASE}/how-it-works`, label: 'How it works', icon: BookOpen, active: pathname.startsWith(`${INCENTIVES_BASE}/how-it-works`) },
  ]

  return (
    <div className={railShellClass(railPinned)}>
      <div className={`boe-sidebar-overlay${sidebarOpen ? ' open' : ''}`} onClick={() => setSidebarOpen(false)} />

      <aside className={`boe-sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="boe-sidebar-brand" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BoeBrandIcon />
            <div className="boe-rail-label">
              <div className="boe-sidebar-brand-name">BOE One</div>
              <div className="boe-sidebar-brand-sub">My Role & Pay</div>
            </div>
          </div>
          <button
            className="boe-rail-label"
            onClick={() => router.push('/modules')}
            title="BOE One Home"
            aria-label="BOE One Home"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: '8px',
              background: 'rgba(185,71,46,0.08)', border: '1px solid rgba(185,71,46,0.20)', color: '#963B27', cursor: 'pointer', flexShrink: 0,
            }}
          >
            <Home size={14} strokeWidth={2} />
          </button>
        </div>

        <div className="boe-sidebar-section">
          {items.map(item => {
            const Icon = item.icon
            return (
              <button
                key={item.href}
                className={`boe-nav-item${item.active ? ' active' : ''}`}
                aria-current={item.active ? 'page' : undefined}
                onClick={() => { setSidebarOpen(false); router.push(item.href) }}
                title={item.label}
                style={{ fontWeight: item.active ? 600 : undefined, marginBottom: '2px' }}
              >
                <span style={{ color: '#B9472E', display: 'flex', alignItems: 'center' }}>
                  <Icon size={15} strokeWidth={1.8} />
                </span>
                <span className="boe-rail-label">{item.label}</span>
                {item.badge ? <span className="boe-rail-label" style={{ marginLeft: 'auto', minWidth: 20, padding: '0 6px', borderRadius: 10, background: '#B9472E', color: '#fff', fontSize: 12, fontWeight: 600, textAlign: 'center' }}>{item.badge}</span> : null}
              </button>
            )
          })}
          <NotificationsNavItem onNavigate={() => setSidebarOpen(false)} count={unreadNotifications} href={`${INCENTIVES_BASE}/notifications`} />
        </div>

        <div className="boe-sidebar-foot">
          <SidebarPinButton pinned={railPinned} onToggle={toggleRailPinned} />
          <ViewModeSidebarSection profile={profile} onSignOut={onSignOut} accountSettingsHref={`/account?returnTo=${INCENTIVES_BASE}`} />
        </div>
      </aside>

      <div className="boe-main-content">
        <div className="boe-page-header">
          <button className="boe-menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open menu">☰</button>
          <PageBackButton />
          <div className="boe-page-title-group">
            <div className="boe-page-title">{title}</div>
            {subtitle && <div className="boe-page-subtitle">{subtitle}</div>}
          </div>
          {actions && <div className="boe-header-actions" style={{ flexWrap: 'wrap', flexShrink: 1 }}>{actions}</div>}
        </div>
        <div className="boe-page-body">
          <ViewModeBanner />
          {children}
        </div>
      </div>
    </div>
  )
}
