// Orders > Sales performance (20271033000000): the page's arithmetic, from the
// one read sales_performance_read() returns. Every figure is a sum of that
// read's Orders over a range of India dates; nothing here decides access.

import { istMonthEnd, istMonthStartOffset } from '@/lib/istDate'
import { money } from '@/lib/orders/dispatchPlan/model'

export { money }

export type SaleRow = { d: string; p: string | null; v: number }
export type Person = {
  id: string
  name: string
  active: boolean
  targets: Record<string, number>
  lastOrder: string | null
  advanceDue: number
  advanceOrders: number
  waiting: number
  returned: number
  lost: number
}
export type SalesRead = {
  today: string
  from: string
  orders: SaleRow[]
  noValue: { m: string; n: number }[]
  future: number
  people: Person[]
}

/** The owner's thresholds for the scorecard notes (plan agreed 16 Dec 2026). */
export const RULES = {
  behindPace: 70,        // % of the target for the days gone
  aheadOfTarget: 110,    // % of the target for the days gone
  noOrderDays: 21,
  advanceDue: 150000,    // rupees
  fallingDrop: 0.15,     // three falling months that lose at least this share in all
  smallOrderShare: 0.5,  // average order below half the team's average
} as const

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-12" from a date or month. */
export const monthOf = (d: string) => d.slice(0, 7)
/** "Dec 26" */
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`
/** "December" */
export const monthLong = (m: string) =>
  new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1)).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })
const dayLabel = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`

/** The month `offset` months before the one holding `today` ("2026-11" for 1). */
export const monthBack = (today: string, offset: number) => monthOf(istMonthStartOffset(today, offset))

/** The months from `from` up to and including `to`, oldest first. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let m = monthOf(from); m <= monthOf(to); m = monthOf(istMonthStartOffset(`${m}-01`, -1))) out.push(m)
  return out
}

/** The share of the current month gone, counting today (16 Dec = 16/31). */
export function dayShare(today: string): number {
  return Number(today.slice(8, 10)) / Number(istMonthEnd(today).slice(8, 10))
}

export type Range = { from: string; to: string }
export type Period = { key: string; label: string; span: string; range: Range; compare: Range | null; compareWord: string }

/** First day of the Indian financial year (1 April) holding `today`. */
export function fyStart(today: string): string {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7))
  return `${m >= 4 ? y : y - 1}-04-01`
}

/** The seven periods of the strip, each with the range it is compared with (null when the read does not reach back that far). */
export function periods(today: string, from: string): Period[] {
  const start = (k: number) => istMonthStartOffset(today, k)
  const end = (k: number) => istMonthEnd(start(k))
  const months = (a: number, b: number): Range => ({ from: start(a), to: end(b) })
  const day = Number(today.slice(8, 10))
  const prevEnd = end(1)
  // The same days of last month; 31 March compares with 1–28 February.
  const sameDaysPrev: Range = { from: start(1), to: `${prevEnd.slice(0, 8)}${String(Math.min(day, Number(prevEnd.slice(8, 10)))).padStart(2, '0')}` }
  const fy = fyStart(today)
  const lastYear = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`
  const fyPrev: Range = { from: lastYear(fy), to: lastYear(today).endsWith('-02-29') ? lastYear(today).replace('-29', '-28') : lastYear(today) }
  const within = (r: Range) => (r.from >= from ? r : null)
  const span = (a: number, b: number) => `${monthLabel(monthOf(start(a))).slice(0, 3)} – ${monthLabel(monthOf(start(b))).slice(0, 3)}`
  return [
    { key: 'month', label: 'This month', span: `1–${day} ${MONTHS[Number(today.slice(5, 7)) - 1]}`, range: { from: start(0), to: today },
      compare: within(sameDaysPrev), compareWord: `vs 1–${Number(sameDaysPrev.to.slice(8, 10))} ${MONTHS[Number(sameDaysPrev.to.slice(5, 7)) - 1]}` },
    { key: 'last', label: 'Last month', span: monthLong(monthOf(start(1))), range: months(1, 1), compare: within(months(2, 2)), compareWord: 'vs month before' },
    { key: 'before', label: 'Month before', span: monthLong(monthOf(start(2))), range: months(2, 2), compare: within(months(3, 3)), compareWord: 'vs month before' },
    { key: 'q', label: 'Last 3 months', span: span(3, 1), range: months(3, 1), compare: within(months(6, 4)), compareWord: 'vs 3 before' },
    { key: 'h', label: 'Last 6 months', span: span(6, 1), range: months(6, 1), compare: within(months(12, 7)), compareWord: 'vs 6 before' },
    { key: 'y', label: 'Last 12 months', span: `${monthLabel(monthOf(start(12)))} – ${monthLabel(monthOf(start(1)))}`, range: months(12, 1), compare: within(months(24, 13)), compareWord: 'vs year before' },
    { key: 'fy', label: 'Financial year', span: `${dayLabel(fy)} – ${dayLabel(today)}`, range: { from: fy, to: today }, compare: within(fyPrev), compareWord: 'vs last year' },
  ]
}

/** Sales and Order count over a range; `who` = a person's id, null for unassigned, undefined for everyone. */
export function total(rows: SaleRow[], r: Range, who?: string | null): { value: number; orders: number } {
  let value = 0, orders = 0
  for (const x of rows) {
    if (x.d < r.from || x.d > r.to) continue
    if (who !== undefined && x.p !== who) continue
    value += x.v; orders++
  }
  return { value, orders }
}

/** Percentage change, or null when there is nothing to compare with. */
export function change(now: number, before: number | null): number | null {
  if (before === null || before <= 0) return null
  return ((now - before) / before) * 100
}

/** A person's target for a month; the current month's is cut to the days gone. Null when none was set. */
export function targetFor(p: Person, month: string, today: string): number | null {
  const t = p.targets[month]
  if (!t) return null
  return month === monthOf(today) ? t * dayShare(today) : t
}

/** % of target reached, or null with no target. */
export function reached(value: number, target: number | null): number | null {
  return target ? (value / target) * 100 : null
}

export type Tone = 'red' | 'amber' | 'grey' | 'green'
export type Review = { pace: number | null; note: { tone: Tone; text: string }; talk: string[]; attention: number }

/** The scorecard row of one person for the current month: one note, up to three talking points, and how much attention they need. */
export function review(p: Person, rows: SaleRow[], today: string, teamAvgOrder: number): Review {
  const cur = monthOf(today)
  const now = total(rows, { from: `${cur}-01`, to: today }, p.id).value
  const pace = reached(now, targetFor(p, cur, today))
  const last3 = [3, 2, 1].map(k => total(rows, { from: istMonthStartOffset(today, k), to: istMonthEnd(istMonthStartOffset(today, k)) }, p.id).value)
  const falling = last3[0] > last3[1] && last3[1] > last3[2] && last3[2] <= last3[0] * (1 - RULES.fallingDrop)
  const avg = avgOrder(p.id, rows, today)
  const daysSince = p.lastOrder ? Math.round((Date.parse(today) - Date.parse(p.lastOrder)) / 864e5) : null
  const talk: string[] = []
  let note: Review['note'] | null = null, attention = 0
  const set = (tone: Tone, text: string) => { if (!note) note = { tone, text } }

  if (pace !== null && pace < RULES.behindPace) {
    set('red', 'Behind pace'); attention += 3
    talk.push(`Needs ${money(Math.max(0, (p.targets[cur] ?? 0) - now))} more by ${istMonthEnd(today).slice(8, 10)} ${MONTHS[Number(cur.slice(5, 7)) - 1]}. Which quotations can close this month?`)
  }
  if (falling) {
    set('red', 'Falling 3 months'); attention += 3
    talk.push('Sales have fallen three months in a row. Check lead flow and why PIs were lost.')
  }
  if (daysSince !== null && daysSince >= RULES.noOrderDays) {
    set('amber', `No order in ${daysSince} days`); attention += 2
    talk.push(`Last order was ${daysSince} days ago. Go through the open pipeline together.`)
  }
  if (p.advanceDue >= RULES.advanceDue) {
    set('amber', 'Advance due'); attention += 1
    talk.push(`${money(p.advanceDue)} advance short of 40% on ${p.advanceOrders} order${p.advanceOrders === 1 ? '' : 's'}. Collect before production starts.`)
  }
  if (p.returned > 0) {
    set('amber', `${p.returned} PI${p.returned === 1 ? '' : 's'} returned`); attention += 1
    talk.push(`${p.returned} PI${p.returned === 1 ? ' is' : 's are'} back with them for changes. Fix and send again.`)
  }
  if (avg.orders >= 3 && teamAvgOrder > 0 && avg.value < teamAvgOrder * RULES.smallOrderShare) {
    set('grey', 'Small orders')
    talk.push(`Average order ${money(avg.value)} against the team's ${money(teamAvgOrder)}. Push full-room and full-project quotes.`)
  }
  if (pace !== null && pace >= RULES.aheadOfTarget) {
    set('green', 'Ahead of target'); attention -= 2
    talk.unshift('Ahead of target. Recognise it and ask what is working.')
  }
  if (pace === null) set('grey', 'No target set')
  return { pace, note: note ?? { tone: 'green', text: 'On track' }, talk: talk.slice(0, 3), attention }
}

/** Average order over the three completed months before this one. */
export function avgOrder(who: string | undefined, rows: SaleRow[], today: string): { value: number; orders: number } {
  const t = total(rows, { from: istMonthStartOffset(today, 3), to: istMonthEnd(istMonthStartOffset(today, 1)) }, who)
  return { value: t.orders ? t.value / t.orders : 0, orders: t.orders }
}

/** Trend: the last three completed months against the three before, or null when either is empty. */
export function trend(who: string | null | undefined, rows: SaleRow[], today: string): number | null {
  const r = (a: number, b: number) => total(rows, { from: istMonthStartOffset(today, a), to: istMonthEnd(istMonthStartOffset(today, b)) }, who).value
  const before = r(6, 4)
  return before > 0 ? change(r(3, 1), before) : null
}

/** Shade step for a month cell: share of that month's target reached. */
export function shade(pct: number | null): 1 | 2 | 3 | 4 | null {
  if (pct === null) return null
  return pct < 75 ? 1 : pct < 100 ? 2 : pct < 120 ? 3 : 4
}
