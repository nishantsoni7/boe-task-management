'use client'

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Search, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { imageUrl } from '@/lib/inventory/images'
import { errorMessage } from '@/lib/inventory/errors'
import {
  FABRIC_BUCKET, catalogsKey, fetchCatalogs, fetchShades, fitsUse, ratesText, rupees, shadeLowest, shadeRate, shadesKey, fabricUseLabel,
  type FabricCatalog, type FabricShade, type UseFilterValue,
} from '@/lib/inventory/fabrics'
import { UseFilter } from '@/components/inventory/FabricUseFilter'
import s from './quotations.module.css'
import p from './fabricPicker.module.css'

export type FabricPick = { name: string; code: string; photo: string; rate: number }

/** The catalogs and shades Sales may pick from, and the search over them. */
export function useFabricLibrary() {
  const supabase = useMemo(() => createClient(), [])
  const catsQ = useQuery({ queryKey: catalogsKey, queryFn: () => fetchCatalogs(supabase), staleTime: 60_000 })
  const shadesQ = useQuery({ queryKey: shadesKey('all'), queryFn: () => fetchShades(supabase, 'all'), staleTime: 60_000 })
  // Only what sales see: a manager also reads hidden rows, but the picker offers shown ones only.
  const cats = useMemo(() => (catsQ.data ?? []).filter(c => c.shown_to_sales), [catsQ.data])
  const byCat = useMemo(() => {
    const m = new Map<string, FabricShade[]>()
    for (const sh of shadesQ.data ?? []) if (sh.shown_to_sales) m.set(sh.catalog_id, [...(m.get(sh.catalog_id) ?? []), sh])
    return m
  }, [shadesQ.data])
  const search = (needle: string, where: UseFilterValue): { sh: FabricShade; cat: FabricCatalog }[] => cats.filter(c => fitsUse(c.use_for, where)).flatMap(c => (byCat.get(c.id) ?? [])
    .filter(sh => sh.code.toLowerCase().includes(needle) || (sh.colour ?? '').toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle))
    .map(sh => ({ sh, cat: c })))
  return { cats, byCat, search, shades: shadesQ.data, loading: catsQ.isLoading || shadesQ.isLoading, failed: catsQ.error ?? shadesQ.error, url: (path: string) => imageUrl(supabase, path, FABRIC_BUCKET) }
}

/**
 * Pick a BOE Standard fabric (owner, 14 Dec 2026): the catalog, then the shade by its photo, then "Use". The shade's photo
 * is copied into the quotation's own pictures through `upload` (the same path as a photo added by hand), so the PDF, the
 * client link and the marks work as before, and the rate is copied: a later rate change in the library never changes it.
 */
export function FabricPicker({ forWhat, note, start, upload, onPick, onClose }: {
  forWhat: string; /** What happens to the pick, where it is not a quotation. */ note?: string; /** Open on this catalog, and this shade. */ start?: { catId: string; shadeId?: string }; upload: (f: File) => Promise<string>; onPick: (pick: FabricPick) => void; onClose: () => void
}) {
  const { cats, byCat, search, shades, loading, failed, url } = useFabricLibrary()
  const [catId, setCatId] = useState<string | null>(start?.catId ?? null)
  const [shadeId, setShadeId] = useState<string | null>(start?.shadeId ?? null)
  const [q, setQ] = useState('')
  const [where, setWhere] = useState<UseFilterValue>('all')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  const needle = q.trim().toLowerCase()
  const catOf = (id: string) => cats.find(c => c.id === id)
  const listed = cats.filter(c => fitsUse(c.use_for, where))
  const list: { sh: FabricShade; cat: FabricCatalog }[] = needle
    ? search(needle, where)
    : catId ? (byCat.get(catId) ?? []).map(sh => ({ sh, cat: catOf(catId)! })) : []
  const picked = (shades ?? []).find(x => x.id === shadeId)
  const pickedCat = picked ? catOf(picked.catalog_id) : undefined
  const lowest = picked && pickedCat ? shadeLowest(picked, pickedCat) : null

  const use = async () => {
    if (!picked || !pickedCat || busy) return
    setBusy(true); setErr('')
    try {
      const res = await fetch(url(picked.photo_path))
      if (!res.ok) throw new Error('The shade photo could not be read. Try again.')
      const photo = await upload(new File([await res.blob()], `${picked.code}.jpg`, { type: 'image/jpeg' }))
      onPick({ name: pickedCat.name, code: picked.colour ? `${picked.code} · ${picked.colour}` : picked.code, photo, rate: shadeRate(picked, pickedCat) })
    } catch (e) { setErr(errorMessage(e)); setBusy(false) }
  }

  const showCats = !needle && !catId
  return createPortal(
    <div className={s.scrim} onClick={() => { if (!busy) onClose() }}>
      <div className={`${s.modal} ${p.dlg}`} role="dialog" aria-modal="true" aria-labelledby="fp-title" onClick={e => e.stopPropagation()}>
        <div className={s.cardHead}>
          <div className={s.briefTitle}>
            <span className={p.small}>Fabric for · {forWhat}</span>
            <h2 id="fp-title">Choose a BOE Standard fabric</h2>
          </div>
          <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Close" disabled={busy}><X size={16} aria-hidden /></button>
        </div>
        <div className={p.body}>
          <div className={`${p.col} ${p.cats} ${showCats ? '' : p.hidePhone}`}>
            <label className={p.search}>
              <Search size={15} aria-hidden color="#686D6C" />
              <input aria-label="Search every catalog" placeholder="Any code, e.g. F18" value={q} onChange={e => setQ(e.target.value)} autoFocus />
            </label>
            <UseFilter value={where} onChange={v => { setWhere(v); setCatId(null); setShadeId(null) }} />
            <span className={p.step}>1 · Catalog</span>
            {loading && <span className={p.small}>Loading…</span>}
            {failed && <span className={p.small} role="alert">{errorMessage(failed)}</span>}
            {!loading && !failed && cats.length === 0 && <span className={p.small}>No BOE Standard fabrics yet. They are added in Stock & Materials › Fabric Library.</span>}
            {cats.length > 0 && listed.length === 0 && <span className={p.small}>No {where} catalog yet.</span>}
            {listed.map(c => {
              const first = byCat.get(c.id)?.[0]
              return (
                <button key={c.id} type="button" className={`${p.cat}${c.id === catId && !needle ? ` ${p.catOn}` : ''}`} onClick={() => { setQ(''); setCatId(c.id); setShadeId(null) }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {first ? <img className={p.catThumb} src={url(first.photo_path)} alt="" loading="lazy" /> : <span className={p.catThumb} />}
                  <span className={p.catText}><b>{c.name}</b><span className={p.small}>{fabricUseLabel(c.use_for)} · {byCat.get(c.id)?.length ?? 0} shades · {ratesText(c, byCat.get(c.id) ?? [])}/m</span></span>
                </button>
              )
            })}
          </div>

          <div className={`${p.col} ${showCats ? p.hidePhone : ''}`}>
            {(catId || needle) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className={s.iconBtn} onClick={() => { setCatId(null); setQ(''); setShadeId(null) }} aria-label="Back to catalogs"><ChevronLeft size={16} aria-hidden /></button>
                <span className={p.step}>2 · Shade</span>
                <b>{needle ? `Codes matching “${q.trim()}”` : catOf(catId!)?.name}</b>
                {!needle && catId && <span className={p.small}>{[fabricUseLabel(catOf(catId)!.use_for), catOf(catId)?.fabric_type, `${ratesText(catOf(catId)!, byCat.get(catId) ?? [])} / metre`].filter(Boolean).join(' · ')}</span>}
              </div>
            )}
            {!catId && !needle && <div className={p.empty}>Pick a catalog, or search a code across all of them.</div>}
            {(catId || needle) && list.length === 0 && <div className={p.empty}>No shade matches.</div>}
            <div className={p.grid}>
              {list.map(({ sh, cat }) => (
                <button key={sh.id} type="button" className={`${p.shade}${sh.id === shadeId ? ` ${p.shadeOn}` : ''}`} aria-pressed={sh.id === shadeId}
                  aria-label={`${cat.name} ${sh.code} ${sh.colour ?? ''}`} onClick={() => setShadeId(sh.id)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url(sh.photo_path)} alt="" loading="lazy" decoding="async" />
                  <span className={p.shadeText}><b>{sh.code}</b><span className={p.small}>{needle ? cat.name : sh.colour ?? ''}</span></span>
                </button>
              ))}
            </div>
          </div>

          <div className={`${p.col} ${p.side} ${picked ? '' : p.hidePhone}`}>
            <span className={`${p.step} ${p.hidePhone}`}>3 · Check and use</span>
            {picked && pickedCat ? (
              <>
                <a href={url(picked.photo_path)} target="_blank" rel="noreferrer" title="Open the photo full size">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={p.big} src={url(picked.photo_path)} alt={`${pickedCat.name} ${picked.code}`} />
                </a>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                  <b>{pickedCat.name} · {picked.code}</b>
                  {picked.colour && <span className={p.small}>{picked.colour}</span>}
                  <span className={`${p.rateBox} ${p.hidePhone}`}><b>{rupees(shadeRate(picked, pickedCat))}</b><span className={p.small}>/ metre · {picked.own_rate === null ? 'catalog rate' : 'own rate for this shade'}</span></span>
                  {lowest !== null && <span className={p.lowest}><b>Lowest {rupees(lowest)}</b><span className={p.small}>You may reduce by up to {rupees(shadeRate(picked, pickedCat) - lowest)} a metre. Never shown to the client.</span></span>}
                  <span className={`${p.small} ${p.hidePhone}`}>{note ?? 'The name, code and photo go into this product’s Fabric. The rate goes to Fabric and packing, where you add the metres and can still change it.'}</span>
                </div>
                <button type="button" className={p.useBtn} onClick={use} disabled={busy}>{busy ? 'Adding…' : `Use ${picked.code}`}</button>
                {err && <span className={p.small} role="alert" style={{ color: '#A12438' }}>{err}</span>}
              </>
            ) : <span className={p.small}>Pick a shade to see it large.</span>}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
