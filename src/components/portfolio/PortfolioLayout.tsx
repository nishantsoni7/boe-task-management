'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Home, Images } from 'lucide-react'
import type { UserProfile } from '@/lib/types'
import { PageBackButton } from '@/components/layout/PageBackButton'
import { BoeBrandIcon } from '@/components/layout/BoeBrandIcon'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import { SidebarPinButton, railShellClass, useSidebarPinned } from '@/components/layout/RailControls'

// The Portfolio module shell (copied from the Hiring shell, the BOE Module Layout Standard).

type Props = {
  profile: UserProfile | null
  title: string
  subtitle?: string
  actions?: React.ReactNode
  onSignOut: () => void
  children: React.ReactNode
}

export function PortfolioLayout({ profile, title, subtitle, actions, onSignOut, children }: Props) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [railPinned, toggleRailPinned] = useSidebarPinned()
  const router = useRouter()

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
              <div className="boe-sidebar-brand-sub">Portfolio</div>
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
          <button className="boe-nav-item active" aria-current="page" onClick={() => { setSidebarOpen(false); router.push('/portfolio') }}>
            <Images size={15} strokeWidth={1.8} />
            <span className="boe-rail-label">Projects</span>
          </button>
        </div>

        <div className="boe-sidebar-foot">
          <SidebarPinButton pinned={railPinned} onToggle={toggleRailPinned} />
          <ViewModeSidebarSection profile={profile} onSignOut={onSignOut} accountSettingsHref="/account?returnTo=/portfolio" />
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
