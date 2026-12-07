import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lockedRefusal, monthsTouched, parseHoliday, payrollWarning } from './holidayInput'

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

const NOV_GENERATED = { payroll_month: 11, payroll_year: 2026, status: 'generated' }
const OCT_LOCKED = { payroll_month: 10, payroll_year: 2026, status: 'locked' }
const DEC_DRAFT = { payroll_month: 12, payroll_year: 2026, status: 'draft' }

test('payroll warning: only for a generated month; a draft or a locked month says nothing here', () => {
  assert.equal(payrollWarning([]), null)
  assert.equal(payrollWarning([DEC_DRAFT, OCT_LOCKED]), null)
  assert.ok(payrollWarning([NOV_GENERATED, OCT_LOCKED])
    ?.startsWith('Payroll for November 2026 was generated before this change. Generate it again'))
})

test('a locked month refuses the change and names the month; generated and draft months do not', () => {
  assert.equal(lockedRefusal([]), null)
  assert.equal(lockedRefusal([NOV_GENERATED, DEC_DRAFT]), null)
  assert.ok(lockedRefusal([NOV_GENERATED, OCT_LOCKED])?.startsWith('Payroll for October 2026 is locked, so this holiday cannot be'))
  // A holiday moved between two locked months names both, oldest first.
  assert.ok(lockedRefusal([{ ...NOV_GENERATED, status: 'locked' }, OCT_LOCKED])
    ?.startsWith('Payroll for October 2026 and November 2026 is locked'))
})
