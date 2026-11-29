/** Display helpers for the Incentives screens. Money arrives as integer paise; a whole-rupee figure shows without decimals. */
import { formatINR } from '@/lib/currency'
import type { OrderState, OrderView } from './monthView'

/** A month as the database writes it, 2026-12. Here so a screen can use it without pulling the engine into the browser. */
export const MONTH_RE = /^[0-9]{4}-(0[1-9]|1[0-2])$/

/** "₹37,50,000" for paise; paise only appear when the figure is not a whole rupee. */
export function formatPaise(paise: number | null | undefined): string {
  if (paise == null || !Number.isFinite(paise)) return '—'
  return formatINR(paise / 100)
}

/** A lakh-style short form for band edges: 20,00,000 -> "20 L". Falls back to the full figure when it is not a whole lakh. */
export function formatLakh(paise: number): string {
  const rupees = paise / 100
  if (rupees === 0) return '₹0'
  if (rupees % 100000 === 0) return `${rupees / 100000} L`
  return formatPaise(paise)
}

/** 250 basis points -> "2.5%"; 10 000 -> "100%". */
export function formatPct(bp: number): string {
  const pct = bp / 100
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "2026-12" -> "December 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-')
  const name = MONTHS[Number(m) - 1]
  return name ? `${name} ${y}` : month
}

/** The month before or after, "2026-12" + 1 -> "2027-01". */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const index = y * 12 + (m - 1) + by
  const ny = Math.floor(index / 12)
  const nm = (index % 12) + 1
  return `${ny}-${String(nm).padStart(2, '0')}`
}

/** What a salesperson reads for each state, in plain words. */
export const STATE_LABEL: Record<OrderState, string> = {
  details_needed: 'Details needed',
  returned: 'Returned: fix and send again',
  not_final: 'Coming, not final',
  coming: 'Coming',
  ready: 'Ready to be paid',
  cancelled: 'Cancelled',
  no_incentive: 'Earns nothing at this stage',
  needs_checking: 'Being checked',
}

/** The one-line reason under the label. */
export const STATE_HINT: Record<OrderState, string> = {
  details_needed: 'Counts for your band and target, not yet for pay',
  returned: 'Counts for your band and target, not yet for pay',
  not_final: 'Waiting for the approver',
  coming: 'Paid once the order has shipped',
  ready: 'Shipped, details approved: ask for it when you want it',
  cancelled: 'Not counted',
  no_incentive: 'This order earns no incentive at its stage',
  needs_checking: 'Left out until the order’s value or stage is sorted out',
}

/** The words for an order the month had to leave out. */
export const PROBLEM_LABEL = {
  no_value: 'The order has no value yet.',
  no_date: 'The order has no confirmed payment or date yet.',
  stage_unknown: 'The order’s stage is not covered by the rules yet.',
  commission_incomplete: 'The PI says there is a middleman commission but gives no figure.',
} as const

/** The filter tabs on the orders list. */
export type OrderFilter = 'all' | 'needs' | 'notfinal' | 'ready'

export function orderMatches(o: Pick<OrderView, 'state'>, f: OrderFilter): boolean {
  if (f === 'needs') return o.state === 'details_needed' || o.state === 'returned'
  if (f === 'notfinal') return o.state === 'not_final'
  if (f === 'ready') return o.state === 'ready'
  return true
}

/** "12,500.50" -> 1250050 paise; null when it is not a plain amount (callers check amountInputProblem first). Never rounds. */
export function rupeesToPaise(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const [rupees, paise = ''] = cleaned.split('.')
  return Number(rupees) * 100 + Number(paise.padEnd(2, '0'))
}
