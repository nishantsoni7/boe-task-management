import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthsTouched, parseHoliday, payrollWarning } from './holidayInput'

const ok = (body: Record<string, unknown>) => {
  const r = parseHoliday(body)
  assert.ok('row' in r, JSON.stringify(r))
  return r.row
}
const refused = (body: Record<string, unknown> | null) => {
  const r = parseHoliday(body)
  assert.ok('error' in r, JSON.stringify(r))
  return r.error
}

test('a full-day holiday: name trimmed, type defaults to full_day, no session', () => {
  assert.deepEqual(ok({ holiday_date: '2026-12-25', holiday_name: '  Christmas ' }), {
    holiday_date: '2026-12-25', description: 'Christmas', holiday_type: 'full_day', half_session: null,
  })
})

test('a half-day holiday keeps its session and is refused without one', () => {
  const body = { holiday_date: '2026-11-08', holiday_name: 'Diwali eve', holiday_type: 'half_day' }
  assert.equal(ok({ ...body, half_session: 'second_half' }).half_session, 'second_half')
  assert.match(refused(body), /First Half or Second Half/)
  assert.match(refused({ ...body, half_session: 'evening' }), /First Half or Second Half/)
})

test('refused: no body, no name, a bad date, an unknown type, a session on a full day', () => {
  assert.match(refused(null), /required/)
  assert.match(refused({ holiday_date: '2026-12-25', holiday_name: '   ' }), /required/)
  assert.match(refused({ holiday_date: '25-12-2026', holiday_name: 'X' }), /YYYY-MM-DD/)
  assert.match(refused({ holiday_date: '2026-12-25', holiday_name: 'X', holiday_type: 'quarter' }), /full_day or half_day/)
  assert.match(refused({ holiday_date: '2026-12-25', holiday_name: 'X', half_session: 'first_half' }), /cannot have/)
})

const day = (holiday_date: string, half: 'first_half' | 'second_half' | null = null) =>
  ({ holiday_date, holiday_type: half ? 'half_day' as const : 'full_day' as const, half_session: half })

test('months touched: a new or deleted holiday touches its month, a moved one touches both, a renamed one none', () => {
  assert.deepEqual(monthsTouched(null, day('2026-11-08')), ['2026-11'])
  assert.deepEqual(monthsTouched(day('2026-11-08'), null), ['2026-11'])
  assert.deepEqual(monthsTouched(day('2026-11-30'), day('2026-12-01')), ['2026-11', '2026-12'])
  assert.deepEqual(monthsTouched(day('2026-11-08'), day('2026-11-09')), ['2026-11'])
  assert.deepEqual(monthsTouched(day('2026-11-08'), day('2026-11-08', 'first_half')), ['2026-11'])
  assert.deepEqual(monthsTouched(day('2026-11-08'), day('2026-11-08')), [])
})

test('payroll warning: nothing for a draft month, generate again for a generated one, no change for a locked one', () => {
  assert.equal(payrollWarning([]), null)
  assert.equal(payrollWarning([{ payroll_month: 12, payroll_year: 2026, status: 'draft' }]), null)
  const generated = payrollWarning([{ payroll_month: 11, payroll_year: 2026, status: 'generated' }])
  assert.match(generated ?? '', /^Payroll for November 2026 was generated before this change\. Generate it again/)
  const both = payrollWarning([
    { payroll_month: 11, payroll_year: 2026, status: 'generated' },
    { payroll_month: 10, payroll_year: 2026, status: 'locked' },
  ])
  assert.match(both ?? '', /^Payroll for October 2026 is locked.* Payroll for November 2026 was generated/)
})
