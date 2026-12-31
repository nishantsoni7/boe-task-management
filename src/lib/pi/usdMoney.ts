// ── AN EXPORT PI'S MONEY (owner, 2026-12-31) ──────────────────────────────────
//
// An export PI is agreed in dollars. Every stored amount stays in rupees, because
// payments, gates, dashboards and incentives are rupees: dollars × the rate typed
// for the PI (order_submissions.usd_rate; null on a rupee PI). The dollars are
// rupees ÷ rate, exact to the cent for any rate of 1 or more.

import { buildCommercialRows, formatInr, type PiAmountRow } from './previewView'
import type { PiAmountOrText, PiCommercialSummary, PiWorkbook } from './types'

/** Text or number to a usable rate, or null. The same bounds as the column's check. */
export function parseUsdRate(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(raw) ? Number(raw) : Number.NaN
  return n >= 1 && n <= 1000 ? Math.round(n * 10_000) / 10_000 : null
}

const cents = (n: number) => Math.round((n + Math.sign(n) * Number.EPSILON) * 100) / 100
export const toDollars = (inr: number, usdRate: number): number => cents(inr / usdRate)
export const toRupees = (usd: number, usdRate: number): number => cents(usd * usdRate)

/** $8,103.70 — cents only when there are any, as formatInr does with paise. */
export function formatUsd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—'
  const digits = Number.isInteger(cents(amount)) ? 0 : 2
  return `${amount < 0 ? '−' : ''}$${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

export type MoneyFormat = (amount: number | null | undefined) => string

/** Prints a STORED (rupee) amount in the PI's own currency. */
export const storedMoney = (usdRate: number | null | undefined): MoneyFormat =>
  usdRate ? inr => formatUsd(inr == null ? null : toDollars(inr, usdRate)) : formatInr

/** Prints an amount already in the PI's own currency (Edit PI and the version comparison). */
export const ownMoney = (usdRate: number | null | undefined): MoneyFormat => (usdRate ? formatUsd : formatInr)

/**
 * What a payment's rupees count for on the PI, in the PI's stored rupees: its dollars at the bank's rate × the PI's
 * rate. The same rule as payment_counted_on_pi (20271095000000), which every gate uses.
 */
export function countedOnPi(rupees: number, paymentRate: number | null | undefined, piRate: number | null | undefined): number {
  if (!paymentRate || !piRate || paymentRate === piRate) return rupees
  // Whole cents × whole ten-thousandths, so rounding up to the paisa is exact.
  return Math.ceil(Math.round(toDollars(rupees, paymentRate) * 100) * Math.round(piRate * 10_000) / 10_000) / 100
}

/** "₹7,53,644.10 at ₹93 per dollar", for beside a dollar figure; null on a rupee PI. */
export const rupeesBeside = (inr: number | null | undefined, usdRate: number | null | undefined): string | null =>
  usdRate && inr != null ? `${formatInr(inr)} at ${formatInr(usdRate)} per dollar` : null

/** The PI's commercial rows, from stored amounts, in its own currency; an export PI's end with the same total in rupees. */
export function piCommercialRows(commercial: PiCommercialSummary, usdRate: number | null | undefined): PiAmountRow[] {
  const rows = buildCommercialRows(commercial, storedMoney(usdRate))
  const beside = rupeesBeside(commercial.grandTotal.amount, usdRate)
  if (!beside) return rows
  const at = rows.findIndex(r => r.key === 'grandTotal') + 1
  return [...rows.slice(0, at), { key: 'inRupees', label: 'In rupees', value: beside, kind: 'amount' }, ...rows.slice(at)]
}

/** Every price of an export workbook in rupees, at the rate typed for it. */
export function piInRupees(workbook: PiWorkbook, usdRate: number): PiWorkbook {
  const inr = <T extends number | null>(n: T): T => (n === null ? n : toRupees(cents(n), usdRate)) as T
  const cell = (a: PiAmountOrText): PiAmountOrText => ({ ...a, amount: inr(a.amount) })
  const c = workbook.commercial
  return {
    ...workbook,
    products: workbook.products.map(p => ({ ...p, costPerPiece: inr(p.costPerPiece), lineTotal: inr(p.lineTotal) })),
    commercial: {
      ...c,
      discount: inr(c.discount),
      subtotalAfterDiscount: cell(c.subtotalAfterDiscount), fabricCost: cell(c.fabricCost), packingCost: cell(c.packingCost),
      transportation: cell(c.transportation), totalBeforeGst: cell(c.totalBeforeGst), gst: cell(c.gst), grandTotal: cell(c.grandTotal),
      grossProductAmount: inr(c.grossProductAmount), expectedSubtotal: inr(c.expectedSubtotal),
    },
  }
}
