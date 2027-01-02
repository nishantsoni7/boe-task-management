// Record what was paid to several people for one month: the rules behind
// POST /api/payroll/payments, kept apart from the request so they are testable.
//
// Records what was actually paid to several people for one month, on
// one payment date. It records; it does not send money, and it never touches the
// payroll engine. One person's payment is corrected on their payslip, through
// /api/payroll/settlement, which writes with the same recordPayment().
//
// Each payment carries the Salary Payable the admin was looking at. If it has
// changed since, that payment is not saved and the answer says so; the others are.

import { periodLockStateById, isLocked, LOCKED_PERIOD_MESSAGE } from './lockGuard'
import { computeSettlement, sameMoney, type SettlementResultInput } from './settlement'
import { ensureSettlement, fetchSettlementInputs, recordPayment } from './settlementStore'
import { rupees } from './payAndClose'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Svc = any

type Payment = { employee_id: string; amount_paid: number; expected_payable: number }

const isPayment = (p: unknown): p is Payment => {
  const x = p as Payment | null
  return typeof x?.employee_id === 'string'
    && Number.isFinite(x.amount_paid) && x.amount_paid >= 0
    && Number.isFinite(x.expected_payable)
}

const isDate = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d))

export async function recordPayments(
  svc: Svc,
  actorId: string,
  body: { payroll_period_id?: unknown; payment_date?: unknown; payments?: unknown } | null,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const periodId = body?.payroll_period_id
  const date     = body?.payment_date
  const payments = body?.payments
  if (typeof periodId !== 'string' || !periodId) return { status: 400, body: { error: 'payroll_period_id is required' } }
  if (!isDate(date)) return { status: 400, body: { error: 'Choose the payment date.' } }
  if (!Array.isArray(payments) || payments.length === 0 || !payments.every(isPayment)) {
    return { status: 400, body: { error: 'Each payment needs an amount of ₹0 or more.' } }
  }
  if (new Set(payments.map(p => p.employee_id)).size !== payments.length) {
    return { status: 400, body: { error: 'The same employee is listed twice.' } }
  }

  try {
    const lock = await periodLockStateById(svc, periodId)
    if (!lock.found)    return { status: 404, body: { error: 'Payroll period not found' } }
    if (isLocked(lock)) return { status: 422, body: { error: LOCKED_PERIOD_MESSAGE } }

    const [results, inputs, actorRow] = await Promise.all([
      svc.from('payroll_results')
        .select('employee_id, gross_salary, total_deductions, pending_adjustment_total, days_present')
        .eq('payroll_period_id', periodId),
      fetchSettlementInputs(svc, 'payroll_period_id', periodId),
      svc.from('users').select('full_name').eq('id', actorId).maybeSingle(),
    ])
    if (results.error) throw new Error(results.error.message)
    const payslips = new Map<string, SettlementResultInput>((results.data ?? []).map((r: SettlementResultInput & { employee_id: string }) => [r.employee_id, r]))
    const actor = { id: actorId, name: (actorRow.data?.full_name as string | null) ?? null }

    // Each person's payment is its own record, so one that fails never undoes the rest.
    const problems = (await Promise.all(payments.map(async (p): Promise<{ employee_id: string; message: string } | null> => {
      const problem = (message: string) => ({ employee_id: p.employee_id, message })
      const payslip = payslips.get(p.employee_id)
      if (!payslip) return problem('No payslip in this month.')
      const input = inputs.get(p.employee_id)
      const { salary_payable } = computeSettlement(payslip, input?.settlement ?? null, input?.credits ?? null)
      if (!sameMoney(salary_payable, p.expected_payable)) {
        return problem(`Not saved: Salary Payable changed to ${rupees(salary_payable)}. Check it and record again.`)
      }
      try {
        const settlement = await ensureSettlement(svc, periodId, p.employee_id)
        const row = await recordPayment(svc, settlement, { amount: p.amount_paid, date, remark: null }, actor, true)
        return row ? null : problem('Already recorded by someone else.')
      } catch (e) {
        console.error('[payroll/payments] one payment:', e)
        return problem('Could not be saved. Please try again.')
      }
    }))).filter(p => p != null)

    return { status: 200, body: { recorded: payments.length - problems.length, problems } }
  } catch (e) {
    console.error('[payroll/payments]', e)
    return { status: 500, body: { error: 'The payments could not be saved. Please try again.' } }
  }
}
