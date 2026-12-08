// Pricing > Rates, the chair's own rates (28 Nov 2026; 20270829000000), run for real in jsdom: the three groups, a price rise shown
// before it is saved, "still right", adding and removing a rate, and who may change one.
// Run: npm run test:file -- src/components/pricing/training/PartRates.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PartRates } from './PartRates'
import type { PartRate } from '@/lib/pricing/partRates'

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString()
const R = (key: string, name: string, detail: string, unit: string, grp: PartRate['grp'], rate: number, daysAgo = 5, seeded = true): PartRate =>
  ({ key, name, detail, unit, grp, seeded, rate, updated_at: iso(daysAgo), updated_by_name: null })
const SEED: PartRate[] = [
  R('struct_le40', 'Chair without arms', 'up to 40 pieces', 'each', 'structure', 1900), R('struct_gt40', 'Chair without arms', 'above 40 pieces', 'each', 'structure', 1700),
  R('struct_arm', 'Armchair', 'any number of pieces', 'each', 'structure', 2200),
  R('cane', 'Cane weaving', 'by area of the panel', 'per sq ft', 'parts', 350, 75), R('cushion', 'Seat cushion', 'chair', 'each', 'parts', 350),
  R('uph_arm', 'Seat upholstery', 'armchair', 'each', 'parts', 650), R('polish', 'Polish', 'chair without arms', 'each', 'parts', 450),
  R('polish_arm', 'Polish', 'armchair', 'each', 'parts', 700), R('caps', 'Brass caps', 'four on a chair', 'each', 'parts', 100),
  R('misc', 'Miscellaneous', 'standard for every chair', 'per chair', 'parts', 200),
  R('oh', 'Overhead (factory expense)', 'chairs, on the cost', '%', 'percent', 20), R('mg', 'Margin', 'chairs, on the cost', '%', 'percent', 20),
]

async function open(o: { may?: boolean; rows?: PartRate[]; error?: { code?: string; message: string }; followers?: unknown[] } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const client = { rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args })
    if (fn === 'pricing_part_rates_list') return o.error ? { data: null, error: o.error } : { data: o.rows ?? SEED, error: null }
    if (fn === 'pricing_training_followers' && o.followers) return { data: o.followers, error: null }
    return { data: null, error: null }
  } }
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } })
  const ui = mount(createElement(QueryClientProvider, { client: qc }, createElement(PartRates, { ready: true, may: o.may ?? true, client: client as never })))
  cleanup = () => ui.unmount()
  // The list arrives a moment after the mount; wait for it (or for the refusal) so no test depends on timing.
  for (let i = 0; i < 20 && !/Cane, cushion|being set up/.test(ui.text()); i++) await ui.settle()
  return { ui, calls }
}
const field = (ui: ReturnType<typeof mount>, label: string) => ui.one<HTMLInputElement>(`input[aria-label="${label}"]`)

describe('the chair rates on the Rates page', () => {
  test('shows the three groups with the rates in your notes, and no remove button on a rate the recipe reads', async () => {
    const { ui } = await open()
    await ui.settle()
    const text = ui.text()
    for (const s of ['Wooden chair structure', 'Cane, cushion, polish and fittings', 'Starting percentages for a chair', 'Armchair', 'Brass caps', 'Miscellaneous', 'Overhead (factory expense)']) assert.ok(text.includes(s), s)
    assert.equal(field(ui, 'Cane weaving, by area of the panel, rate in rupees').value, '350')
    assert.equal(field(ui, 'Margin, chairs, on the cost, percentage').value, '20')
    assert.equal(ui.all('button[aria-label^="Remove"]').length, 0)
  })

  test('a rate not reviewed for 60 days is due, with "Still right", which saves it unchanged', async () => {
    const { ui, calls } = await open()
    await ui.settle()
    assert.match(ui.text(), /due for review \(every 60 days\)/)
    ui.click(ui.button('Still right'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(calls.find(c => c.fn === 'pricing_part_rate_save')?.args, { p_key: 'cane', p_name: null, p_detail: null, p_unit: null, p_rate: 350 })
  })

  // The For you card "Rates to review" stayed for the owner (7 Dec 2026): Metal finish was added with no rate, and its row
  // offered "Still right", which sent 0 and was refused, while the page showed no Save until something was typed. An empty rate now
  // asks to be typed and carries its own Save; saving it is what clears the card.
  test('a rate never entered says to type it, offers no "Still right", and has its own Save that works once a rate is typed', async () => {
    const { ui, calls } = await open({ rows: [...SEED.filter(r => r.key !== 'cane'), { ...R('metal_finish', 'Metal finish', 'powder coating or plating', 'each', 'parts', 0), rate: null }] })
    await ui.settle()
    assert.match(ui.text(), /No rate yet: type it, then/)
    assert.ok(!/Still right/.test(ui.text()))
    assert.equal(ui.button('Save this rate').disabled, true)
    ui.type(field(ui, 'Metal finish, powder coating or plating, rate in rupees'), '300')
    assert.match(ui.text(), /What this changes/)
    ui.click(ui.button('Save this rate'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(calls.filter(c => c.fn === 'pricing_part_rate_save').map(c => c.args), [{ p_key: 'metal_finish', p_name: null, p_detail: null, p_unit: null, p_rate: 300 }])
  })

  test('typing a higher cane rate shows what it does to a chair like Chair #3 before anything is saved', async () => {
    const { ui, calls } = await open()
    await ui.settle()
    ui.type(field(ui, 'Cane weaving, by area of the panel, rate in rupees'), '380')
    const text = ui.text()
    assert.match(text, /What this changes/)
    assert.match(text, /₹350 per sq ft → ₹380 per sq ft/)
    assert.match(text, /₹4,795 → ₹4,858/)
    assert.match(text, /\+₹63/)
    assert.match(text, /Was ₹350 per sq ft · not saved yet/)
    assert.equal(calls.filter(c => c.fn === 'pricing_part_rate_save').length, 0)
  })

  test('Save writes the changed rate by its key; Cancel puts it back and writes nothing', async () => {
    const { ui, calls } = await open()
    await ui.settle()
    ui.type(field(ui, 'Cane weaving, by area of the panel, rate in rupees'), '380')
    ui.click(ui.button('Cancel'))
    assert.ok(!/What this changes/.test(ui.text()))
    assert.equal(field(ui, 'Cane weaving, by area of the panel, rate in rupees').value, '350')
    assert.equal(calls.filter(c => c.fn === 'pricing_part_rate_save').length, 0)
    ui.type(field(ui, 'Cane weaving, by area of the panel, rate in rupees'), '380')
    ui.click(ui.button('Save rate'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(calls.filter(c => c.fn === 'pricing_part_rate_save').map(c => c.args), [{ p_key: 'cane', p_name: null, p_detail: null, p_unit: null, p_rate: 380 }])
    assert.match(ui.text(), /Cane weaving, by area of the panel is now ₹380 per sq ft/)
  })

  test('a rate the recipe does not use says so, and a rate that is not a number is refused', async () => {
    const { ui, calls } = await open()
    await ui.settle()
    ui.type(field(ui, 'Brass caps, four on a chair, rate in rupees'), '120')
    assert.match(ui.text(), /does not use this rate, so it stays ₹4,795/)
    ui.click(ui.button('Cancel'))
    ui.type(field(ui, 'Cane weaving, by area of the panel, rate in rupees'), 'abc')
    ui.type(field(ui, 'Polish, chair without arms, rate in rupees'), '460')
    ui.click(ui.button('Save rate'))
    await ui.settle()
    assert.match(ui.text(), /must be a number above zero/)
    assert.equal(calls.filter(c => c.fn === 'pricing_part_rate_save').length, 0)
  })

  test('a rate typed as something that is not a number still brings up the bar, and Save names it instead of doing nothing', async () => {
    const { ui, calls } = await open()
    ui.type(field(ui, 'Cane weaving, by area of the panel, rate in rupees'), 'abc')
    assert.match(ui.text(), /What this changes/)
    ui.click(ui.button('Save rate'))
    await ui.settle()
    assert.match(ui.text(), /The rate for Cane weaving, by area of the panel must be a number above zero/)
    assert.equal(calls.filter(c => c.fn === 'pricing_part_rate_save').length, 0)
  })

  test('adds a rate by name and unit', async () => {
    const { ui, calls } = await open()
    await ui.settle()
    ui.type(ui.one<HTMLInputElement>('input[placeholder="e.g. Foam"]'), 'Foam')
    ui.type(ui.one<HTMLInputElement>('input[placeholder="Rate"]'), '120')
    ui.click(ui.button('Add'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(calls.find(c => c.fn === 'pricing_part_rate_save')?.args, { p_key: null, p_name: 'Foam', p_detail: '', p_unit: 'each', p_rate: 120 })
  })

  test('says when the name is already listed, and writes nothing', async () => {
    const { ui, calls } = await open({ rows: [...SEED, R('x_foam', 'Foam', '', 'each', 'parts', 120, 5, false)] })
    await ui.settle()
    ui.type(ui.one<HTMLInputElement>('input[placeholder="e.g. Foam"]'), 'foam')
    ui.type(ui.one<HTMLInputElement>('input[placeholder="Rate"]'), '130')
    ui.click(ui.button('Add'))
    await ui.settle()
    assert.match(ui.text(), /foam is already listed/)
    assert.equal(calls.filter(c => c.fn === 'pricing_part_rate_save').length, 0)
  })

  test('a rate the owner added can be removed; people without Create see the rates as text, with no boxes or buttons', async () => {
    const { ui, calls } = await open({ rows: [...SEED, R('x_foam', 'Foam', '', 'each', 'parts', 120, 5, false)] })
    await ui.settle()
    ui.click(ui.one('button[aria-label="Remove Foam"]'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(calls.find(c => c.fn === 'pricing_part_rate_remove')?.args, { p_key: 'x_foam' })
    ui.unmount()
    const read = await open({ may: false })
    await read.ui.settle()
    assert.match(read.ui.text(), /₹350 per sq ft/)
    assert.equal(read.ui.all('input').length, 0)
    assert.ok(!/Still right|Add a rate/.test(read.ui.text()))
  })

  test('before the database part is applied it says so instead of an empty page', async () => {
    const { ui } = await open({ error: { code: 'PGRST202', message: 'Could not find the function public.pricing_part_rates_list' } })
    await ui.settle()
    assert.match(ui.text(), /being set up: their database part has not been applied yet/)
  })
})

describe('the bar says which taught cases a typed change reaches (29 Nov 2026)', () => {
  const line = (p: Record<string, unknown>) => ({ kind: 'material', material: null, quantity: null, unit: null, rate: null, amount: 0, reasoning: null, from_ai: false, wood_amount: null, calc: null, rate_key: null, ...p })
  const chair3 = { id: 'c3', case_no: 3, name: 'Chair', variant: null, status: 'submitted', width_in: null, depth_in: null, height_in: null, rates_checked_at: null, updated_at: iso(1), lines: [
    line({ element: 'Wooden structure', kind: 'structure', quantity: 1, rate: 1900, amount: 1900, rate_key: 'struct_le40' }), line({ element: 'Finish', quantity: 1, rate: 450, amount: 450, rate_key: 'polish' }),
    line({ element: 'Cane weaving', quantity: 1.5, rate: 350, amount: 525, rate_key: 'cane' }), line({ element: 'Seat cushion', quantity: 1, rate: 350, amount: 350, rate_key: 'cushion' }),
    line({ element: 'Miscellaneous', quantity: 1, rate: 200, amount: 200, rate_key: 'misc' }),
    line({ element: 'Overhead', kind: 'overhead', amount: 685, calc: { type: 'percent', pct: 20, of: 'cost' }, rate_key: 'oh' }), line({ element: 'Margin', kind: 'margin', amount: 685, calc: { type: 'percent', pct: 20, of: 'cost' }, rate_key: 'mg' })] }
  const armchair = { ...chair3, id: 'c1', case_no: 1, name: 'Armchair', lines: [line({ element: 'Wooden structure', kind: 'structure', quantity: 1, rate: 2200, amount: 2200, rate_key: 'struct_arm' })] }

  test('names each case it reaches and by how much, and says Saving re-prices nothing', async () => {
    const { ui } = await open({ followers: [chair3, armchair] })
    await ui.settle()
    ui.type(field(ui, 'Cane weaving, by area of the panel, rate in rupees'), '380')
    const bar = ui.one('[aria-label="What this change does"]').textContent ?? ''
    assert.match(bar, /1 of 2 taught cases follow this rate: #3 Chair\s+\+₹63/)
    assert.match(bar, /Saving re-prices nothing/)
    assert.doesNotMatch(bar, /Armchair/)
  })
  test('says so when no taught case follows the changed rate, or none follows a rate yet', async () => {
    const a = await open({ followers: [chair3] })
    await a.ui.settle()
    a.ui.type(field(a.ui, 'Polish, chair without arms, rate in rupees'.replace('chair without arms', 'chair without arms')), '460')
    assert.match(a.ui.one('[aria-label="What this change does"]').textContent ?? '', /1 of 1 taught case follows this rate/)
    cleanup?.()
    const b = await open({ followers: [] })
    await b.ui.settle()
    b.ui.type(field(b.ui, 'Cane weaving, by area of the panel, rate in rupees'), '380')
    assert.match(b.ui.one('[aria-label="What this change does"]').textContent ?? '', /No taught case follows this rate, so none will be behind\./)
  })
})

describe('raising several rates at once (6 Dec 2026)', () => {
  test('ticking two and typing a percentage only fills the same boxes a typed rate fills; nothing saves until Save', async () => {
    const { ui, calls } = await open()
    await ui.settle()
    ui.click(ui.one('input[aria-label="Select Cane weaving, by area of the panel to raise with others"]'))
    ui.click(ui.one('input[aria-label="Select Brass caps, four on a chair to raise with others"]'))
    ui.type(ui.one<HTMLInputElement>('input[aria-label="Percentage to raise the selected rates by"]'), '4')
    ui.click(ui.button('Work it out for 2 selected'))
    await ui.settle()
    assert.equal(field(ui, 'Cane weaving, by area of the panel, rate in rupees').value, '364')
    assert.equal(field(ui, 'Brass caps, four on a chair, rate in rupees').value, '104')
    assert.equal(calls.some(c => c.fn === 'pricing_part_rate_save'), false)
    ui.click(ui.button('Save 2 rates'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(new Set(calls.filter(c => c.fn === 'pricing_part_rate_save').map(c => c.args.p_rate)), new Set([364, 104]))
  })
})

// Piece 2 step 2 (owner, 8 Dec 2026): the figures the taught products price that this list does not hold. The card is
// arithmetic on the followers read the page already makes, and "Add as a rate" only fills the Add a rate boxes.
describe('priced in the taught products, but not in Rates', () => {
  const line = (element: string, rate: number, more: Record<string, unknown> = {}) =>
    ({ element, kind: 'material', material: null, quantity: 1, unit: null, rate, amount: rate, reasoning: null, from_ai: false, wood_amount: null, calc: null, rate_key: null, ...more })
  const caseOf = (case_no: number, lines: unknown[]) =>
    ({ id: `c${case_no}`, case_no, name: 'Chair', variant: null, status: 'submitted', width_in: null, depth_in: null, height_in: null, rates_checked_at: null, updated_at: iso(1), lines })
  const FOLLOWERS = [
    caseOf(1, [line('Hardware', 100), line('Finish', 550)]),
    caseOf(2, [line('Hardware', 100), line('Finish', 2000)]),
  ]

  test('one price gets an Add button; one name at several prices is shown as a question instead', async () => {
    const { ui } = await open({ followers: FOLLOWERS })
    assert.match(ui.text(), /Priced in your taught products, but not in your Rates/)
    // Hardware is 100 on both products, so it can become a rate.
    assert.match(ui.text(), /Hardware/); assert.match(ui.text(), /2 products: #1, #2/)
    // Finish is 550 and 2,000: no Add, just the range and the question.
    assert.match(ui.text(), /2 different prices, on 2 products/)
    assert.match(ui.text(), /₹550 to ₹2,000/)
    assert.match(ui.text(), /These need your decision/)
    assert.equal(ui.all('button').filter(b => /Add as a rate/.test(b.textContent ?? '')).length, 1)
  })

  test('Add as a rate fills the Add a rate boxes and saves nothing by itself', async () => {
    const { ui, calls } = await open({ followers: FOLLOWERS })
    ui.click(ui.button('Add as a rate'))
    await ui.settle()
    assert.equal(ui.one<HTMLInputElement>('input[placeholder="e.g. Foam"]').value, 'Hardware')
    assert.equal(field(ui, 'Unit of the new rate').value, 'each')
    assert.equal(ui.one<HTMLInputElement>('input[placeholder="Rate"]').value, '100')
    // Nothing is written until the existing Add button is pressed: one write path, as before.
    assert.equal(calls.some(c => c.fn === 'pricing_part_rate_save'), false)
  })

  test('a person who may only look sees the figures but is offered no Add', async () => {
    const { ui } = await open({ may: false, followers: FOLLOWERS })
    assert.match(ui.text(), /Priced in your taught products, but not in your Rates/)
    assert.equal(ui.all('button').filter(b => /Add as a rate/.test(b.textContent ?? '')).length, 0)
  })

  test('nothing is drawn when every row already follows a rate', async () => {
    const { ui } = await open({ followers: [caseOf(3, [line('Cane weaving', 350, { rate_key: 'cane' })])] })
    assert.doesNotMatch(ui.text(), /but not in your Rates/)
  })
})
