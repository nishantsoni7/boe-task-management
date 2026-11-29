// Pricing > Rates, the card of taught cases that are behind Rates (29 Nov 2026; 20270830000100), run for real in jsdom: who is listed, the tick
// boxes, Re-price (saved, submitted, why written) and Keep as taught, and what a person who may only look sees. The rupees are made up except
// Chair #3 (4,795; with cane at 380, 4,858).
// Run: npm run test:file -- src/components/pricing/training/RepriceList.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RepriceList } from './RepriceList'
import type { PartRate } from '@/lib/pricing/partRates'
import type { Follower, SavedLine } from '@/lib/pricing/training/api'

// next/link looks for `self`, which the jsdom harness does not copy across.
Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true, writable: true })

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const T0 = Date.parse('2026-11-20T10:00:00Z')
const day = (d: number) => new Date(T0 + d * 86_400_000).toISOString()
const R = (key: string, name: string, unit: string, rate: number, saved = day(0)): PartRate =>
  ({ key, name, detail: '', unit, grp: unit === '%' ? 'percent' : 'parts', seeded: true, rate, updated_at: saved, updated_by_name: null })
const RATES = (cane: number, saved: string): PartRate[] => [R('struct_le40', 'Chair', 'each', 1900), R('polish', 'Polish', 'each', 450), R('cane', 'Cane weaving', 'per sq ft', cane, saved),
  R('cushion', 'Seat cushion', 'each', 350), R('misc', 'Miscellaneous', 'per chair', 200), R('oh', 'Overhead', '%', 20), R('mg', 'Margin', '%', 20)]

const row = (p: Partial<SavedLine> & { element: string }): SavedLine => ({ kind: 'material', material: null, quantity: null, unit: null, rate: null, amount: 0, reasoning: null, from_ai: false, wood_amount: null, calc: null, rate_key: null, ...p })
const CHAIR3: SavedLine[] = [
  row({ element: 'Wooden structure', kind: 'structure', quantity: 1, unit: 'frame', rate: 1900, amount: 1900, rate_key: 'struct_le40' }),
  row({ element: 'Finish', quantity: 1, rate: 450, amount: 450, rate_key: 'polish' }),
  row({ element: 'Cane weaving', quantity: 1.5, unit: 'sq ft', rate: 350, amount: 525, rate_key: 'cane' }),
  row({ element: 'Seat cushion', quantity: 1, rate: 350, amount: 350, rate_key: 'cushion' }),
  row({ element: 'Miscellaneous', quantity: 1, rate: 200, amount: 200, rate_key: 'misc' }),
  row({ element: 'Overhead', kind: 'overhead', amount: 685, calc: { type: 'percent', pct: 20, of: 'cost' }, rate_key: 'oh' }),
  row({ element: 'Margin', kind: 'margin', amount: 685, calc: { type: 'percent', pct: 20, of: 'cost' }, rate_key: 'mg' }),
]
const follower = (id: string, no: number, name: string, o: Partial<Follower> = {}): Follower =>
  ({ id, case_no: no, name, variant: null, status: 'submitted', width_in: null, depth_in: null, height_in: null, rates_checked_at: null, updated_at: day(0), lines: CHAIR3, ...o })

async function open(o: { may?: boolean; rates?: PartRate[]; cases?: Follower[] | 'error' } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const cases = o.cases ?? [follower('c3', 3, 'Chair')]
  const client = { rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args })
    if (fn === 'pricing_part_rates_list') return { data: o.rates ?? RATES(380, day(5)), error: null }
    if (fn === 'pricing_training_followers') return cases === 'error' ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } : { data: cases, error: null }
    if (fn === 'pricing_training_get') return { data: { ...follower('c3', 3, 'Chair'), image_path: null, ai_reading: null, sold_price: null, notes: null, created_by: 'u', submit_count: 1, may_edit: true, messages: [], events: [] }, error: null }
    if (fn === 'pricing_training_save') return { data: 'c3', error: null }
    return { data: null, error: null }
  } }
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } })
  const ui = mount(createElement(QueryClientProvider, { client: qc }, createElement(RepriceList, { ready: true, may: o.may ?? true, client: client as never })))
  cleanup = () => ui.unmount()
  for (let i = 0; i < 20 && !/Taught cases/.test(ui.text()) && !calls.some(c => c.fn === 'pricing_training_followers'); i++) await ui.settle()
  await ui.settle(); await ui.settle()
  return { ui, calls }
}

describe('the card of taught cases behind Rates', () => {
  test('lists a case whose cane rate went up, with what changed and what it comes to', async () => {
    const { ui } = await open()
    const text = ui.text()
    assert.match(text, /Taught cases behind Rates · 1/)
    assert.match(text, /#3 Chair/); assert.match(text, /Cane weaving ₹350 → ₹380/)
    assert.match(text, /₹4,795 → ₹4,858/); assert.match(text, /\+₹63/)
    assert.equal(ui.one<HTMLInputElement>('input[aria-label="Re-price case #3 Chair"]').checked, true)
    assert.match(ui.text(), /Re-price 1 case/)
  })
  test('Re-price saves the case at today\'s rate, submits it and writes why, then says so', async () => {
    const { ui, calls } = await open()
    ui.click(ui.button(/Re-price 1 case/))
    for (let i = 0; i < 20 && !/re-priced and submitted/.test(ui.text()); i++) await ui.settle()
    const fns = calls.map(c => c.fn).filter(f => f !== 'pricing_part_rates_list' && f !== 'pricing_training_followers')
    assert.deepEqual(fns, ['pricing_training_get', 'pricing_training_save', 'pricing_training_submit', 'pricing_training_message'])
    const save = calls.find(c => c.fn === 'pricing_training_save')!
    assert.equal((save.args.p_doc as { lines: { rate: number | null }[] }).lines[2].rate, 380)
    assert.match(ui.text(), /#3 Chair re-priced and submitted: ₹4,795 → ₹4,858\./)
  })
  test('unticking a case leaves it alone: nothing is written, and the button is off', async () => {
    const { ui, calls } = await open()
    ui.click(ui.one<HTMLInputElement>('input[aria-label="Re-price case #3 Chair"]'))
    assert.ok(ui.button(/Re-price 0 cases/).disabled)
    assert.ok(ui.button('Keep as taught').disabled)
    assert.ok(!calls.some(c => c.fn === 'pricing_training_save'))
  })
  test('Keep as taught remembers the case and writes it on the case, without saving or submitting', async () => {
    const { ui, calls } = await open()
    ui.click(ui.button('Keep as taught'))
    for (let i = 0; i < 20 && !/kept as taught/.test(ui.text()); i++) await ui.settle()
    const fns = calls.map(c => c.fn).filter(f => f !== 'pricing_part_rates_list' && f !== 'pricing_training_followers')
    assert.deepEqual(fns, ['pricing_training_keep', 'pricing_training_message'])
    assert.match(ui.text(), /#3 Chair kept as taught\./)
  })
  test('a case kept after the rate last changed is not listed; the card says every case follows Rates', async () => {
    const { ui } = await open({ cases: [follower('c3', 3, 'Chair', { rates_checked_at: day(6) })] })
    assert.match(ui.text(), /Taught cases follow Rates/)
    assert.match(ui.text(), /Every taught case that follows a rate is at today's rates\./)
    assert.equal(ui.all('input[type="checkbox"]').length, 0)
  })
  test('a person who may only look sees the cases but no tick box and no button', async () => {
    const { ui } = await open({ may: false })
    assert.match(ui.text(), /Taught cases behind Rates · 1/)
    assert.equal(ui.all('input[type="checkbox"]').length, 0)
    assert.equal(ui.all('button').length, 0)
  })
  test('draws nothing when no taught case follows a rate yet, or before the database part is applied', async () => {
    const none = await open({ cases: [] })
    assert.equal(none.ui.text().trim(), '')
    cleanup?.()
    const unapplied = await open({ cases: 'error' })
    assert.equal(unapplied.ui.text().trim(), '')
  })
})
