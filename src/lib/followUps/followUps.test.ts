import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { daysOpen, isHidden, isOpen, rankPeople, returnDate, type FollowUpItem } from './followUps'

const item = (id: string, person_id: string, over: Partial<FollowUpItem> = {}): FollowUpItem =>
  ({ id, person_id, task_id: null, title: id, hidden_until: null, done_at: null, created_at: '2026-12-01T06:00:00Z', ...over })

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
  const sql = readFileSync('supabase/migrations/20270909000000_follow_ups.sql', 'utf8')
  assert.equal(sql.match(/owner_id = auth\.uid\(\) and public\.follow_ups_open\(\)/g)?.length, 6)
  assert.match(sql, /actor_has_permission\('task_management', 'use_follow_ups'\)/)
  assert.doesNotMatch(sql, /grant [^;]*delete/i)
})
