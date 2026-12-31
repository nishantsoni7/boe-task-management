'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Home, Plus, Users, Wrench } from 'lucide-react'
import type { UserProfile } from '@/lib/types'
import { PageBackButton } from '@/components/layout/PageBackButton'
import { BoeBrandIcon } from '@/components/layout/BoeBrandIcon'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import { SidebarPinButton, railShellClass, useSidebarPinned } from '@/components/layout/RailControls'
import { AppLink } from '@/components/ui/AppLink'
import styles from './repairs.module.css'
import { useWaiting, type Supabase } from './data'

// The Repairs module shell (the BOE Module Layout Standard, as in Portfolio).

const PAGES = [
  { href: '/repairs', label: 'Issues', Icon: Wrench },
  { href: '/repairs/new', label: 'Report an issue', Icon: Plus },
  { href: '/repairs/vendors', label: 'Vendors', Icon: Users },
]

type Props = {
  supabase: Supabase
  canReport: boolean
  profile: UserProfile | null
  title: React.ReactNode
  subtitle?: React.ReactNode
  actions?: React.ReactNode
  onSignOut: () => void
  children: React.ReactNode
}

export function RepairsLayout({ supabase, canReport, profile, title, subtitle, actions, onSignOut, children }: Props) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [railPinned, toggleRailPinned] = useSidebarPinned()
  const router = useRouter()
  const pathname = usePathname()
  const waiting = useWaiting(supabase).data?.length ?? 0

  // A photo dropped beside the box must not make the browser open it and leave the page.
  useEffect(() => {
    const keep = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    window.addEventListener('dragover', keep)
    window.addEventListener('drop', keep)
    return () => { window.removeEventListener('dragover', keep); window.removeEventListener('drop', keep) }
  }, [])

  return (
    <div className={railShellClass(railPinned)}>
      <div className={`boe-sidebar-overlay${sidebarOpen ? ' open' : ''}`} onClick={() => setSidebarOpen(false)} />

      <aside className={`boe-sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="boe-sidebar-brand" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BoeBrandIcon />
            <div className="boe-rail-label">
              <div className="boe-sidebar-brand-name">BOE One</div>
              <div className="boe-sidebar-brand-sub">Repairs</div>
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
              background: 'var(--boe-brand-tint)', border: '1px solid var(--boe-brand-tint-2)',
              color: 'var(--boe-brand)', cursor: 'pointer', flexShrink: 0,
            }}
          >
            <Home size={14} strokeWidth={2} />
          </button>
        </div>

        <div className="boe-sidebar-section">
          {PAGES.filter(p => canReport || p.href !== '/repairs/new').map(({ href, label, Icon }) => {
            const active = href === '/repairs' ? !['/repairs/new', '/repairs/vendors'].includes(pathname) : pathname === href
            return (
              <AppLink key={href} href={href} className={`boe-nav-item${active ? ' active' : ''}`} aria-current={pathname === href ? 'page' : undefined}
                onClick={() => setSidebarOpen(false)}>
                <Icon size={15} strokeWidth={1.8} />
                <span className="boe-rail-label">{label}</span>
                {href === '/repairs' && waiting > 0 && <span className={styles.count} aria-label={`${waiting} waiting on you`}>{waiting}</span>}
              </AppLink>
            )
          })}
        </div>

        <div className="boe-sidebar-foot">
          <SidebarPinButton pinned={railPinned} onToggle={toggleRailPinned} />
          <ViewModeSidebarSection profile={profile} onSignOut={onSignOut} accountSettingsHref="/account?returnTo=/repairs" />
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
