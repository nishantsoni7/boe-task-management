'use client'

// Pricing > Rates: the chair's own rates, under the woods and metals (28 Nov 2026, owner approved the mock-up): the wooden
// structure, cane, cushion, polish, fittings and the starting percentages. Training fills a chair from them (partRates.ts), so
// a price rise is typed once, here. A change shows what it does to a chair like Chair #3 before it is saved; cases already
// taught keep the price they were taught. A rate not reviewed for 60 days is due, like the woods and metals.
// "Raise several at once" (6 Dec 2026): tick several rates and type one percentage; it only fills the same typed boxes a
// person would type by hand, so the preview and Save below are unchanged and nothing is saved until Save is pressed.

import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Info, Plus, Save, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { num, shortDate } from '@/lib/pricing/training/doc'
import { fetchFollowers, fetchPartRates, removePartRate, savePartRate, trainingKeys, type TrainingError } from '@/lib/pricing/training/api'
import { followNow, notInRates, type RateGap } from '@/lib/pricing/training/reprice'
import { isDue, REVIEW_DAYS } from '@/lib/pricing/rateReview'
import { partKey, rateBook, rateText, recipeEffect, type PartRate } from '@/lib/pricing/partRates'
import t from './training.module.css'

const inr = (v: number) => `₹${v.toLocaleString('en-IN')}`
const GROUPS = ['structure', 'parts', 'percent'] as const
const TITLE = { structure: 'Wooden chair structure', parts: 'Cane, cushion, polish and fittings', percent: 'Starting percentages for a chair' } as const
const SUB = {
  structure: 'One price for the whole frame, in Acacia wood. For another wood only the wood share changes, as it does today.',
  parts: 'The rates Training uses when it works out a chair. Change one when the price goes up; every change is kept with its date.',
  percent: 'Filled in when you start a chair from these rates in Training. You can still change them on the case.',
} as const
const UNITS = ['each', 'per sq ft', 'per chair', 'per metre', 'per kg']

const full = (r: Pick<PartRate, 'name' | 'detail'>) => (r.detail ? `${r.name}, ${r.detail}` : r.name)
const show = (r: Pick<PartRate, 'unit'>, v: number) => (r.unit === '%' ? `${v}%` : `${inr(v)} ${r.unit}`)

/** `client` is for tests; the page uses the browser's own. */
export function PartRates({ ready, may, client }: { ready: boolean; may: boolean; client?: ReturnType<typeof createClient> }) {
  const supabase = useMemo(() => client ?? createClient(), [client])
  const qc = useQueryClient()
  const rates = useQuery({ queryKey: trainingKeys.partRates, queryFn: () => fetchPartRates(supabase), enabled: ready, retry: false })
  // The taught cases that follow a rate (20270830000000): the bar says which ones a typed change would put behind Rates.
  const followers = useQuery({ queryKey: trainingKeys.followers, queryFn: () => fetchFollowers(supabase), enabled: ready, retry: false })
  const [typed, setTyped] = useState<Record<string, string>>({})
  // Raising several rates together (owner, 6 Dec 2026: "tell the system to increase wood by 4%" because the raw material
  // cost went up): a tick per rate plus one percentage feed the SAME `typed` staging as a hand-typed rate, so the
  // existing preview bar and Save below are exactly what confirms and applies it; nothing here saves by itself.
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [bulkPct, setBulkPct] = useState('')
  const [add, setAdd] = useState({ name: '', unit: 'each', rate: '' })
  const addName = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [now] = useState(() => Date.now())
  const rows = rates.data ?? []
  const book = rateBook(rows)
  const changes: Record<string, number> = {}
  const wrong: string[] = []
  for (const r of rows) {
    const v = typed[r.key]
    if (v === undefined || v.trim() === '') continue
    const n = num(v)
    if (n === null || n === 0) wrong.push(full(r))
    else if (n !== Number(r.rate)) changes[r.key] = n
  }
  const changed = Object.keys(changes)
  const effect = changed.length ? recipeEffect(book, changes) : null
  const taught = followers.isSuccess && Array.isArray(followers.data) ? followers.data : null
  // What the taught products price that this list does not hold (8 Dec 2026). Since 20270926000000 the followers read
  // returns every submitted case with its rows, so this is arithmetic on what the page already has: no extra read.
  const gap = taught ? notInRates(taught, rows) : null
  const reach = changed.length ? (taught ?? []).flatMap(c => { const w = followNow(c, changes); return w.changes.length ? [{ c, diff: w.after - w.before }] : [] }) : []

  const refresh = () => Promise.all([trainingKeys.partRates, trainingKeys.partRateHistory, ['for-you', 'work', 'pricing_rates_due']].map(queryKey => qc.invalidateQueries({ queryKey })))
  async function run(work: () => Promise<unknown>) {
    setError(''); setDone(''); setBusy(true)
    try { await work() } catch (e) { setError((e as TrainingError)?.message || 'Something went wrong. Try again.') } finally { await refresh(); setBusy(false) }
  }
  const saveAll = () => {
    if (wrong.length) { setError(`The rate for ${wrong.join(', ')} must be a number above zero.`); return }
    return run(async () => {
      for (const k of changed) await savePartRate(supabase, { key: k, rate: changes[k] })
      const first = rows.find(r => r.key === changed[0])!
      setDone(changed.length === 1 ? `${full(first)} is now ${show(first, changes[changed[0]])}.` : `${changed.length} rates saved.`)
      setTyped({}); setSel(new Set())
    })
  }
  const stillRight = (r: PartRate) => run(() => savePartRate(supabase, { key: r.key, rate: Number(r.rate) }))
  const applyBulk = () => {
    const pct = num(bulkPct)
    const picked = rows.filter(r => sel.has(r.key) && r.rate !== null)
    if (pct === null) { setError('The percentage must be a number, such as 4.'); return }
    if (picked.length === 0) { setError('Tick at least one rate with a value.'); return }
    setError('')
    setTyped(x => { const y = { ...x }; for (const r of picked) y[r.key] = String(Math.round(Number(r.rate) * (1 + pct / 100) * 100) / 100); return y })
  }
  const toggleSel = (key: string) => setSel(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n })
  const addOne = () => {
    const rate = num(add.rate)
    if (add.name.trim().length < 2) { setError('Give the rate a name, such as Foam.'); return }
    if (rate === null || rate === 0) { setError('The rate must be a number above zero.'); return }
    if (rows.some(r => r.key === partKey(add.name))) { setError(`${add.name.trim()} is already listed. Change its rate in the list.`); return }
    return run(async () => { await savePartRate(supabase, { key: null, name: add.name.trim(), detail: '', unit: add.unit.trim() || 'each', rate }); setAdd({ name: '', unit: 'each', rate: '' }) })
  }
  const remove = (r: PartRate) => run(() => removePartRate(supabase, r.key))
  // "Add as a rate" only FILLS the Add a rate boxes above, so the unit can be checked and the existing Add button saves it:
  // one write path, and nothing is saved by pressing a row in the list below.
  const prefill = (g: RateGap) => {
    setError(''); setDone('')
    setAdd({ name: g.name, unit: g.unit || 'each', rate: String(g.rate) })
    addName.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    addName.current?.focus()
  }

  if (rates.isError) {
    const e = rates.error as TrainingError
    return <div className={`boe-callout ${e.kind === 'not_set_up' ? 'boe-callout-warning' : 'boe-callout-error'}`} role="alert">{e.kind === 'not_set_up' ? 'The chair rates are being set up: their database part has not been applied yet.' : e.message}</div>
  }
  if (!rates.isSuccess) return null

  return (
    <>
      {error && <div className="boe-callout boe-callout-error" role="alert">{error}</div>}
      {done && <div className="boe-callout boe-callout-success" role="status">{done} It is kept in Every rate change below, and a chair started from these rates uses it from now on.</div>}
      {GROUPS.map(g => (
        <div key={g} className={t.card}>
          <div className={t.cardH}>{TITLE[g]}</div>
          <p className={t.partNote}>{SUB[g]}</p>
          {rows.filter(r => r.grp === g).map(r => {
            const isChanged = changes[r.key] !== undefined
            const value = typed[r.key] ?? (r.rate === null ? '' : String(Number(r.rate)))
            return (
              <div key={r.key} className={`${t.part}${isChanged ? ` ${t.partChanged}` : ''}`}>
                <div className={t.partName}>
                  <span className={t.row} style={{ gap: 8 }}>
                    {may && r.rate !== null && <input type="checkbox" checked={sel.has(r.key)} onChange={() => toggleSel(r.key)} aria-label={`Select ${full(r)} to raise with others`} />}
                    <b>{r.name}</b>
                  </span>
                  {r.detail && <small>{r.detail}</small>}
                </div>
                {may
                  ? <label className={t.field}><span className="boe-input-label">{r.unit === '%' ? 'Percentage' : 'Rate (₹)'}</span>
                    <span className={t.rateBox}><input className="boe-input" inputMode="decimal" value={value} placeholder="Not entered yet" aria-label={`${full(r)}, ${r.unit === '%' ? 'percentage' : 'rate in rupees'}`} onChange={e => setTyped(x => ({ ...x, [r.key]: e.target.value }))} /><span>{r.unit}</span></span></label>
                  : <span>{rateText(r, inr)}</span>}
                <span className={t.partSaved}>
                  {/* A rate never entered has nothing to keep: "Still right" sent 0, which the database refuses, and the page showed no
                      Save until something was typed (owner, 7 Dec 2026). The row carries its own Save, the same one as the bar's. */}
                  {r.rate === null ? (may ? <>No rate yet: type it, then <button type="button" className="boe-btn boe-btn-text" disabled={busy || !isChanged} onClick={saveAll}>Save this rate</button></> : 'No rate yet') : isChanged ? `Was ${show(r, Number(r.rate))} · not saved yet` : <>
                    Last saved {shortDate(r.updated_at)}{r.updated_by_name ? ` by ${r.updated_by_name}` : ''}
                    {may && isDue('part', r, now) && <> · <b>due for review</b> (every {REVIEW_DAYS.part} days) <button type="button" className="boe-btn boe-btn-text" disabled={busy} onClick={() => stillRight(r)}>Still right</button></>}
                  </>}
                </span>
                {may && !r.seeded ? <button type="button" className={t.iconBtn} disabled={busy} onClick={() => remove(r)} aria-label={`Remove ${full(r)}`}><Trash2 size={16} aria-hidden /></button> : <span />}
              </div>
            )
          })}
          {may && g === 'parts' && (
            <div className={`${t.part} ${t.partAdd}`}>
              <label className={t.field}><span className="boe-input-label">Add a rate</span><input ref={addName} className="boe-input" value={add.name} onChange={e => setAdd(x => ({ ...x, name: e.target.value }))} placeholder="e.g. Foam" maxLength={60} /></label>
              <label className={t.field}><span className="boe-input-label">Rate (₹)</span>
                <span className={t.rateBox}><input className="boe-input" inputMode="decimal" value={add.rate} onChange={e => setAdd(x => ({ ...x, rate: e.target.value }))} placeholder="Rate" onKeyDown={e => { if (e.key === 'Enter') void addOne() }} /><input className={t.unitIn} list="part-units" aria-label="Unit of the new rate" value={add.unit} maxLength={20} onChange={e => setAdd(x => ({ ...x, unit: e.target.value }))} /></span></label>
              <span />
              <button type="button" className="boe-btn boe-btn-primary" disabled={busy} onClick={addOne}><Plus size={16} aria-hidden /> Add</button>
              <datalist id="part-units">{UNITS.map(u => <option key={u} value={u} />)}</datalist>
            </div>
          )}
        </div>
      ))}
      {gap && (gap.add.length > 0 || gap.spread.length > 0) && (
        <div className={t.card}>
          <div className={t.cardH}>Priced in your taught products, but not in your Rates</div>
          <p className={t.partNote}>
            Each figure below is a price a taught product works to on a quantity x rate row that follows no entry above, so a rate
            rise never reaches it. Nothing here changes a price: it only shows what this list does not hold yet.
          </p>
          {gap.add.length > 0 && (
            <>
              <p className={t.partNote}><b>Add these.</b> Each is priced one way everywhere it is used, so one rate can hold it.</p>
              {gap.add.map(g => (
                <div key={`${g.name}|${g.rate}`} className={t.gap}>
                  <span className={t.gapName}>
                    <b>{g.name}</b>
                    <small>{g.cases.length === 1 ? `Product #${g.cases[0]}` : `${g.cases.length} products: ${g.cases.map(n => `#${n}`).join(', ')}`}</small>
                  </span>
                  <span className={t.gapPrice}>{inr(g.rate)}{g.unit ? ` ${g.unit}` : ''}</span>
                  {may
                    ? <button type="button" className="boe-btn boe-btn-secondary" disabled={busy} onClick={() => prefill(g)}>Add as a rate</button>
                    : <span />}
                </div>
              ))}
            </>
          )}
          {gap.spread.length > 0 && (
            <>
              <p className={t.partNote}>
                <b>These need your decision.</b> One name, priced several ways, so no single rate can hold it. Say what the price
                depends on, such as the product or its size, and it can be built the way your structure rates already work.
              </p>
              {gap.spread.map(s => (
                <div key={s.name} className={t.gap}>
                  <span className={t.gapName}>
                    <b>{s.name}</b>
                    <small>{s.prices.length} different prices, on {s.cases.length} product{s.cases.length === 1 ? '' : 's'}</small>
                  </span>
                  <span className={t.gapPrice}>{inr(s.prices[0])} to {inr(s.prices[s.prices.length - 1])}</span>
                  <span />
                </div>
              ))}
            </>
          )}
        </div>
      )}
      {may && (
        <div className={t.card}>
          <div className={t.cardH}>Raise several at once</div>
          <p className={t.partNote}>Tick the rates that moved together — every wood, say, after the mill raised its price — type one percentage, then check what it does below before saving. Old prices already taught or ordered never change.</p>
          <div className={t.cardB}><div className={t.row}>
            <label className={t.field} style={{ maxWidth: 160 }}><span className="boe-input-label">Raise selected by</span>
              <span className={t.rateBox}><input className="boe-input" inputMode="decimal" value={bulkPct} onChange={e => setBulkPct(e.target.value)} placeholder="e.g. 4" aria-label="Percentage to raise the selected rates by" /><span>%</span></span></label>
            <button type="button" className="boe-btn boe-btn-secondary" disabled={busy || sel.size === 0} onClick={applyBulk}>Work it out for {sel.size} selected</button>
            {sel.size > 0 && <button type="button" className="boe-btn boe-btn-text" onClick={() => setSel(new Set())}>Clear selection</button>}
          </div></div>
        </div>
      )}
      {may && (changed.length > 0 || wrong.length > 0) && (
        <div className={t.bar} role="region" aria-label="What this change does">
          <b className={t.barH}><Info size={16} aria-hidden /> What this changes</b>
          <div className={t.barList}>{changed.map(k => { const r = rows.find(x => x.key === k)!; return <div key={k}><b>{full(r)}</b> {show(r, Number(r.rate))} → {show(r, changes[k])}</div> })}</div>
          {effect && (
            <div className={t.barEff}>{effect.diff === 0
              ? <>A chair like Chair #3 does not use {changed.length > 1 ? 'these rates' : 'this rate'}, so it stays <b>{inr(Math.round(effect.before))}</b>.</>
              : <>A chair like Chair #3 <span className={t.muted}>(40 pieces or fewer, 1.5 sq ft of cane)</span>: {inr(Math.round(effect.before))} → <b>{inr(Math.round(effect.after))}</b> <b className={t.barUp}>{effect.diff > 0 ? '+' : '−'}{inr(Math.round(Math.abs(effect.diff)))}</b></>}</div>
          )}
          {taught && (reach.length
            ? <div className={t.barEff}><b>{reach.length} of {taught.length} taught case{taught.length === 1 ? '' : 's'}</b> {taught.length === 1 ? 'follows' : 'follow'} {changed.length > 1 ? 'these rates' : 'this rate'}: {reach.map(r => <span key={r.c.id}>#{r.c.case_no} {r.c.name} <b className={r.diff >= 0 ? t.barUp : undefined}>{r.diff >= 0 ? '+' : '−'}{inr(Math.round(Math.abs(r.diff)))}</b>{' '}</span>)}</div>
            : <div className={t.barEff}>No taught case follows {changed.length > 1 ? 'these rates' : 'this rate'}, so none will be behind.</div>)}
          <span className={t.muted}>Saving re-prices nothing: a case that follows a changed rate is listed on this page as behind Rates and you choose which to re-price. A chair started from these rates uses the new rate from the moment you save.</span>
          <div className={t.barActs}>
            <button type="button" className="boe-btn boe-btn-secondary" disabled={busy} onClick={() => setTyped({})}>Cancel</button>
            <button type="button" className="boe-btn boe-btn-primary" disabled={busy} onClick={saveAll}><Save size={16} aria-hidden /> {busy ? 'Saving…' : changed.length > 1 ? `Save ${changed.length} rates` : 'Save rate'}</button>
          </div>
        </div>
      )}
    </>
  )
}
