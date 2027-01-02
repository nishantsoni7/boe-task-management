// Pay and close: the words and the small decisions of the screen that records a
// month's payments and then locks it. Pure, so the browser and the tests share it.

import { MONTHS } from './months'

export type NextMonth = {
  label: string
  /** Already generated: it picks a balance up only when it is generated again. */
  generated: boolean
}

type PeriodLike = { payroll_month: number; payroll_year: number; status: string }

/** The month this one's balances move to: the next payroll period, or the next calendar month. */
export function nextMonthOf(periods: PeriodLike[], month: number, year: number): NextMonth {
  const index = (p: { payroll_month: number; payroll_year: number }) => p.payroll_year * 12 + p.payroll_month - 1
  const here  = index({ payroll_month: month, payroll_year: year })
  const next  = periods.filter(p => index(p) > here).sort((a, b) => index(a) - index(b))[0]
  return {
    label:     MONTHS[next ? next.payroll_month - 1 : month % 12],
    generated: next != null && next.status !== 'draft',
  }
}

/** Rupees as they are: paise appear only where an old month's figure has them. */
export function rupees(n: number): string {
  return `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

/** What a payment leaves behind, in words. Same sign rule as the payslip's closing balance. */
export function paymentResult(payable: number, paid: number, next: NextMonth): { text: string; tone: 'good' | 'warn' } {
  const balance = Math.round((payable - paid) * 100) / 100
  if (balance === 0) return { text: paid === 0 ? 'Nothing to pay' : 'Paid in full', tone: 'good' }
  if (balance > 0) {
    return { text: next.generated ? `${rupees(balance)} still owed` : `${rupees(balance)} goes to ${next.label}`, tone: 'warn' }
  }
  return { text: `${rupees(-balance)} to recover${next.generated ? '' : ` in ${next.label}`}`, tone: 'warn' }
}

/** The amount a row starts with. A month that owes nothing starts at ₹0, never below it. */
export const defaultAmount = (payable: number): string => String(Math.max(0, Math.round(payable * 100) / 100))

/** A typed amount, or null when it is not one. */
export function parseAmount(text: string): number | null {
  const n = Number(text)
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null
}
