/**
 * Every salary screen ends at the payslip's Salary Payable, under the saved rules.
 *
 *   npm run test:file -- src/lib/payroll/salaryPayableEverywhere.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { periodsMissingAdjustments } from '@/app/api/payroll/periods/route'
import { guideFor } from '@/app/payroll/how-it-works/guideContent'
import { buildGroundingDocument } from './askGrounding'
import { payrollAttention } from './periodActions'
import { ruleNumbers, STANDARD_RULE_NUMBERS, RULE_CARDS, rulesContent } from './rules'
import { DEFAULT_PAYROLL_SETTINGS } from './settings'
import { fetchPreviewContext } from './settingsStore'
import { computeSettlement, listFigures } from './settlement'
import { fetchSettlementInputs, previewSettlement } from './settlementStore'
import { adjustmentScope } from './store'

/** Answers each table with its rows, applying .eq/.lt-style filters it understands. */
function fakeDb(tables: Record<string, Record<string, unknown>[]>, failing?: string) {
  const from = (table: string) => {
    let rows = tables[table] ?? []
    const answer = () => (table === failing ? { data: null, error: { message: 'down' } } : { data: rows, error: null })
    const q: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown) => Promise.resolve(answer()).then(ok),
      eq: (c: string, v: unknown) => { rows = rows.filter(r => r[c] === v); return q },
      maybeSingle: async () => ({ ...answer(), data: table === failing ? null : rows[0] ?? null }),
    }
    for (const m of ['select', 'is', 'or', 'order', 'limit', 'neq', 'lt', 'lte', 'in']) q[m] = () => q
    return q
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { from } as any
}

const result = { gross_salary: 26_000, total_deductions: 1_000, pending_adjustment_total: -2_500, days_present: 24 }

describe('the list figure is the payslip figure', () => {
  test('previous balance, adjustments and BOE Credits are all in it, and the row adds up', () => {
    const f = listFigures(computeSettlement(
      result,
      { carry_forward_amount: -1_000, amount_paid: null },
      { credits_used: 5, credit_value_snapshot: 100, credit_amount_snapshot: 500 },
    ))
    assert.deepEqual(f, { total_adjustments: -3_000, salary_payable: 22_000 })
    assert.equal(result.gross_salary - result.total_deductions + f.total_adjustments, f.salary_payable)
  })

  test('inputs are keyed by employee for a period, and by period for an employee', async () => {
    const db = fakeDb({
      payroll_settlements: [{ employee_id: 'a', payroll_period_id: 'p1', carry_forward_amount: 700, amount_paid: null }],
      boe_credit_payroll_applications: [{ employee_id: 'b', payroll_period_id: 'p1', credits_used: 1, credit_value_snapshot: 50, credit_amount_snapshot: 50 }],
    })
    const byEmployee = await fetchSettlementInputs(db, 'payroll_period_id', 'p1')
    assert.equal(byEmployee.get('a')?.settlement?.carry_forward_amount, 700)
    assert.equal(byEmployee.get('b')?.settlement, null)
    assert.equal(byEmployee.get('b')?.credits?.credit_amount_snapshot, 50)
    assert.deepEqual([...(await fetchSettlementInputs(db, 'employee_id', 'a')).keys()], ['p1'])
  })

  test('a failed read is an error, never a list without balances', async () => {
    for (const table of ['payroll_settlements', 'boe_credit_payroll_applications']) {
      await assert.rejects(fetchSettlementInputs(fakeDb({}, table), 'payroll_period_id', 'p1'), /down/)
    }
  })
})

describe('the preview', () => {
  const november = {
    payroll_periods: [{ id: 'nov', payroll_month: 11, payroll_year: 2026, status: 'generated' }],
    payroll_results: [{ ...result, employee_id: 'a', payroll_period_id: 'nov' }],
    payroll_settlements: [{ employee_id: 'a', payroll_period_id: 'nov', carry_forward_amount: 0, amount_paid: 22_000 }],
  }

  test('a month not generated yet brings forward what last month left', async () => {
    const settle = await previewSettlement(fakeDb(november), { periodId: null, month: 12, year: 2026, monthEnded: true })
    assert.equal(settle('a', result).carry_forward, 500)
    assert.equal(settle('a', result).salary_payable, 23_000)
    assert.equal(settle('somebody-new', result).carry_forward, 0)
  })

  test('a month still running brings nothing forward', async () => {
    const settle = await previewSettlement(fakeDb(november), { periodId: null, month: 12, year: 2026, monthEnded: false })
    assert.equal(settle('a', result).carry_forward, 0)
  })

  test('a generated month uses the balance already on the payslip', async () => {
    const settle = await previewSettlement(fakeDb(november), { periodId: 'nov', month: 11, year: 2026, monthEnded: true })
    assert.equal(settle('a', { ...result, pending_adjustment_total: 0 }).salary_payable, 25_000)
  })

  test('adjustments stay in the preview after the month is generated', () => {
    assert.doesNotMatch(adjustmentScope(null, 12, 2026), /applied\./)
    assert.match(adjustmentScope('p1', 12, 2026), /status\.eq\.applied,applied_in_period_id\.eq\.p1/)
    assert.match(adjustmentScope('p1', 12, 2026), /status\.eq\.pending,applied_in_period_id\.is\.null,payroll_year\.eq\.2026,payroll_month\.eq\.12/)
  })

  test('the saved rules apply, and a generated month keeps its own', async () => {
    const saved  = { ...DEFAULT_PAYROLL_SETTINGS, threshold_present_with_shortfall_hours: 4 }
    const active = { payroll_settings: [{ id: 's', settings: saved, created_at: '', created_by: null }] }
    const fresh  = await fetchPreviewContext(fakeDb(active), 12, 2026)
    assert.equal(fresh.settings.threshold_present_with_shortfall_hours, 4)
    assert.equal(fresh.periodId, null)

    const pinned = { id: 'p1', payroll_month: 12, payroll_year: 2026, status: 'generated', settings_snapshot: DEFAULT_PAYROLL_SETTINGS }
    const done   = await fetchPreviewContext(fakeDb({ ...active, payroll_periods: [pinned] }), 12, 2026)
    assert.equal(done.settings.threshold_present_with_shortfall_hours, 5)
    await assert.rejects(fetchPreviewContext(fakeDb(active, 'payroll_periods'), 12, 2026), /down/)
  })

  test('the list and the detail behind it resolve all of this the same way', () => {
    for (const path of ['monthly-review/route.ts', 'monthly-review/detail/route.ts']) {
      const src = readFileSync(`src/app/api/payroll/${path}`, 'utf8')
      for (const shared of [/fetchPreviewContext\(svc, month, year\)/, /adjustmentScope\(context\.periodId, month, year\)/, /previewSettlement\(svc,/]) {
        assert.match(src, shared, path)
      }
    }
    assert.match(readFileSync('src/app/api/payroll/monthly-review/detail/route.ts', 'utf8'), /corrections, context\.settings, redemptions/)
  })
})

describe('an adjustment added after generation', () => {
  const periods = [{ id: 'nov', payroll_month: 11, payroll_year: 2026 }, { id: 'oct', payroll_month: 10, payroll_year: 2026 }]
  const results = [{ payroll_period_id: 'nov', employee_id: 'a' }, { payroll_period_id: 'oct', employee_id: 'a' }]
  const missing = (employee_id: string, payroll_month: number | null) =>
    [...periodsMissingAdjustments(periods, results, [{ employee_id, payroll_month, payroll_year: 2026 }])]

  test('marks that month only, and only for somebody who already has a payslip', () => {
    assert.deepEqual(missing('a', 11), ['nov'])
    assert.deepEqual(missing('no-payslip', 11), [])
    assert.deepEqual(missing('a', 12), [])
    assert.deepEqual(missing('a', null), [])
  })

  test('the reason is said, and the way back for a locked month is kept', () => {
    const open = payrollAttention({ status: 'generated', outOfDate: true, adjustmentsWaiting: true, reopened: false })
    assert.match(open!.body, /adjustment was added/)
    assert.equal(open!.action, 'regenerate')
    const locked = payrollAttention({ status: 'locked', outOfDate: true, adjustmentsWaiting: true, reopened: false })
    assert.match(locked!.body, /adjustment/)
    assert.equal(locked!.action, 'unlock')
  })
})

describe('How Payroll Works states the saved rules', () => {
  const saved = ruleNumbers({ ...DEFAULT_PAYROLL_SETTINGS, threshold_present_with_shortfall_hours: 4 })

  test('a changed limit reaches every place that states it', () => {
    const guide = guideFor(saved)
    assert.match(guide.ATTENDANCE_STATES.find(s => s.classification === 'half_day')!.meaning, /2–4 effective/)
    assert.match(guide.PARAMETERS.find(p => p.rule === 'Half day')!.condition, /2–4 effective/)
    assert.match(guide.RULE_CARDS.find(c => c.key === 'present_with_shortfall')!.body, /4–7\.5 effective/)
    assert.match(buildGroundingDocument(saved), /2–4 effective hours/)
    assert.doesNotMatch(JSON.stringify(guide), /2–5 effective|5–7\.5/)
  })

  test('the default settings say exactly what the built-in constants say', () => {
    assert.deepEqual(rulesContent(ruleNumbers(DEFAULT_PAYROLL_SETTINGS)), rulesContent(STANDARD_RULE_NUMBERS))
    assert.ok(RULE_CARDS.length > 0)
  })

  test('any number of paid-leave bands is described', () => {
    for (const tiers of [[{ min_days_present: 0, leave: 0 }], [{ min_days_present: 20, leave: 2 }]]) {
      assert.doesNotMatch(JSON.stringify(guideFor({ ...saved, PAID_LEAVE_TIERS: tiers })), /undefined|NaN/)
    }
  })

  test('the employee route returns the numbers alone', () => {
    const src = readFileSync('src/app/api/payroll/rules/route.ts', 'utf8')
    assert.match(src, /if \(!caller\) return UNAUTHORIZED\(\)/)
    assert.match(src, /NextResponse\.json\(ruleNumbers\(settings\)\)/)
  })
})
