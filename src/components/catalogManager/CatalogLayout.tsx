'use client'

import { useEffect, useState, type ComponentType } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { BedDouble, BookOpen, Camera, FileText, Home, LayoutGrid, List, Ruler, Settings as SettingsIcon } from 'lucide-react'
import { PageBackButton } from '@/components/layout/PageBackButton'
import { BoeBrandIcon } from '@/components/layout/BoeBrandIcon'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import { SidebarPinButton, railShellClass, useSidebarPinned } from '@/components/layout/RailControls'
import form from '@/components/portfolio/portfolio.module.css'
import { useModulePages } from '@/hooks/queries/useModulePages'
import { CATALOG_MANAGER_MODULE_KEY } from '@/lib/permissions/catalogManager'
import { KINDS, type Kind } from '@/lib/catalogManager/catalog'
import type { UserProfile } from '@/lib/types'
import { createBook, useCatalog, useRefresh, type Catalog, type Loaded } from './data'
import s from './catalogManager.module.css'

// The Catalog Manager shell (copied from the Portfolio shell, the BOE Module Layout Standard), and the one place that
// waits for the catalogue: a screen's body is only drawn once the catalogue is loaded.

const NAV = [
  ['/catalog-manager', 'Products', List],
  ['/catalog-manager/arrange', 'Arrange', LayoutGrid],
  ['/catalog-manager/photos', 'Photos', Camera],
  ['/catalog-manager/settings', 'Settings', SettingsIcon],
  ['/catalog-manager/preview', 'Preview and PDF', FileText],
] as const

const HOTEL = '/catalog-manager/hotel'
const HOTEL_NAV = [
  [HOTEL, 'Collections', BedDouble],
  [`${HOTEL}/master`, 'Master catalogue', BookOpen],
  [`${HOTEL}/sizes`, 'Standard sizes', Ruler],
] as const

const GROUPS = [
  { heading: 'Product catalogues', items: NAV },
  { heading: 'Hotel Catalog', items: HOTEL_NAV },
] as const

export type ScreenProps = { cat: Catalog; data: Loaded }

export function CatalogScreen({ title, subtitle, body: Body }: { title: string; subtitle: string; body: ComponentType<ScreenProps> }) {
  const cat = useCatalog()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [railPinned, toggleRailPinned] = useSidebarPinned()
  const router = useRouter()
  const pathname = usePathname()
  const chosen = useSearchParams().get('c')
  const query = chosen ? `?c=${chosen}` : ''

  // A photo dropped beside its box must not make the browser open it and leave the page.
  useEffect(() => {
    const keep = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    window.addEventListener('dragover', keep)
    window.addEventListener('drop', keep)
    return () => { window.removeEventListener('dragover', keep); window.removeEventListener('drop', keep) }
  }, [])

  return (
    <div className={railShellClass(railPinned)}>
      <div className={`boe-sidebar-overlay${sidebarOpen ? ' open' : ''}`} onClick={() => setSidebarOpen(false)} />

      <CatalogSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} pinned={railPinned} onTogglePinned={toggleRailPinned} profile={cat.profile} onSignOut={cat.signOut} query={query} />

      <div className="boe-main-content">
        <div className="boe-page-header">
          <button className="boe-menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open menu">☰</button>
          <PageBackButton />
          <div className="boe-page-title-group">
            <div className="boe-page-title">{title}</div>
            <div className="boe-page-subtitle">{cat.data ? `${cat.data.book.name}${cat.data.settings.draft ? ' · Draft' : ''}` : subtitle}</div>
          </div>
          {(cat.books?.length ?? 0) > 1 && (
            <div className="boe-header-actions">
              <select className="boe-input" aria-label="Catalogue" style={{ width: 'auto' }} value={cat.data?.book.id ?? ''}
                onChange={e => router.push(`${pathname}?c=${e.target.value}`)}>
                {cat.books!.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          )}
        </div>
        <div className="boe-page-body">
          <ViewModeBanner />
          {cat.error && <div className={form.error} role="alert">The catalogue could not be loaded. Reload the page. ({cat.error.message})</div>}
          {cat.loading && <div className={s.note}>Loading the catalogue…</div>}
          {cat.books?.length === 0 && <FirstBook cat={cat} />}
          {/* keyed: another catalogue starts its screen afresh, with nothing typed for the last one */}
          {cat.data && <Body key={cat.data.book.id} cat={cat} data={cat.data} />}
        </div>
      </div>
    </div>
  )
}

/** The module's menu, shared by the product catalogue screens and the Hotel Catalog screens. A group is listed only for a person who may open it. */
function CatalogSidebar({ open, onClose, pinned, onTogglePinned, profile, onSignOut, query = '' }: {
  open: boolean; onClose: () => void; pinned: boolean; onTogglePinned: () => void
  profile: UserProfile | null; onSignOut: () => void; query?: string
}) {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const { mayOpen } = useModulePages(CATALOG_MANAGER_MODULE_KEY)

  return (
    <aside className={`boe-sidebar${open ? ' open' : ''}`}>
      <div className="boe-sidebar-brand" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <BoeBrandIcon />
          <div className="boe-rail-label">
            <div className="boe-sidebar-brand-name">BOE One</div>
            <div className="boe-sidebar-brand-sub">Catalog Manager</div>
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
        {GROUPS.filter(group => mayOpen(group.items[0][0])).map(group => (
          <div key={group.heading} role="group" aria-label={group.heading}>
            <div className="boe-sidebar-label boe-rail-ghost" aria-hidden="true">{group.heading}</div>
            {group.items.map(([href, label, Icon]) => {
              // Collections also covers a collection's own page; the other entries are exactly their address.
              const active = pathname === href || (href === HOTEL && pathname.startsWith(`${HOTEL}/`) && !HOTEL_NAV.some(([other]) => other !== HOTEL && pathname.startsWith(other)))
              return (
                <button key={href} className={`boe-nav-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} title={label}
                  onClick={() => { onClose(); router.push(group.items === NAV ? href + query : href) }}>
                  <Icon size={15} strokeWidth={1.8} />
                  <span className="boe-rail-label">{label}</span>
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <div className="boe-sidebar-foot">
        <SidebarPinButton pinned={pinned} onToggle={onTogglePinned} />
        <ViewModeSidebarSection profile={profile} onSignOut={onSignOut} accountSettingsHref="/account?returnTo=/catalog-manager" />
      </div>
    </aside>
  )
}

/** The shell of the Hotel Catalog screens: the same menu, around a page that loads its own data. */
export function HotelCatalogLayout({ profile, title, subtitle, actions, onSignOut, children }: {
  profile: UserProfile | null; title: string; subtitle?: string; actions?: React.ReactNode; onSignOut: () => void; children: React.ReactNode
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [railPinned, toggleRailPinned] = useSidebarPinned()

  return (
    <div className={railShellClass(railPinned)}>
      <div className={`boe-sidebar-overlay${sidebarOpen ? ' open' : ''}`} onClick={() => setSidebarOpen(false)} />
      <CatalogSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} pinned={railPinned} onTogglePinned={toggleRailPinned} profile={profile} onSignOut={onSignOut} />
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

/** The first catalogue, or one more (Settings). Opens the new one. */
export function NewBook({ cat, label }: { cat: Catalog; label: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = useRefresh()
  const router = useRouter()
  const pathname = usePathname()

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    if (!name) return
    setBusy(true)
    setError('')
    try {
      const id = await createBook(cat.supabase, name, data.get('kind') as Kind)
      await refresh()
      router.push(`${pathname}?c=${id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    }
    setBusy(false)
  }

  return (
    <form className={form.filters} onSubmit={submit}>
      <input className="boe-input" name="name" aria-label="Catalogue name" placeholder="Catalogue name, for example Metal Chairs 2026" maxLength={120} required style={{ flex: '1 1 260px', width: 'auto' }} />
      {/* chosen once: the product form, the photo frames and the pages all follow it */}
      <select className="boe-input" name="kind" aria-label="What the catalogue holds" defaultValue="chairs" style={{ width: 'auto' }}>
        {KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <button className="boe-btn boe-btn-primary" disabled={busy}>{busy ? 'Saving…' : label}</button>
      {error && <span className={form.error} role="alert">{error}</span>}
    </form>
  )
}

function FirstBook({ cat }: { cat: Catalog }) {
  return (
    <div className="boe-empty">
      <BookOpen size={28} strokeWidth={1.6} aria-hidden />
      <p className="boe-empty-title">No catalogue yet</p>
      {cat.canEdit
        ? <><p>Name the first catalogue. You then add its sections, families and products.</p><NewBook cat={cat} label="Create catalogue" /></>
        : <p>Nobody has created a catalogue yet. Ask an administrator.</p>}
    </div>
  )
}
