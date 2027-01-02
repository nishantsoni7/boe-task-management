// Salary advances: database reads, and how a refused write is answered.

import { NextResponse } from 'next/server'
import { fetchAllRows, unwrapPagedRows } from '@/lib/supabasePaging'
import { onlyParticipating, participatesInPayroll } from './participation'
import { advanceLedger, monthIndex, settledOutside, type AdvanceEmi, type AdvanceEvent, type AdvanceLedger } from './advances'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Svc = any

const EMI_COLS = 'id, advance_id, payroll_year, payroll_month, amount, status'
type EmiRow = AdvanceEmi & { advance_id: string }

export type AdvanceView = AdvanceLedger & {
  id: string
  employee_id: string
  /** False once payroll no longer runs for them, so no EMI will be deducted. */
  on_payroll: boolean
  /** Inactive, or off payroll. */
  has_left: boolean
  employee_name: string
  employee_code: string | null
  amount: number
  given_on: string
  reason: string
  /** Newest first. */
  history: (AdvanceEvent & { id: string; by: string })[]
}

/** What a payslip says about the advance behind one EMI. */
export type AdvanceEmiNote = {
  number: number
  of: number
  advance_amount: number
  given_on: string
  balance_after: number
}

/** The database functions raise P0001 with a sentence for the admin. Anything else stays in the server log. */
export function advanceFailure(where: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null
  if (e?.code === 'P0001' && e.message) return NextResponse.json({ error: e.message }, { status: 422 })
  console.error(`[payroll/advances] ${where}:`, error)
  return NextResponse.json({ error: 'The advance could not be saved. Please try again.' }, { status: 500 })
}

function byAdvance<T extends { advance_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const row of rows) out.set(row.advance_id, [...(out.get(row.advance_id) ?? []), row])
  return out
}

/** Every advance, or one employee's. */
export async function listAdvances(svc: Svc, employeeId?: string): Promise<{ advances: AdvanceView[]; latest_run: number }> {
  type AdvanceRow = {
    id: string; employee_id: string; amount: number; given_on: string; reason: string
    employee: { full_name: string; employee_code: string | null; is_active: boolean; payroll_active: boolean; is_deleted: boolean | null } | null
  }
  type EventRow = AdvanceEvent & { id: string; advance_id: string; actor: { full_name: string } | null }
  const own = <Q extends { eq(column: string, value: string): Q }>(q: Q, column: string): Q => (employeeId ? q.eq(column, employeeId) : q)

  const [advances, emis, events, periods] = await Promise.all([
    fetchAllRows<AdvanceRow>((from, to) => own(svc
      .from('salary_advances')
      .select('id, employee_id, amount, given_on, reason, employee:users!salary_advances_employee_id_fkey(full_name, employee_code, is_active, payroll_active, is_deleted)'), 'employee_id')
      .order('given_on', { ascending: false }).order('id').range(from, to)),
    fetchAllRows<EmiRow>((from, to) => own(svc
      .from('payroll_pending_adjustments').select(EMI_COLS)
      .not('advance_id', 'is', null), 'employee_id').order('id').range(from, to)),
    fetchAllRows<EventRow>((from, to) => own(svc
      .from('salary_advance_events')
      .select('id, advance_id, kind, amount, from_year, from_month, to_year, to_month, note, created_at, actor:users!salary_advance_events_created_by_fkey(full_name), advance:salary_advances!inner(employee_id)'), 'advance.employee_id')
      .order('created_at', { ascending: false }).order('id').range(from, to)),
    svc.from('payroll_periods').select('payroll_year, payroll_month').in('status', ['generated', 'locked']),
  ])
  if (periods.error) throw new Error(`listAdvances periods: ${periods.error.message}`)

  const latest_run = Math.max(-1, ...(periods.data as { payroll_year: number; payroll_month: number }[])
    .map(p => monthIndex(p.payroll_year, p.payroll_month)))
  const grouped = byAdvance(unwrapPagedRows('salary advance EMIs', emis))
  const history = byAdvance(unwrapPagedRows('salary advance history', events))

  return {
    latest_run,
    advances: unwrapPagedRows('salary advances', advances).map(a => ({
      id:            a.id,
      employee_id:   a.employee_id,
      on_payroll:    participatesInPayroll(a.employee),
      has_left:      !participatesInPayroll(a.employee) || a.employee?.is_active === false,
      employee_name: a.employee?.full_name ?? 'Unknown',
      employee_code: a.employee?.employee_code ?? null,
      amount:        Number(a.amount),
      given_on:      a.given_on,
      reason:        a.reason,
      history:       (history.get(a.id) ?? []).map(({ id, kind, amount, from_year, from_month, to_year, to_month, note, created_at, actor }) => (
        { id, kind, amount: Number(amount), from_year, from_month, to_year, to_month, note, created_at, by: actor?.full_name ?? 'Unknown' })),
      ...advanceLedger(Number(a.amount), grouped.get(a.id) ?? [], latest_run, settledOutside(history.get(a.id) ?? [])),
    })),
  }
}

export type PayrollPerson = { id: string; full_name: string; employee_code: string | null; monthly_salary: number | null }

/** Who an advance can be given to: the people payroll runs for. */
export async function listPayrollPeople(svc: Svc): Promise<PayrollPerson[]> {
  const { data, error } = await onlyParticipating(svc.from('users').select('id, full_name, employee_code, monthly_salary'))
    .or('is_deleted.eq.false,is_deleted.is.null')
    .order('full_name')
  if (error) throw new Error(`listPayrollPeople: ${error.message}`)
  return data ?? []
}

/** One note per EMI row on a payslip, by adjustment id. */
export async function fetchAdvanceEmiNotes(
  svc: Svc,
  rows: readonly { id: string; advance_id?: string | null }[],
): Promise<Map<string, AdvanceEmiNote>> {
  const notes = new Map<string, AdvanceEmiNote>()
  const ids = [...new Set(rows.flatMap(r => (r.advance_id ? [r.advance_id] : [])))]
  if (ids.length === 0) return notes

  const [advances, emis, events] = await Promise.all([
    svc.from('salary_advances').select('id, amount, given_on').in('id', ids),
    svc.from('payroll_pending_adjustments').select(EMI_COLS).in('advance_id', ids),
    svc.from('salary_advance_events').select('advance_id, kind, amount').in('advance_id', ids),
  ])
  if (advances.error) throw new Error(`fetchAdvanceEmiNotes: ${advances.error.message}`)
  if (emis.error)     throw new Error(`fetchAdvanceEmiNotes: ${emis.error.message}`)
  if (events.error)   throw new Error(`fetchAdvanceEmiNotes: ${events.error.message}`)

  const grouped = byAdvance(emis.data as EmiRow[])
  const history = byAdvance(events.data as { advance_id: string; kind: AdvanceEvent['kind']; amount: number }[])
  for (const a of advances.data as { id: string; amount: number; given_on: string }[]) {
    const ledger = advanceLedger(Number(a.amount), grouped.get(a.id) ?? [], -1, settledOutside(history.get(a.id) ?? []))
    for (const e of ledger.emis) {
      notes.set(e.id, {
        number: e.number, of: ledger.emis.length,
        advance_amount: Number(a.amount), given_on: a.given_on, balance_after: e.balance_after,
      })
    }
  }
  return notes
}
