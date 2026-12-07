// Pricing > Rates: the chair's own rates, the ones that are not wood or metal (owner, 28 Nov 2026). A chair is priced from a
// wooden structure (one price per kind of chair), polish, cane by area, a cushion, Rs 200 miscellaneous, then factory expense and
// margin as percentages of the cost: Chair #3 is 1,900 + 450 + 1.5 sq ft x 350 + 350 + 200 = 3,425, then 20% and 20% on the
// cost, Rs 4,795. The rates live in one dated list (20270829000000) instead of being typed again in every case.
// Pure: no network, no React.

import { emptyLine, num, usesQuantity, type Kind, type Line } from '@/lib/pricing/training/doc'

export type PartRate = { key: string; name: string; detail: string; unit: string; grp: 'structure' | 'parts' | 'percent'; seeded: boolean; rate: number | null; updated_at: string; updated_by_name: string | null }
export type PartRateChange = { id: number; key: string; name: string; unit: string; rate: number; set_at: string; set_by_name: string | null }
/** Every entered rate by its key. */
export type RateBook = Record<string, number>

export const rateBook = (rows: readonly Pick<PartRate, 'key' | 'rate'>[]): RateBook =>
  Object.fromEntries(rows.filter(r => r.rate !== null).map(r => [r.key, Number(r.rate)]))

/** The wooden structure is cheaper above 40 pieces (owner, 28 Nov 2026: 1,900 up to 40, 1,700 above). */
export type OrderSize = 'upto40' | 'above40'
export const ORDER_SIZE_LABEL: Record<OrderSize, string> = { upto40: '40 pieces or fewer', above40: 'More than 40 pieces' }
/** The back panel of the chair he prices by area: 1.5 sq ft in Chair #3. It is typed over on the row when a chair differs. */
export const RECIPE_CANE_SQFT = 1.5

type Part = { key: string; element: string; kind: Kind; quantity: number; unit: string; part?: Line['part'] }
const recipeParts = (order: OrderSize, caneSqFt: number): Part[] => [
  { key: order === 'above40' ? 'struct_gt40' : 'struct_le40', element: 'Wooden structure', kind: 'structure', quantity: 1, unit: 'frame' },
  { key: 'polish', element: 'Finish', kind: 'material', quantity: 1, unit: 'chair', part: 'wood_finish' },
  { key: 'cane', element: 'Cane weaving', kind: 'material', quantity: caneSqFt, unit: 'sq ft', part: 'cane' },
  { key: 'cushion', element: 'Seat cushion', kind: 'material', quantity: 1, unit: 'chair', part: 'cushion' },
  { key: 'misc', element: 'Miscellaneous', kind: 'other', quantity: 1, unit: 'chair' },
]
const label = (r: Pick<PartRate, 'name' | 'detail'>) => (r.detail ? `${r.name} (${r.detail})` : r.name)

/**
 * The rows of "a chair with a cane back and a cushion seat", each filled from the rates, with Overhead and Margin from the
 * percentages. A rate that is not entered leaves its row without a rate and is named in `missing`. Each row follows its Rates
 * entry (`rate_key`), so a quotation and a re-price can use today's rate (29 Nov 2026).
 */
export function chairRecipe(rows: readonly PartRate[], order: OrderSize, caneSqFt = RECIPE_CANE_SQFT): { lines: Line[]; overhead: string | null; margin: string | null; missing: string[] } {
  const by = new Map(rows.map(r => [r.key, r]))
  const missing: string[] = []
  const lines = recipeParts(order, caneSqFt).map((p): Line => {
    const r = by.get(p.key)
    const base: Line = { ...emptyLine(), element: p.element, kind: p.kind, quantity: String(p.quantity), unit: p.unit, part: p.part ?? '' }
    if (!r || r.rate === null) { missing.push(r ? label(r) : p.element); return base }
    return { ...base, rate: String(Number(r.rate)), rate_key: p.key }
  })
  const pct = (k: string) => { const r = by.get(k); return r && r.rate !== null ? String(Number(r.rate)) : null }
  return { lines, overhead: pct('oh'), margin: pct('mg'), missing }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** What the recipe comes to: the cost of the rows, then overhead and margin each on the cost. Null when a rate it needs is not entered. */
export function recipeTotal(book: RateBook, order: OrderSize = 'upto40', caneSqFt = RECIPE_CANE_SQFT): number | null {
  const keys = [...recipeParts(order, caneSqFt).map(p => p.key), 'oh', 'mg']
  if (keys.some(k => book[k] === undefined)) return null
  const cost = recipeParts(order, caneSqFt).reduce((s, p) => s + p.quantity * book[p.key], 0)
  return round2(cost * (1 + (book.oh + book.mg) / 100))
}

/** What a set of changed rates does to that recipe (a chair like Chair #3). Null when the recipe cannot be worked out. */
export function recipeEffect(book: RateBook, changes: RateBook): { before: number; after: number; diff: number } | null {
  const before = recipeTotal(book), after = recipeTotal({ ...book, ...changes })
  if (before === null || after === null) return null
  return { before, after, diff: round2(after - before) }
}

/** "₹350 per sq ft", "20%". */
export const rateText = (r: Pick<PartRate, 'unit' | 'rate'>, inr: (n: number) => string): string =>
  r.rate === null ? 'Not entered yet' : r.unit === '%' ? `${Number(r.rate)}%` : `${inr(Number(r.rate))} ${r.unit}`

/** The key a new rate's name would get on the server (pricing_part_rate_save), so the page can tell when a name is already listed. */
export const partKey = (name: string): string => 'x_' + name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 36).replace(/^_+|_+$/g, '')

/** One row that followed a Rates entry and was worked again: the rate it had, and the rate today. */
export type Followed = { key: string; element: string; was: number | null; now: number; percent: boolean }

/**
 * An Overhead row IS your overhead percentage and a Margin row IS your margin: the row's own kind says which
 * Rates entry it is, so nothing has to be picked or tagged for it (owner, 7 Dec 2026).
 */
const IMPLIED_BY_KIND: Record<string, string> = { overhead: 'oh', margin: 'mg' }

/**
 * The rows that follow a Rates entry, worked at today's rates (29 Nov 2026). A plain quantity x rate row takes today's rate; so does a panel
 * by sq ft (the cane on a chair back, 6 Dec 2026), whose square feet stay as taught; an overhead or margin percentage takes today's
 * percentage; every other row, and a row whose key has no rate today, stays as it was. Pure: the case page,
 * the quotation's taught price and the re-price all use this one rule.
 *
 * With `impliedPercents` an overhead or margin percentage counts as following your percentage even when nobody
 * picked it from the list (7 Dec 2026: 37 of 41 such rows never were). The re-price list passes it, so a product
 * is SHOWN as behind and a person presses Re-price or Keep as taught; a quotation's taught price does NOT, so a
 * percentage someone typed on purpose keeps the figure it was taught with until that case is re-priced.
 */
export function followRates(lines: readonly Line[], book: RateBook, opts?: { impliedPercents?: boolean }): { lines: Line[]; changes: Followed[] } {
  const changes: Followed[] = []
  const out = lines.map((l): Line => {
    const key = l.rate_key || (opts?.impliedPercents && l.calc?.type === 'percent' ? IMPLIED_BY_KIND[l.kind] ?? '' : '')
    const today = key ? book[key] : undefined
    if (today === undefined) return l
    if (l.calc?.type === 'percent') {
      const was = num(l.calc.pct)
      if (was === today) return l
      changes.push({ key, element: l.element, was, now: today, percent: true })
      return { ...l, calc: { ...l.calc, pct: String(today) } }
    }
    if (l.calc?.type === 'panel') {
      const was = num(l.calc.rate)
      if (was === today) return l
      changes.push({ key, element: l.element, was, now: today, percent: false })
      return { ...l, calc: { ...l.calc, rate: String(today) } }
    }
    if (l.calc || !usesQuantity(l)) return l
    const was = num(l.rate)
    if (was === today) return l
    changes.push({ key, element: l.element, was, now: today, percent: false })
    return { ...l, rate: String(today) }
  })
  return { lines: out, changes }
}
