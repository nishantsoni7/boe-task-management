// Pricing > Training, "Questions waiting" and "What Training wants to know" (Questions.tsx; 20270918000000), run for real in jsdom:
// what is asked, what an answer sends, and that only the cane "Change to" button saves a price. Rates are EXAMPLES in made-up rupees.
// Run: npm run test:file -- src/components/pricing/training/Questions.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Questions } from './Questions'
import type { ReviewCase } from '@/lib/pricing/training/parts'

// next/link looks for `self`, which the jsdom harness does not copy across.
Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true, writable: true })

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const CHAIR: ReviewCase = { id: 'c7', case_no: 7, name: 'Cane chair', status: 'submitted', family: 'chair', image_path: null, width_in: null, depth_in: 20, height_in: 34, answers: {}, lines: [
  { position: 1, element: 'Wooden structure', material: 'Teak', quantity: null, unit: null, rate: null, amount: 3000, part: null, kind: 'structure', calc_type: null, pct: null },
  { position: 2, element: 'Back weaving', material: null, quantity: null, unit: null, rate: null, amount: 1200, part: null, kind: 'labour', calc_type: null, pct: null },
] }
const saved = (element: string, kind: string, amount: number, calc: unknown = null) => ({ element, kind, material: null, quantity: null, unit: null, rate: null, amount, reasoning: null, from_ai: false, wood_amount: null, calc, rate_key: null, part: null })
const FULL = { id: 'c7', case_no: 7, name: 'Cane chair', variant: null, status: 'submitted', width_in: null, depth_in: 20, height_in: 34, image_path: null, ai_reading: null, sold_price: null, notes: null, created_by: 'u', submit_count: 1, may_edit: true, messages: [], events: [],
  lines: [saved('Wooden structure', 'structure', 3000), saved('Back weaving', 'labour', 1200), saved('Margin', 'margin', 840, { type: 'percent', pct: 20, of: 'cost' })] }

async function open(o: { cases?: ReviewCase[]; caseId?: string; cane?: number | null } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const client = { rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args })
    if (fn === 'pricing_training_parts_review') return { data: o.cases ?? [CHAIR], error: null }
    if (fn === 'pricing_part_rates_list') return { data: [{ key: 'cane', name: 'Cane weaving', detail: '', unit: 'per sq ft', grp: 'parts', seeded: true, rate: o.cane === undefined ? 350 : o.cane, updated_at: '2026-12-01T00:00:00Z', updated_by_name: null }], error: null }
    if (fn === 'pricing_woods_list') return { data: [], error: null }
    if (fn === 'pricing_training_get') return { data: FULL, error: null }
    if (fn === 'pricing_training_save') return { data: 'c7', error: null }
    return { data: null, error: null }
  } }
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } })
  const ui = mount(createElement(QueryClientProvider, { client: qc }, createElement(Questions, { caseId: o.caseId, client: client as never })))
  cleanup = () => ui.unmount()
  for (let i = 0; i < 20 && !calls.some(c => c.fn === 'pricing_part_rates_list'); i++) await ui.settle()
  await ui.settle(); await ui.settle()
  return { ui, calls, sent: (fn: string) => calls.filter(c => c.fn === fn).map(c => c.args) }
}
const settle = async (ui: { settle: () => Promise<void> }) => { for (let i = 0; i < 6; i++) await ui.settle() }

describe('Questions waiting, on the Training page', () => {
  test('closed until opened, with how many questions on how many products', async () => {
    const { ui } = await open()
    assert.match(ui.text(), /Questions waiting · 2 on 1 product/)
    assert.doesNotMatch(ui.text(), /How big is the cane/)
    ui.click(ui.button('Answer them'))
    assert.match(ui.text(), /How big is the cane on "Back weaving"\?/)
    assert.match(ui.text(), /What is the size of this product, in inches\?/)
    assert.equal(ui.all('input[aria-label="Depth (in)"]').length, 0, 'a box only for the size that is missing')
  })

  test('nothing to ask: no card at all', async () => {
    const { ui } = await open({ cases: [{ ...CHAIR, width_in: 18, lines: [CHAIR.lines[0]] }] })
    assert.equal(ui.text(), '')
  })

  test('a size is sent as a fact that fills the blank; nothing is saved on the case itself', async () => {
    const { ui, sent } = await open()
    ui.click(ui.button('Answer them'))
    ui.click(ui.button('Save answer'))
    assert.match(ui.text(), /Give the width in inches\./)
    ui.type(ui.one<HTMLInputElement>('input[aria-label="Width (in)"]'), '18')
    ui.click(ui.button('Save answer'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_answer'), [{ p_id: 'c7', p_key: 'size', p_value: { q: 'What is the size of this product, in inches?', a: 'Width 18 in' }, p_facts: { size: { width_in: 18 } } }])
    assert.deepEqual(sent('pricing_training_save'), [])
    assert.match(ui.text(), /Saved for #7\. No price changed\./)
  })

  test('"Not needed for this product" is remembered and changes nothing', async () => {
    const { ui, sent } = await open()
    ui.click(ui.button('Answer them'))
    ui.click(ui.all<HTMLButtonElement>('button').filter(b => b.textContent === 'Not needed for this product')[0])
    await settle(ui)
    assert.deepEqual(sent('pricing_training_answer'), [{ p_id: 'c7', p_key: 'cane|back weaving', p_value: { q: 'How big is the cane on "Back weaving"?', skip: true }, p_facts: null }])
  })

  test('cane: old price against new first; "Keep" only remembers, "Change to" saves, submits and writes why', async () => {
    const { ui, sent } = await open()
    ui.click(ui.button('Answer them'))
    ui.type(ui.one<HTMLInputElement>('input[aria-label="Cane width (in)"]'), '18')
    ui.type(ui.one<HTMLInputElement>('input[aria-label="Cane height (in)"]'), '14')
    ui.click(ui.button('Work it out'))
    await settle(ui)
    assert.match(ui.text(), /1\.75 sq ft × ₹350 from Rates = ₹612\.5\. This product has ₹1,200\./)
    assert.match(ui.text(), /from ₹5,040 to ₹4,335, submitted again straight away/)
    assert.deepEqual(sent('pricing_training_save'), [], 'working it out saves nothing')
    ui.click(ui.button('Change to ₹612.5'))
    await settle(ui)
    const doc = sent('pricing_training_save')[0].p_doc as { lines: { element: string; part: string | null; rate_key: string | null; amount: number; calc: { type: string } | null }[] }
    assert.deepEqual(doc.lines.map(l => [l.element, l.part, l.rate_key, l.amount, l.calc?.type ?? null]), [['Wooden structure', null, null, 3000, null], ['Back weaving', 'cane', 'cane', 612.5, 'panel'], ['Margin', null, null, 722.5, 'percent']])
    assert.deepEqual(sent('pricing_training_submit'), [{ p_id: 'c7' }])
    assert.match(String(sent('pricing_training_message')[0].p_body), /Cane on "Back weaving" is now priced by the square foot/)
    assert.match(ui.text(), /#7: cane now by the square foot\. Price ₹5,040 → ₹4,335\./)
  })

  test('cane kept at the taught price: the size and the name only', async () => {
    const { ui, sent } = await open()
    ui.click(ui.button('Answer them'))
    ui.type(ui.one<HTMLInputElement>('input[aria-label="Sq ft"]'), '2')
    ui.click(ui.button('Work it out'))
    await settle(ui)
    ui.click(ui.button('Keep ₹1,200'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_save'), [])
    assert.deepEqual(sent('pricing_training_answer')[0].p_facts, { rows: [{ position: 2, element: 'Back weaving', part: 'cane' }] })
  })
})

describe('What Training wants to know, on a product page', () => {
  test('only that product, already open, with what was answered before', async () => {
    const other: ReviewCase = { ...CHAIR, id: 'c8', case_no: 8, name: 'Other chair' }
    const { ui } = await open({ caseId: 'c7', cases: [{ ...CHAIR, answers: { 'cane|back weaving': { q: 'How big is the cane on "Back weaving"?', skip: true } } }, other] })
    assert.match(ui.text(), /What Training wants to know · 1 to answer/)
    assert.match(ui.text(), /What is the size of this product/)
    assert.doesNotMatch(ui.text(), /Other chair/)
    assert.match(ui.text(), /Already answered.*How big is the cane on "Back weaving"\? Not needed for this product/)
  })
})
