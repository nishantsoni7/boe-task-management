'use client'

import { useCallback, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Palette, Plus, Search, X } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { InventoryLayout } from '@/components/layout/InventoryLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useInventory } from '@/hooks/useInventory'
import { errorMessage } from '@/lib/inventory/errors'
import { imageUrl } from '@/lib/inventory/images'
import {
  FABRIC_BUCKET, addedByText, needsVerify, catalogsKey, fetchCatalogs, fetchShades, fitsUse, ratesText, shadesKey, fabricUseLabel, type FabricCatalog, type FabricShade, type UseFilterValue,
} from '@/lib/inventory/fabrics'
import { Notice } from './parts'
import { CatalogSheet } from './FabricSheets'
import { UseFilter } from './FabricUseFilter'
import s from './inventory.module.css'
import f from './fabrics.module.css'

/** Inventory › Fabric Library: the BOE Standard catalogs (owner, 14 Dec 2026). Everyone in Inventory reads; managers add. */
export default function FabricLibraryScreen() {
  const router = useRouter()
  const { supabase, profile, loading, signOut, access, pending } = useInventory()
  const manage = !!access.manage_fabrics
  const [q, setQ] = useState('')
  const [use, setUse] = useState<UseFilterValue>('all')
  const [adding, setAdding] = useState(false)
  const [tab, setTab] = useState<'verify' | 'verified' | null>(null)

  const catsQ = useQuery({ queryKey: catalogsKey, queryFn: () => fetchCatalogs(supabase), enabled: !loading, staleTime: 30_000 })
  const shadesQ = useQuery({ queryKey: shadesKey('all'), queryFn: () => fetchShades(supabase, 'all'), enabled: !loading, staleTime: 30_000 })
  const toUrl = useCallback((p: string) => imageUrl(supabase, p, FABRIC_BUCKET), [supabase])

  const byCat = useMemo(() => {
    const m = new Map<string, FabricShade[]>()
    for (const sh of shadesQ.data ?? []) m.set(sh.catalog_id, [...(m.get(sh.catalog_id) ?? []), sh])
    return m
  }, [shadesQ.data])

  const needle = q.trim().toLowerCase()
  const shown = useMemo(() => (catsQ.data ?? []).filter(c => fitsUse(c.use_for, use)).flatMap(c => {
    const sh = byCat.get(c.id) ?? []
    if (!needle) return [{ c, sh, hits: [] as FabricShade[] }]
    const own = [c.name, c.fabric_type, c.supplier].some(x => (x ?? '').toLowerCase().includes(needle))
    const hits = sh.filter(x => x.code.toLowerCase().includes(needle) || (x.colour ?? '').toLowerCase().includes(needle))
    return own || hits.length ? [{ c, sh, hits }] : []
  }), [catsQ.data, byCat, needle, use])

  if (loading) return <LoadingScreen />
  const total = (catsQ.data ?? []).length
  const waiting = (catsQ.data ?? []).filter(c => needsVerify(c, byCat.get(c.id) ?? [])).length
  const view = tab ?? (waiting > 0 ? 'verify' : 'verified')
  // Managers only; a search looks through both tabs.
  const listed = manage && !needle ? shown.filter(x => needsVerify(x.c, x.sh) === (view === 'verify')) : shown

  return (
    <InventoryLayout
      profile={profile} access={access} pending={pending} onSignOut={signOut}
      title="Fabric Library" subtitle={catsQ.isSuccess ? `${total} BOE Standard catalog${total === 1 ? '' : 's'} · ${(shadesQ.data ?? []).length} shades` : undefined}
      actions={manage ? <button type="button" className={`${s.btn} ${s.btnPrimary} ${s.btnSm}`} onClick={() => setAdding(true)}><Plus size={16} /> New catalog</button> : undefined}
    >
      <div className={s.wrap}>
        <p className={s.hint} style={{ margin: 0 }}>
          What sales see when they pick a BOE Standard fabric in a quotation: the catalog first, then the shade with its photo.
          Rates are per metre, for the client, before GST.
        </p>

        <div className={s.search} style={{ maxWidth: 480 }}>
          <Search size={18} className={s.searchIcon} aria-hidden="true" />
          <input className={s.searchInput} type="search" autoComplete="off" placeholder="Search a catalog or a code, e.g. F18"
            aria-label="Search catalogs or a fabric code" value={q} onChange={e => setQ(e.target.value)} />
          {q && <button type="button" className={s.searchClear} onClick={() => setQ('')} aria-label="Clear search"><X size={18} /></button>}
        </div>
        {manage && !needle && (
          <div className={s.seg} role="group" aria-label="Verification" style={{ maxWidth: 360 }}>
            {([['verify', `To verify (${waiting})`], ['verified', `Verified (${total - waiting})`]] as const).map(([v, label]) => (
              <button key={v} type="button" className={`${s.segBtn}${view === v ? ` ${s.segOn}` : ''}`} aria-pressed={view === v} onClick={() => setTab(v)}>{label}</button>
            ))}
          </div>
        )}
        <UseFilter value={use} onChange={setUse} />

        {(catsQ.isError || shadesQ.isError) && (
          <Notice kind="err">{errorMessage(catsQ.error ?? shadesQ.error)} <button type="button" className={s.linkBtn} onClick={() => { void catsQ.refetch(); void shadesQ.refetch() }}>Try again</button></Notice>
        )}

        {catsQ.isLoading ? (
          <div className={f.cats} aria-busy="true" aria-label="Loading catalogs" />
        ) : catsQ.isSuccess && total === 0 ? (
          <div className={s.empty}>
            <div className={s.emptyIcon}><Palette size={26} /></div>
            <div className={s.emptyTitle}>No fabric catalogs yet</div>
            <div className={s.emptyText}>{manage
              ? 'Add a catalog with its rate per metre, then drop in the shade photos. Name each photo with its code (F18.jpg) and the code fills itself.'
              : 'Catalogs appear here once the person who manages fabrics adds them.'}</div>
            {manage && <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => setAdding(true)}><Plus size={18} /> Add the first catalog</button>}
          </div>
        ) : listed.length === 0 && manage && !needle && use === 'all' ? (
          <div className={s.empty}><div className={s.emptyTitle}>{view === 'verify' ? 'Nothing waiting to be verified' : 'No verified catalogs yet'}</div></div>
        ) : listed.length === 0 ? (
          <div className={s.empty}>
            <div className={s.emptyIcon}><Search size={26} /></div>
            <div className={s.emptyTitle}>Nothing matches</div>
            <button type="button" className={`${s.btn} ${s.btnDark}`} onClick={() => { setQ(''); setUse('all') }}>Clear search</button>
          </div>
        ) : (
          <div className={f.cats}>
            {listed.map(({ c, sh, hits }) => <CatalogCard key={c.id} c={c} shades={sh} hits={hits} toUrl={toUrl} manage={manage} />)}
          </div>
        )}
      </div>

      {adding && (
        <CatalogSheet supabase={supabase} catalog={null} onClose={() => setAdding(false)}
          onSaved={id => { setAdding(false); router.push(`/inventory/fabrics/${id}`) }} />
      )}
    </InventoryLayout>
  )
}

function CatalogCard({ c, shades, hits, toUrl, manage }: { c: FabricCatalog; shades: FabricShade[]; hits: FabricShade[]; toUrl: (p: string) => string; manage: boolean }) {
  const own = shades.filter(x => x.own_rate !== null).length
  return (
    <Link href={`/inventory/fabrics/${c.id}`} className={f.cat}>
      <div className={f.mosaic} aria-hidden="true">
        {shades.slice(0, 4).map(x => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={x.id} src={toUrl(x.photo_path)} alt="" loading="lazy" decoding="async" />
        ))}
      </div>
      <div className={f.catBody}>
        <div className={f.catHead}>
          <div style={{ minWidth: 0 }}>
            <div className={f.catName}>{c.name}</div>
            <div className={f.catMeta}>{[fabricUseLabel(c.use_for), c.fabric_type, c.supplier].filter(Boolean).join(' · ')}</div>
          </div>
          {manage && needsVerify(c, shades)
            ? <span className={`${f.pill} ${f.pillVerify}`}>{c.verified_at ? 'New shades to verify' : 'To verify'}</span>
            : <span className={`${f.pill} ${c.shown_to_sales ? f.pillLive : f.pillHidden}`}>{c.shown_to_sales ? 'Shown to sales' : 'Hidden from sales'}</span>}
        </div>
        <div className={f.rateRow}>
          <span className={f.rate}>{ratesText(c, shades)}</span><span className={f.perM}>/ metre</span>
          <span className={f.catMeta} style={{ marginLeft: 'auto' }}>{shades.length} shade{shades.length === 1 ? '' : 's'}</span>
        </div>
        {own > 0 && <span className={f.ownNote}>{own} shade{own === 1 ? ' has its' : 's have their'} own rate</span>}
        {hits.length > 0 && <span className={f.catMeta}>Matches: {hits.slice(0, 6).map(h => h.code).join(', ')}{hits.length > 6 ? ` +${hits.length - 6}` : ''}</span>}
        {manage && <span className={`${f.catMeta} ${f.addedBy}`}>{addedByText(c)}</span>}
      </div>
    </Link>
  )
}

