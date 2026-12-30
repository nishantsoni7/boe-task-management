'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Eye, EyeOff, Search } from 'lucide-react'
import type { createClient } from '@/lib/supabase/client'
import { InventoryLayout } from '@/components/layout/InventoryLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useInventory } from '@/hooks/useInventory'
import { useVendorPricesOwner } from '@/hooks/useVendorPricesOwner'
import { errorMessage } from '@/lib/inventory/errors'
import { FABRIC_KEY, catalogsKey, fetchCatalogs, fetchShades, rupees, shadesKey } from '@/lib/inventory/fabrics'
import {
  codesText, connectVendorPrice, disconnectVendorPrice, fetchVendorBook, priceRates, readPct, saveOwnPricing, saveVendorRules, vendorBookKey,
  type OwnPricing, type VendorBook, type VendorPrice, type VendorRules,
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
  // What BOE pays is hidden until asked for, is never remembered, and hides again when the tab is left.
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const hide = () => { if (document.hidden) setShown(false) }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [])
  if (loading || !checked) return <LoadingScreen />
  return (
    <InventoryLayout profile={profile} access={access} pending={pending} onSignOut={signOut} title="Fabric Pricing" subtitle={owner ? 'Only you can see this page' : undefined}
      actions={owner ? <button type="button" className={s.btn} onClick={() => setShown(x => !x)}>{shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}{shown ? 'Hide costs' : 'Show costs'}</button> : undefined}>
      <div className={s.wrap}>
        {!owner && <Notice kind="warn">This page is not available.</Notice>}
        {owner && bookQ.isError && <Notice kind="err">{errorMessage(bookQ.error)} <button type="button" className={s.linkBtn} onClick={() => void bookQ.refetch()}>Try again</button></Notice>}
        {owner && bookQ.isLoading && <p className={s.hint}>Loading…</p>}
        {owner && bookQ.data && <Book supabase={supabase} book={bookQ.data} shown={shown} onShow={() => setShown(true)} />}
      </div>
    </InventoryLayout>
  )
}

function Book({ supabase, book, shown, onShow }: { supabase: Supabase; book: VendorBook; shown: boolean; onShow: () => void }) {
  const qc = useQueryClient()
  const saved = book.rules
  const [add, setAdd] = useState(saved ? String(saved.add_pct) : '')
  const [reduce, setReduce] = useState(saved ? String(saved.reduce_pct) : '')
  const [roundTo, setRoundTo] = useState<25 | 50>(saved?.round_to ?? 50)
  const [up, setUp] = useState(saved?.always_up ?? false)
  const [editRules, setEditRules] = useState(false)
  const [show, setShow] = useState<Show>('app')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const a = readPct(add, 500), r = readPct(reduce, 90)
  const rules: VendorRules | null = a !== null && r !== null ? { add_pct: a, reduce_pct: r, round_to: roundTo, always_up: up } : null
  const changed = !!rules && (!saved || (Object.keys(rules) as (keyof VendorRules)[]).some(k => rules[k] !== saved[k]))
  const below = rules ? book.prices.filter(p => priceRates(p, rules).lowest < p.cut_rate).length : 0
  const editing = shown && (editRules || !saved)
  // Unsaved percentages preview in the list only while their editor is on screen.
  const live = editing ? rules : saved
  const inApp = book.prices.filter(p => p.links.length).length
  const words = q.trim().toLowerCase()
  const list = book.prices.filter(p => (show === 'all' || (show === 'app') === p.links.length > 0)
    && (!words || [p.item, p.spec, ...p.links.map(l => l.catalog)].some(x => (x ?? '').toLowerCase().includes(words))))
  const added = rules && list.length ? list.map(p => (priceRates(p, rules).sell / p.cut_rate - 1) * 100) : null
  const vendors = [...new Map(book.prices.map(p => [p.vendor, p.list_date])).entries()]
  const open = book.prices.find(p => p.id === openId) ?? null
  const nextId = list[list.findIndex(p => p.id === openId) + 1]?.id ?? null

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: vendorBookKey }), qc.invalidateQueries({ queryKey: FABRIC_KEY })])
  const save = async () => {
    if (!rules || !changed || below || busy) return
    if (!window.confirm('Update the selling prices of every connected fabric? Fabrics with their own price or percentage keep it. Quotations already made keep their prices.')) return
    setBusy(true); setErr(''); setMsg('')
    try { await saveVendorRules(supabase, rules); await refresh(); setEditRules(false); setMsg('Saved. The selling prices are updated.') } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }

  if (!book.prices.length) return <Notice kind="warn">No vendor price list has been loaded yet.</Notice>
  return (
    <>
      {msg && <Notice>{msg}</Notice>}
      {err && <Notice kind="err">{err}</Notice>}
      <section className={v.card} aria-label="How customer prices are worked out">
        <div className={v.bar}>
          <span>{!shown ? 'Customer prices are worked out from the cut rate. Your costs are hidden.'
            : saved ? <>Customer price = <b>cut rate + {saved.add_pct}%</b>, rounded {saved.always_up ? 'up' : 'to the nearest'} {saved.always_up ? 'to ' : ''}₹{saved.round_to}. Sales may reduce up to <b>{saved.reduce_pct}%</b>.</>
            : 'Set the main percentages to get customer prices.'}</span>
          {shown && saved && <button type="button" className={s.btn} aria-expanded={editRules} onClick={() => { setEditRules(x => !x); setAdd(String(saved.add_pct)); setReduce(String(saved.reduce_pct)); setRoundTo(saved.round_to); setUp(saved.always_up) }}>{editRules ? 'Cancel' : 'Edit rules'}</button>}
        </div>
        {editing && (
          <>
            <div className={`${v.controls} ${v.editor}`}>
              <Percent label="Add to vendor price" value={add} bad={add !== '' && a === null} onChange={setAdd} />
              <Choice label="Round to" value={roundTo} onChange={setRoundTo} options={[[50, '₹50'], [25, '₹25']]} />
              <Choice label="Rounding" value={up} onChange={setUp} options={[[false, 'Nearest'], [true, 'Always up']]} />
              <Percent label="Sales may reduce up to" value={reduce} bad={reduce !== '' && r === null} onChange={setReduce} />
              <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={save} disabled={!changed || below > 0 || busy}>{busy ? 'Saving…' : 'Save and update prices'}</button>
            </div>
            <div className={v.sum} aria-live="polite">
              {!rules && <span>Type both percentages to see the customer prices.</span>}
              {added && <span>Average added after rounding<b>{(added.reduce((x, y) => x + y, 0) / added.length).toFixed(1)}%</b></span>}
              {added && <span>Smallest to largest<b>{Math.min(...added).toFixed(0)}% to {Math.max(...added).toFixed(0)}%</b></span>}
              {changed && !below && <span>Not saved yet<b>Sales still see the old prices</b></span>}
              {below > 0 && <span className={v.bad}>At the lowest price, {below} of {book.prices.length} fabrics would sell for less than you pay.<b>Add more, or let Sales reduce less</b></span>}
            </div>
          </>
        )}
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
        <table className={`${v.table}${shown ? ` ${v.wide}` : ''}`}>
          <thead><tr><th>Fabric</th><th className={v.n}>Customer price / m</th><th className={v.n}>Lowest Sales can give</th>
            {shown && <><th className={`${v.n} ${v.cost}`}>You pay (cut)</th><th className={`${v.n} ${v.cost}`}>You keep</th><th className={`${v.n} ${v.cost}`}>At lowest</th></>}
            <th>In the app as</th><th aria-label="Open" /></tr></thead>
          <tbody>
            {list.map(p => {
              const x = live && priceRates(p, live)
              return (
                <tr key={p.id} className={`${v.click}${p.id === openId ? ` ${v.sel}` : ''}`} onClick={() => setOpenId(p.id)}>
                  <td><b>{p.item}</b><span className={v.spec}>{p.spec}</span></td>
                  <td className={v.n}><b className={v.price}>{x ? rupees(x.sell) : '-'}</b>{(p.own_sell !== null || p.own_add_pct !== null || p.own_reduce_pct !== null) && <span className={v.tag}>Own rule</span>}</td>
                  <td className={v.n}>{x ? rupees(x.lowest) : '-'}</td>
                  {shown && <>
                    <td className={`${v.n} ${v.cost}`}><b>{rupees(p.cut_rate)}</b><span className={v.spec}>roll {rupees(p.roll_rate)}</span></td>
                    <td className={`${v.n} ${v.cost}`}>{x ? rupees(x.sell - p.cut_rate) : '-'}{x && <span className={v.spec}>{((x.sell / p.cut_rate - 1) * 100).toFixed(0)}%</span>}</td>
                    <td className={`${v.n} ${v.cost}${x && x.lowest < p.cut_rate ? ` ${v.bad}` : ''}`}>{x ? `${x.lowest < p.cut_rate ? '-' : ''}${rupees(Math.abs(x.lowest - p.cut_rate))}` : '-'}</td>
                  </>}
                  <td>{p.links.length ? p.links.map(l => <span key={l.catalog_id} className={v.link}>{l.catalog}<span className={v.spec}>{l.codes ? `Shades ${codesText(l.codes)}` : 'All shades'}</span></span>) : <span className={v.spec}>Not in the app</span>}</td>
                  <td className={v.go}><button type="button" className={s.iconBtn} aria-label={`Open ${p.item}`}><ChevronRight size={18} aria-hidden="true" /></button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!list.length && <p className={v.none}>Nothing matches.</p>}
      </div>
      <p className={s.hint} style={{ margin: 0 }}>₹ per metre, before GST. Click a fabric to change its price or where it is used. {vendors.map(([name, date]) => `${name}, list of ${new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`).join(' · ')}.</p>
      {open && !connecting && <PriceSheet key={open.id} supabase={supabase} price={open} main={saved} shown={shown} onShow={onShow} hasNext={!!nextId}
        onConnect={() => setConnecting(true)} onClose={() => setOpenId(null)}
        onDone={async (m, next) => { if (m) { await refresh(); setErr(''); setMsg(m) } setOpenId(next ? nextId : null) }} />}
      {open && connecting && <ConnectSheet supabase={supabase} price={open} onClose={() => setConnecting(false)} onDone={async m => { await refresh(); setConnecting(false); setMsg(m) }} />}
    </>
  )
}

function Percent({ label, value, bad, placeholder, onChange }: { label: string; value: string; bad: boolean; placeholder?: string; onChange: (v: string) => void }) {
  return (
    <label className={s.field}><span className={s.label}>{label}</span>
      <span className={v.pct}><input className={`${s.input}${bad ? ` ${s.invalid}` : ''}`} inputMode="decimal" autoComplete="off" placeholder={placeholder} value={value} aria-invalid={bad} onChange={e => onChange(e.target.value)} /> %</span>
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

type Way = 'main' | 'pct' | 'price'

/** One fabric: its price (from the SAVED main percentages, which are what Sales see now) and where it is used. */
function PriceSheet({ supabase, price, main, shown, hasNext, onShow, onConnect, onClose, onDone }: {
  supabase: Supabase; price: VendorPrice; main: VendorRules | null; shown: boolean; hasNext: boolean
  onShow: () => void; onConnect: () => void; onClose: () => void; onDone: (msg: string, next: boolean) => Promise<void>
}) {
  const [way, setWay] = useState<Way>(price.own_sell !== null ? 'price' : price.own_add_pct !== null ? 'pct' : 'main')
  const [pct, setPct] = useState(String(price.own_add_pct ?? ''))
  const [sell, setSell] = useState(String(price.own_sell ?? ''))
  const [reduce, setReduce] = useState(String(price.own_reduce_pct ?? ''))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const addN = readPct(pct, 500), reduceN = readPct(reduce, 90)
  const sellN = /^\d{1,7}$/.test(sell.trim()) && Number(sell) >= 1 && Number(sell) <= 1_000_000 ? Number(sell) : null
  const own: OwnPricing | null = (way === 'pct' && addN === null) || (way === 'price' && sellN === null) || (reduce.trim() !== '' && reduceN === null) ? null
    : { own_add_pct: way === 'pct' ? addN : null, own_sell: way === 'price' ? sellN : null, own_reduce_pct: reduceN }
  const x = main && own && priceRates({ ...own, cut_rate: price.cut_rate }, main)
  const now = main && priceRates(price, main)
  const below = !!x && x.lowest < price.cut_rate
  const same = !!own && (Object.keys(own) as (keyof OwnPricing)[]).every(k => own[k] === price[k])
  const save = async (next: boolean) => {
    if (busy) return
    if (same) return onDone('', next)
    if (!own || below) return
    setBusy(true); setErr('')
    try { await saveOwnPricing(supabase, price.id, own); await onDone(`${price.item}: price saved.`, next) } catch (e) { setErr(errorMessage(e)); setBusy(false) }
  }
  const can = shown && !!main
  const blocked = busy || !own || below
  return (
    <Sheet title={price.item} subtitle={shown ? `${price.spec ? `${price.spec} · ` : ''}you pay ${rupees(price.cut_rate)} a metre (cut)` : price.spec ?? undefined} side onClose={onClose} busy={busy}
      footer={<>
        <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Close</button>
        {can && <button type="button" className={hasNext ? s.btn : `${s.btn} ${s.btnPrimary}`} disabled={blocked || same} onClick={() => save(false)}>{busy ? 'Saving…' : 'Save'}</button>}
        {can && hasNext && <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={blocked} onClick={() => save(true)}>{same ? 'Next' : 'Save and next'}</button>}
      </>}>
      {err && <Notice kind="err">{err}</Notice>}
      {!can ? (
        <>
          <div className={v.sum}>
            <span>Customer price<b>{now ? rupees(now.sell) : '-'}</b></span>
            <span>Lowest Sales can give<b>{now ? rupees(now.lowest) : '-'}</b></span>
          </div>
          {!shown && <button type="button" className={s.btn} onClick={onShow}><Eye size={18} aria-hidden="true" />Show costs to change the price</button>}
          {shown && <Notice kind="warn">Save the main percentages first.</Notice>}
        </>
      ) : (
        <>
          <Choice label="Price it by" value={way} onChange={setWay} options={[['main', `Main ${main.add_pct}%`], ['pct', 'Own %'], ['price', 'Own price']]} />
          {way === 'pct' && <Percent label="Add to vendor price" value={pct} bad={pct !== '' && addN === null} onChange={setPct} />}
          {way === 'price' && (
            <label className={s.field}><span className={s.label}>Customer price, ₹ a metre</span>
              <span className={v.pct}>₹ <input className={`${s.input}${sell !== '' && sellN === null ? ` ${s.invalid}` : ''}`} inputMode="numeric" autoComplete="off" value={sell} aria-invalid={sell !== '' && sellN === null} onChange={e => setSell(e.target.value)} /></span>
              <span className={s.hint}>Used exactly as you type it, without rounding.</span></label>
          )}
          <Percent label="Sales may reduce up to" value={reduce} placeholder={String(main.reduce_pct)} bad={reduce.trim() !== '' && reduceN === null} onChange={setReduce} />
          <span className={s.hint}>Leave it empty to use the main {main.reduce_pct}%.</span>
          <div className={v.sum} aria-live="polite">
            <span>Customer price<b>{x ? rupees(x.sell) : '-'}</b></span>
            <span>Added<b>{x ? `${((x.sell / price.cut_rate - 1) * 100).toFixed(1)}%` : '-'}</b></span>
            <span>Lowest<b>{x ? rupees(x.lowest) : '-'}</b></span>
            <span className={below ? v.bad : undefined}>{below ? 'You lose at lowest' : 'You keep at lowest'}<b>{x ? rupees(Math.abs(x.lowest - price.cut_rate)) : '-'}</b></span>
          </div>
          {below && <Notice kind="err">At the lowest price you would sell for less than you pay. Raise the price, or let Sales reduce less.</Notice>}
        </>
      )}
      <div className={s.field}><span className={s.label}>Used in the app as</span>
        <div className={v.row}>
          <span>{price.links.length ? price.links.map(l => <span key={l.catalog_id} className={v.link}><b>{l.catalog}</b> · {l.codes ? codesText(l.codes) : 'all shades'}</span>) : 'Not in the app yet'}</span>
          <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={onConnect}>{price.links.length ? 'Change' : 'Connect'}</button>
        </div>
      </div>
    </Sheet>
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
    <Sheet title={`Connect ${price.item}`} subtitle="Which fabric in the app is this?" side onClose={onClose} busy={busy}
      footer={<>
        <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Back</button>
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
