// Review passbook and month report: the pure half.
//
// customer_review_passbook() (20271001000000) returns every custom review with its dates and status, plus the
// BOE Credits ledger of the same people. This file works out, for each review, where its credit went.
//
// SALARY USE IS NOT STORED PER REVIEW. A payroll application spends a lump of a person's credits for one payroll
// month, so creditTrails() walks each person's ledger in time order and spends the OLDEST credits first. That is
// exact while people spend everything at each payroll, which is what every employee has done so far (every
// balance was 0 on 8 Dec 2026). The screens say "worked out, oldest credits first" where it matters.
//
// A take-back (reversal) of a review's credit takes that review's own credit. If it was already spent, the
// shortfall is owed and the person's next credits pay it back first ("Used to cover a take-back").

import { formatCredits, reviewMonthLabel, roundCredits } from '../boeCredits/ledger'
import { istDateOf } from '../istDate'
import { formatSubmissionDay, isOnHold, submissionStatusMeta, type CustomSubmissionStatus } from './customSubmissions'
import type { ReviewType } from './types'

// ─── The function's answer ────────────────────────────────────────────────────

export type PassbookReview = {
  id: string
  ref: string
  employee_id: string
  review_type: ReviewType
  published_on: string | null
  submitted_at: string
  status: CustomSubmissionStatus
  deleted_at: string | null
  hold_started_at: string | null
  hold_check_count: number
  hold_next_check_at: string | null
  credits_awarded: number | null
  rejection_reason: string | null
  /** Latest approval, from the history (kept even if the approval was later taken back). */
  approved_at: string | null
  rejected_at: string | null
}

export type LedgerRow = {
  id: string
  employee_id: string
  transaction_type: string
  credits: number
  source_type: string | null
  source_id: string | null
  payroll_period_id: string | null
  created_at: string
}

export type PayrollPeriod = { id: string; month: number; year: number }

export type Passbook = {
  scope: 'all' | 'self'
  people: { id: string; name: string }[]
  reviews: PassbookReview[]
  ledger: LedgerRow[]
  periods: PayrollPeriod[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN)

/** The function's answer, checked. Null for a shape this screen does not understand. */
export function parsePassbook(raw: unknown): Passbook | null {
  if (!isObj(raw) || (raw.scope !== 'all' && raw.scope !== 'self')) return null
  if (![raw.people, raw.reviews, raw.ledger, raw.periods].every(Array.isArray)) return null
  const people = (raw.people as unknown[]).filter(isObj).map(p => ({ id: String(p.id), name: String(p.name ?? 'Unnamed') }))
  const reviews: PassbookReview[] = []
  for (const r of raw.reviews as unknown[]) {
    if (!isObj(r) || !str(r.id) || !str(r.submitted_at) || !str(r.employee_id)) return null
    reviews.push({
      id: String(r.id),
      ref: String(r.ref ?? ''),
      employee_id: String(r.employee_id),
      review_type: r.review_type === 'image' ? 'image' : 'text',
      published_on: str(r.published_on),
      submitted_at: String(r.submitted_at),
      status: (r.status === 'approved' || r.status === 'rejected' ? r.status : 'pending_verification') as CustomSubmissionStatus,
      deleted_at: str(r.deleted_at),
      hold_started_at: str(r.hold_started_at),
      hold_check_count: Number.isFinite(num(r.hold_check_count)) ? num(r.hold_check_count) : 0,
      hold_next_check_at: str(r.hold_next_check_at),
      credits_awarded: r.credits_awarded == null ? null : num(r.credits_awarded),
      rejection_reason: str(r.rejection_reason),
      approved_at: str(r.approved_at),
      rejected_at: str(r.rejected_at),
    })
  }
  const ledger: LedgerRow[] = []
  for (const t of raw.ledger as unknown[]) {
    if (!isObj(t) || !str(t.id) || !str(t.employee_id) || !str(t.created_at) || !Number.isFinite(num(t.credits))) return null
    ledger.push({
      id: String(t.id),
      employee_id: String(t.employee_id),
      transaction_type: String(t.transaction_type ?? ''),
      credits: num(t.credits),
      source_type: str(t.source_type),
      source_id: str(t.source_id),
      payroll_period_id: str(t.payroll_period_id),
      created_at: String(t.created_at),
    })
  }
  const periods = (raw.periods as unknown[]).filter(isObj).map(p => ({ id: String(p.id), month: num(p.month), year: num(p.year) }))
  return { scope: raw.scope, people, reviews, ledger, periods }
}

// ─── Where each credit went ───────────────────────────────────────────────────

export type CreditUseKind = 'salary' | 'leave' | 'repaid' | 'lapsed' | 'adjusted'
export type CreditUse = { kind: CreditUseKind; credits: number; periodId: string | null; at: string }

/** One credit row that added credits (a review reward or a plus adjustment) and what became of it. */
export type CreditTrail = {
  txId: string
  employeeId: string
  /** The review it was earned for; null for an adjustment. */
  reviewId: string | null
  credits: number
  at: string
  uses: CreditUse[]
  /** Still in the wallet. */
  remaining: number
  /** Taken back while still in the wallet. */
  takenBack: number
  /** Taken back after it had been spent: owed, and recovered from later credits. */
  takenBackAfterSpent: number
  takenBackAt: string | null
}

const REVIEW_SOURCE = 'customer_review_custom_submission'
const SALARY_SOURCE = 'payroll_redemption'

/**
 * Every credit trail, and what each person still owes from take-backs of credits already spent.
 * Ties at one instant are processed plus-first, so credits returned by a reversed salary application can be
 * spent again by the new application written in the same moment.
 */
export function creditTrails(ledger: readonly LedgerRow[]): { trails: CreditTrail[]; owed: Map<string, number> } {
  const byId = new Map(ledger.map(t => [t.id, t]))
  const rows = [...ledger].sort((a, b) =>
    a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : b.credits - a.credits)
  const trails: CreditTrail[] = []
  const owed = new Map<string, number>()
  const lots = new Map<string, CreditTrail[]>()
  const spentBy = new Map<string, { trail: CreditTrail; use: CreditUse }[]>()

  for (const r of rows) {
    const amount = roundCredits(r.credits)
    if (amount === 0) continue
    const mine = lots.get(r.employee_id) ?? []
    lots.set(r.employee_id, mine)
    const target = r.transaction_type === 'reversal' && r.source_id ? byId.get(r.source_id) : undefined

    if (amount > 0 && target && target.credits < 0) {
      // A spend reversed (e.g. a salary application undone): the credits go back to the trails it took them from.
      let left = amount
      for (const s of [...(spentBy.get(target.id) ?? [])].reverse()) {
        if (left <= 0) break
        const give = roundCredits(Math.min(left, s.use.credits))
        s.use.credits = roundCredits(s.use.credits - give)
        s.trail.remaining = roundCredits(s.trail.remaining + give)
        s.trail.uses = s.trail.uses.filter(u => u.credits > 0)
        left = roundCredits(left - give)
      }
      continue
    }

    if (amount > 0) {
      const trail: CreditTrail = {
        txId: r.id, employeeId: r.employee_id,
        reviewId: r.source_type === REVIEW_SOURCE ? r.source_id : null,
        credits: amount, at: r.created_at, uses: [], remaining: amount,
        takenBack: 0, takenBackAfterSpent: 0, takenBackAt: null,
      }
      const debt = owed.get(r.employee_id) ?? 0
      if (debt > 0) {
        const pay = roundCredits(Math.min(debt, amount))
        trail.uses.push({ kind: 'repaid', credits: pay, periodId: null, at: r.created_at })
        trail.remaining = roundCredits(amount - pay)
        owed.set(r.employee_id, roundCredits(debt - pay))
      }
      trails.push(trail)
      mine.push(trail)
      continue
    }

    const need = -amount
    const own = target && target.credits > 0 ? mine.find(t => t.txId === target.id) : undefined
    if (own) {
      // A take-back of one review's credit: it takes that credit, whatever has happened to the others.
      const take = roundCredits(Math.min(own.remaining, need))
      own.remaining = roundCredits(own.remaining - take)
      own.takenBack = roundCredits(own.takenBack + take)
      const shortfall = roundCredits(need - take)
      own.takenBackAfterSpent = roundCredits(own.takenBackAfterSpent + shortfall)
      own.takenBackAt = r.created_at
      // Already spent: the balance pays it from whatever else is in the wallet, and only the rest is owed.
      let left = shortfall
      for (const t of mine) {
        if (left <= 0) break
        if (t === own || t.remaining <= 0) continue
        const give = roundCredits(Math.min(left, t.remaining))
        t.uses.push({ kind: 'repaid', credits: give, periodId: null, at: r.created_at })
        t.remaining = roundCredits(t.remaining - give)
        left = roundCredits(left - give)
      }
      if (left > 0) owed.set(r.employee_id, roundCredits((owed.get(r.employee_id) ?? 0) + left))
      continue
    }

    const kind: CreditUseKind = r.transaction_type === 'redemption'
      ? (r.source_type === SALARY_SOURCE ? 'salary' : 'leave')
      : r.transaction_type === 'review_month_lapse' ? 'lapsed' : 'adjusted'
    // shortcut: a lapse takes credits oldest-first, not that month's own credits; none has happened (8 Dec 2026).
    let left = need
    const spent: { trail: CreditTrail; use: CreditUse }[] = []
    for (const t of mine) {
      if (left <= 0) break
      if (t.remaining <= 0) continue
      const give = roundCredits(Math.min(left, t.remaining))
      const use: CreditUse = { kind, credits: give, periodId: kind === 'salary' ? r.payroll_period_id : null, at: r.created_at }
      t.uses.push(use)
      t.remaining = roundCredits(t.remaining - give)
      spent.push({ trail: t, use })
      left = roundCredits(left - give)
    }
    spentBy.set(r.id, spent)
  }
  return { trails, owed }
}

// ─── One line per review ──────────────────────────────────────────────────────

export type PassbookLine = {
  review: PassbookReview
  name: string
  statusLabel: string
  trail: CreditTrail | null
  earned: number
  /** Credits that went into a salary; with the payroll months (YYYY-MM) they went into. */
  paid: number
  salaryMonths: string[]
  inWallet: number
  takenBack: number
  where: string
}

/** "2026-11" for a payroll period. */
export function periodMonth(p: PayrollPeriod): string {
  return `${p.year}-${String(p.month).padStart(2, '0')}`
}

/** "12 Sep 2026" for an instant, in Asia/Kolkata; '' for none. */
export function passbookDay(instant: string | null): string {
  return instant ? formatSubmissionDay(istDateOf(instant)) : ''
}

function waitingText(r: PassbookReview): string {
  if (r.deleted_at) return 'Deleted'
  if (isOnHold(r)) return 'On hold: waiting for Google'
  if (r.status === 'pending_verification') return 'Waiting for approval'
  if (r.status === 'rejected') return 'Rejected · no credit'
  return 'Approved · no credit recorded'
}

/** Where a review's credit went, in words. */
export function whereItWent(r: PassbookReview, trail: CreditTrail | null, periods: ReadonlyMap<string, PayrollPeriod>): string {
  if (!trail) return waitingText(r)
  const parts: { text: string; credits: number }[] = []
  const salary = new Map<string, number>()
  for (const u of trail.uses) {
    if (u.kind === 'salary') {
      const p = u.periodId ? periods.get(u.periodId) : undefined
      const label = p ? `${reviewMonthLabel(periodMonth(p))} salary` : 'Salary'
      salary.set(label, roundCredits((salary.get(label) ?? 0) + u.credits))
    }
  }
  for (const [text, credits] of salary) parts.push({ text, credits })
  const sum = (k: CreditUseKind) => roundCredits(trail.uses.filter(u => u.kind === k).reduce((a, u) => a + u.credits, 0))
  if (sum('leave') > 0) parts.push({ text: 'Used for leave', credits: sum('leave') })
  if (sum('repaid') > 0) parts.push({ text: 'Used to cover a take-back', credits: sum('repaid') })
  if (sum('lapsed') > 0) parts.push({ text: 'Expired with a closed month', credits: sum('lapsed') })
  if (sum('adjusted') > 0) parts.push({ text: 'Removed by an adjustment', credits: sum('adjusted') })
  if (trail.remaining > 0) parts.push({ text: 'In wallet', credits: trail.remaining })
  if (trail.takenBack > 0) parts.push({ text: 'Taken back', credits: trail.takenBack })
  if (trail.takenBackAfterSpent > 0) parts.push({ text: 'Taken back after it was paid, covered by other credits', credits: trail.takenBackAfterSpent })
  if (parts.length === 0) return 'Nothing left'
  if (parts.length === 1) return parts[0].text
  return parts.map(p => `${formatCredits(p.credits)}: ${p.text}`).join(' · ')
}

/** Every review as a passbook line, oldest first. */
export function passbookLines(pb: Passbook): PassbookLine[] {
  const { trails } = creditTrails(pb.ledger)
  const byReview = new Map<string, CreditTrail>()
  for (const t of trails) if (t.reviewId) byReview.set(t.reviewId, t)
  const periods = new Map(pb.periods.map(p => [p.id, p]))
  const names = new Map(pb.people.map(p => [p.id, p.name]))
  return pb.reviews.map(review => {
    const trail = byReview.get(review.id) ?? null
    const salaryUses = trail ? trail.uses.filter(u => u.kind === 'salary') : []
    const months = [...new Set(salaryUses.map(u => (u.periodId && periods.get(u.periodId)) || null).filter((p): p is PayrollPeriod => p != null).map(periodMonth))].sort()
    return {
      review,
      name: names.get(review.employee_id) ?? 'Unnamed',
      statusLabel: review.deleted_at ? 'Deleted' : submissionStatusMeta(review).label,
      trail,
      earned: trail?.credits ?? 0,
      paid: roundCredits(salaryUses.reduce((a, u) => a + u.credits, 0)),
      salaryMonths: months,
      inWallet: trail?.remaining ?? 0,
      takenBack: trail ? roundCredits(trail.takenBack + trail.takenBackAfterSpent) : 0,
      where: whereItWent(review, trail, periods),
    }
  })
}

// ─── The month table ──────────────────────────────────────────────────────────

/** Which date puts a review in a month: when it was sent, when it was approved, or the salary that paid it. */
export type MonthBasis = 'sent' | 'approved' | 'salary'

export const MONTH_BASIS_LABELS: Record<MonthBasis, string> = {
  sent: 'Sent in the month',
  approved: 'Approved in the month',
  salary: 'Paid in that month’s salary',
}

const istMonth = (instant: string) => istDateOf(instant).slice(0, 7)

function monthsOf(line: PassbookLine, basis: MonthBasis): string[] {
  if (basis === 'salary') return line.salaryMonths
  if (line.review.deleted_at) return []
  if (basis === 'sent') return [istMonth(line.review.submitted_at)]
  return line.review.approved_at ? [istMonth(line.review.approved_at)] : []
}

/** The months that have something for this basis, newest first. */
export function monthOptions(lines: readonly PassbookLine[], basis: MonthBasis): string[] {
  return [...new Set(lines.flatMap(l => monthsOf(l, basis)))].sort().reverse()
}

export type MonthRow = {
  employeeId: string
  name: string
  reviews: number
  waiting: number
  onHold: number
  approved: number
  rejected: number
  earned: number
  paid: number
  inWallet: number
  takenBack: number
  lines: PassbookLine[]
}

const emptyRow = (employeeId: string, name: string): MonthRow => ({
  employeeId, name, reviews: 0, waiting: 0, onHold: 0, approved: 0, rejected: 0, earned: 0, paid: 0, inWallet: 0, takenBack: 0, lines: [],
})

function add(row: MonthRow, l: PassbookLine, paid: number) {
  row.reviews += 1
  if (isOnHold(l.review)) row.onHold += 1
  else if (l.review.deleted_at == null && l.review.status === 'pending_verification') row.waiting += 1
  if (l.review.deleted_at == null && l.review.status === 'approved') row.approved += 1
  if (l.review.deleted_at == null && l.review.status === 'rejected') row.rejected += 1
  row.earned = roundCredits(row.earned + l.earned)
  row.paid = roundCredits(row.paid + paid)
  row.inWallet = roundCredits(row.inWallet + l.inWallet)
  row.takenBack = roundCredits(row.takenBack + l.takenBack)
  row.lines.push(l)
}

/**
 * One row per person for a month, and the total. For the salary basis, "paid" is what that month's salary
 * took; for the other two it is everything those reviews' credits paid, in any salary.
 */
export function monthTable(lines: readonly PassbookLine[], basis: MonthBasis, month: string, periods: readonly PayrollPeriod[]): { rows: MonthRow[]; total: MonthRow } {
  const monthPeriods = new Set(periods.filter(p => periodMonth(p) === month).map(p => p.id))
  const rows = new Map<string, MonthRow>()
  const total = emptyRow('', 'Total')
  for (const l of lines) {
    if (!monthsOf(l, basis).includes(month)) continue
    const paid = basis === 'salary'
      ? roundCredits((l.trail?.uses ?? []).filter(u => u.kind === 'salary' && u.periodId != null && monthPeriods.has(u.periodId)).reduce((a, u) => a + u.credits, 0))
      : l.paid
    const row = rows.get(l.review.employee_id) ?? emptyRow(l.review.employee_id, l.name)
    rows.set(l.review.employee_id, row)
    add(row, l, paid)
    add(total, l, paid)
  }
  return { rows: [...rows.values()].sort((a, b) => b.reviews - a.reviews || a.name.localeCompare(b.name)), total }
}
