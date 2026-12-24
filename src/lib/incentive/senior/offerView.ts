/**
 * Final offers (20271060000000), the pure part: a stored copy as a page model, and what changed between two copies in
 * words. No figure and no person's name is here: every value comes from the copies themselves.
 */
import { lakhToRupees } from './calculate'
import { baseFigures, fieldList, parseFigures, type Figures } from './figures'
import { inr, shortMoney } from './format'
import { buildPage, type PageModel } from './page'
import { parseSeniorRules, type SeniorRules } from './rules'
import { parseStructureDoc, type StructureDoc } from './structure'

export type OfferCopy = { title?: string; payload: unknown; figures: unknown; rules: unknown }
export type OfferChange = { label: string; from: string; to: string }
export type OfferEntry = {
  id: string; version: number; note: string | null; changes: OfferChange[]
  locked_at: string; locked_by_name: string | null
  accepted_at: string | null; accepted_name: string | null; accepted_by_name: string | null
}

function parseCopy(o: OfferCopy): { rules: SeniorRules; doc: StructureDoc; figures: Figures } {
  const rules = parseSeniorRules(o.rules)
  const doc = parseStructureDoc(o.payload, rules)
  const base = baseFigures(rules, doc)
  let figures = base
  if (o.figures != null) {
    try { figures = parseFigures(o.figures, base, rules) } catch { figures = base }
  }
  return { rules, doc, figures }
}

/** The page as it is drawn, or null when the copy cannot be read. */
export function offerModel(o: OfferCopy): PageModel | null {
  try {
    const { rules, doc, figures } = parseCopy(o)
    return buildPage(rules, doc, figures, o.title ?? '')
  } catch {
    return null
  }
}

/** Every figure and agreed term that differs between two copies, as "what it was" and "what it is". */
export function offerChanges(before: OfferCopy, after: OfferCopy): OfferChange[] {
  const a = parseCopy(before)
  const b = parseCopy(after)
  const show = { lakh: (v: number) => shortMoney(lakhToRupees(v)), rupees: inr, percent: (v: number) => `${v}%` }
  const out: OfferChange[] = []
  for (const f of fieldList(b.rules)) {
    const was = f.get(a.figures)
    const is = f.get(b.figures)
    if (was !== is) out.push({ label: f.label, from: show[f.unit](was), to: show[f.unit](is) })
  }
  // the agreed terms are compared by name once both copies have them; a first list of terms is described by the owner's note
  if (a.doc.terms && b.doc.terms) {
    const was = new Map(a.doc.terms.rows.map(r => [r.k, r.text]))
    for (const r of b.doc.terms.rows) {
      const old = was.get(r.k)
      if (old !== r.text) out.push({ label: r.k, from: old ?? 'Not in the earlier offer', to: r.text })
      was.delete(r.k)
    }
    for (const [k, text] of was) out.push({ label: k, from: text, to: 'Taken out' })
  }
  return out
}

/** 24 Dec 2026, 4:05 pm IST: the same words for everybody, wherever the device is. */
export const offerTime = (iso: string): string =>
  `${new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })} IST`

/** What one row of the history is called, newest first in the list. */
export function offerStanding(e: OfferEntry, newest: boolean): { title: string; state: 'accepted' | 'waiting' | 'replaced' | 'shared'; label: string } {
  if (e.version === 0) return { title: 'First offer, shared to read', state: 'shared', label: 'Shared' }
  const title = `Final offer, version ${e.version}`
  if (e.accepted_at) return { title, state: 'accepted', label: 'Accepted' }
  return newest ? { title, state: 'waiting', label: 'Waiting for acceptance' } : { title, state: 'replaced', label: 'Replaced' }
}
