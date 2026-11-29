// "Standard size" under Dimensions on a quotation line (28 Nov 2026; Pricing > Standards, 20270829000100), run for real in jsdom: it fills the
// Dimensions box only when a size is chosen, writes it in the quotation's unit, and is not there on a quotation that cannot be edited or
// before any standard has its sizes. The sizes used are EXAMPLES, not the owner's.
// Run: npm run test:file -- src/components/quotations/standardSize.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement, useState } from 'react'
import { LineRow } from './ProductLine'
import type { DimensionUnit, QuoteLine } from '@/lib/quotations/math'
import type { SizePick } from '@/lib/pricing/standards'

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const line = (size_text = ''): QuoteLine => ({
  key: 'a', area_key: null, name: 'Chair', size_text, spec: '', material: '', finish: '', category: '',
  qty_mode: 'fixed', qty: 1, unit_price: 1000, tax_rate: 18, image_path: null, is_optional: false, client_note: '', internal_note: '',
})
const PICKS: SizePick[] = [
  { key: 'dining_no', label: 'Dining chair, without arms', size: [20, 21, 33] },
  { key: 'bed_king', label: 'King size bed', size: [72, 78, 42] },
]

function Host(props: Omit<Parameters<typeof LineRow>[0], 'choicesOpen' | 'onChoicesOpen'>) {
  const [open, setOpen] = useState(false)
  return createElement(LineRow, { ...props, choicesOpen: open, onChoicesOpen: setOpen })
}
function row(o: { editable?: boolean; unit?: DimensionUnit; picks?: SizePick[] | undefined; size?: string } = {}) {
  const changes: Partial<QuoteLine>[] = []
  const ui = mount(createElement(Host, {
    l: line(o.size), n: 1, area: null, unit: o.unit ?? 'in', editable: o.editable ?? true, qty: 1, total: 1000, first: true, last: true, url: (p: string) => p,
    sizePicks: 'picks' in o ? o.picks : PICKS,
    onChange: (p: Partial<QuoteLine>) => { changes.push(p) }, onUpload: () => {}, onImprove: () => {}, onView: () => {}, onRemove: () => {}, onMove: () => {}, onDuplicate: () => {},
  }))
  cleanup = () => ui.unmount()
  return { ui, changes, pick: () => ui.container.querySelector<HTMLSelectElement>('select[aria-label="Standard size"]') }
}
const choose = (sel: HTMLSelectElement, value: string) => act(() => { sel.value = value; sel.dispatchEvent(new Event('change', { bubbles: true })) })

describe('Standard size under Dimensions', () => {
  test('lists the standards that have their sizes, with the sizes, and starts on a placeholder', () => {
    const { pick } = row()
    const sel = pick()!
    assert.ok(sel)
    assert.deepEqual([...sel.options].map(o => o.textContent), ['Standard size…', 'Dining chair, without arms: 20 × 21 × 33 in', 'King size bed: 72 × 78 × 42 in'])
    assert.equal(sel.value, '')
  })

  test('choosing one fills Dimensions, and nothing else, with its size', () => {
    const { pick, changes } = row()
    choose(pick()!, 'dining_no')
    assert.deepEqual(changes, [{ size_text: '20 × 21 × 33' }])
  })

  test('the size is written in the quotation\'s unit: centimetres when the quotation is in centimetres', () => {
    const { pick, changes } = row({ unit: 'cm' })
    choose(pick()!, 'bed_king')
    assert.deepEqual(changes, [{ size_text: '182.9 × 198.1 × 106.7 cm' }])
  })

  test('choosing the placeholder changes nothing', () => {
    const { pick, changes } = row()
    choose(pick()!, '')
    assert.deepEqual(changes, [])
  })

  test('a line that already has its size keeps it until someone chooses', () => {
    const { ui, changes } = row({ size: '18 x 20 x 33 inches' })
    assert.equal(ui.one<HTMLInputElement>('input[aria-label="Dimensions"]').value, '18 x 20 x 33 inches')
    assert.deepEqual(changes, [])
  })

  test('is not there on a quotation that cannot be edited, or before any standard has its sizes', () => {
    assert.equal(row({ editable: false }).pick(), null)
    cleanup?.()
    assert.equal(row({ picks: [] }).pick(), null)
    cleanup?.()
    assert.equal(row({ picks: undefined }).pick(), null)
  })
})
