/**
 * One day seen by both attendance machines (owner, 2026-12-07): the earliest
 * punch-in and the latest punch-out of the two, by the machine's own rules.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinDay, joinUploadWithMachineDay } from './bothMachines'

// IST 10:05 is 04:35 UTC, and so on.
const at = (hhmm: string) => `2026-12-07T${hhmm}:00.000Z`
const day = (inAt: string | null, outAt: string | null, direction_source: unknown = 'confirmed') => ({
  check_in_at: inAt, check_out_at: outAt, direction_source,
})

test('the earliest punch-in and the latest punch-out win, whichever machine holds them', () => {
  const joined = joinDay(day(at('04:35'), at('13:00')), day(at('04:32'), at('12:50')))
  assert.deepEqual(joined, {
    check_in_at: at('04:32'), check_out_at: at('13:00'), status: 'present', direction_source: 'confirmed',
  })
  // The order of the two readings does not matter.
  assert.deepEqual(joinDay(day(at('04:32'), at('12:50')), day(at('04:35'), at('13:00'))), joined)
})

test('an arrival on one machine and a departure on the other make a full, confirmed day', () => {
  const joined = joinDay(day(at('04:35'), null, 'inferred'), day(null, at('13:00'), 'inferred'))
  assert.deepEqual(joined, {
    check_in_at: at('04:35'), check_out_at: at('13:00'), status: 'present', direction_source: 'confirmed',
  })
})

test('a tap on both machines at arrival is one punch, not a one-minute day', () => {
  const joined = joinDay(day(at('04:35'), null, 'inferred'), day(at('04:37'), null, 'inferred'))
  assert.deepEqual(joined, {
    check_in_at: at('04:35'), check_out_at: null, status: 'checked_in', direction_source: 'inferred',
  })
})

test('one punch keeps the side and the provenance of the reading it came from', () => {
  const departure = joinDay(day(null, at('13:00'), 'confirmed'), day(null, at('13:02'), null))
  assert.deepEqual(departure, {
    check_in_at: null, check_out_at: at('13:02'), status: 'checked_in', direction_source: 'confirmed',
  })
})

test('joining a day with itself changes nothing, however the database spells the time', () => {
  const stored = day('2026-12-07 04:32:00+00', '2026-12-07 13:10:00+00')
  assert.deepEqual(joinDay(day(at('04:32'), at('13:10')), stored), {
    check_in_at: at('04:32'), check_out_at: at('13:10'), status: 'present', direction_source: 'confirmed',
  })
})

test('an upload joins only a day the new machine saved; any other stored day is replaced as before', () => {
  const uploaded = day(at('04:35'), at('13:00'))
  const machineRow = { check_in_at: at('04:32'), check_out_at: at('12:50'), punch_direction_source: 'confirmed', source: 'minop' }
  assert.equal(joinUploadWithMachineDay(uploaded, { ...machineRow, source: null }), null)
  assert.equal(joinUploadWithMachineDay(uploaded, undefined), null)
  assert.deepEqual(joinUploadWithMachineDay(uploaded, machineRow), {
    check_in_at: at('04:32'), check_out_at: at('13:00'), status: 'present', direction_source: 'confirmed',
  })
})
