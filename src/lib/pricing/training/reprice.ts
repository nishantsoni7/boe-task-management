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
