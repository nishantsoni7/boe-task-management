import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupBy, lockedByPerson, presses, total, type HotelPicture, type LedgerRow } from './usage'

let n = 0
const row = (over: Partial<LedgerRow>): LedgerRow => ({
  id: `r${n++}`, user_id: 'u', tool: 'quotation_clean', credits: 2, usd: 0.08, status: 'charged',
  created_at: `2026-12-01T10:${String(n).padStart(2, '0')}:00Z`, action: null, subject: null, ...over,
})
const picture = (over: Partial<HotelPicture>): HotelPicture => ({
  collection_id: 'c', piece: 'sofa', created_by: 'u', created_at: '2026-12-01T12:00:15Z', parent_id: null, instruction: null, locked: false, ...over,
})

test('new, made again and edit', () => {
  const list = presses([
    row({ subject: 'quote:a' }), row({ subject: 'quote:a' }), row({ tool: 'quotation_change', subject: 'quote:a' }), row({}),
  ], [])
  assert.deepEqual(list.map(p => p.kind), ['new', 'again', 'edit', 'new'])
})

test('a refunded press is not counted and does not make the next one a repeat', () => {
  const list = presses([row({ subject: 'quote:b', status: 'refunded' }), row({ subject: 'quote:b' })], [])
  assert.equal(list[1].kind, 'new')
  assert.equal(total(list).presses, 1)
  assert.equal(total(list).credits, 2)
})

test('older Hotel Catalog presses take new or edit from the picture they made; with no picture they are not recorded', () => {
  const at = (t: string) => ({ tool: 'hotel_catalog' as const, created_at: `2026-12-01T${t}Z` })
  const list = presses([row(at('12:00:00')), row(at('13:00:00')), row(at('14:00:00')), row(at('15:00:00'))], [
    picture({}), picture({ created_at: '2026-12-01T13:00:20Z', instruction: 'thicker legs' }), picture({ created_at: '2026-12-01T14:00:20Z' }),
  ])
  assert.deepEqual(list.map(p => p.kind), ['new', 'edit', 'again', 'unknown'])
})

test('day and hour are India time', () => {
  const [p] = presses([row({ created_at: '2026-12-01T20:00:00Z' })], [])
  assert.equal(p.day, '2026-12-02')
  assert.equal(p.hour, 1)
})

test('per person, most credits first, and locked pictures', () => {
  const list = presses([row({ user_id: 'a' }), row({ user_id: 'b' }), row({ user_id: 'b' })], [])
  assert.deepEqual(groupBy(list, p => p.user_id ?? '').map(([k, s]) => [k, s.credits]), [['b', 4], ['a', 2]])
  assert.deepEqual(lockedByPerson([picture({ locked: true }), picture({})]).get('u'), { made: 2, locked: 1 })
})
