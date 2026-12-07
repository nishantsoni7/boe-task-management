// A row of a taught case and "Follows Rates" (29 Nov 2026; Pricing > Rates, 20270830000000), run for real in jsdom: picking a rate fills the row from
// it, typing a different rate ends the link, and "Use it" takes today's rate. The rates used are EXAMPLES in made-up rupees.
// Run: npm run test:file -- src/components/pricing/training/ElementRow.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { ElementRow, partPatch } from './ElementRow'
import { emptyLine, type Line } from '@/lib/pricing/training/doc'
import type { PartRate } from '@/lib/pricing/partRates'

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const NOW = Date.parse('2026-11-29T10:00:00Z')
const R = (key: string, name: string, unit: string, rate: number): PartRate => ({ key, name, detail: '', unit, grp: 'parts', seeded: true, rate, updated_at: new Date(NOW).toISOString(), updated_by_name: null })
const RATES = [R('cane', 'Cane weaving', 'per sq ft', 380), R('polish', 'Polish', 'each', 450)]

function row(l: Partial<Line>, open = true) {
  const patches: Partial<Line>[] = []
  const line = { ...emptyLine(), element: 'Back weaving', ...l }
  const ui = mount(createElement(ElementRow, { i: 0, line, worked: undefined, size: { width: null, depth: null, height: null }, woods: [], metals: [], open, onToggle: () => {}, onChange: p => patches.push(p), onRemove: () => {}, rates: RATES, now: NOW }))
  cleanup = () => ui.unmount()
  return { ui, patches }
}
const choose = (sel: HTMLSelectElement, value: string) => act(() => { sel.value = value; sel.dispatchEvent(new Event('change', { bubbles: true })) })

describe('Follows Rates on a row', () => {
  test('picking a rate fills the rate, a quantity of 1 when there is none, and clears a typed amount', () => {
    const { ui, patches } = row({ amount: '1900' })
    choose(ui.one<HTMLSelectElement>('select[aria-label="Element 1 follows Rates"]'), 'cane')
    assert.deepEqual(patches, [{ rate_key: 'cane', rate: '380', quantity: '1', amount: '' }])
  })
  test('a quantity already typed is kept', () => {
    const { ui, patches } = row({ quantity: '5.43', unit: 'sq ft' })
    choose(ui.one<HTMLSelectElement>('select[aria-label="Element 1 follows Rates"]'), 'cane')
    assert.equal(patches[0].quantity, '5.43')
  })
  test('choosing "Not from Rates" ends the link and keeps the rate', () => {
    const { ui, patches } = row({ quantity: '1', rate: '380', rate_key: 'cane' })
    choose(ui.one<HTMLSelectElement>('select[aria-label="Element 1 follows Rates"]'), '')
    assert.deepEqual(patches, [{ rate_key: '' }])
  })
  test('typing a different rate ends the link, but typing a quantity does not', () => {
    const { ui, patches } = row({ quantity: '1', rate: '380', rate_key: 'cane' }, false)
    ui.type(ui.one<HTMLInputElement>('input[aria-label="Element 1 rate"]'), '400')
    ui.type(ui.one<HTMLInputElement>('input[aria-label="Element 1 quantity"]'), '2')
    assert.deepEqual(patches, [{ rate: '400', rate_key: '' }, { quantity: '2' }])
  })
  test('"Use it" takes today\'s rate and keeps the link', async () => {
    const { ui, patches } = row({ quantity: '1', rate: '350', rate_key: 'cane' }, false)
    assert.match(ui.text(), /Rates now say ₹380\./)
    ui.click(ui.button('Use it'))
    assert.deepEqual(patches, [{ rate: '380' }])
  })
})

// Named parts (owner, 6 Dec 2026; 20270917000000): cane weaving, wood finish and metal finish are choices in the row's own list.
describe('a named part on a row', () => {
  const kind = (ui: ReturnType<typeof row>['ui']) => ui.one<HTMLSelectElement>('select[aria-label="Kind of element 1"]')
  test('the list offers the five parts, and a row shows its part', () => {
    const { ui } = row({ part: 'cane' }, false)
    assert.equal(kind(ui).value, 'cane')
    assert.deepEqual([...kind(ui).options].map(o => o.textContent), ['Wooden structure', 'Metal frame', 'Material', 'Cane weaving', 'Wood finish', 'Metal finish', 'Upholstery', 'Seat cushion', 'Labour', 'Other'])
  })
  test('choosing Cane weaving on a row with no price starts a panel by sq ft at the cane rate, following Rates', () => {
    const { ui, patches } = row({ element: '' }, false)
    choose(kind(ui), 'cane')
    assert.deepEqual(patches, [{ kind: 'material', part: 'cane', element: 'Cane weaving', rate_key: 'cane', calc: { type: 'panel', width: '', height: '', sqft: '', waste_pct: '', rate: '380' } }])
  })
  test('naming a row that already has a price changes nothing but its name: the amount stays as typed', () => {
    assert.deepEqual(partPatch({ ...emptyLine(), element: 'Back weaving', kind: 'other', quantity: '1', rate: '1800' }, 'cane', RATES), { kind: 'material', calc: null, part: 'cane' })
    assert.deepEqual(partPatch({ ...emptyLine(), element: 'Metal Finish', amount: '250' }, 'metal_finish', RATES), { kind: 'material', calc: null, part: 'metal_finish' })
  })
  test('wood finish has two rates (chair and armchair), so nothing is picked for the person; metal finish follows its own rate once one is entered', () => {
    assert.deepEqual(partPatch({ ...emptyLine(), element: 'Polish' }, 'wood_finish', RATES), { kind: 'material', calc: null, part: 'wood_finish' })
    assert.deepEqual(partPatch({ ...emptyLine(), element: 'Coating' }, 'metal_finish', RATES), { kind: 'material', calc: null, part: 'metal_finish' })
    assert.deepEqual(partPatch({ ...emptyLine(), element: 'Coating' }, 'metal_finish', [...RATES, R('metal_finish', 'Metal finish', 'each', 300)]),
      { kind: 'material', calc: null, part: 'metal_finish', rate_key: 'metal_finish', rate: '300', quantity: '1' })
  })
  test('choosing a plain kind again takes the part away', () => {
    const { ui, patches } = row({ part: 'cane', quantity: '1', rate: '1800' }, false)
    choose(kind(ui), 'labour')
    assert.deepEqual(patches, [{ kind: 'labour', calc: null, part: '' }])
  })
  test('a panel follows Rates like a plain row: only per sq ft rates are offered, typing a rate ends the link, "Use it" takes today\'s', () => {
    const calc = { type: 'panel' as const, width: '18', height: '12', sqft: '', waste_pct: '', rate: '350' }
    const { ui, patches } = row({ part: 'cane', rate_key: 'cane', calc })
    assert.deepEqual([...ui.one<HTMLSelectElement>('select[aria-label="Element 1 follows Rates"]').options].map(o => o.value), ['', 'cane'])
    assert.match(ui.text(), /Rates now say ₹380\./)
    ui.click(ui.button('Use it'))
    ui.type(ui.one<HTMLInputElement>('#el0-prate'), '400')
    assert.deepEqual(patches, [{ calc: { ...calc, rate: '380' } }, { calc: { ...calc, rate: '400' }, rate_key: '' }])
  })
  test('switching a plain sq ft row to a panel keeps its square feet and its rate, so the price does not move', () => {
    const { ui, patches } = row({ quantity: '1.5', unit: 'sq ft', rate: '350' })
    choose(ui.all<HTMLSelectElement>('select').find(s => [...s.options].some(o => o.value === 'panel'))!, 'panel')
    assert.deepEqual(patches, [{ calc: { type: 'panel', width: '', height: '', sqft: '1.5', waste_pct: '', rate: '350' } }])
  })
})
