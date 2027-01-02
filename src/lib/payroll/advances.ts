// A salary advance and its monthly EMIs, worked out from the EMI rows.
//
// Pure. An EMI is a payroll_pending_adjustments row with an advance_id; nothing
// here is stored, so the ledger and the payslip cannot disagree.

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

export type AdvanceLedger = {
  status: 'running' | 'closed' | 'cancelled'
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

/** `latestRun` is the month index of the newest generated salary month, when the caller knows it. */
export function advanceLedger(amount: number, rows: readonly AdvanceEmi[], latestRun = -1): AdvanceLedger {
  const at = (e: AdvanceEmi) => monthIndex(e.payroll_year, e.payroll_month)
  const live = rows.filter(e => e.status !== 'cancelled').sort((a, b) => at(a) - at(b))
  if (live.length === 0) return { status: 'cancelled', recovered: 0, balance: 0, emis: [] }

  const closedThrough = Math.max(latestRun, ...live.filter(e => e.status === 'applied').map(at))
  let left = amount
  const emis = live.map((e, i): ScheduledEmi => {
    const state: EmiState =
      e.status === 'applied' ? 'deducted' : at(e) <= closedThrough ? 'not_deducted' : 'upcoming'
    if (state !== 'not_deducted') left -= Number(e.amount)
    return { ...e, amount: Number(e.amount), number: i + 1, state, balance_after: left }
  })

  const recovered = emis.reduce((sum, e) => sum + (e.state === 'deducted' ? e.amount : 0), 0)
  return { status: recovered >= amount ? 'closed' : 'running', recovered, balance: amount - recovered, emis }
}
