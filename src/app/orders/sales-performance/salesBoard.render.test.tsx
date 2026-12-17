// What Sales performance draws from one read: the seven periods with their
// changes, the pace line, the pie legend, the scorecard sorted by attention
// with its talking points, and the month table. Names and orders are invented.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { Board } from './SalesBoard'
import type { Person, SalesRead } from '@/lib/orders/salesPerformance/model'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const noop = () => undefined
const person = (id: string, name: string, extra: Partial<Person> = {}): Person => ({
  id, name, active: true, targets: {}, lastOrder: '2026-12-10', advanceDue: 0, advanceOrders: 0, waiting: 0, returned: 0, lost: 0, ...extra,
})
const READ: SalesRead = {
  today: '2026-12-16', from: '2025-01-01', future: 0,
  noValue: [{ m: '2026-12', n: 1 }],
  orders: [
    { d: '2026-12-02', p: 'a', v: 1_000_000 },
    { d: '2026-12-05', p: 'k', v: 1_800_000 },
    { d: '2026-11-10', p: 'a', v: 500_000 },
    { d: '2026-11-20', p: 'r', v: 700_000 },
    { d: '2026-10-08', p: null, v: 200_000 },
  ],
  people: [
    person('a', 'Aarav Mehta', { targets: { '2026-12': 3_100_000 }, advanceDue: 320_000, advanceOrders: 1, waiting: 2, returned: 1 }),
    person('k', 'Kavya Rathore', { targets: { '2026-12': 3_100_000 } }),
    person('r', 'Rohan Old', { active: false, lastOrder: '2026-11-20' }),
  ],
}
const draw = (extra: { sel?: string; who?: string; open?: string | null } = {}) => text(renderToStaticMarkup(
  <Board read={READ} sel={extra.sel ?? 'month'} setSel={noop} who={extra.who ?? ''} span={6} setSpan={noop} open={extra.open ?? null} setOpen={noop} />,
))

describe('Sales performance board', () => {
  test('the period strip and the pace line', () => {
    const t = draw()
    // This month ₹28.0 L against ₹5.0 L on 1–16 Nov.
    assert.match(t, /This month ₹28\.0 L ▲ 460% vs 1–16 Nov/)
    assert.match(t, /Last month ₹12\.0 L ▲ 500% vs month before/)
    assert.match(t, /Financial year ₹42\.0 L 1 Apr – 16 Dec/)
    // 28 L in 16 of 31 days → 54.3 L at this pace, 88% of the 62 L target.
    assert.match(t, /Dec on pace for ₹54\.3 L · 88% of the ₹62\.0 L target/)
    assert.match(t, /Shade shows % of that month/)
    assert.match(t, /₹3\.2 L advance to collect on 1 order/)
    assert.match(t, /1 order with no product value not counted/)
  })

  test('the pie lists each salesperson for the chosen period, and the one not assigned', () => {
    const t = draw({ sel: 'fy' })
    assert.match(t, /Share by salesperson Financial year/)
    assert.match(t, /Kavya Rathore ₹18\.0 L 43%/)
    assert.match(t, /Not assigned ₹2\.0 L 5%/)
    // Last 12 months are the 12 completed months: December is not in it.
    assert.doesNotMatch(draw({ sel: 'y' }), /Kavya Rathore ₹18\.0 L/)
  })

  test('the scorecard puts whoever needs attention first and opens their talking points', () => {
    const t = draw()
    const sc = t.slice(t.indexOf('Team scorecard'), t.indexOf('Month by month'))
    assert.ok(sc.indexOf('Aarav Mehta') < sc.indexOf('Kavya Rathore'), 'behind pace comes before ahead of target')
    assert.match(sc, /Aarav Mehta .*₹10\.0 L 63% 1 ₹5\.0 L 6 days ago ₹3\.2 L Behind pace/)
    assert.match(sc, /Talk about Needs ₹21\.0 L more by 31 Dec/)
    assert.match(sc, /PIs waiting for approval: 2 · returned to them: 1 · lost this month: 0/)
    assert.match(sc, /Kavya Rathore .*Ahead of target/)
    assert.doesNotMatch(sc, /Rohan Old/, 'someone who left with no sale this month is not on the scorecard')
    assert.match(sc, /Team ₹28\.0 L 88%/)
  })

  test('the month table keeps someone who left for the months they sold in', () => {
    const t = draw()
    const mt = t.slice(t.indexOf('Month by month'))
    assert.match(mt, /Rohan Old (– ){1,4}₹7\.0 L –/)
    assert.match(mt, /Not assigned/)
  })

  test('picking one salesperson filters the figures; the pie keeps the others, faded, for their share', () => {
    const t = draw({ who: 'k' })
    assert.match(t, /This month ₹18\.0 L/)
    assert.match(t, /Kavya Rathore ₹18\.0 L 64% Aarav Mehta ₹10\.0 L 36%/)
    const rest = t.slice(t.indexOf('Team scorecard'))
    assert.doesNotMatch(rest, /Aarav Mehta/)
    assert.doesNotMatch(rest, /Team ₹/)
  })

  test('with no targets set (live, 16 Dec 2026): the change against last month instead, and where to set them', () => {
    const read = { ...READ, people: READ.people.map(p => ({ ...p, targets: {} })) }
    const t = text(renderToStaticMarkup(<Board read={read} sel="month" setSel={noop} who="" span={6} setSpan={noop} open={null} setOpen={noop} />))
    assert.match(t, /No sales targets for Dec yet\. Set them in Team Today/)
    assert.doesNotMatch(t, /No target set/)
    assert.doesNotMatch(t, /— Target/)
    assert.doesNotMatch(t, /Shade shows/, 'no shading key while nothing can be shaded')
    const sc = t.slice(t.indexOf('Team scorecard'), t.indexOf('Month by month'))
    assert.match(sc, /Salesperson Sales vs 1–16 Nov Orders/)
    // Aarav: ₹10.0 L this month against ₹5.0 L on 1–16 Nov.
    assert.match(sc, /Aarav Mehta .*₹10\.0 L ▲ 100%/)
    assert.match(sc, /Team ₹28\.0 L ▲ 460%/)
    assert.match(t, /Sales start 8 Oct 2026: older orders are in Old Orders ClickUp and not counted here yet\./)
  })
})
