'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { errorMessage } from '@/lib/inventory/errors'
import {
  fetchStockPrices, libraryMatch, lowestPrice, metresText, priceInput, setStockPrice, stockPricesKey, stockRef,
  type StockFabric, type StockPrice,
} from '@/lib/inventory/fabricStock'
import { fabricUseLabel, rupees, type FabricCatalog, type FabricShade } from '@/lib/inventory/fabrics'
import type { createClient } from '@/lib/supabase/client'
import { Notice, Sheet } from './parts'
import s from './inventory.module.css'
import f from './fabrics.module.css'

type Supabase = ReturnType<typeof createClient>

/**
 * One stock fabric (owner, 27 Dec 2026): the big photo, what is known about it (the specifications come from the Fabric
 * Library shade of the same catalogue and code; the ERP feed sends none), and its MRP with the discount BOE may give.
 * The price is for staff only: nothing a client sees reads it.
 */
export function StockDetail({ supabase, g, manage, catalogs, shades, onClose }: {
  supabase: Supabase; g: StockFabric; manage: boolean; catalogs: readonly FabricCatalog[]; shades: readonly FabricShade[]; onClose: () => void
}) {
  const pricesQ = useQuery({ queryKey: stockPricesKey, queryFn: () => fetchStockPrices(supabase), staleTime: 60_000 })
  const ref = stockRef(g)
  const price = pricesQ.data?.find(p => p.ref === ref) ?? null
  const lib = libraryMatch(g, catalogs, shades)
  const low = price && lowestPrice(price)
  const specs: [string, string | null | undefined][] = [
    ['Type', g.material],
    ['Colour', g.colour],
    ['Catalogue', g.regular ? g.catalogue : 'Other catalogue (one-off)'],
    ['Code', g.swatch_code],
    ['Available', `${metresText(g.metres)} ${g.unit}`],
    ['Martindale rub count', lib?.cat.martindale],
    ['Weight', lib?.cat.gsm],
    ['Width', lib?.cat.width],
    ['Weave', lib?.cat.weave],
    ['Used for', lib && fabricUseLabel(lib.cat.use_for)],
  ]

  return (
    <Sheet wide="extra" title={g.title} subtitle={[g.material, g.regular ? 'Regular catalogue' : 'Other catalogue'].filter(Boolean).join(' · ')} onClose={onClose}>
      <div className={f.viewGrid}>
        <div className={f.viewWrap}>
          {g.photo_url ? (
            <a className={f.viewPhoto} href={g.photo_url} target="_blank" rel="noreferrer" referrerPolicy="no-referrer" aria-label="Open the photo full size">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={g.photo_url} alt={`${g.title} fabric`} referrerPolicy="no-referrer" />
            </a>
          ) : <div className={f.swatch} style={g.hex ? { background: g.hex } : undefined} role="img" aria-label={g.colour ?? 'No photo'} />}
        </div>
        <div>
          <h3 className={f.viewHead}>MRP and discount · not for the client</h3>
          {pricesQ.isError ? <Notice kind="err">{errorMessage(pricesQ.error)}</Notice> : pricesQ.isLoading ? <p className={s.hint}>Loading…</p> : (
            <>
              <dl className={s.specs}>
                <div className={s.spec}><dt>MRP per metre</dt><dd>{price ? rupees(price.mrp) : 'Not set'}</dd></div>
                {price && price.discount_pct !== null && <div className={s.spec}><dt>Discount we can give</dt><dd>up to {price.discount_pct}% · lowest {rupees(low!)}</dd></div>}
              </dl>
              {manage && <PriceForm key={price ? `${price.mrp}/${price.discount_pct}` : 'none'} supabase={supabase} fabricRef={ref} price={price} />}
            </>
          )}
          <section className={f.care}>
            <h3 className={f.viewHead}>Specifications</h3>
            <dl className={s.specs}>
              {specs.map(([k, v]) => v ? <div key={k} className={s.spec}><dt>{k}</dt><dd>{v}</dd></div> : null)}
            </dl>
            {!lib && <p>Rub count, weight, width and care show only for fabrics that are in the Fabric Library.</p>}
          </section>
          {lib?.cat.care && (
            <section className={f.care}>
              <h3 className={f.viewHead}>Care and maintenance</h3>
              <ul>{lib.cat.care.split('\n').filter(l => l.trim()).map((l, i) => <li key={i}>{l}</li>)}</ul>
            </section>
          )}
          <section className={f.care}>
            <h3 className={f.viewHead}>Rolls</h3>
            <ul>{g.rolls.map((r, i) => <li key={i}>{r.code ?? 'No roll ID'} · {metresText(r.metres)} {g.unit}</li>)}</ul>
          </section>
        </div>
      </div>
    </Sheet>
  )
}

function PriceForm({ supabase, fabricRef, price }: { supabase: Supabase; fabricRef: string; price: StockPrice | null }) {
  const qc = useQueryClient()
  const [mrp, setMrp] = useState(price ? String(price.mrp) : '')
  const [discount, setDiscount] = useState(price?.discount_pct != null ? String(price.discount_pct) : '')
  const [problem, setProblem] = useState('')
  const save = useMutation({
    mutationFn: (v: { mrp: number | null; discount: number | null }) => setStockPrice(supabase, fabricRef, v.mrp, v.discount),
    onSuccess: () => qc.invalidateQueries({ queryKey: stockPricesKey }),
    onError: e => setProblem(errorMessage(e)),
  })
  return (
    <form className={f.priceForm} onSubmit={e => {
      e.preventDefault()
      const v = priceInput(mrp, discount)
      if ('error' in v) { setProblem(v.error); return }
      setProblem(''); save.mutate(v)
    }}>
      <label><span>MRP (₹ per metre)</span><input className={s.input} inputMode="numeric" value={mrp} onChange={e => setMrp(e.target.value)} /></label>
      <label><span>Discount up to (%)</span><input className={s.input} inputMode="decimal" value={discount} onChange={e => setDiscount(e.target.value)} /></label>
      <button type="submit" className={`${s.btn} ${s.btnDark}`} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
      {problem && <Notice kind="err">{problem}</Notice>}
    </form>
  )
}
