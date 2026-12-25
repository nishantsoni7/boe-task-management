import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { daysOpen, isHidden, isOpen, keepOrder, matchPeople, placeColumns, rankPeople, returnDate, type FollowUpItem } from './followUps'

const item = (id: string, person_id: string, over: Partial<FollowUpItem> = {}): FollowUpItem =>
  ({ id, person_id, task_id: null, title: id, details: null, hidden_until: null, done_at: null, created_at: '2026-12-01T06:00:00Z', ...over })

test('a hidden point comes back on its date, not before', () => {
  const hidden = item('a', 'p', { hidden_until: returnDate(3, '2026-12-03') })
  assert.equal(hidden.hidden_until, '2026-12-06')
  assert.equal(isHidden(hidden, '2026-12-05'), true)
  assert.equal(isHidden(hidden, '2026-12-06'), false)
  assert.equal(returnDate(0, '2026-12-31'), '2027-01-01')
})

test('days open are India days', () => {
  assert.equal(daysOpen(item('a', 'p', { created_at: '2026-12-02T19:00:00Z' }), '2026-12-03'), 0)
  assert.equal(daysOpen(item('a', 'p'), '2026-12-03'), 2)
})

test('the person with most open points is first; hidden and done do not count', () => {
  const people = ['x', 'y', 'z'].map(id => ({ id, user_id: null, name: id }))
  const items = [
    item('1', 'x'), item('2', 'x', { hidden_until: '2027-01-01' }), item('3', 'x', { done_at: '2026-12-02T00:00:00Z' }),
    item('4', 'y'), item('5', 'y'),
  ]
  assert.deepEqual(rankPeople(people, items, '2026-12-03').map(g => [g.person.id, g.items.length]), [['y', 2], ['x', 1], ['z', 0]])
  assert.equal(isOpen(items[2], '2026-12-03'), false)
})

test('the database keeps each list private and grants the action to nobody by role', () => {
  const sql = readFileSync('supabase/migrations/20270910000000_follow_ups.sql', 'utf8')
  assert.equal(sql.match(/owner_id = auth\.uid\(\) and public\.follow_ups_open\(\)/g)?.length, 6)
  assert.match(sql, /actor_has_permission\('task_management', 'use_follow_ups'\)/)
  assert.doesNotMatch(sql, /grant [^;]*delete/i)
})

test('two letters find a person, boxes first, and an unknown name is offered as new', () => {
  const people = [{ id: 'b1', user_id: 'u1', name: 'Ramesh Kumar' }]
  const team = [{ id: 'u1', full_name: 'Ramesh Kumar' }, { id: 'u2', full_name: 'Imran' }, { id: 'u3', full_name: 'Ravi' }]
  assert.deepEqual(matchPeople('ra', people, team).map(r => r.name), ['Ramesh Kumar', 'Ravi', 'Imran', 'ra'])
  assert.equal(matchPeople('ra', people, team)[0].boxId, 'b1')
  assert.deepEqual(matchPeople('imran', people, team).map(r => r.key), ['u2'])
  assert.equal(matchPeople('', people, team).length, 3)
})

test('boxes keep their places; a new one goes first and a gone one drops', () => {
  assert.deepEqual(keepOrder([], ['a', 'b']), ['a', 'b'])
  assert.deepEqual(keepOrder(['a', 'b'], ['b', 'c', 'a']), ['c', 'a', 'b'])
  assert.deepEqual(keepOrder(['a', 'b'], ['b']), ['b'])
})

test('boxes fill the shortest column, then hold their columns until the width changes', () => {
  const sizes: Record<string, number> = { a: 3, b: 9, c: 5, d: 4, e: 3, f: 4 }
  const size = (id: string) => sizes[id]
  const four = placeColumns([], ['a', 'b', 'c', 'd', 'e', 'f'], size, 4)
  assert.deepEqual(four, [['a', 'e'], ['b'], ['c'], ['d', 'f']])
  // A box growing does not move anything; a new box goes first; a gone one drops.
  sizes.e = 20
  assert.deepEqual(placeColumns(four, ['n', 'a', 'b', 'c', 'd', 'e'], size, 4), [['n', 'a', 'e'], ['b'], ['c'], ['d']])
  assert.deepEqual(placeColumns(four, ['a', 'b'], size, 1), [['a', 'b']])
})
