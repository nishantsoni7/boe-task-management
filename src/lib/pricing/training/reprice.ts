// Pricing > Rates, part 2 (owner, 29 Nov 2026): a taught case that follows a Rates entry (rate_key, 20270830000000) is BEHIND when a followed
// row differs from today's rate and that rate changed after the case was last kept as taught (20270830000100). Re-pricing a case puts every
// followed row at today's rate, saves it, submits it straight away (the estimator learns only submitted cases) and writes the reason on the case.
// "Keep as taught" only remembers the moment, so the case comes back when one of its rates changes again. Nothing here changes a quotation: a
// quotation's taught price already follows today's rates by itself (rework.ts).

import type { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { followRates, rateBook, type Followed, type PartRate } from '@/lib/pricing/partRates'
import { caseForm, toLine, totals, type Line } from './doc'
import { fetchCase, keepCaseRpc, saveCase, sendMessage, submitCase, TrainingError, type Follower } from './api'

type Supabase = ReturnType<typeof createClient>
/** What a case needs to be worked at another set of rates: its size, its rows and when it was last kept. */
export type Followable = Pick<Follower, 'width_in' | 'depth_in' | 'height_in' | 'lines'> & { rates_checked_at?: string | null }
export type Behind = { id: string; case_no: number; name: string; before: number; after: number; changes: Followed[] }
export type Worked = { lines: Line[]; before: number; after: number; changes: Followed[] }

const n = (v: number | null) => (v === null || v === undefined ? null : Number(v))

/** The case worked at these rates: its rows that follow one take it, nothing else moves. `book` may hold only the rates that changed. */
export function followNow(c: Followable, book: Record<string, number>): Worked {
  const lines = c.lines.map(l => toLine(l))
  const size = { width: n(c.width_in), depth: n(c.depth_in), height: n(c.height_in) }
  // The list and the re-price button count an overhead or margin percentage as yours by its kind; a quotation's
  // taught price does not, so nothing a salesperson sees moves until this case is actually re-priced.
  const next = followRates(lines, book, { impliedPercents: true })
  return { lines: next.lines, before: totals(lines, size).total, after: totals(next.lines, size).total, changes: next.changes }
}

/** Behind Rates, or null: a followed row differs from today's rate AND that rate was saved after the case was kept as taught (never kept: any difference). */
export function behindRates(c: Followable & { id: string; case_no: number; name: string }, rates: readonly PartRate[]): Behind | null {
  const w = followNow(c, rateBook(rates))
  if (w.changes.length === 0) return null
  const kept = c.rates_checked_at ? Date.parse(c.rates_checked_at) : null
  const saved = new Map(rates.map(r => [r.key, Date.parse(r.updated_at)]))
  if (kept !== null && !w.changes.some(x => (saved.get(x.key) ?? 0) > kept)) return null
  return { id: c.id, case_no: c.case_no, name: c.name, before: w.before, after: w.after, changes: w.changes }
}

const was = (x: number | null, percent: boolean) => (x === null ? 'no rate' : percent ? `${x}%` : formatINR(x))
/** "Cane weaving ₹350 → ₹380", "Overhead 20% → 25%". */
export const changeText = (c: Followed) => `${c.element} ${was(c.was, c.percent)} → ${was(c.now, c.percent)}`
export const repriceNote = (w: Pick<Worked, 'before' | 'after' | 'changes'>) => `Re-priced to today's Rates: ${w.changes.map(changeText).join('; ')}. Price ${formatINR(w.before)} → ${formatINR(w.after)}.`
export const keepNote = (changes: readonly Followed[]) => `Kept as taught, not re-priced: ${changes.map(changeText).join('; ')}. It is listed again only when one of these rates changes.`

/** A figure the taught products price that no Rates entry holds, with the cases that price it. */
export type RateGap = { name: string; unit: string; rate: number; cases: number[] }
/** One row name priced at several figures: no single rate can hold it, so what it depends on is the owner's to say. */
export type RateSpread = { name: string; prices: number[]; cases: number[] }

/** Two names are the same thing when one contains the other: "Metal Finish" is the entry "Metal finish". */
const sameThing = (a: string, b: string) => {
  const x = a.trim().toLowerCase(), y = b.trim().toLowerCase()
  return x !== '' && y !== '' && (x.includes(y) || y.includes(x))
}

/**
 * What the taught products price that Pricing > Rates does not hold (owner, 8 Dec 2026, piece 2 step 2). Measured live
 * on 8 Dec: 84 of the 143 rows in the 21 submitted cases are a quantity x rate following no entry, and they use 64
 * different name-and-price pairs, so a rate rise reaches almost none of them.
 *
 * Only such a row counts. A row that follows an entry is already linked; a row with a single typed amount has no rate
 * to follow at all (`followRates` needs a quantity), and an overhead or margin row IS a percentage of the owner's own.
 * A figure whose money AND name match a saved rate is left out of `add`: it already IS that rate, typed by hand, and
 * linking the row to it is step 3, not something to add twice.
 *
 * `spread` is the honest half, and the bigger one: a name priced several ways (Finish at ₹250 and at ₹2,000) cannot
 * become one rate, so it is shown as a question instead of an Add button. Nothing here writes anything.
 */
export function notInRates(
  cases: readonly Pick<Follower, 'case_no' | 'lines'>[],
  rates: readonly Pick<PartRate, 'name' | 'rate'>[],
): { add: RateGap[]; spread: RateSpread[] } {
  // The row's name, lower-cased, to each price under it and the cases that price it that way.
  const seen = new Map<string, { name: string; unit: string; byRate: Map<number, Set<number>> }>()
  for (const c of cases) {
    for (const l of c.lines) {
      if (l.rate_key) continue
      if (l.kind === 'overhead' || l.kind === 'margin') continue
      const rate = l.rate === null || l.rate === undefined ? null : Number(l.rate)
      if (rate === null || !Number.isFinite(rate) || rate <= 0) continue
      const name = l.element.trim()
      if (name === '') continue
      const key = name.toLowerCase()
      let g = seen.get(key)
      if (!g) { g = { name, unit: (l.unit ?? '').trim(), byRate: new Map() }; seen.set(key, g) }
      let at = g.byRate.get(rate)
      if (!at) { at = new Set(); g.byRate.set(rate, at) }
      at.add(c.case_no)
    }
  }
  const add: RateGap[] = []
  const spread: RateSpread[] = []
  for (const g of seen.values()) {
    const prices = [...g.byRate.keys()].sort((a, b) => a - b)
    const used = [...new Set(prices.flatMap(p => [...(g.byRate.get(p) ?? [])]))].sort((a, b) => a - b)
    if (prices.length > 1) { spread.push({ name: g.name, prices, cases: used }); continue }
    if (rates.some(r => r.rate !== null && Number(r.rate) === prices[0] && sameThing(g.name, r.name))) continue
    add.push({ name: g.name, unit: g.unit, rate: prices[0], cases: used })
  }
  // The ones on the most products first: they are worth a rate soonest.
  add.sort((a, b) => b.cases.length - a.cases.length || a.name.localeCompare(b.name))
  spread.sort((a, b) => b.prices.length - a.prices.length || a.name.localeCompare(b.name))
  return { add, spread }
}

/**
 * Puts one submitted case at today's Rates and submits it again, then writes why on the case. Saving always makes a case a draft, so a failed
 * submit is said plainly: the case is saved at today's rates but not yet counting until it is submitted.
 */
export async function repriceCase(s: Supabase, id: string, rates: readonly PartRate[]): Promise<Pick<Worked, 'before' | 'after' | 'changes'>> {
  const d = await fetchCase(s, id)
  if (d.status !== 'submitted') throw new TrainingError('invalid', 'Only a submitted case is re-priced. Open it, check it and submit it first.')
  const w = followNow(d, rateBook(rates))
  if (w.changes.length === 0) throw new TrainingError('invalid', "This case already follows today's Rates.")
  await saveCase(s, id, caseForm(d), w.lines)
  try { await submitCase(s, id) } catch (e) {
    throw new TrainingError('invalid', `Saved at today's Rates but not submitted, so the estimator ignores it until it is: open the case and submit it. (${(e as TrainingError)?.message ?? 'no reason given'})`)
  }
  await sendMessage(s, id, repriceNote(w)).catch(() => null)
  return { before: w.before, after: w.after, changes: w.changes }
}

/** "Keep as taught": remembers now, and says so on the case. The case stays submitted and keeps counting. */
export async function keepCase(s: Supabase, id: string, changes: readonly Followed[]): Promise<void> {
  await keepCaseRpc(s, id)
  await sendMessage(s, id, keepNote(changes)).catch(() => null)
}
