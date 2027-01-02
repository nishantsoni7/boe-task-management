/** Pay and close: recording a month's payments together, and what each one leaves behind. */

import { describe, test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { MemorySupabase } from '@/lib/attendance/testing/memorySupabase'
import { recordPayments } from './recordPayments'
import { defaultAmount, nextMonthOf, parseAmount, paymentResult, rupees } from './payAndClose'

let db: MemorySupabase
const slip = (employee_id: string, gross: number, deductions = 0) => ({
  id: `r-${employee_id}`, payroll_period_id: 'nov', employee_id,
  gross_salary: gross, total_deductions: deductions, pending_adjustment_total: 0, days_present: 20,
})
const settled = (employee_id: string, more: Record<string, unknown> = {}) => ({
  id: `s-${employee_id}`, payroll_period_id: 'nov', employee_id,
  proposed_carry_forward: 0, carry_forward_amount: 0, carry_forward_is_manual: false, amount_paid: null, payment_date: null, ...more,
})
const row = (id: string) => db.rows('payroll_settlements').find(s => s.employee_id === id)
const pay = (payments: unknown, more: Record<string, unknown> = {}) =>
  recordPayments(db, 'admin', { payroll_period_id: 'nov', payment_date: '2026-12-05', payments, ...more })
const one = (employee_id: string, amount_paid: number, expected_payable = amount_paid) => ({ employee_id, amount_paid, expected_payable })

beforeEach(() => {
  db = new MemorySupabase({
    users: [{ id: 'admin', full_name: 'Admin' }],
    payroll_periods: [{ id: 'nov', payroll_month: 11, payroll_year: 2026, status: 'generated' }],
    payroll_results: [slip('a', 22_000), slip('b', 25_000, 500), slip('c', 30_000)],
    // b was owed ₹1,000 from October; c has no settlement row yet.
    payroll_settlements: [settled('a'), settled('b', { carry_forward_amount: 1_000 })],
    boe_credit_payroll_applications: [], payroll_settlement_events: [],
  })
})

describe('recordPayments', () => {
  test('records everyone with one date, previous balance included, and logs each payment', async () => {
    const r = await pay([one('a', 22_000), one('b', 25_500), one('c', 28_000, 30_000)])
    assert.deepEqual(r, { status: 200, body: { recorded: 3, problems: [] } })
    assert.deepEqual(['a', 'b', 'c'].map(id => row(id)!.amount_paid), [22_000, 25_500, 28_000])
    assert.ok(db.rows('payroll_settlements').every(s => s.payment_date === '2026-12-05' && s.payment_recorded_by === 'admin'))
    assert.deepEqual(db.rows('payroll_settlement_events').map(e => [e.event, e.actor_name]), Array(3).fill(['payment_recorded', 'Admin']))
  })

  test('₹0 is a recorded payment', async () => {
    assert.equal((await pay([one('a', 0, 22_000)])).body.recorded, 1)
    assert.equal(row('a')!.amount_paid, 0)
  })

  test('a salary that changed since is not saved, and the others are', async () => {
    const r = await pay([one('a', 22_000), one('b', 24_500)])
    assert.equal(r.body.recorded, 1)
    assert.match(JSON.stringify(r.body.problems), /"b".*changed to ₹25,500/)
    assert.equal(row('b')!.amount_paid, null)
  })

  test('a payment already recorded is never overwritten from the list', async () => {
    row('a')!.amount_paid = 20_000
    const r = await pay([one('a', 22_000)])
    assert.equal(r.body.recorded, 0)
    assert.equal(row('a')!.amount_paid, 20_000)
    assert.equal(db.rows('payroll_settlement_events').length, 0)
  })

  test('someone with no payslip in the month is refused', async () => {
    assert.match(JSON.stringify((await pay([one('zz', 100)])).body.problems), /No payslip/)
    assert.equal(row('zz'), undefined)
  })

  test('a closed month takes no payment', async () => {
    db.rows('payroll_periods')[0].status = 'locked'
    assert.equal((await pay([one('a', 22_000)])).status, 422)
    assert.equal(row('a')!.amount_paid, null)
  })

  test('bad input is refused before anything is written', async () => {
    for (const r of [
      await pay([]), await pay('x'), await pay([null]), await pay([one('a', -1, 22_000)]), await pay([{ ...one('a', 1), amount_paid: '22000' }]),
      await pay([one('a', 22_000), one('a', 22_000)]),
      await pay([one('a', 22_000)], { payment_date: '' }), await pay([one('a', 22_000)], { payment_date: '2026-13-45' }),
      await pay([one('a', 22_000)], { payroll_period_id: undefined }), await recordPayments(db, 'admin', null),
    ]) assert.equal(r.status, 400)
    assert.equal(row('a')!.amount_paid, null)
    assert.equal((await pay([one('a', 1)], { payroll_period_id: 'none' })).status, 404)
  })
})

describe('what the list says', () => {
  const dec = { label: 'December', generated: false }

  test('the balance a payment leaves, and where it goes', () => {
    assert.equal(paymentResult(20_000, 20_000, dec).text, 'Paid in full')
    assert.equal(paymentResult(20_000, 18_000, dec).text, '₹2,000 goes to December')
    assert.equal(paymentResult(20_000, 20_500, dec).text, '₹500 to recover in December')
    assert.equal(paymentResult(-500, 0, dec).text, '₹500 to recover in December')
    assert.equal(paymentResult(0, 0, dec).text, 'Nothing to pay')
    assert.equal(paymentResult(21_333.53, 21_333.53, dec).tone, 'good')
  })

  test('a next month already generated is never promised the balance', () => {
    const generated = { label: 'December', generated: true }
    assert.equal(paymentResult(20_000, 18_000, generated).text, '₹2,000 still owed')
    assert.equal(paymentResult(20_000, 20_500, generated).text, '₹500 to recover')
  })

  test('the next month is the next payroll run, across a year end and a gap', () => {
    const p = (payroll_month: number, payroll_year: number, status = 'generated') => ({ payroll_month, payroll_year, status })
    assert.deepEqual(nextMonthOf([p(11, 2026)], 11, 2026), { label: 'December', generated: false })
    assert.deepEqual(nextMonthOf([p(11, 2026), p(12, 2026, 'draft')], 11, 2026), { label: 'December', generated: false })
    assert.deepEqual(nextMonthOf([p(2, 2027), p(1, 2027), p(12, 2026)], 12, 2026), { label: 'January', generated: true })
    assert.deepEqual(nextMonthOf([p(12, 2026)], 12, 2026), { label: 'January', generated: false })
    assert.deepEqual(nextMonthOf([p(5, 2026), p(7, 2026)], 5, 2026), { label: 'July', generated: true })
  })

  test('amounts: what a row starts with, and what is accepted', () => {
    assert.equal(defaultAmount(21_333.529999), '21333.53')
    assert.equal(defaultAmount(-500), '0')
    assert.deepEqual(['22000', '0', '10.5', '', ' ', '-1', 'abc'].map(parseAmount), [22_000, 0, 10.5, null, null, null, null])
    assert.equal(rupees(-1_234.5), '−₹1,234.5')
  })
})
