// What Fair share draws: one row per salesperson with sales, share, planned and a
// status word; Add only when the order fits the room left; the plain sentences
// while sales load, fail, or are empty. Orders are invented.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { FairView } from './FairView'
import { buildCatalogue, move, newState, normalise, windowOf, type Sales } from '@/lib/orders/dispatchPlan/model'
import type { SheetData } from '@/lib/orders/dispatchPlan/sheet'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const noop = () => undefined
const line = (no: string, n: number, toPack: number, rate: number) => ({
  code: `${no}-BE000${n}`, no, item: `Item ${n}`, ordered: toPack, packed: 0, toPack, rate, urgent: false, wood: 'Completed', metal: 'Not required',
})
const SHEET: SheetData = {
  orders: [
    { no: '101', client: 'Client A', agent: 'Asha', urgent: false, packing: '' },
    { no: '102', client: 'Client B', agent: 'Bina', urgent: false, packing: '' },
    { no: '103', client: 'Client C', agent: 'Chetan', urgent: false, packing: '' },
  ],
  lines: [line('101', 1, 3, 1_000_000), line('102', 1, 2, 1_050_000), line('103', 1, 2, 1_000_000)],
}
const SALES: Sales = {
  from: '2026-10-01', to: '2026-11-30', unassigned: { value: 150000, orders: 1 }, noValue: 0,
  people: [{ name: 'Asha Rao', value: 6_000_000, orders: 3 }, { name: 'Bina Shah', value: 3_000_000, orders: 2 }, { name: 'Chetan Jain', value: 1_000_000, orders: 1 }],
}

const setup = (target: number) => {
  const cat = buildCatalogue(SHEET, null, {})
  const s = normalise(newState('2026-12', '2026-12-01T00:00:00.000Z'), '2026-12-16')
  const ms = windowOf(s)
  s.months['2026-12'].target = target
  move(s, cat, ms, '101', 'w', '0p')
  move(s, cat, ms, '103', 'w', '0p')
  return { cat, s, ms }
}
const draw = (sales: Sales | string | undefined, target = 5_000_000) => {
  const { cat, s, ms } = setup(target)
  return renderToStaticMarkup(<FairView view={s} cat={cat} ms={ms} cm={0} sales={sales} onMonth={noop} onOnly={noop} onAdd={noop} />)
}

describe('Fair share tab', () => {
  test('one row per salesperson, largest sales first, with the share of the target', () => {
    const t = text(draw(SALES))
    assert.match(t, /Each salesperson should get the part of December’s ₹50\.0 L target that they had of the ₹1\.00 Cr sold from 1 Oct to 30 Nov\./)
    assert.ok(t.indexOf('Asha Rao') < t.indexOf('Bina Shah') && t.indexOf('Bina Shah') < t.indexOf('Chetan Jain'))
    // Asha: 60% of sales, fair ₹30.0 L, planned ₹30.0 L. Bina: fair ₹15.0 L, nothing planned. Chetan: fair ₹5.0 L, ₹20.0 L planned.
    assert.match(t, /Asha Rao 1 order planned ₹60\.0 L 60% of all sales ₹30\.0 L ₹30\.0 L 60% of plan Fair/)
    assert.match(t, /Bina Shah 0 orders planned ₹30\.0 L 30% of all sales ₹15\.0 L ₹0 0% of plan Short ₹15\.0 L/)
    assert.match(t, /Chetan Jain 1 order planned ₹10\.0 L 10% of all sales ₹5\.0 L ₹20\.0 L 40% of plan Over ₹15\.0 L 103 is ₹20\.0 L/)
    assert.match(t, /1 order with no salesperson \(₹1\.5 L\) left out\./)
  })

  test('Add is offered only when the whole order fits the room left', () => {
    assert.match(text(draw(SALES, 7_500_000)), /Add 102 ?, ₹21\.0 L/)
    const tight = text(draw(SALES))
    assert.doesNotMatch(tight, /Add 102/)
    assert.match(tight, /Short ₹15\.0 L no room left/)
  })

  test('the bar is a picture with words, and the share tick is drawn', () => {
    const html = draw(SALES)
    assert.match(html, /role="img" aria-label="Bina Shah, December: ₹0 planned, fair share ₹15\.0 L"/)
    assert.equal((html.match(/<i style="left:/g) ?? []).length, 3)
  })

  test('while loading, on a failure, and with no sales it says so in words', () => {
    assert.match(text(draw(undefined)), /Reading sales…/)
    assert.match(text(draw('Sales could not be read.')), /Sales could not be read\./)
    assert.match(text(draw({ ...SALES, people: [] })), /No Confirmed Order was confirmed from 1 Oct to 30 Nov/)
  })
})
