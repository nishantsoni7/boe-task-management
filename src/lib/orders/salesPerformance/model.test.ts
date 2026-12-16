import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  avgOrder, change, dayShare, fyStart, monthBack, monthLabel, monthsBetween, periods, reached, review, shade, targetFor, total, trend,
  type Person, type SaleRow,
} from './model'

const TODAY = '2026-12-16'
const person = (extra: Partial<Person> = {}): Person => ({
  id: 'a', name: 'Aarav', active: true, targets: {}, lastOrder: '2026-12-10',
  advanceDue: 0, advanceOrders: 0, waiting: 0, returned: 0, lost: 0, ...extra,
})
const row = (d: string, v: number, p: string | null = 'a'): SaleRow => ({ d, p, v })

describe('months and days', () => {
  it('labels and counts months', () => {
    assert.equal(monthLabel('2026-12'), 'Dec 26')
    assert.equal(monthBack(TODAY, 1), '2026-11')
    assert.equal(monthBack('2026-01-31', 1), '2025-12')
    assert.deepEqual(monthsBetween('2026-10-01', '2027-01-05'), ['2026-10', '2026-11', '2026-12', '2027-01'])
  })
  it('the share of the month gone counts today', () => {
    assert.equal(dayShare('2026-12-16'), 16 / 31)
    assert.equal(dayShare('2027-02-28'), 1)
  })
  it('the financial year starts on 1 April', () => {
    assert.equal(fyStart('2026-12-16'), '2026-04-01')
    assert.equal(fyStart('2027-03-31'), '2026-04-01')
    assert.equal(fyStart('2027-04-01'), '2027-04-01')
  })
})

describe('the seven periods', () => {
  const P = Object.fromEntries(periods(TODAY, '2025-01-01').map(p => [p.key, p]))
  it('this month runs to today and compares with the same days of last month', () => {
    assert.deepEqual(P.month.range, { from: '2026-12-01', to: '2026-12-16' })
    assert.deepEqual(P.month.compare, { from: '2026-11-01', to: '2026-11-16' })
    assert.equal(P.month.span, '1–16 Dec')
  })
  it('completed months compare with the equal span before', () => {
    assert.deepEqual(P.last.range, { from: '2026-11-01', to: '2026-11-30' })
    assert.deepEqual(P.before.range, { from: '2026-10-01', to: '2026-10-31' })
    assert.deepEqual(P.q.range, { from: '2026-09-01', to: '2026-11-30' })
    assert.deepEqual(P.q.compare, { from: '2026-06-01', to: '2026-08-31' })
    assert.deepEqual(P.h.range, { from: '2026-06-01', to: '2026-11-30' })
    assert.deepEqual(P.h.compare, { from: '2025-12-01', to: '2026-05-31' })
    assert.deepEqual(P.y.range, { from: '2025-12-01', to: '2026-11-30' })
  })
  it('a comparison older than the read is dropped, not shown as zero', () => {
    assert.equal(P.y.compare, null)
  })
  it('the financial year runs from 1 April to today, against the same days a year earlier', () => {
    assert.deepEqual(P.fy.range, { from: '2026-04-01', to: '2026-12-16' })
    assert.deepEqual(P.fy.compare, { from: '2025-04-01', to: '2025-12-16' })
  })
  it('the 31st compares with the last day of a shorter month', () => {
    const m = periods('2027-03-31', '2025-04-01').find(p => p.key === 'month')!
    assert.deepEqual(m.compare, { from: '2027-02-01', to: '2027-02-28' })
  })
})

describe('sums', () => {
  const rows = [row('2026-12-01', 100), row('2026-12-16', 50), row('2026-12-17', 999), row('2026-11-30', 70, 'b'), row('2026-12-05', 20, null)]
  it('adds a range, ends included', () => {
    assert.deepEqual(total(rows, { from: '2026-12-01', to: '2026-12-16' }), { value: 170, orders: 3 })
    assert.deepEqual(total(rows, { from: '2026-12-01', to: '2026-12-16' }, 'a'), { value: 150, orders: 2 })
    assert.deepEqual(total(rows, { from: '2026-12-01', to: '2026-12-16' }, null), { value: 20, orders: 1 })
  })
  it('change needs something to compare with', () => {
    assert.equal(change(110, 100), 10)
    assert.equal(change(110, 0), null)
    assert.equal(change(110, null), null)
  })
  it('the current month\'s target is cut to the days gone; no target is null', () => {
    const p = person({ targets: { '2026-12': 3100000, '2026-11': 2000000 } })
    assert.equal(targetFor(p, '2026-12', TODAY), 1600000)
    assert.equal(targetFor(p, '2026-11', TODAY), 2000000)
    assert.equal(targetFor(p, '2026-10', TODAY), null)
    assert.equal(reached(800000, 1600000), 50)
    assert.equal(reached(5, null), null)
  })
  it('shades by share of target', () => {
    assert.deepEqual([shade(null), shade(74), shade(75), shade(100), shade(120)], [null, 1, 2, 3, 4])
  })
  it('trend compares the last three completed months with the three before', () => {
    const r = [row('2026-06-10', 100), row('2026-09-10', 150)]
    assert.equal(trend('a', r, TODAY), 50)
    assert.equal(trend('a', [row('2026-09-10', 150)], TODAY), null)
  })
  it('average order is over the three completed months', () => {
    assert.deepEqual(avgOrder('a', [row('2026-09-10', 100), row('2026-11-10', 300), row('2026-12-01', 1000)], TODAY), { value: 200, orders: 2 })
  })
})

describe('the scorecard note and talking points', () => {
  const target = { '2026-12': 3100000 } // 16 Dec: 16,00,000 for the days gone
  it('behind pace below 70%', () => {
    const r = review(person({ targets: target }), [row('2026-12-02', 1000000)], TODAY, 0)
    assert.equal(Math.round(r.pace!), 63)
    assert.deepEqual(r.note, { tone: 'red', text: 'Behind pace' })
    assert.match(r.talk[0], /Needs ₹21\.0 L more by 31 Dec/)
  })
  it('ahead of target from 110%, talked about first', () => {
    const r = review(person({ targets: target }), [row('2026-12-02', 1800000)], TODAY, 0)
    assert.deepEqual(r.note, { tone: 'green', text: 'Ahead of target' })
    assert.match(r.talk[0], /Recognise it/)
  })
  it('on track between the two', () => {
    assert.deepEqual(review(person({ targets: target }), [row('2026-12-02', 1500000)], TODAY, 0).note, { tone: 'green', text: 'On track' })
  })
  it('no target set says so', () => {
    const r = review(person(), [row('2026-12-02', 1500000)], TODAY, 0)
    assert.equal(r.pace, null)
    assert.deepEqual(r.note, { tone: 'grey', text: 'No target set' })
  })
  it('falling three months only with a real drop', () => {
    const fall = [row('2026-09-05', 1000), row('2026-10-05', 900), row('2026-11-05', 800)]
    assert.equal(review(person(), fall, TODAY, 0).note.text, 'Falling 3 months')
    const dip = [row('2026-09-05', 1000), row('2026-10-05', 990), row('2026-11-05', 980)]
    assert.notEqual(review(person(), dip, TODAY, 0).note.text, 'Falling 3 months')
  })
  it('no order in 21 days, advance due, returned PIs, small orders', () => {
    const r = review(person({ lastOrder: '2026-11-20', advanceDue: 320000, advanceOrders: 1, returned: 2, targets: target }),
      [row('2026-12-01', 1500000)], TODAY, 0)
    assert.equal(r.note.text, 'No order in 26 days')
    assert.equal(r.talk.length, 3, 'at most three talking points')
    assert.match(r.talk[1], /₹3\.2 L advance short of 40% on 1 order\./)
    const small = review(person(), [row('2026-09-01', 100000), row('2026-10-01', 100000), row('2026-11-01', 100000)], TODAY, 500000)
    assert.equal(small.note.text, 'Small orders')
  })
  it('more trouble means more attention', () => {
    const calm = review(person({ targets: target }), [row('2026-12-02', 1500000)], TODAY, 0)
    const bad = review(person({ targets: target, lastOrder: '2026-11-01' }), [], TODAY, 0)
    assert.ok(bad.attention > calm.attention)
  })
})
