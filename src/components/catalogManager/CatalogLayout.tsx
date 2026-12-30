'use client'

import { useEffect, useState, type ComponentType } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { BookOpen, Camera, FileText, Home, LayoutGrid, List, Settings as SettingsIcon } from 'lucide-react'
import { PageBackButton } from '@/components/layout/PageBackButton'
import { BoeBrandIcon } from '@/components/layout/BoeBrandIcon'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import { SidebarPinButton, railShellClass, useSidebarPinned } from '@/components/layout/RailControls'
import form from '@/components/portfolio/portfolio.module.css'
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

      <aside className={`boe-sidebar${sidebarOpen ? ' open' : ''}`}>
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
          {NAV.map(([href, label, Icon]) => (
            <button key={href} className={`boe-nav-item${pathname === href ? ' active' : ''}`} aria-current={pathname === href ? 'page' : undefined}
              onClick={() => { setSidebarOpen(false); router.push(href + query) }}>
              <Icon size={15} strokeWidth={1.8} />
              <span className="boe-rail-label">{label}</span>
            </button>
          ))}
        </div>

        <div className="boe-sidebar-foot">
          <SidebarPinButton pinned={railPinned} onToggle={toggleRailPinned} />
          <ViewModeSidebarSection profile={cat.profile} onSignOut={cat.signOut} accountSettingsHref="/account?returnTo=/catalog-manager" />
        </div>
      </aside>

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

/** The first catalogue, or one more (Settings). Opens the new one. */
export function NewBook({ cat, label }: { cat: Catalog; label: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = useRefresh()
  const router = useRouter()
  const pathname = usePathname()

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim()
    if (!name) return
    setBusy(true)
    setError('')
    try {
      const id = await createBook(cat.supabase, name)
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
