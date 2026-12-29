'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import type { createClient } from '@/lib/supabase/client'
import { errorMessage } from '@/lib/inventory/errors'
import { FABRIC_KEY, rupees, type FabricCatalog, type FabricShade } from '@/lib/inventory/fabrics'
import {
  codesText, fetchVendorBook, margin, priceRates, saveCatalogPrice, saveOwnPricing, vendorBookKey,
  type VendorPrice, type VendorRules,
} from '@/lib/inventory/vendorPrices'
import { Notice, Sheet } from './parts'
import s from './inventory.module.css'
import v from './vendorPrices.module.css'

type Supabase = ReturnType<typeof createClient>
/** null = add a purchase price to a catalog that has none. */
type Edit = { price: VendorPrice | null }

const HAND = 'Typed by hand'
const rupeeInput = (t: string) => (/^\d{1,7}$/.test(t.trim()) && Number(t) >= 1 && Number(t) <= 1_000_000 ? Number(t) : null)
const marginText = (cost: number, sell: number) => {
  const m = margin(cost, sell)
  return `${m.rupees < 0 ? 'Loss ' : ''}${rupees(Math.abs(m.rupees))} · ${Math.abs(m.pct).toFixed(0)}%`
}

/** The owner's own view of one catalog's money: what BOE pays, what Sales see, what is kept. Drawn for the owner only. */
export function CatalogPriceBox({ supabase, catalog, shades }: { supabase: Supabase; catalog: FabricCatalog; shades: FabricShade[] }) {
  const qc = useQueryClient()
  const bookQ = useQuery({ queryKey: vendorBookKey, queryFn: () => fetchVendorBook(supabase), staleTime: 30_000 })
  const [edit, setEdit] = useState<Edit | null>(null)
  if (bookQ.isError) return <Notice kind="err">{errorMessage(bookQ.error)}</Notice>
  if (!bookQ.data) return null
  const { rules, prices } = bookQ.data
  const used = prices.flatMap(p => p.links.filter(l => l.catalog_id === catalog.id).map(l => ({ p, codes: l.codes })))
  const ownShades = shades.some(x => x.own_rate !== null)

  return (
    <section className={v.card} aria-label="Purchase price, selling price and margin">
      <div className={v.bar}>
        <b style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Lock size={14} aria-hidden="true" /> Price and margin · only you see this</b>
        <span className={s.hint}>₹ per metre. Sales see the selling price and the lowest price, nothing else.</span>
      </div>
      {!rules && <Notice kind="warn">Save the main percentages on Fabric Pricing first.</Notice>}

      {used.map(({ p, codes }) => {
        const r = rules && priceRates(p, rules)
        return (
          <div key={p.id} className={v.sum}>
            {codes && <span>Shades<b>{codesText(codes)}</b></span>}
            <span>Purchase price<b>{rupees(p.cut_rate)}</b></span>
            <span>Selling price<b>{r ? rupees(r.sell) : '-'}</b></span>
            <span className={r && r.sell < p.cut_rate ? v.bad : undefined}>Your margin<b>{r ? marginText(p.cut_rate, r.sell) : '-'}</b></span>
            <span>Lowest Sales can give<b>{r ? rupees(r.lowest) : '-'}</b></span>
            <span>Margin at lowest<b>{r ? marginText(p.cut_rate, r.lowest) : '-'}</b></span>
            {rules && <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnPrimary}`} onClick={() => setEdit({ price: p })}>Change price</button>}
          </div>
        )
      })}

      {used.length === 0 && (
        <div className={v.sum}>
          <span>Purchase price<b>Not added</b></span>
          <span>Selling price<b>{catalog.rate > 0 ? rupees(catalog.rate) : 'Not set'}</b></span>
          <span>Your margin<b>-</b></span>
          {rules && !ownShades && <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnPrimary}`} onClick={() => setEdit({ price: null })}>Add purchase price</button>}
          {ownShades && <span>Some shades have their own selling price.<b>Put them back to the catalog price to add a purchase price</b></span>}
        </div>
      )}

      {edit && rules && (
        <PriceForm supabase={supabase} catalog={catalog} price={edit.price} rules={rules} onClose={() => setEdit(null)}
          onSaved={async () => { await Promise.all([qc.invalidateQueries({ queryKey: vendorBookKey }), qc.invalidateQueries({ queryKey: FABRIC_KEY })]); setEdit(null) }} />
      )}
    </section>
  )
}

function PriceForm({ supabase, catalog, price, rules, onClose, onSaved }: {
  supabase: Supabase; catalog: FabricCatalog; price: VendorPrice | null; rules: VendorRules; onClose: () => void; onSaved: () => Promise<void>
}) {
  // A purchase price from a vendor's list is the list's; only one typed here can be typed again.
  const typed = !price || price.vendor === HAND
  const was = price ? priceRates(price, rules).sell : catalog.rate
  const [cost, setCost] = useState(price ? String(price.cut_rate) : '')
  const [sell, setSell] = useState(was > 0 ? String(was) : '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const costN = typed ? rupeeInput(cost) : price.cut_rate
  const sellN = rupeeInput(sell)
  const reduce_pct = price?.own_reduce_pct ?? rules.reduce_pct
  const x = costN !== null && sellN !== null ? priceRates({ cut_rate: costN, own_add_pct: null, own_sell: sellN, own_reduce_pct: reduce_pct }, rules) : null
  const below = !!x && x.lowest < costN!
  const others = price?.links.filter(l => l.catalog_id !== catalog.id).map(l => l.catalog) ?? []

  const save = async () => {
    if (busy || !x || below) return
    setBusy(true); setErr('')
    try {
      if (typed) await saveCatalogPrice(supabase, catalog.id, costN!, sellN!)
      else await saveOwnPricing(supabase, price.id, { own_add_pct: null, own_sell: sellN, own_reduce_pct: price.own_reduce_pct })
      await onSaved()
    } catch (e) { setErr(errorMessage(e)); setBusy(false) }
  }

  return (
    <Sheet title={price ? 'Change price' : 'Add purchase price'} subtitle={catalog.name} onClose={onClose} busy={busy}
      footer={<>
        <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={save} disabled={busy || !x || below}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      {err && <Notice kind="err">{err}</Notice>}
      {typed ? (
        <label className={s.field}><span className={s.label}>Purchase price per metre (what you pay)</span>
          <span className={s.adorn}><span className={s.adornLead}>₹</span>
            <input className={s.input} inputMode="numeric" autoComplete="off" value={cost} onChange={e => setCost(e.target.value)} autoFocus /></span></label>
      ) : (
        <div className={s.field}><span className={s.label}>Purchase price per metre (what you pay)</span><b>{rupees(price.cut_rate)}</b><span className={s.hint}>From the {price.vendor} price list.</span></div>
      )}
      <label className={s.field}><span className={s.label}>Selling price per metre (Sales see this)</span>
        <span className={s.adorn}><span className={s.adornLead}>₹</span>
          <input className={s.input} inputMode="numeric" autoComplete="off" value={sell} onChange={e => setSell(e.target.value)} /></span></label>
      <div className={v.sum} aria-live="polite">
        <span className={x && x.sell < costN! ? v.bad : undefined}>Your margin<b>{x ? marginText(costN!, x.sell) : '-'}</b></span>
        <span>Lowest Sales can give<b>{x ? rupees(x.lowest) : '-'}</b></span>
        <span className={below ? v.bad : undefined}>Margin at lowest<b>{x ? marginText(costN!, x.lowest) : '-'}</b></span>
      </div>
      {below && <Notice kind="err">At the lowest price you would sell for less than you pay. Raise the selling price.</Notice>}
      {others.length > 0 && <Notice kind="warn">This price is also used by {others.join(', ')}. It changes there too.</Notice>}
      <span className={s.hint}>Margin % is over the purchase price. Quotations already made keep their price.</span>
    </Sheet>
  )
}
