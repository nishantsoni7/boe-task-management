'use client'

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import type { createClient } from '@/lib/supabase/client'
import { InventoryLayout } from '@/components/layout/InventoryLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useInventory } from '@/hooks/useInventory'
import { useVendorPricesOwner } from '@/hooks/useVendorPricesOwner'
import { errorMessage } from '@/lib/inventory/errors'
import { FABRIC_KEY, catalogsKey, fetchCatalogs, fetchShades, rupees, shadesKey } from '@/lib/inventory/fabrics'
import {
  codesText, connectVendorPrice, disconnectVendorPrice, fetchVendorBook, readPct, saveVendorRules, vendorBookKey, vendorRates,
  type VendorBook, type VendorPrice, type VendorRules,
} from '@/lib/inventory/vendorPrices'
import { Notice, Sheet } from './parts'
import s from './inventory.module.css'
import f from './fabrics.module.css'
import v from './vendorPrices.module.css'

type Supabase = ReturnType<typeof createClient>
type Show = 'app' | 'not' | 'all'

/** Inventory › Vendor prices: what BOE pays, and the percentages that make the rates Sales see. The owner only. */
export default function VendorPricesScreen() {
  const { supabase, profile, loading, signOut, access, pending } = useInventory()
  const { owner, checked } = useVendorPricesOwner(profile?.role)
  const bookQ = useQuery({ queryKey: vendorBookKey, queryFn: () => fetchVendorBook(supabase), enabled: owner, staleTime: 30_000 })
  if (loading || !checked) return <LoadingScreen />
  return (
    <InventoryLayout profile={profile} access={access} pending={pending} onSignOut={signOut} title="Vendor prices" subtitle={owner ? 'Only you can see this page' : undefined}>
      <div className={s.wrap}>
        {!owner && <Notice kind="warn">This page is not available.</Notice>}
        {owner && bookQ.isError && <Notice kind="err">{errorMessage(bookQ.error)} <button type="button" className={s.linkBtn} onClick={() => void bookQ.refetch()}>Try again</button></Notice>}
        {owner && bookQ.isLoading && <p className={s.hint}>Loading…</p>}
        {owner && bookQ.data && <Book supabase={supabase} book={bookQ.data} />}
      </div>
    </InventoryLayout>
  )
}

function Book({ supabase, book }: { supabase: Supabase; book: VendorBook }) {
  const qc = useQueryClient()
  const saved = book.rules
  const [add, setAdd] = useState(saved ? String(saved.add_pct) : '')
  const [reduce, setReduce] = useState(saved ? String(saved.reduce_pct) : '')
  const [roundTo, setRoundTo] = useState<25 | 50>(saved?.round_to ?? 50)
  const [up, setUp] = useState(saved?.always_up ?? false)
  const [show, setShow] = useState<Show>('app')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<VendorPrice | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const a = readPct(add, 500), r = readPct(reduce, 90)
  const rules: VendorRules | null = a !== null && r !== null ? { add_pct: a, reduce_pct: r, round_to: roundTo, always_up: up } : null
  const changed = !!rules && (!saved || (Object.keys(rules) as (keyof VendorRules)[]).some(k => rules[k] !== saved[k]))
  const below = rules ? book.prices.filter(p => vendorRates(p.cut_rate, rules).lowest < p.cut_rate).length : 0
  const inApp = book.prices.filter(p => p.links.length).length
  const words = q.trim().toLowerCase()
  const list = book.prices.filter(p => (show === 'all' || (show === 'app') === p.links.length > 0)
    && (!words || [p.item, p.spec, ...p.links.map(l => l.catalog)].some(x => (x ?? '').toLowerCase().includes(words))))
  const added = rules && list.length ? list.map(p => (vendorRates(p.cut_rate, rules).sell / p.cut_rate - 1) * 100) : null
  const vendors = [...new Map(book.prices.map(p => [p.vendor, p.list_date])).entries()]

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: vendorBookKey }), qc.invalidateQueries({ queryKey: FABRIC_KEY })])
  const save = async () => {
    if (!rules || !changed || below || busy) return
    if (!window.confirm('Update the selling prices of every connected fabric? Quotations already made keep their prices.')) return
    setBusy(true); setErr(''); setMsg('')
    try { await saveVendorRules(supabase, rules); await refresh(); setMsg('Saved. The selling prices are updated.') } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }

  if (!book.prices.length) return <Notice kind="warn">No vendor price list has been loaded yet.</Notice>
  return (
    <>
      {msg && <Notice>{msg}</Notice>}
      {err && <Notice kind="err">{err}</Notice>}
      <section className={v.card} aria-label="How selling prices are worked out">
        <div className={v.controls}>
          <Percent label="Add to vendor price" value={add} bad={add !== '' && a === null} onChange={setAdd} />
          <Choice label="Round to" value={roundTo} onChange={setRoundTo} options={[[50, '₹50'], [25, '₹25']]} />
          <Choice label="Rounding" value={up} onChange={setUp} options={[[false, 'Nearest'], [true, 'Always up']]} />
          <Percent label="Sales may reduce up to" value={reduce} bad={reduce !== '' && r === null} onChange={setReduce} />
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={save} disabled={!changed || below > 0 || busy}>{busy ? 'Saving…' : 'Save and update prices'}</button>
        </div>
        <div className={v.sum} aria-live="polite">
          {!rules && <span>Type both percentages to see the selling prices.</span>}
          {added && <span>Average added after rounding<b>{(added.reduce((x, y) => x + y, 0) / added.length).toFixed(1)}%</b></span>}
          {added && <span>Smallest to largest<b>{Math.min(...added).toFixed(0)}% to {Math.max(...added).toFixed(0)}%</b></span>}
          {changed && !below && <span>Not saved yet<b>Sales still see the old prices</b></span>}
          {below > 0 && <span className={v.bad}>At the lowest price, {below} of {book.prices.length} fabrics would sell for less than you pay.<b>Add more, or let Sales reduce less</b></span>}
        </div>
      </section>

      <div className={v.tools}>
        <div className={s.seg} role="group" aria-label="Which fabrics">
          {([['app', `In the app (${inApp})`], ['not', `Not yet (${book.prices.length - inApp})`], ['all', `All ${book.prices.length}`]] as const).map(([k, label]) => (
            <button key={k} type="button" className={`${s.segBtn} ${v.segPad}${show === k ? ` ${s.segOn}` : ''}`} aria-pressed={show === k} onClick={() => setShow(k)}>{label}</button>
          ))}
        </div>
        <div className={s.search} style={{ maxWidth: 320 }}>
          <Search size={18} className={s.searchIcon} aria-hidden="true" />
          <input className={s.searchInput} type="search" placeholder="Search a fabric" aria-label="Search a fabric" value={q} onChange={e => setQ(e.target.value)} />
        </div>
      </div>

      <div className={v.scroll}>
        <table className={v.table}>
          <thead><tr><th>Fabric</th><th className={v.n}>Roll</th><th className={v.n}>Cut</th><th className={v.n}>Selling</th><th className={v.n}>Lowest</th><th className={v.n}>You keep at lowest</th><th>In the app as</th></tr></thead>
          <tbody>
            {list.map(p => {
              const x = rules && vendorRates(p.cut_rate, rules)
              return (
                <tr key={p.id}>
                  <td><b>{p.item}</b><span className={v.spec}>{p.spec}</span></td>
                  <td className={v.n}>{rupees(p.roll_rate)}</td><td className={v.n}>{rupees(p.cut_rate)}</td>
                  <td className={v.n}><b>{x ? rupees(x.sell) : '-'}</b></td><td className={v.n}>{x ? rupees(x.lowest) : '-'}</td>
                  <td className={`${v.n}${x && x.lowest < p.cut_rate ? ` ${v.bad}` : ''}`}>{x ? `${x.lowest < p.cut_rate ? '-' : ''}${rupees(Math.abs(x.lowest - p.cut_rate))}` : '-'}</td>
                  <td>
                    {p.links.map(l => <span key={l.catalog_id} className={v.link}>{l.catalog}{l.codes ? ` · ${codesText(l.codes)}` : ''}</span>)}
                    <button type="button" className={s.linkBtn} aria-label={`${p.links.length ? 'Change where' : 'Connect'} ${p.item}${p.links.length ? ' is used' : ''}`} onClick={() => setOpen(p)}>{p.links.length ? 'Change' : 'Connect'}</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!list.length && <p className={v.none}>Nothing matches.</p>}
      </div>
      <p className={s.hint} style={{ margin: 0 }}>₹ per metre, before GST. Selling prices are worked out from the cut rate. {vendors.map(([name, date]) => `${name}, list of ${new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`).join(' · ')}.</p>
      {open && <ConnectSheet supabase={supabase} price={open} onClose={() => setOpen(null)} onDone={async m => { await refresh(); setOpen(null); setMsg(m) }} />}
    </>
  )
}

function Percent({ label, value, bad, onChange }: { label: string; value: string; bad: boolean; onChange: (v: string) => void }) {
  return (
    <label className={s.field}><span className={s.label}>{label}</span>
      <span className={v.pct}><input className={`${s.input}${bad ? ` ${s.invalid}` : ''}`} inputMode="decimal" autoComplete="off" value={value} aria-invalid={bad} onChange={e => onChange(e.target.value)} /> %</span>
    </label>
  )
}

function Choice<T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className={s.field}><span className={s.label}>{label}</span>
      <div className={s.seg} role="group" aria-label={label}>
        {options.map(([o, text]) => <button key={text} type="button" className={`${s.segBtn} ${v.segPad}${o === value ? ` ${s.segOn}` : ''}`} aria-pressed={o === value} onClick={() => onChange(o)}>{text}</button>)}
      </div>
    </div>
  )
}

function ConnectSheet({ supabase, price, onClose, onDone }: { supabase: Supabase; price: VendorPrice; onClose: () => void; onDone: (msg: string) => Promise<void> }) {
  const [catId, setCatId] = useState('')
  const [whole, setWhole] = useState(true)
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const catsQ = useQuery({ queryKey: catalogsKey, queryFn: () => fetchCatalogs(supabase), staleTime: 30_000 })
  const shadesQ = useQuery({ queryKey: shadesKey(catId), queryFn: () => fetchShades(supabase, catId), enabled: !!catId, staleTime: 30_000 })
  const shades = useMemo(() => shadesQ.data ?? [], [shadesQ.data])
  const run = async (job: () => Promise<unknown>, m: string) => {
    setBusy(true); setErr('')
    try { await job(); await onDone(m) } catch (e) { setErr(errorMessage(e)); setBusy(false) }
  }
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <Sheet title={`Connect ${price.item}`} subtitle="Which fabric in the app is this?" onClose={onClose} busy={busy}
      footer={<>
        <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Close</button>
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || !catId || (!whole && !picked.size)}
          onClick={() => run(() => connectVendorPrice(supabase, price.id, catId, whole ? null : [...picked]), `${price.item} is connected.`)}>{busy ? 'Saving…' : 'Connect'}</button>
      </>}>
      {(err || catsQ.isError || shadesQ.isError) && <Notice kind="err">{err || errorMessage(catsQ.error ?? shadesQ.error)}</Notice>}
      {price.links.map(l => (
        <div key={l.catalog_id} className={v.row}>
          <span><b>{l.catalog}</b> · {l.codes ? codesText(l.codes) : 'whole catalog'}</span>
          <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy}
            onClick={() => window.confirm(`Disconnect ${l.catalog}? It keeps its selling price, but Sales no longer see a lowest price.`) && run(() => disconnectVendorPrice(supabase, price.id, l.catalog_id), `${l.catalog} is disconnected.`)}>Disconnect</button>
        </div>
      ))}
      <label className={s.field}><span className={s.label}>Catalog</span>
        <select className={s.select} value={catId} onChange={e => { setCatId(e.target.value); setPicked(new Set()) }}>
          <option value="">Choose…</option>
          {(catsQ.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}{c.supplier ? ` (${c.supplier})` : ''}</option>)}
        </select></label>
      {catId && (
        <>
          <div className={s.seg} role="group" aria-label="Which shades">
            <button type="button" className={`${s.segBtn}${whole ? ` ${s.segOn}` : ''}`} aria-pressed={whole} onClick={() => setWhole(true)}>Whole catalog</button>
            <button type="button" className={`${s.segBtn}${whole ? '' : ` ${s.segOn}`}`} aria-pressed={!whole} onClick={() => setWhole(false)}>Only some shades</button>
          </div>
          {whole
            ? <span className={s.hint}>Every shade takes this price, and so does any shade added later. This replaces other connections of this catalog.</span>
            : <div className={v.codes}>{shades.map(x => <button key={x.id} type="button" className={`${s.chip}${picked.has(x.id) ? ` ${s.chipOn}` : ''}`} aria-pressed={picked.has(x.id)} title={x.colour ?? undefined} onClick={() => toggle(x.id)}>{x.code}</button>)}</div>}
        </>
      )}
      <span className={`${s.hint} ${f.catMeta}`}>Once connected, the selling price is kept up to date from here, and nobody can change it by hand.</span>
    </Sheet>
  )
}
