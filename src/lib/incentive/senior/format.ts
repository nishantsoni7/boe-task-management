/** Wording for the calculator screen: whole rupees, lakh and crore, and the plain-English description of the rule set. Nothing here is a scheme value. */
import { formatINR } from '@/lib/currency'
import { formatPct } from '../format'
import type { SeniorRules } from './rules'

const LAKH = 100000
const CRORE = 10000000
const trim = (n: number): string => String(+n.toFixed(3))

export const inr = (n: number): string => (n < 0 ? `−${formatINR(-n)}` : formatINR(n))
export const signedInr = (n: number): string => (n > 0 ? `+${formatINR(n)}` : n < 0 ? `−${formatINR(-n)}` : formatINR(0))
export const pct = (bp: number): string => formatPct(bp)

/** ₹25 lakh, ₹1 crore, ₹4,500: the way the owner says an amount. */
export function shortMoney(rupees: number): string {
  if (rupees >= CRORE) return `₹${trim(rupees / CRORE)} crore`
  if (rupees >= LAKH) return `₹${trim(rupees / LAKH)} lakh`
  return formatINR(rupees)
}

/** "under ₹X", "₹X to under ₹Y", "₹X and above". */
export function bandText(rules: SeniorRules, i: number): string {
  const b = rules.bands
  if (i === 0) return b.length === 1 ? 'any amount' : `under ${shortMoney(b[1].from)}`
  if (i === b.length - 1) return `${shortMoney(b[i].from)} and above`
  return `${shortMoney(b[i].from)} to under ${shortMoney(b[i + 1].from)}`
}

/** "1% on A, B; 0.5% on C", grouped by rate, highest first. */
export function oldRatesText(rules: SeniorRules): string {
  const byRate = new Map<number, string[]>()
  for (const t of rules.orderTypes) byRate.set(t.oldRateBp, [...(byRate.get(t.oldRateBp) ?? []), t.label])
  return [...byRate.entries()].sort((a, b) => b[0] - a[0]).map(([bp, names]) => `${pct(bp)} on ${names.join(', ')}`).join('; ')
}
