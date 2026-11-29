// A row of a taught case and "Follows Rates" (29 Nov 2026; Pricing > Rates, 20270830000000), run for real in jsdom: picking a rate fills the row from
// it, typing a different rate ends the link, and "Use it" takes today's rate. The rates used are EXAMPLES in made-up rupees.
// Run: npm run test:file -- src/components/pricing/training/ElementRow.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { ElementRow } from './ElementRow'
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
