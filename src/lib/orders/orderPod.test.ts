import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NO_POD, parseOrderPod, peopleFor, podJuniors, podProgress } from './orderPod'

const raw = { kind: 'senior', pods: [{ id: 'p1', name: 'Pod A', people: [{ id: 's', name: 'Senior' }, { id: 'j1', name: 'J1' }, { id: 'j2', name: null }] }] }

describe('orders by pod', () => {
  it('reads the context, and anything unreadable is no pod', () => {
    assert.equal(parseOrderPod(raw).pods[0].people[2].name, 'No name')
    for (const bad of [null, undefined, {}, { kind: 'boss', pods: [] }, { kind: 'senior' }]) assert.deepEqual(parseOrderPod(bad), NO_POD)
  })
  it('lists juniors for a senior only', () => {
    assert.deepEqual(podJuniors(parseOrderPod(raw), 's').map(p => p.id), ['j1', 'j2'])
    assert.deepEqual(podJuniors(parseOrderPod({ ...raw, kind: 'junior' }), 'j1'), [])
    assert.deepEqual(podJuniors(parseOrderPod({ ...raw, kind: 'all' }), 'x'), [])
  })
  it('a filter value is a pod or a person', () => {
    const pod = parseOrderPod(raw)
    assert.deepEqual([...peopleFor(pod, 'p1')], ['s', 'j1', 'j2'])
    assert.deepEqual([...peopleFor(pod, 'j1')], ['j1'])
  })
  it('says where the order stands', () => {
    const o = { status: 'running', in_production: true, ordered: 10, dispatched: 0 }
    assert.equal(podProgress(o), 'In production')
    assert.equal(podProgress({ ...o, in_production: false }), 'Not started in the factory yet')
    assert.equal(podProgress({ ...o, dispatched: 4 }), '4 of 10 pieces dispatched')
    assert.equal(podProgress({ ...o, status: 'dispatched', dispatched: 10 }), '')
  })
  it('the junior pages read only the limited functions, never an order, PI or payment table', () => {
    for (const f of ['page.tsx', '[id]/page.tsx']) {
      const src = readFileSync(`src/app/orders/pod/${f}`, 'utf8')
      assert.doesNotMatch(src, /\.from\('(?!order-files)/)
      assert.match(src, /rpc\('pod_orders?'/)
    }
  })
})
