'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronLeft, ChevronRight, ImagePlus, Pencil, Search, Upload, X } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { InventoryLayout } from '@/components/layout/InventoryLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useInventory } from '@/hooks/useInventory'
import { useVendorPricesOwner } from '@/hooks/useVendorPricesOwner'
import { errorMessage } from '@/lib/inventory/errors'
import { imageUrl } from '@/lib/inventory/images'
import {
  FABRIC_BUCKET, FABRIC_KEY, addedByText, needsVerify, setViaClaude, verifiedText, verifyCatalog, fetchIsOwner, catalogsKey, changeShades, fetchCatalogs, fetchShades, ratesText, rupees, setRates, shadeLowest, shadeRate, shadesKey, fabricUseLabel,
  type FabricCatalog, type FabricShade,
} from '@/lib/inventory/fabrics'
import { CatalogPriceBox } from './CatalogPriceBox'
import { Notice, Sheet } from './parts'
import { AddShadesSheet, CatalogSheet, RateSheet, ShadeSheet } from './FabricSheets'
import s from './inventory.module.css'
import f from './fabrics.module.css'

/** "₹875 (up to ₹75 less)", or null when no lowest rate is set. */
function lowestText(sh: FabricShade, cat: FabricCatalog): string | null {
  const low = shadeLowest(sh, cat)
  return low === null ? null : `${rupees(low)} (up to ${rupees(shadeRate(sh, cat) - low)} less)`
}

type Open = null | 'details' | 'rate' | 'add' | { shade: string } | { view: string }

/** One BOE Standard catalog: its shades with photos and rates; managers select shades to re-price, hide or edit them. */
export default function FabricCatalogScreen() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const qc = useQueryClient()
  const { supabase, profile, loading, signOut, access, pending } = useInventory()
  const manage = !!access.manage_fabrics
  // The owner, with View As off: purchase price and margin.
  const { owner } = useVendorPricesOwner(profile?.role)
  const [q, setQ] = useState('')
  const [ownOnly, setOwnOnly] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  const [open, setOpen] = useState<Open>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const catsQ = useQuery({ queryKey: catalogsKey, queryFn: () => fetchCatalogs(supabase), enabled: !loading, staleTime: 30_000 })
  const shadesQ = useQuery({ queryKey: shadesKey(id), queryFn: () => fetchShades(supabase, id), enabled: !loading, staleTime: 30_000 })
  const ownerQ = useQuery({ queryKey: ['is-owner'], queryFn: () => fetchIsOwner(supabase), enabled: !loading && manage, staleTime: 300_000 })
  const toUrl = useCallback((p: string) => imageUrl(supabase, p, FABRIC_BUCKET), [supabase])
  const cat = catsQ.data?.find(c => c.id === id)
  const shades = useMemo(() => shadesQ.data ?? [], [shadesQ.data])
  const needle = q.trim().toLowerCase()
  const shown = shades.filter(x => (!ownOnly || x.own_rate !== null)
    && (!needle || x.code.toLowerCase().includes(needle) || (x.colour ?? '').toLowerCase().includes(needle)))
  const pickedList = shades.filter(x => picked.has(x.id))
  // The pop-up steps through the shades as the grid shows them (search and filter applied).
  const viewId = open && typeof open === 'object' && 'view' in open ? open.view : null
  const at = viewId ? shown.findIndex(x => x.id === viewId) : -1
  const prevId = at > 0 ? shown[at - 1].id : null
  const nextId = at >= 0 && at < shown.length - 1 ? shown[at + 1].id : null
  const touch = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!viewId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && prevId) setOpen({ view: prevId })
      else if (e.key === 'ArrowRight' && nextId) setOpen({ view: nextId })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [viewId, prevId, nextId])

  if (loading) return <LoadingScreen />
  const toggle = (sid: string) => setPicked(p => { const n = new Set(p); if (n.has(sid)) n.delete(sid); else n.add(sid); return n })
  const done = (m: string) => { setOpen(null); setPicked(new Set()); setErr(''); setMsg(m) }
  const bulk = async (job: () => Promise<unknown>, m: string) => {
    setBusy(true); setErr('')
    try { await job(); await qc.invalidateQueries({ queryKey: FABRIC_KEY }); done(m) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  const ids = [...picked]
  const allHidden = pickedList.length > 0 && pickedList.every(x => !x.shown_to_sales)
  const own = shades.filter(x => x.own_rate !== null).length
  // Priced from the owner's list: the database refuses a change by hand, so the buttons are not offered.
  const wholePriced = cat?.lowest_rate != null
  const pickedPriced = wholePriced || pickedList.some(x => x.own_lowest_rate !== null)

  return (
    <InventoryLayout profile={profile} access={access} pending={pending} onSignOut={signOut}
      title={cat?.name ?? 'Fabric catalog'} subtitle="Fabric Library">
      <div className={s.wrap}>
        <nav aria-label="Breadcrumb" className={s.hint}><Link href="/inventory/fabrics">Fabric Library</Link> › {cat?.name ?? '…'}</nav>
        {(catsQ.isError || shadesQ.isError) && <Notice kind="err">{errorMessage(catsQ.error ?? shadesQ.error)}</Notice>}
        {catsQ.isSuccess && !cat && <Notice kind="warn">This catalog is not available. It may have been removed or hidden from sales. <Link href="/inventory/fabrics">Back to the library</Link></Notice>}
        {msg && <Notice>{msg}</Notice>}
        {err && <Notice kind="err">{err}</Notice>}

        {cat && manage && shadesQ.isSuccess && (needsVerify(cat, shades) ? (
          <section className={f.verify}>
            <div>
              <b>{cat.verified_at ? `${shades.filter(x => x.needs_verify).length} new shades are not visible to sales yet` : 'Not visible to sales yet'}</b>
              <div className={f.catMeta}>{addedByText(cat)}. {ownerQ.data ? 'Check the shades, then verify. Every fabric needs a rate.' : 'Waiting for the owner to verify.'}</div>
            </div>
            {ownerQ.data && (
              <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || shades.length === 0}
                onClick={() => bulk(() => verifyCatalog(supabase, cat.id), 'Verified and shown to sales.')}>Verify and show to sales</button>
            )}
          </section>
        ) : (
          <div className={s.hint}>{addedByText(cat)} · {verifiedText(cat.verified_at!)}</div>
        ))}
        {cat && ownerQ.data && (
          <button type="button" className={s.linkBtn} style={{ alignSelf: 'flex-start' }} disabled={busy}
            onClick={() => bulk(() => setViaClaude(supabase, cat.id, !cat.via_claude), 'Saved.')}>
            {cat.via_claude ? 'Not added through Claude' : 'Mark as added through Claude'}</button>
        )}

        {cat && (
          <section className={f.head}>
            <div className={f.headMain}>
              <div className={f.headTitle}>
                <h2>{cat.name}</h2>
                <span className={`${f.pill} ${cat.shown_to_sales ? f.pillLive : f.pillHidden}`}>{cat.shown_to_sales ? 'Shown to sales' : 'Hidden from sales'}</span>
              </div>
              <span className={f.catMeta}>{[fabricUseLabel(cat.use_for), cat.fabric_type, cat.supplier, `${shades.length} shades`].filter(Boolean).join(' · ')}</span>
              {cat.details && <span className={f.catMeta}>{cat.details}</span>}
            </div>
            <div className={f.headRate}>
              <span className={s.hint}>Selling price</span>
              <span><span className={f.rate} style={{ fontSize: 22 }}>{cat.rate > 0 ? rupees(cat.rate) : ratesText(cat, shades)}</span> <span className={f.perM}>/ metre</span></span>
              {own > 0 && <span className={f.ownNote}>{own} shade{own === 1 ? ' has its' : 's have their'} own rate</span>}
              {cat.lowest_rate !== null && <span className={s.hint}>Lowest for a client {rupees(cat.lowest_rate)}</span>}
            </div>
            {manage && (
              <div className={f.headActions}>
                <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setOpen('details')}><Pencil size={15} /> Details</button>
                {!wholePriced && <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => { setPicked(new Set()); setOpen('rate') }}>Change selling price</button>}
                <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnPrimary}`} onClick={() => setOpen('add')}><Upload size={15} /> Add shades</button>
              </div>
            )}
          </section>
        )}

        {cat && owner && shadesQ.isSuccess && <CatalogPriceBox supabase={supabase} catalog={cat} shades={shades} />}

        {cat && shades.length > 0 && (
          <div className={s.searchRow} style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            <div className={s.search} style={{ maxWidth: 360 }}>
              <Search size={18} className={s.searchIcon} aria-hidden="true" />
              <input className={s.searchInput} type="search" placeholder="Code or colour" aria-label="Search shades" value={q} onChange={e => setQ(e.target.value)} />
            </div>
            {own > 0 && <button type="button" className={`${s.chip}${ownOnly ? ` ${s.chipOn}` : ''}`} aria-pressed={ownOnly} onClick={() => setOwnOnly(v => !v)}>Own rate only</button>}
            {manage && <span className={s.hint} style={{ marginLeft: 'auto' }}>Tick shades to select them</span>}
          </div>
        )}

        {cat && shadesQ.isSuccess && shades.length === 0 && (
          <div className={s.empty}>
            <div className={s.emptyIcon}><ImagePlus size={26} /></div>
            <div className={s.emptyTitle}>No shades yet</div>
            <div className={s.emptyText}>{manage ? 'Drop in all the shade photos at once. A photo named F18.jpg becomes code F18.' : 'Shades appear here once they are added.'}</div>
            {manage && <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => setOpen('add')}><Upload size={18} /> Add shades</button>}
          </div>
        )}

        {cat && (
          <div className={f.shades}>
            {shown.map(x => {
              const on = picked.has(x.id)
              const cls = `${f.shade}${on ? ` ${f.shadeOn}` : ''}${x.shown_to_sales ? '' : ` ${f.shadeHidden}`}`
              return (
                <div key={x.id} className={cls}>
                  <button type="button" className={f.shadeOpen} aria-label={`${x.code} ${x.colour ?? ''}, ${rupees(shadeRate(x, cat))} per metre. Open the details`} onClick={() => setOpen({ view: x.id })}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <div className={f.swatch}><img src={toUrl(x.photo_path)} alt="" loading="lazy" decoding="async" /></div>
                    <span className={f.shadeBody}>
                      <span className={f.code}>{x.code}</span>
                      {x.colour && <span className={f.colour}>{x.colour}</span>}
                      {x.own_rate !== null ? <span className={f.shadeRateOwn}>{rupees(x.own_rate)} own rate</span> : <span className={f.shadeRate}>{rupees(cat.rate)}</span>}
                      {!x.shown_to_sales && <span className={`${f.pill} ${x.needs_verify ? f.pillVerify : f.pillHidden}`} style={{ alignSelf: 'flex-start', marginTop: 4 }}>{x.needs_verify ? 'To verify' : 'Hidden'}</span>}
                    </span>
                  </button>
                  {manage && (
                    <button type="button" className={`${f.tick}${on ? ` ${f.tickOn}` : ''}`} aria-pressed={on} aria-label={`Select ${x.code}`} onClick={() => toggle(x.id)}>
                      <span>{on && <Check size={15} aria-hidden="true" />}</span>
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {manage && cat && picked.size > 0 && (
          <div className={f.bar} role="region" aria-label="Selected shades">
            <b>{picked.size} selected</b>
            <span className={f.barCodes}>{pickedList.map(x => x.code).join(', ')}</span>
            <span style={{ flex: 1 }} />
            {picked.size === 1 && <button type="button" className={f.barBtn} onClick={() => setOpen({ shade: ids[0] })} disabled={busy}>Edit</button>}
            {!pickedPriced && <button type="button" className={f.barBtn} onClick={() => setOpen('rate')} disabled={busy}>Change their selling price</button>}
            {!pickedPriced && pickedList.some(x => x.own_rate !== null) && (
              <button type="button" className={f.barBtn} disabled={busy}
                onClick={() => bulk(() => setRates(supabase, cat.id, { shadeIds: ids, mode: 'clear', value: 0, includeOwn: false }), 'Back to the catalog rate.')}>Catalog rate</button>
            )}
            <button type="button" className={f.barBtn} disabled={busy}
              onClick={() => bulk(() => changeShades(supabase, cat.id, ids, allHidden ? 'show' : 'hide'), allHidden ? 'Shown to sales.' : 'Hidden from sales.')}>{allHidden ? 'Show to sales' : 'Hide from sales'}</button>
            <button type="button" className={f.barBtn} disabled={busy}
              onClick={() => window.confirm(`Remove ${picked.size} shade${picked.size === 1 ? '' : 's'}? Sales will no longer see them.`) && bulk(() => changeShades(supabase, cat.id, ids, 'remove'), 'Removed.')}>Remove</button>
            <button type="button" className={f.barBtn} aria-label="Clear the selection" onClick={() => setPicked(new Set())}><X size={16} /></button>
          </div>
        )}
      </div>

      {cat && open === 'details' && (
        <CatalogSheet supabase={supabase} catalog={cat} onClose={() => setOpen(null)} onSaved={() => done('Saved.')} onRemoved={() => router.push('/inventory/fabrics')} />
      )}
      {cat && open === 'rate' && (
        <RateSheet supabase={supabase} catalog={cat} shades={shades} selected={ids} onClose={() => setOpen(null)} onDone={() => done('Rates changed.')} />
      )}
      {cat && profile && open === 'add' && (
        <AddShadesSheet supabase={supabase} userId={profile.id} catalog={cat} shades={shades} onClose={() => setOpen(null)} onDone={done} />
      )}
      {cat && open && typeof open === 'object' && 'view' in open && (() => {
        const sh = shades.find(x => x.id === open.view)
        if (!sh) return null
        const url = toUrl(sh.photo_path)
        return (
          <Sheet wide="extra" title={`${cat.name} · ${sh.code}`} subtitle={[sh.colour, shown.length > 1 && at >= 0 ? `${at + 1} of ${shown.length}` : ''].filter(Boolean).join(' · ') || undefined} onClose={() => setOpen(null)}
            footer={manage ? <button type="button" className={s.btn} onClick={() => setOpen({ shade: sh.id })}><Pencil size={16} /> Edit</button> : undefined}>
            <div className={f.viewGrid}>
              <div className={f.viewWrap}
                onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
                onTouchEnd={e => {
                  const t = touch.current; touch.current = null
                  if (!t) return
                  const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y
                  // same rule as the Inventory Lightbox: a clear sideways move, not a scroll
                  const to = Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx < 0 ? nextId : prevId) : null
                  if (to) setOpen({ view: to })
                }}>
                <a className={f.viewPhoto} href={url} target="_blank" rel="noreferrer" aria-label={`Open the ${sh.code} photo full size`}>
                  {/* key: never show the last shade's photo beside this shade's details */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img key={sh.id} src={url} alt={`${sh.code} ${sh.colour ?? ''} fabric`} />
                </a>
                {at >= 0 && shown.length > 1 && (
                  <>
                    <button type="button" className={`${f.viewNav} ${f.viewPrev}`} aria-label="Previous shade" disabled={!prevId} onClick={() => prevId && setOpen({ view: prevId })}><ChevronLeft size={22} /></button>
                    <button type="button" className={`${f.viewNav} ${f.viewNext}`} aria-label="Next shade" disabled={!nextId} onClick={() => nextId && setOpen({ view: nextId })}><ChevronRight size={22} /></button>
                  </>
                )}
              </div>
              <div>
                <h3 className={f.viewHead}>Specifications</h3>
                <dl className={s.specs}>
                  {([
                    ['Martindale rub count', cat.martindale || 'Not given'],
                    ['Weight', cat.gsm],
                    ['Width', cat.width],
                    ['Weave', cat.weave],
                    ['Material', cat.fabric_type],
                    ['Used for', fabricUseLabel(cat.use_for)],
                    ['Catalog', cat.supplier ? `${cat.name} (${cat.supplier})` : cat.name],
                    ['Code and colour', [sh.code, sh.colour].filter(Boolean).join(' · ')],
                    ['Selling price per metre', rupees(shadeRate(sh, cat)) + (sh.own_rate !== null ? ' (own rate)' : '')],
                    ['Lowest for a client', lowestText(sh, cat)],
                    ['Sales', sh.shown_to_sales ? null : 'Hidden from sales'],
                  ] as const).map(([k, v]) => v ? <div key={k} className={s.spec}><dt>{k}</dt><dd>{v}</dd></div> : null)}
                </dl>
                <section className={f.care}>
                  <h3 className={f.viewHead}>Care and maintenance</h3>
                  {cat.care ? <ul>{cat.care.split('\n').filter(l => l.trim()).map((l, i) => <li key={i}>{l}</li>)}</ul> : <p>Not given</p>}
                </section>
              </div>
            </div>
          </Sheet>
        )
      })()}
      {cat && profile && open && typeof open === 'object' && 'shade' in open && (() => {
        const sh = shades.find(x => x.id === open.shade)
        return sh ? <ShadeSheet supabase={supabase} userId={profile.id} catalog={cat} shade={sh} onClose={() => setOpen(null)} onDone={done} /> : null
      })()}
    </InventoryLayout>
  )
}
