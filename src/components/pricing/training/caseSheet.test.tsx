import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { ElementRow } from './ElementRow'
import { PriceBuildUp } from './PriceBuildUp'
import { emptyLine, workCase, type Line } from '@/lib/pricing/training/doc'
import { buildUp, emptyBoxes, withPct, withOf, type Boxes } from '@/lib/pricing/training/boxes'
import { newCalc, type Size } from '@/lib/pricing/training/calc'
import type { PartRate } from '@/lib/pricing/partRates'

const NO_SIZE: Size = { width: null, depth: null, height: null }
const line = (o: Partial<Line>): Line => ({ ...emptyLine(), ...o })
const row = (l: Line, open = false, rates?: PartRate[], now?: number) => renderToStaticMarkup(
  <ElementRow i={0} line={l} worked={workCase([l], NO_SIZE)[0]} size={NO_SIZE} woods={[]} metals={[]} open={open} onToggle={() => {}} onChange={() => {}} onRemove={() => {}} rates={rates} now={now} />)

const CHAIR = [line({ element: 'Structure', kind: 'structure', amount: '1700' }), line({ element: 'Finish', amount: '500' }), line({ element: 'Weaving', amount: '1100' }), line({ element: 'Other', kind: 'other', amount: '200' })]
const boxes = (o: string, m: string, of: 'cost' | 'above' = 'cost'): Boxes => { const b = emptyBoxes(); return { overhead: withPct(b.overhead, o), margin: withOf(withPct(b.margin, m), of) } }
const card = (o: { b?: Boxes; sold?: number | null; editable?: boolean; rates?: PartRate[] }) => {
  const b = o.b ?? emptyBoxes()
  return renderToStaticMarkup(<PriceBuildUp editable={o.editable ?? true} build={buildUp(CHAIR, b, NO_SIZE)} boxes={b} sold={o.sold ?? null} onPct={() => {}} onBase={() => {}} rates={o.rates} onFollow={() => {}} />)
}

describe('one element is one line of the sheet', () => {
  it('shows the amount worked out from quantity × rate, and an amount box only when there is no quantity × rate', () => {
    const h = row(line({ element: 'Seat weaving', quantity: '3', unit: 'sq ft', rate: '400' }))
    assert.ok(h.includes('₹1,200') && !h.includes('aria-label="Element 1 amount"'))
    const flat = row(line({ element: 'Finish', amount: '1250' }))
    assert.ok(flat.includes('aria-label="Element 1 amount"') && flat.includes('value="1250"'))
  })
  it('keeps how it was worked out, the wood and the calculators behind the arrow', () => {
    const closed = row(line({ element: 'Frame', kind: 'structure', material: 'Teak', reasoning: 'Four legs', amount: '2200' }))
    assert.ok(closed.includes('aria-expanded="false"') && closed.includes('Teak · Four legs') && !closed.includes('Worked out as'))
    const open = row(line({ element: 'Frame', kind: 'structure', material: 'Teak', reasoning: 'Four legs', amount: '2200' }), true)
    assert.ok(open.includes('aria-expanded="true"') && open.includes('Worked out as') && open.includes('How you worked this out') && open.includes('Of which wood'))
  })
  it('shows a worked-out element as such, and its calculator opens with the details', () => {
    const l = line({ element: 'Top', kind: 'material', calc: newCalc('area') })
    assert.ok(row(l).includes('Worked out: area of the product'))
    assert.ok(row(l, true).includes('Worked out as'))
  })
  it('offers no Overhead or Margin kind on a new row, but still shows one a case already has', () => {
    const fresh = row(line({ element: 'Hardware' }))
    assert.ok(!fresh.includes('>Overhead<') && !fresh.includes('>Margin<') && fresh.includes('>Wooden structure<'))
    assert.ok(row(line({ element: 'Factory Expense', kind: 'overhead', amount: '500' })).includes('>Overhead<'))
  })
  it('marks what the AI read', () => {
    assert.ok(row(line({ element: 'Finish', from_ai: true, reasoning: 'Satin brown' })).includes('read by AI'))
  })
})

describe('the price build-up', () => {
  it("the owner's chair: 3,500 + 20% overhead + 20% margin on the cost = 4,900", () => {
    const h = card({ b: boxes('20', '20') })
    for (const s of ['₹3,500', '+ ₹700', '₹4,900', 'Cost of making', 'Selling price']) assert.ok(h.includes(s), s)
    assert.ok(h.includes('value="20"') && h.includes('aria-describedby="box-overhead-amount"'))
  })
  it('works the margin on the cost plus overhead when the case says so, and shows both bases', () => {
    const h = card({ b: boxes('20', '20', 'above') })
    assert.ok(h.includes('₹5,040') && h.includes('₹4,200'))
  })
  it('starts with both boxes empty and the price equal to the cost', () => {
    const h = card({})
    assert.ok(h.includes('placeholder="0"') && h.includes('₹3,500') && !h.includes('+ ₹'))
  })
  it('compares with the price on the case: rounding is fine, a gap is said in rupees', () => {
    assert.ok(card({ b: boxes('20', '20'), sold: 4900 }).includes('Matches the price on the case'))
    const off = card({ b: boxes('20', '20'), sold: 4500 })
    assert.ok(off.includes('₹400 above the price on the case') && off.includes('8.9% apart'))
  })
  it('a person who may only read sees the percentages as text, not boxes', () => {
    const h = card({ b: boxes('20', '15'), editable: false })
    assert.ok(!h.includes('<input id="box-overhead"') && h.includes('20%') && h.includes('15%'))
  })
})

const NOW = Date.parse('2026-11-29T10:00:00Z')
const entry = (key: string, name: string, unit: string, rate: number | null, days = 5, detail = ''): PartRate =>
  ({ key, name, detail, unit, grp: unit === '%' ? 'percent' : 'parts', seeded: true, rate, updated_at: new Date(NOW - days * 86_400_000).toISOString(), updated_by_name: null })
const cane = (rate: number | null, days = 5) => entry('cane', 'Cane weaving', 'per sq ft', rate, days, 'by area')

describe('a row that follows Pricing > Rates (28-29 Nov 2026)', () => {
  const follows = (rate: string) => line({ element: 'Cane weaving', quantity: '1.5', unit: 'sq ft', rate, rate_key: 'cane' })
  it('says it follows Rates', () => {
    const h = row(follows('350'), false, [cane(350)], NOW)
    assert.ok(h.includes('From Rates') && !h.includes('Rates now say') && !h.includes('days ago'))
    assert.ok(h.includes('₹525'))
  })
  it('says how old the rate is once it is due for review, and where to check it', () => {
    const h = row(follows('350'), false, [cane(350, 75)], NOW)
    assert.ok(h.includes('From Rates, last saved 75 days ago') && h.includes('Check it on the Rates page'))
    assert.ok(!row(follows('350'), false, [cane(350, 59)], NOW).includes('days ago'))
  })
  it('says what Rates say now when they changed after the case was taught, with a button to take it', () => {
    const h = row(follows('350'), false, [cane(380)], NOW)
    assert.ok(h.includes('Rates now say ₹380.') && h.includes('>Use it<') && !h.includes('From Rates<'))
    assert.ok(h.includes('₹525'))
  })
  it('a row typed by hand, or one whose Rates entry has no rate, has no note', () => {
    const typed = line({ element: 'Cane weaving', quantity: '1.5', unit: 'sq ft', rate: '350' })
    assert.ok(!row(typed, false, [cane(350)], NOW).includes('From Rates'))
    assert.ok(!row(follows('350'), false, [cane(null)], NOW).includes('From Rates'))
    assert.ok(!row(follows('350'), false, [], NOW).includes('Rates now say'))
  })
  it('offers "Follows Rates" in its details, with the rates that have a value and are not percentages', () => {
    const h = row(follows('350'), true, [cane(350), entry('oh', 'Overhead', '%', 20), entry('misc', 'Miscellaneous', 'per chair', null)], NOW)
    assert.ok(h.includes('Follows Rates') && h.includes('Cane weaving (by area) · ₹350 per sq ft') && h.includes('Not from Rates'))
    assert.ok(!h.includes('>Overhead') && !h.includes('Miscellaneous'))
    assert.ok(!row(line({ element: 'Top', calc: newCalc('area') }), true, [cane(350)], NOW).includes('Follows Rates'))
    assert.ok(!row(follows('350'), true, [], NOW).includes('Follows Rates'))
  })
})

describe('the Overhead and Margin boxes and Rates', () => {
  const rates = [entry('oh', 'Overhead', '%', 20), entry('mg', 'Margin', '%', 25)]
  const linked = (key: string, pct: string): Boxes => { const b = boxes('', ''); return { overhead: { ...withPct(b.overhead, pct), rate_key: key }, margin: b.margin } }
  it('a box at the Rates percentage that follows it says so', () => {
    const h = card({ b: linked('oh', '20'), rates })
    assert.ok(h.includes('From Rates'))
  })
  it('a box that follows nothing, or follows an old percentage, offers Use Rates with today\'s percentage', () => {
    const h = card({ b: boxes('15', '25'), rates })
    assert.ok(h.includes('Use Rates (20%)') && h.includes('Use Rates (25%)'))
    const old = card({ b: linked('oh', '15'), rates })
    assert.ok(old.includes('Use Rates (20%)'))
  })
  it('says nothing about Rates without them, when a rate is not entered, or to a person who may only read', () => {
    assert.ok(!card({ b: boxes('15', '25') }).includes('Rates'))
    assert.ok(!card({ b: boxes('15', '25'), rates: [entry('oh', 'Overhead', '%', null)] }).includes('Use Rates'))
    assert.ok(!card({ b: boxes('15', '25'), rates, editable: false }).includes('Use Rates'))
  })
})
