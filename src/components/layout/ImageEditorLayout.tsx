'use client'

import { PageBackButton } from '@/components/layout/PageBackButton'
import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { BarChart3, BedDouble, Home, Scissors, Wand2 } from 'lucide-react'
import type { UserProfile } from '@/lib/types'
import { isAdminRole } from '@/lib/permissions/moduleVisibility'
import { BoeBrandIcon } from './BoeBrandIcon'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import { SidebarPinButton, railShellClass, useSidebarPinned } from './RailControls'

// The Image Editor module shell.
//
// Complies with the BOE Module Layout Standard: two columns, a module header
// with a Home button that returns to /modules, module-only navigation, and the
// shared user area at the bottom. Same structure as MeetingsLayout and
// SamplesLayout — a module has one shell, and this one does not invent a second.
//
// Studio Image, Hotel Catalog and Fabric Catalog Images are for everyone. Administrators also get "Picture
// credits" (the founders' spend tracking page); nobody else is shown it.

type ImageEditorLayoutProps = {
  profile: UserProfile | null
  title: string
  subtitle?: string
  actions?: React.ReactNode
  onSignOut: () => void
  children: React.ReactNode
}

export function ImageEditorLayout({
  profile, title, subtitle, actions, onSignOut, children,
}: ImageEditorLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  // Desktop-with-a-mouse only: the sidebar rests as an icon rail and opens over
  // the page on hover, unless pinned. Elsewhere this changes nothing.
  const [railPinned, toggleRailPinned] = useSidebarPinned()
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const onCredits = pathname.startsWith('/image-editor/usage')
  const onCatalog = pathname.startsWith('/image-editor/catalog')
  const onFabric = pathname.startsWith('/image-editor/fabric-catalog')

  return (
    <div className={railShellClass(railPinned)}>

      {/* Mobile overlay */}
      <div
        className={`boe-sidebar-overlay${sidebarOpen ? ' open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      {/* Sidebar */}
      <aside className={`boe-sidebar${sidebarOpen ? ' open' : ''}`}>

        {/* Brand header */}
        <div className="boe-sidebar-brand" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BoeBrandIcon />
            <div className="boe-rail-label">
              <div className="boe-sidebar-brand-name">BOE One</div>
              <div className="boe-sidebar-brand-sub">Image Editor</div>
            </div>
          </div>
          <button
            onClick={() => router.push('/modules')}
            title="BOE One Home"
            className="boe-rail-label"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 28, height: 28, borderRadius: '8px',
              background: 'rgba(185,71,46,0.08)',
              border: '1px solid rgba(185,71,46,0.20)',
              color: '#B9472E', cursor: 'pointer', flexShrink: 0,
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(185,71,46,0.10)' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'rgba(185,71,46,0.08)' }}
          >
            <Home size={14} strokeWidth={2} />
          </button>
        </div>

        {/* Nav */}
        <div className="boe-sidebar-section">
          <button
            className={`boe-nav-item${onCredits || onCatalog || onFabric ? '' : ' active'}`}
            onClick={() => { setSidebarOpen(false); router.push('/image-editor') }}
            title="Studio Image"
            style={{ fontWeight: 600, marginBottom: '2px' }}
          >
            <span style={{ color: '#B9472E', display: 'flex', alignItems: 'center' }}>
              <Wand2 size={15} strokeWidth={1.8} />
            </span>
            <span className="boe-rail-label">Studio Image</span>
          </button>
          <button
            className={`boe-nav-item${onCatalog ? ' active' : ''}`}
            onClick={() => { setSidebarOpen(false); router.push('/image-editor/catalog') }}
            title="Hotel Catalog"
            style={{ fontWeight: 600, marginBottom: '2px' }}
          >
            <span style={{ color: '#B9472E', display: 'flex', alignItems: 'center' }}>
              <BedDouble size={15} strokeWidth={1.8} />
            </span>
            <span className="boe-rail-label">Hotel Catalog</span>
          </button>
          <button
            className={`boe-nav-item${onFabric ? ' active' : ''}`}
            onClick={() => { setSidebarOpen(false); router.push('/image-editor/fabric-catalog') }}
            title="Fabric Catalog Images"
            style={{ fontWeight: 600, marginBottom: '2px' }}
          >
            <span style={{ color: '#B9472E', display: 'flex', alignItems: 'center' }}>
              <Scissors size={15} strokeWidth={1.8} />
            </span>
            <span className="boe-rail-label">Fabric Catalog Images</span>
          </button>
          {isAdminRole(profile?.role) && (
            <button
              className={`boe-nav-item${onCredits ? ' active' : ''}`}
              onClick={() => { setSidebarOpen(false); router.push('/image-editor/usage') }}
              title="Picture credits"
              style={{ fontWeight: 600, marginBottom: '2px' }}
            >
              <span style={{ color: '#B9472E', display: 'flex', alignItems: 'center' }}>
                <BarChart3 size={15} strokeWidth={1.8} />
              </span>
              <span className="boe-rail-label">Picture credits</span>
            </button>
          )}
        </div>

        {/* Bottom: pin + profile section */}
        <div className="boe-sidebar-foot">
          <SidebarPinButton pinned={railPinned} onToggle={toggleRailPinned} />
          <ViewModeSidebarSection
            profile={profile}
            onSignOut={onSignOut}
            accountSettingsHref="/account?returnTo=/image-editor"
          />
        </div>

      </aside>

      {/* Main content */}
      <div className="boe-main-content">

        {/* Page header */}
        <div className="boe-page-header">
          <button
            className="boe-menu-toggle"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
          >
            ☰
          </button>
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

        {/* Page body */}
        <div className="boe-page-body">
          <ViewModeBanner />
          {children}
        </div>

      </div>
    </div>
  )
}
