'use client'

import { PageBackButton } from '@/components/layout/PageBackButton'
import { useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { usePathname, useRouter } from 'next/navigation'
import { ClipboardList, Home, LayoutGrid, Lock, PackageSearch, Palette, SwatchBook, Plus } from 'lucide-react'
import type { UserProfile } from '@/lib/types'
import type { InventoryAccess } from '@/lib/inventory/constants'
import { BoeBrandIcon } from './BoeBrandIcon'
import { NotificationsNavItem } from '@/components/layout/NotificationsNavItem'
import { useUnreadInventoryNotifications } from '@/hooks/queries/useUnreadNotifications'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import s from '@/components/inventory/inventory.module.css'
import { SidebarPinButton, railShellClass, useSidebarPinned } from './RailControls'
import { useModulePages } from '@/hooks/queries/useModulePages'
import { useVendorPricesOwner } from '@/hooks/useVendorPricesOwner'

// The Inventory module shell — the BOE Module Layout Standard: two columns, a module header with Home →
// /modules, module-only navigation, and the shared user area at the bottom.

const BASE = '/inventory'

type Props = {
  profile: UserProfile | null
  access: InventoryAccess
  /** Requests waiting for a decision. */
  pending: number
  title: string
  subtitle?: string
  actions?: React.ReactNode
  /** The phone's big "Add product" bar; the stock list asks for it. */
  showAddBar?: boolean
  onSignOut: () => void
  children: React.ReactNode
}

export function InventoryLayout({ profile, access, pending, title, subtitle, actions, showAddBar, onSignOut, children }: Props) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  // Desktop-with-a-mouse only: the sidebar rests as an icon rail and opens over
  // the page on hover, unless pinned. Elsewhere this changes nothing.
  const [railPinned, toggleRailPinned] = useSidebarPinned()
  const router = useRouter()
  const pathname = usePathname()
  const unread = useUnreadInventoryNotifications()

  const { mayOpen } = useModulePages('inventory')
  const { owner } = useVendorPricesOwner(profile?.role)
  const groups = [
    { heading: 'Furniture for sale', items: [
      { href: BASE, label: 'Ready Stock', icon: LayoutGrid, exact: true, badge: 0 },
      { href: `${BASE}/requests`, label: access.approve ? 'Booking Requests' : 'My Requests', icon: ClipboardList, exact: false, badge: pending },
    ] },
    { heading: 'Materials', items: [
      // The Fabric Library (20271019000000): BOE Standard catalogs that Quotations picks from.
      { href: `${BASE}/fabrics`, label: 'Fabric Library', icon: Palette, exact: false, badge: 0 },
      // Standard finishes (20271067000000): wood, metal, marble, rope and wicker shades for the client's approvals.
      { href: `${BASE}/finishes`, label: 'Finishes', icon: SwatchBook, exact: false, badge: 0 },
      // Fabric Stock (20271024000000): the stock fabrics copied from the ERP once a night.
      { href: `${BASE}/fabric-stock`, label: 'Fabric Stock', icon: PackageSearch, exact: false, badge: 0 },
    ] },
    // Vendor prices (20271075000000): what BOE pays, for the owner's own account only.
    { heading: 'Owner only', items: owner ? [{ href: `${BASE}/vendor-prices`, label: 'Fabric Pricing', icon: Lock, exact: false, badge: 0 }] : [] },
  ].map(g => ({ ...g, items: g.items.filter(item => mayOpen(item.href)) })).filter(g => g.items.length > 0)

  return (
    <div className={railShellClass(railPinned)}>
      <div className={`boe-sidebar-overlay${sidebarOpen ? ' open' : ''}`} onClick={() => setSidebarOpen(false)} />

      <aside className={`boe-sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="boe-sidebar-brand" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BoeBrandIcon />
            <div className="boe-rail-label">
              <div className="boe-sidebar-brand-name">BOE One</div>
              <div className="boe-sidebar-brand-sub">Stock &amp; Materials</div>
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
          {groups.map(group => (
          <div key={group.heading} role="group" aria-label={group.heading}>
            <div className="boe-sidebar-label boe-rail-ghost" aria-hidden="true">{group.heading}</div>
          {group.items.map(item => {
            const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`)
            const Icon = item.icon
            return (
              <button
                key={item.href}
                className={`boe-nav-item${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => { setSidebarOpen(false); router.push(item.href) }}
                title={item.label}
                style={{ fontWeight: active ? 600 : undefined, marginBottom: '2px' }}
              >
                <span style={{ color: '#B9472E', display: 'flex', alignItems: 'center' }}>
                  <Icon size={15} strokeWidth={1.8} />
                </span>
                <span className="boe-rail-label">{item.label}</span>
                {item.badge > 0 && <span className={`${s.navBadge} boe-nav-count`} aria-label={`${item.badge} waiting`}>{item.badge}</span>}
              </button>
            )
          })}
          </div>
          ))}
          {/* Every Inventory notification is about a stock booking. */}
          {mayOpen(BASE) && <NotificationsNavItem onNavigate={() => setSidebarOpen(false)} count={unread} href={`${BASE}/notifications`} />}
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
          {actions && <div className="boe-header-actions" style={{ flexWrap: 'wrap', flexShrink: 1 }}>{actions}</div>}
        </div>
        <div className={`boe-page-body${showAddBar ? ` ${s.fabPad}` : ''}`}>
          <ViewModeBanner />
          {children}
        </div>
        {showAddBar && (
          <Link href={`${BASE}/new`} className={s.fab} aria-label="Add a new product">
            <Plus size={22} strokeWidth={2.8} aria-hidden="true" /> Add Product
          </Link>
        )}
      </div>
    </div>
  )
}
