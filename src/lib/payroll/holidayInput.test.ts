import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseHoliday } from './holidayInput'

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
