// The Sales pods board on made-up people: what a move does, what may be saved, and what is sent.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { accessEffect, boardChanges, boardProblem, boardSave, movePerson, newPod, placeOf, startDraft, type PodBoard } from './podBoard'

const P = (id: string, over = {}) => ({ id, name: id.toUpperCase(), openOrders: 1, eligible: true, off: false, podRole: null, ...over })
const board = (over: Partial<PodBoard> = {}): PodBoard => ({
  month: '2026-12', thisMonth: '2026-12', plannedLater: false,
  pods: [{ id: 'A', name: 'Pod A', senior: 's1', juniors: ['j1', 'j2'] }, { id: 'B', name: 'Pod B', senior: 's2', juniors: ['j3'] }],
  people: [P('s1', { podRole: 'senior' }), P('s2', { podRole: 'senior' }), P('j1', { podRole: 'junior' }), P('j2', { podRole: 'junior' }), P('j3', { podRole: 'junior' }), P('m'), P('x', { off: true })],
  ...over,
})
const shape = (d: ReturnType<typeof startDraft>) => d.pods.map(p => [p.name, p.senior, p.juniors])

describe('moving people', () => {
  const b = board(), d = startDraft(b)
  test('nothing moved is nothing to save', () => {
    assert.deepEqual(boardChanges(b, d), [])
    assert.equal(movePerson(d, 'j1', { kind: 'junior', pod: 'A' }), d)
    assert.equal(movePerson(d, 'm', { kind: 'free' }), d)
    assert.equal(movePerson(d, 'j1', { kind: 'junior', pod: 'gone' }), d)
  })
  test('a junior goes to the other pod and stands in one place only', () => {
    const next = movePerson(d, 'j1', { kind: 'junior', pod: 'B' })
    assert.deepEqual(shape(next), [['Pod A', 's1', ['j2']], ['Pod B', 's2', ['j3', 'j1']]])
    assert.equal(boardChanges(b, next).length, 1)
    assert.match(accessEffect(b, next, 'j1'), /S2 sees J1’s orders.*S1 no longer sees J1/)
  })
  test('a junior made senior of their own pod swaps with the senior', () => {
    assert.deepEqual(shape(movePerson(d, 'j1', { kind: 'senior', pod: 'A' }))[0], ['Pod A', 'j1', ['j2', 's1']])
  })
  test('a senior replaced by somebody from outside is left without a pod', () => {
    const next = movePerson(d, 'm', { kind: 'senior', pod: 'A' })
    assert.deepEqual(shape(next)[0], ['Pod A', 'm', ['j1', 'j2']])
    assert.equal(placeOf(next, 's1').kind, 'free')
  })
  test('dropped on the empty space, a person leads a new pod with a free name', () => {
    const next = movePerson(d, 'j2', { kind: 'new' })
    assert.deepEqual(shape(next)[2], ['Pod C', 'j2', []])
    const kept = { ...next, pods: next.pods.filter(p => p.key !== 'A') }
    assert.equal(newPod(kept).pods.at(-1)!.name, 'Pod A')
    assert.equal(new Set(newPod(kept).pods.map(p => p.key)).size, 3)
  })
})

describe('what may be saved', () => {
  const b = board(), d = startDraft(b)
  test('every pod needs a name, a senior and a junior', () => {
    assert.equal(boardProblem(b, d), null)
    assert.match(boardProblem(b, movePerson(d, 's1', { kind: 'free' }))!, /Pod A needs a senior/)
    assert.match(boardProblem(b, movePerson(d, 'j3', { kind: 'off' }))!, /Pod B needs at least one junior/)
    assert.match(boardProblem(b, { ...d, pods: [{ ...d.pods[0], name: ' ' }] })!, /name/)
  })
  test('somebody who left the sales team has to come out first', () => {
    const left = board({ people: b.people.map(p => (p.id === 'j1' ? { ...p, eligible: false } : p)) })
    assert.match(boardProblem(left, startDraft(left))!, /J1 is no longer in the sales team/)
    assert.equal(boardProblem(left, movePerson(startDraft(left), 'j1', { kind: 'free' })), null)
  })
  test('from next month, a role held this month cannot change', () => {
    const next = board({ month: '2027-01' })
    assert.match(boardProblem(next, movePerson(d, 'j1', { kind: 'senior', pod: 'A' }))!, /can only start this month/)
    assert.match(boardProblem(next, movePerson(d, 'j1', { kind: 'off' }))!, /inactive can only start this month/)
    assert.equal(boardProblem(next, movePerson(d, 'j1', { kind: 'junior', pod: 'B' })), null)
    assert.equal(boardProblem(b, movePerson(d, 'j1', { kind: 'senior', pod: 'A' })), null)
  })
})

describe('what is sent', () => {
  const b = board(), d = startDraft(b)
  test('all the pods, what the board was drawn from, and only the people switched off or on', () => {
    const sent = boardSave(b, movePerson(movePerson(d, 'm', { kind: 'off' }), 'x', { kind: 'free' }))
    assert.deepEqual(sent.off, ['m'])
    assert.deepEqual(sent.on, ['x'])
    assert.equal(sent.seen, b.pods)
    assert.deepEqual(sent.pods[0], { id: 'A', name: 'Pod A', senior: 's1', juniors: ['j1', 'j2'] })
  })
  test('somebody brought from Inactive straight into a pod is not sent twice', () => {
    const sent = boardSave(b, movePerson(d, 'x', { kind: 'junior', pod: 'A' }))
    assert.deepEqual([sent.off, sent.on], [[], []])
  })
  test('a new, a renamed and an ended pod each count once', () => {
    const next = newPod({ ...d, pods: [{ ...d.pods[0], name: 'Delhi' }] })
    assert.deepEqual(boardChanges(b, next).map(c => c.kind), ['rename', 'new', 'end', 'person', 'person'])
  })
})
