import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askWords, awaySpan, clock12, datedWhenWords, durationWords, isOverdue, missedWords, sentWords, whenWords } from './requestWords'

const shift = { scheduled_in_minutes: 600, scheduled_out_minutes: 1110 }
const base = {
  request_type: 'early_departure' as const, start_date: '2026-12-30', end_date: '2026-12-30',
  expected_arrival_time: null, departure_time: '14:03:00', return_time: null, half_session: null, work_kind: null,
}
const today = '2026-12-30'

test('an early departure in plain words', () => {
  assert.equal(askWords(base, today), 'Wants to leave early')
  assert.equal(whenWords(base, today), 'Today at 2:03 pm')
  assert.equal(datedWhenWords(base), 'Wed 30 Dec at 2:03 pm')
  assert.equal(missedWords(base, shift), '4 h 27 min of the shift')
  assert.deepEqual(awaySpan(base, shift), { from: 843, to: 1110 })
})

test('the other types, and a day that has passed', () => {
  const late = { ...base, request_type: 'late_arrival' as const, departure_time: null, expected_arrival_time: '11:14' }
  assert.equal(whenWords(late, today), 'Today around 11:14 am')
  assert.equal(missedWords(late, shift), '1 h 14 min of the shift')
  assert.equal(missedWords({ ...late, expected_arrival_time: null }, shift), null)
  assert.equal(askWords({ ...late, start_date: '2026-12-29' }, today), 'Came late')
  assert.equal(whenWords({ ...base, request_type: 'time_out', departure_time: '13:00', return_time: '14:30' }, today), 'Today, 1:00 pm to 2:30 pm')
  assert.equal(whenWords({ ...base, request_type: 'half_day', half_session: 'first_half', start_date: '2026-12-31' }, today), 'Tomorrow, first half')
  const leave = { ...base, request_type: 'full_day_leave' as const, start_date: '2027-01-04', end_date: '2027-01-06' }
  assert.equal(whenWords(leave, today), 'Mon 4 Jan to Wed 6 Jan')
  assert.equal(missedWords(leave, null), '3 days')
})

test('clock and duration edges', () => {
  assert.equal(clock12(0), '12:00 am')
  assert.equal(clock12(720), '12:00 pm')
  assert.equal(durationWords(60), '1 h')
  assert.equal(durationWords(45), '45 min')
  assert.equal(durationWords(0), '0 min')
})

test('when it was sent, against the shift', () => {
  const sent = (submitted_at: string, informed_before_shift: boolean, original_submitted_at = submitted_at) =>
    sentWords({ submitted_at, original_submitted_at, informed_before_shift, start_date: today, shift_start_at: '2026-12-30T04:30:00Z' })
  assert.equal(sent('2026-12-29T18:33:00Z', true), 'Sent 12:03 am, 9 h 57 min before the shift')
  assert.equal(sent('2026-12-30T06:03:00Z', false), 'Sent 11:33 am, 1 h 33 min after the shift started')
  assert.equal(sent('2026-12-28T13:00:00Z', true), 'Sent Mon 28 Dec, 6:30 pm, before the day')
  assert.equal(sent('2026-12-31T05:00:00Z', false), 'Sent Thu 31 Dec, 10:30 am, after the day had passed')
  // A correction keeps the notice its first version gave.
  assert.equal(sent('2026-12-30T06:03:00Z', true, '2026-12-29T18:33:00Z'), 'Sent 12:03 am, 9 h 57 min before the shift')
})

test('overdue is a pending request whose last day is over', () => {
  assert.equal(isOverdue({ status: 'pending', end_date: '2026-12-29' }, today), true)
  assert.equal(isOverdue({ status: 'pending', end_date: today }, today), false)
  assert.equal(isOverdue({ status: 'approved', end_date: '2026-12-29' }, today), false)
})
