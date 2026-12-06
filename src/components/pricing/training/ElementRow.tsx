'use client'

// Pricing > Training: one element of a case as one line of a sheet (24 Nov 2026 redesign). The line holds what is typed
// most (name, kind, quantity and unit, rate, amount); how it was worked out, the wood, the calculators and the reasoning
// open on the arrow. Overhead and margin are not rows here: they are the two boxes of the price build-up (boxes.ts).
// Nothing here saves anything.

import { ChevronDown, Tag, Trash2 } from 'lucide-react'
import { formatINR } from '@/lib/currency'
import { daysSince, REVIEW_DAYS } from '@/lib/pricing/rateReview'
import { rateText, type PartRate } from '@/lib/pricing/partRates'
import { KIND_LABEL, num, structureRest, usesQuantity, type Kind, type Line } from '@/lib/pricing/training/doc'
import { CALC_LABEL, newCalc, type Calc, type CalcType, type Size, type Worked } from '@/lib/pricing/training/calc'
import { PARTS, PART_LABEL, PART_RATE_KEY, isPart, type Part } from '@/lib/pricing/training/parts'
import type { Metal, Wood } from '@/lib/pricing/training/api'
import { CalcEditor } from './CalcEditors'
import t from './training.module.css'

/** The ways each kind of element can be worked out besides an amount or quantity × rate. */
const WAYS: Record<Kind, CalcType[]> = { structure: ['wood', 'area', 'seat'], metal: ['metal'], material: ['panel', 'area', 'seat'], labour: ['area', 'seat', 'percent'], overhead: ['percent'], margin: ['percent'], other: ['panel', 'area', 'seat', 'percent'] }
/** Overhead and margin are set in the price build-up; a row of that kind is only listed so it can still be read. */
const PICKABLE: readonly Kind[] = ['structure', 'metal', 'material', 'labour', 'other']

/** A kind keeps its way of working out only when that kind allows it; a metal frame starts weighed. */
export function kindPatch(l: Line, kind: Kind): Partial<Line> {
  return { kind, calc: l.calc && WAYS[kind].includes(l.calc.type) ? l.calc : kind === 'metal' ? newCalc('metal') : null }
}

/**
 * Choosing a named part (cane weaving, wood finish, metal finish; 6 Dec 2026): the row is a material of that part. A row with no price
 * typed yet also gets the part's own way of pricing: cane is a panel by sq ft at the cane rate, and a part with one Rates entry of its
 * own follows it. A row that already has a price keeps it untouched: naming a part never changes an amount.
 */
export function partPatch(l: Line, part: Part, rates: readonly PartRate[] = []): Partial<Line> {
  const patch: Partial<Line> = { ...kindPatch(l, 'material'), part, ...(l.element.trim() ? {} : { element: PART_LABEL[part] }) }
  if (patch.calc || l.rate.trim() || l.amount.trim()) return patch
  const key = PART_RATE_KEY[part]
  const r = key ? rates.find(x => x.key === key && x.rate !== null) : undefined
  const rate = r ? String(Number(r.rate)) : ''
  if (part === 'cane') return { ...patch, calc: { ...newCalc('panel'), rate } as Calc, rate_key: r ? r.key : '' }
  return r ? { ...patch, rate_key: r.key, rate, quantity: l.quantity.trim() ? l.quantity : '1' } : patch
}

/** Switching a plain row to a panel keeps what it already says: its rate, and its quantity when that is in sq ft. */
const startCalc = (l: Line, type: CalcType): Calc => (type === 'panel' && !l.calc ? { ...newCalc('panel'), rate: l.rate, sqft: /sq/i.test(l.unit) ? l.quantity : '' } as Calc : newCalc(type))

type Props = {
  i: number; line: Line; worked: Worked | undefined; size: Size; woods: Wood[]; metals: Metal[]
  open: boolean; onToggle: () => void; onChange: (patch: Partial<Line>) => void; onRemove: () => void
  /** Pricing > Rates, for "Follows Rates" and the note under a row that follows one; `now` dates how old a rate is. Both optional: without them a row says nothing about Rates. */
  rates?: readonly PartRate[]; now?: number
}

export function ElementRow({ i, line: l, worked, size, woods, metals, open, onToggle, onChange, onRemove, rates = [], now = 0 }: Props) {
  const n = i + 1
  const detailsId = `el-more-${i}`
  const kinds = PICKABLE.includes(l.kind) ? PICKABLE : [...PICKABLE, l.kind]
  const computed = !!l.calc || usesQuantity(l)
  const amount = worked?.amount ?? 0
  const rest = structureRest(l)
  const subline = [l.material, l.reasoning].filter(Boolean).join(' · ')
  // A row that follows a Rates entry says so, says when that rate is old, and says when Rates now say something else
  // (typing a different rate on the row ends the link, so a linked row only differs when Rates changed after it was taught).
  const entry = l.rate_key ? rates.find(r => r.key === l.rate_key && r.rate !== null) ?? null : null
  const today = entry ? Number(entry.rate) : null
  // A panel by sq ft keeps its rate inside its working; it follows Rates the same way a plain row does.
  const panel = l.calc?.type === 'panel' ? l.calc : null
  const behind = entry !== null && num(panel ? panel.rate : l.rate) !== today
  const age = entry ? daysSince(entry.updated_at, now) : 0
  const options = rates.filter(r => r.rate !== null && r.unit !== '%' && (!panel || /sq\.?\s*ft/i.test(r.unit)))
  const withRate = (rate: string): Partial<Line> => (panel ? { calc: { ...panel, rate } } : { rate })
  // Picking a rate fills the row's rate from it, and a row with no quantity yet is one of them.
  const follow = (key: string) => {
    const r = options.find(x => x.key === key)
    if (!r) return onChange({ rate_key: '' })
    onChange(panel ? { rate_key: key, ...withRate(String(Number(r.rate))) } : { rate_key: key, rate: String(Number(r.rate)), quantity: l.quantity.trim() ? l.quantity : '1', amount: '' })
  }
  // One list: the kinds, with the named parts after Material (a part is a material that has a name).
  const choices = kinds.flatMap((k): (Kind | Part)[] => (k === 'material' ? [k, ...PARTS] : [k]))
  const choose = (v: string) => onChange(isPart(v) ? partPatch(l, v, rates) : { ...kindPatch(l, v as Kind), part: l.part === 'none' ? 'none' : '' })
  return (
    <div className={`${t.el} ${l.calc ? t.elCalc : ''}`}>
      <span className={t.n} aria-hidden>{n}</span>
      <div className={t.cName}>
        <span className={t.lbl}>Element {n}</span>
        <input className="boe-input" aria-label={`Element ${n} name`} value={l.element} onChange={e => onChange({ element: e.target.value })} placeholder="e.g. Wooden structure" maxLength={120} />
      </div>
      <div className={t.cKind}>
        <span className={t.lbl}>Kind</span>
        <select className="boe-input" aria-label={`Kind of element ${n}`} value={isPart(l.part) ? l.part : l.kind} onChange={e => choose(e.target.value)}>{choices.map(k => <option key={k} value={k}>{isPart(k) ? PART_LABEL[k] : KIND_LABEL[k]}</option>)}</select>
      </div>
      {l.calc
        ? <div className={t.cCalc}><span className={t.muted}>Worked out: {CALC_LABEL[l.calc.type].toLowerCase()}</span></div>
        : <>
          <div className={t.cQty}>
            <span className={t.lbl}>Quantity</span>
            <div className={t.grp}>
              <input aria-label={`Element ${n} quantity`} inputMode="decimal" placeholder="Qty" value={l.quantity} onChange={e => onChange({ quantity: e.target.value })} />
              <input aria-label={`Element ${n} unit`} placeholder="Unit" value={l.unit} maxLength={30} onChange={e => onChange({ unit: e.target.value })} />
            </div>
          </div>
          <div className={t.cRate}>
            <span className={t.lbl}>Rate</span>
            <div className={t.fx}><span className={t.pf} aria-hidden>₹</span><input aria-label={`Element ${n} rate`} inputMode="decimal" value={l.rate} onChange={e => onChange({ rate: e.target.value, rate_key: '' })} /></div>
          </div>
        </>}
      <div className={t.cAmt}>
        <span className={t.lbl}>Amount</span>
        {computed
          ? <div className={t.out} aria-live="polite">{formatINR(amount)}</div>
          : <div className={t.fx}><span className={t.pf} aria-hidden>₹</span><input aria-label={`Element ${n} amount`} inputMode="decimal" value={l.amount} onChange={e => onChange({ amount: e.target.value })} /></div>}
      </div>
      <div className={t.cAct}>
        <button type="button" className={t.iconBtn} aria-expanded={open} aria-controls={detailsId} aria-label={`Details of element ${n}`} onClick={onToggle}><ChevronDown size={16} aria-hidden className={open ? t.flip : undefined} /></button>
        <button type="button" className={`${t.iconBtn} ${t.iconDel}`} onClick={onRemove} aria-label={`Remove element ${n}`}><Trash2 size={16} aria-hidden /></button>
      </div>
      {(subline || l.from_ai || entry) && <div className={t.subline}>{l.from_ai && <span className={t.fromAi}>read by AI</span>}{subline && <span className={t.tx}>{subline}</span>}
        {entry && <span className={`${t.rateNote} ${behind || age >= REVIEW_DAYS.part ? t.rateNoteWarn : ''}`}><Tag size={12} aria-hidden />
          {behind ? <>Rates now say {formatINR(today!)}. <button type="button" className="boe-btn boe-btn-text" onClick={() => onChange(withRate(String(today)))}>Use it</button></>
            : age >= REVIEW_DAYS.part ? <>From Rates, last saved {age} days ago. Check it on the Rates page.</> : <>From Rates</>}</span>}</div>}
      {open && (
        <div className={t.more} id={detailsId}>
          {l.kind === 'structure'
            ? <label className={t.field}><span className="boe-input-label">Wood</span><input className="boe-input" list="training-woods" value={l.material} onChange={e => onChange({ material: e.target.value })} placeholder="Pick or type a wood" maxLength={40} /></label>
            : <label className={t.field}><span className="boe-input-label">Material / what it is</span><input className="boe-input" value={l.material} onChange={e => onChange({ material: e.target.value })} maxLength={160} /></label>}
          <label className={t.field}><span className="boe-input-label">Worked out as</span>
            <select className="boe-input" value={l.calc?.type ?? ''} onChange={e => onChange({ calc: e.target.value ? startCalc(l, e.target.value as CalcType) : null })}>
              <option value="">An amount, or quantity × rate</option>
              {WAYS[l.kind].map(w => <option key={w} value={w}>{CALC_LABEL[w]}</option>)}
            </select>
          </label>
          {(!l.calc || panel) && options.length > 0 && <label className={t.field}><span className="boe-input-label">Follows Rates</span>
            <select className="boe-input" aria-label={`Element ${n} follows Rates`} value={l.rate_key} onChange={e => follow(e.target.value)}>
              <option value="">Not from Rates</option>
              {options.map(r => <option key={r.key} value={r.key}>{r.name}{r.detail ? ` (${r.detail})` : ''} · {rateText(r, formatINR)}</option>)}
            </select>
          </label>}
          <label className={`${t.field} ${t.wide}`}><span className="boe-input-label">How you worked this out</span><input className="boe-input" value={l.reasoning} onChange={e => onChange({ reasoning: e.target.value })} placeholder="e.g. Four legs, two rails, back posts, with cutting waste" maxLength={1000} /></label>
          {l.calc && <div className={t.wide}><CalcEditor calc={l.calc} onChange={calc => onChange(panel && calc.type === 'panel' && calc.rate !== panel.rate ? { calc, rate_key: '' } : { calc })} worked={worked ?? { amount: 0, note: '' }} size={size} woodName={l.material} woods={woods} metals={metals} idPrefix={`el${i}`} /></div>}
          {l.kind === 'structure' && !l.calc && <>
            <label className={t.field}><span className="boe-input-label">Of which wood (₹), optional</span><input className="boe-input" inputMode="decimal" value={l.wood} onChange={e => onChange({ wood: e.target.value })} placeholder="The wood alone" /></label>
            <p className={`${t.muted} ${t.hint}`} aria-live="polite">{rest === null ? 'One price for the whole wooden structure is enough. If you also give the wood alone, the rest is counted as labour and hardware, and a price can be worked out for another wood later.' : rest < 0 ? 'The wood share is more than the structure price.' : `Labour and hardware: ${formatINR(rest)}`}</p>
          </>}
        </div>
      )}
    </div>
  )
}
