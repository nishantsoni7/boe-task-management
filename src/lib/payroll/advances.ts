// A salary advance and its monthly EMIs, worked out from the EMI rows and the
// amounts settled outside salary.
//
// Pure. An EMI is a payroll_pending_adjustments row with an advance_id; nothing
// here is stored, so the ledger and the payslip cannot disagree.

import { formatRupees } from './money'
import { periodLabel } from './months'

export type AdvanceEmi = {
  id: string
  payroll_year: number
  payroll_month: number
  amount: number
  status: 'pending' | 'applied' | 'cancelled'
}

/** `not_deducted`: that month's salary is already generated, but without this EMI. */
export type EmiState = 'deducted' | 'not_deducted' | 'upcoming'

export type ScheduledEmi = AdvanceEmi & {
  number: number
  state: EmiState
  balance_after: number
}

/** How a whole balance is settled: in one salary, or outside salary. */
export const SETTLEMENT_KINDS = ['settle_salary', 'paid_back', 'written_off'] as const
export type SettlementKind = (typeof SETTLEMENT_KINDS)[number]

/** One line of an advance's history. */
export type AdvanceEvent = {
  kind: 'skip' | SettlementKind
  amount: number
  from_year: number | null
  from_month: number | null
  to_year: number | null
  to_month: number | null
  note: string | null
  created_at: string
}

export type AdvanceLedger = {
  /** `settled`: what was left was paid back or written off outside salary. */
  status: 'running' | 'closed' | 'settled' | 'cancelled'
  recovered: number
  balance: number
  emis: ScheduledEmi[]
}

/** "2 Jan 2027" for a stored date. */
export function formatAdvanceDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** Months as one number, so they can be compared and stepped. */
export function monthIndex(year: number, month: number): number {
  return year * 12 + month - 1
}

export function fromMonthIndex(index: number): { year: number; month: number } {
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

/** Equal whole-rupee EMIs; the last takes the difference. Same split as create_salary_advance. */
export function splitEmis(amount: number, count: number): number[] | null {
  if (!Number.isInteger(amount) || !Number.isInteger(count)) return null
  if (amount < 1 || count < 1 || count > 24 || count > amount) return null
  const emi = Math.floor(amount / count)
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? amount - emi * i : emi))
}

/** What was paid back or written off, which no EMI row shows. */
export function settledOutside(events: readonly Pick<AdvanceEvent, 'kind' | 'amount'>[]): number {
  return events.reduce((sum, e) => sum + (e.kind === 'paid_back' || e.kind === 'written_off' ? Number(e.amount) : 0), 0)
}

/** `latestRun` is the month index of the newest generated salary month, when the caller knows it. */
export function advanceLedger(amount: number, rows: readonly AdvanceEmi[], latestRun = -1, settled = 0): AdvanceLedger {
  const at = (e: AdvanceEmi) => monthIndex(e.payroll_year, e.payroll_month)
  const live = rows.filter(e => e.status !== 'cancelled').sort((a, b) => at(a) - at(b))
  if (live.length === 0 && settled === 0) return { status: 'cancelled', recovered: 0, balance: 0, emis: [] }

  const closedThrough = Math.max(latestRun, ...live.filter(e => e.status === 'applied').map(at))
  let left = amount - settled
  const emis = live.map((e, i): ScheduledEmi => {
    const state: EmiState =
      e.status === 'applied' ? 'deducted' : at(e) <= closedThrough ? 'not_deducted' : 'upcoming'
    if (state !== 'not_deducted') left -= Number(e.amount)
    return { ...e, amount: Number(e.amount), number: i + 1, state, balance_after: left }
  })

  const recovered = emis.reduce((sum, e) => sum + (e.state === 'deducted' ? e.amount : 0), 0)
  const balance = amount - settled - recovered
  return { status: balance > 0 ? 'running' : settled > 0 ? 'settled' : 'closed', recovered, balance, emis }
}

/** The next salary month not generated yet. Before any month was ever generated, last month's. */
export function nextSalaryMonth(latestRun: number, today: string): number {
  const [year, month] = today.split('-').map(Number)
  return latestRun >= 0 ? latestRun + 1 : monthIndex(year, month) - 1
}

/** The warning when one employee already has this amount on this date; null when they do not. Cancelled ones do not count. */
export function duplicateWarning(
  name: string,
  own: readonly { status: AdvanceLedger['status']; amount: number; given_on: string }[],
  amount: number,
  givenOn: string,
): string | null {
  return own.some(a => a.status !== 'cancelled' && a.amount === amount && a.given_on === givenOn)
    ? `${name} already has an advance of ${formatRupees(amount)} given on ${formatAdvanceDate(givenOn)}. Saving again would deduct both.`
    : null
}

type DueEmis = { employee_id: string; emis: readonly ScheduledEmi[] }

/**
 * Why these EMIs may not fit the salary, for the admin to read before saving;
 * null when they fit. Counts the EMIs of the employee's other advances.
 */
export function emiWarning(
  employee: { id: string; monthly_salary: number | null },
  plan: readonly number[],
  firstMonth: number,
  otherAdvances: readonly DueEmis[],
): string | null {
  const salary = Number(employee.monthly_salary ?? 0)
  if (salary <= 0) return 'No salary is set for this employee. Nothing can be deducted until you add one.'

  const others = new Map<number, number>()
  for (const a of otherAdvances) {
    if (a.employee_id !== employee.id) continue
    for (const e of a.emis) {
      if (e.state !== 'upcoming') continue
      const at = monthIndex(e.payroll_year, e.payroll_month)
      others.set(at, (others.get(at) ?? 0) + e.amount)
    }
  }
  for (const [i, emi] of plan.entries()) {
    const other = others.get(firstMonth + i) ?? 0
    if (emi + other <= salary) continue
    const { year, month } = fromMonthIndex(firstMonth + i)
    return `${periodLabel(month, year)}: ${formatRupees(emi + other)} in EMIs${other > 0 ? ', with their other advances,' : ''} is more than the ${formatRupees(salary)} salary. Salary Payable would go below zero.`
  }
  return null
}

/** One history line, without who and when. */
export function eventText(e: AdvanceEvent): string {
  const to   = e.to_year && e.to_month ? periodLabel(e.to_month, e.to_year) : ''
  const from = e.from_year && e.from_month ? periodLabel(e.from_month, e.from_year) : ''
  const what = {
    skip:          `${from} skipped, ${formatRupees(e.amount)} moved to ${to}`,
    settle_salary: `Balance of ${formatRupees(e.amount)} moved to the ${to} salary`,
    paid_back:     `${formatRupees(e.amount)} paid back outside salary`,
    written_off:   `${formatRupees(e.amount)} written off`,
  }[e.kind]
  return e.note ? `${what}: ${e.note}` : what
}

/** What an employee sees of their own running advances, as one figure. */
export type MyAdvance = {
  amount: number
  balance: number
  emis_left: number
  next: { year: number; month: number; amount: number } | null
}

export function myAdvance(advances: readonly (AdvanceLedger & { amount: number })[]): MyAdvance | null {
  const running = advances.filter(a => a.status === 'running')
  if (running.length === 0) return null
  const due  = running.flatMap(a => a.emis.filter(e => e.state === 'upcoming'))
  const at   = (e: AdvanceEmi) => monthIndex(e.payroll_year, e.payroll_month)
  const first = Math.min(...due.map(at))
  return {
    amount:    running.reduce((sum, a) => sum + a.amount, 0),
    balance:   running.reduce((sum, a) => sum + a.balance, 0),
    emis_left: due.length,
    next: due.length === 0 ? null
      : { ...fromMonthIndex(first), amount: due.reduce((sum, e) => sum + (at(e) === first ? e.amount : 0), 0) },
  }
}
