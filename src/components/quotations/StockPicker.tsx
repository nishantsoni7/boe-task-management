'use client'

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { errorMessage } from '@/lib/inventory/errors'
import { fetchStock, filterStock, groupStock, metresText, needMetres, stockKey, stockRef, type StockFabric } from '@/lib/inventory/fabricStock'
import s from './quotations.module.css'
import p from './fabricPicker.module.css'

export type StockPick = { name: string; code: string; photo: string | null; ref: string }

/**
 * Pick a fabric from the ERP stock for one area of a product (owner, 20 Dec 2026, fabric selection step 2). The pieces come from the product;
 * the metres per piece only find fabrics with enough metres here and are not saved (the price stays on Fabric and packing). The stock photo
 * is copied into the quotation's own pictures, like a BOE Standard shade, so the quotation keeps it after the roll is gone. Never the rack:
 * fetchStock reads named fields only.
 */
export function StockPicker({ forWhat, pieces, metres, upload, onPick, onClose }: {
  forWhat: string; pieces: number; metres?: number | null; upload: (f: File) => Promise<string>; onPick: (pick: StockPick) => void; onClose: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const q = useQuery({ queryKey: stockKey, queryFn: () => fetchStock(supabase), staleTime: 60_000 })
  const fabrics = useMemo(() => groupStock(q.data ?? []), [q.data])
  const [text, setText] = useState('')
  const [per, setPer] = useState(metres ? String(metres) : '')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const need = needMetres(String(pieces || ''), per)
  const { shown, short } = useMemo(() => filterStock(fabrics, { q: text, material: 'all', stock: 'all', catalogue: null, family: null, need }), [fabrics, text, need])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  const use = async (g: StockFabric) => {
    if (busy) return
    setBusy(g.key); setErr('')
    const name = g.regular ? (g.catalogue ?? g.title) : [g.title, g.material].filter(Boolean).join(' ')
    const code = g.regular ? (g.swatch_code ?? '') : `Roll ${stockRef(g).slice(2)}`
    let photo: string | null = null
    try {
      if (g.photo_url) {
        const res = await fetch(g.photo_url, { referrerPolicy: 'no-referrer' })
        if (!res.ok) throw new Error('The stock photo could not be read. Try again, or add a photo by hand.')
        photo = await upload(new File([await res.blob()], 'stock.jpg', { type: 'image/jpeg' }))
      }
      onPick({ name, code, photo, ref: stockRef(g) })
    } catch (e) { setErr(errorMessage(e)); setBusy(null) }
  }

  return createPortal(
    <div className={s.scrim} onClick={() => { if (!busy) onClose() }}>
      <div className={`${s.modal} ${p.dlg}`} role="dialog" aria-modal="true" aria-labelledby="sp-title" onClick={e => e.stopPropagation()}>
        <div className={s.cardHead}>
          <div className={s.briefTitle}>
            <span className={p.small}>Fabric for · {forWhat}</span>
            <h2 id="sp-title">Pick from our stock</h2>
          </div>
          <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Close" disabled={!!busy}><X size={16} aria-hidden /></button>
        </div>
        <div className={`${p.col} ${p.stockCol}`}>
          <div className={p.stockTools}>
            <label className={p.search}>
              <Search size={15} aria-hidden color="#686D6C" />
              <input aria-label="Search the stock" placeholder="grey leatherette, SULA 114, a roll ID" value={text} onChange={e => setText(e.target.value)} autoFocus />
            </label>
            <label className={p.perBox}>
              <span>{pieces ? `${pieces.toLocaleString('en-IN')} pcs ×` : 'Metres'}</span>
              <input aria-label="Metres per piece" inputMode="decimal" placeholder="m / pc" value={per} onChange={e => setPer(e.target.value)} />
            </label>
          </div>
          <span className={p.small}>
            {q.isLoading ? 'Loading the stock…' : need
              ? `${shown.length} with ${metresText(need)} m or more${short ? ` · ${short} more have less` : ''}. Metres per piece only find enough stock; they are not saved.`
              : `${shown.length} fabrics. Type the metres per piece to see only those with enough.`}
          </span>
          {q.error && <span className={p.small} role="alert">{errorMessage(q.error)}</span>}
          {err && <span className={p.small} role="alert" style={{ color: '#A12438' }}>{err}</span>}
          {!q.isLoading && !q.error && shown.length === 0 && <div className={p.empty}>
            {fabrics.length === 0 ? 'No stock to show. Seeing the fabric stock needs Stock & Materials or Quotations access: ask an admin.'
              : need ? `No fabric has ${metresText(need)} m.` : 'Nothing matches.'}
          </div>}
          <div className={p.grid}>
            {shown.slice(0, 120).map(g => (
              <button key={g.key} type="button" className={p.shade} onClick={() => void use(g)} disabled={!!busy}
                aria-label={`Use ${g.title}, ${metresText(g.metres)} metres in stock`}>
                {g.photo_url
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={g.photo_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                  : <span className={p.stockTile} style={{ background: g.hex ?? undefined }} />}
                <span className={p.shadeText}>
                  <b>{g.title}</b>
                  <span className={p.small}>{[g.colour !== g.title ? g.colour : null, g.material].filter(Boolean).join(' · ')}</span>
                  <span className={p.free}>{busy === g.key ? 'Adding…' : `${metresText(g.metres)} m in stock`}</span>
                </span>
              </button>
            ))}
          </div>
          {shown.length > 120 && <span className={p.small}>Showing 120 of {shown.length}. Search to narrow it down.</span>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
