'use client'

import { PageBackButton } from '@/components/layout/PageBackButton'
import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Briefcase, CalendarCheck, FileUp, Home, Settings, UserPlus, Users } from 'lucide-react'
import type { UserProfile } from '@/lib/types'
import { useHiringAccess } from '@/hooks/useHiring'
import { BoeBrandIcon } from './BoeBrandIcon'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import { SidebarPinButton, railShellClass, useSidebarPinned } from './RailControls'

// The Hiring module shell (copied from the Vendors shell) — the BOE Module Layout Standard: two columns, a module header with Home → /modules,
// module-only navigation, and the shared user area at the bottom.

const BASE = '/hiring'

const NAV_ITEMS = [
  { href: `${BASE}/new`, label: 'Add Candidate', icon: UserPlus, needs: 'create' },
  { href: BASE, label: 'Resume Bank', icon: Users, needs: 'view' },
  { href: `${BASE}/openings`, label: 'Openings', icon: Briefcase, needs: 'view' },
  // Open to anyone signed in: an interviewer needs no Hiring access (piece 4a).
  { href: '/my-interviews', label: 'My Interviews', icon: CalendarCheck, needs: null },
  { href: `${BASE}/upload`, label: 'Upload Resumes', icon: FileUp, needs: 'create' },
  { href: `${BASE}/settings`, label: 'Departments & Roles', icon: Settings, needs: 'manage' },
] as const

type Props = {
  profile: UserProfile | null
  /** Kept for the callers; the nav reads the access flags itself. */
  isAdmin?: boolean
  title: string
  subtitle?: string
  actions?: React.ReactNode
  onSignOut: () => void
  children: React.ReactNode
}

export function HiringLayout({ profile, title, subtitle, actions, onSignOut, children }: Props) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [railPinned, toggleRailPinned] = useSidebarPinned()
  const { canView, canCreate, canManage } = useHiringAccess(profile)
  const router = useRouter()
  const pathname = usePathname()

  return (
    <div className={railShellClass(railPinned)}>
      <div className={`boe-sidebar-overlay${sidebarOpen ? ' open' : ''}`} onClick={() => setSidebarOpen(false)} />

      <aside className={`boe-sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="boe-sidebar-brand" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BoeBrandIcon />
            <div className="boe-rail-label">
              <div className="boe-sidebar-brand-name">BOE One</div>
              <div className="boe-sidebar-brand-sub">Hiring</div>
            </div>
          </div>
          <button
            className="boe-rail-label"
            onClick={() => router.push('/modules')}
            title="BOE One Home"
            aria-label="BOE One Home"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 28, height: 28, borderRadius: '8px',
              background: 'rgba(185,71,46,0.08)', border: '1px solid rgba(185,71,46,0.20)',
              color: '#B9472E', cursor: 'pointer', flexShrink: 0,
            }}
          >
            <Home size={14} strokeWidth={2} />
          </button>
        </div>

        <div className="boe-sidebar-section">
          {NAV_ITEMS.filter(item => item.needs === null || (item.needs === 'view' ? canView : item.needs === 'create' ? canCreate : canManage)).map(item => {
            const active = item.href === BASE ? pathname === BASE : pathname === item.href || pathname.startsWith(`${item.href}/`)
            const Icon = item.icon
            const primary = item.href === `${BASE}/new`
            return (
              <button
                key={item.href}
                className={`boe-nav-item${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => { setSidebarOpen(false); router.push(item.href) }}
                style={primary
                  ? { background: '#B9472E', color: '#fff', fontWeight: 500, fontSize: 13.5, padding: '8px 12px', marginBottom: '8px' }
                  : { fontWeight: active ? 500 : 400, fontSize: 13.5, marginBottom: '2px' }}
              >
                <span style={{ color: primary ? '#fff' : active ? '#37352F' : '#8A8782', display: 'flex', alignItems: 'center' }}>
                  <Icon size={15} strokeWidth={1.8} />
                </span>
                <span className="boe-rail-label">{item.label}</span>
              </button>
            )
          })}
        </div>

        <div className="boe-sidebar-foot">
          <SidebarPinButton pinned={railPinned} onToggle={toggleRailPinned} />
          <ViewModeSidebarSection profile={profile} onSignOut={onSignOut} accountSettingsHref={`/account?returnTo=${BASE}`} />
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
          {actions && (
            <div className="boe-header-actions" style={{ flexWrap: 'wrap', flexShrink: 1 }}>
              {actions}
            </div>
          )}
        </div>
        <div className="boe-page-body">
          <ViewModeBanner />
          {children}
        </div>
      </div>
    </div>
  )
}
