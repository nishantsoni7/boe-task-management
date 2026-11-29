// Pricing > Standards (28 Nov 2026; 20270829000100), run for real in jsdom: the five groups, entering sizes, the bar before saving, clearing,
// adding a booth capacity, and who may change what. The sizes used are EXAMPLES, not the owner's: his standards start empty.
// Run: npm run test:file -- src/components/pricing/training/Standards.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Standards } from './Standards'
import type { Standard, StandardChange } from '@/lib/pricing/standards'

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const S = (key: string, grp: Standard['grp'], name: string, detail: string, seeded = true, a: number | null = null, b: number | null = null, c: number | null = null): Standard =>
  ({ key, grp, name, detail, seeded, a, b, c, updated_at: new Date().toISOString(), updated_by_name: null })
const EMPTY: Standard[] = [
  S('dining_no', 'chairs', 'Dining chair', 'without arms'), S('dining_arm', 'chairs', 'Dining chair', 'with arms'), S('lounge', 'chairs', 'Lounge chair', ''),
  S('high_no', 'chairs', 'High chair', 'without arms'), S('high_arm', 'chairs', 'High chair', 'with arms'),
  S('bed_king', 'beds', 'King size bed', ''), S('bed_queen', 'beds', 'Queen size bed', ''),
  S('sofa2', 'sofas', '2 seater sofa', ''), S('sofa3', 'sofas', '3 seater sofa', ''), S('sofa4', 'sofas', '4 seater sofa', ''),
  S('booth_all', 'booth', 'Every booth', 'depth and height'), S('booth_2', 'booth', '2 seats', ''), S('booth_4', 'booth', '4 seats', ''),
  S('sh_chair', 'heights', 'Seat height', 'chair'), S('sh_high', 'heights', 'Seat height', 'high chair'), S('sh_lounge', 'heights', 'Seat height', 'lounge chair'), S('table_h', 'heights', 'Height of a dining table', ''),
]

async function open(o: { may?: boolean; rows?: Standard[]; history?: StandardChange[]; error?: { code?: string; message: string } } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const client = { rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args })
    if (fn === 'pricing_training_access') return { data: { uid: 'u-1', admin: true, create: o.may ?? true, approve: false }, error: null }
    if (fn === 'pricing_standards_list') return o.error ? { data: null, error: o.error } : { data: o.rows ?? EMPTY, error: null }
    if (fn === 'pricing_standard_history_list') return { data: o.history ?? [], error: null }
    return { data: 'ok', error: null }
  } }
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } })
  const ui = mount(createElement(QueryClientProvider, { client: qc }, createElement(Standards, { client: client as never })))
  cleanup = () => ui.unmount()
  // The page arrives a moment after the mount (access, then the list); wait for it, or for the refusal, so no test depends on timing.
  for (let i = 0; i < 30 && !/Chairs|being set up|Pricing is not open/.test(ui.text()); i++) await ui.settle()
  return { ui, calls }
}
const box = (ui: ReturnType<typeof mount>, label: string) => ui.one<HTMLInputElement>(`input[aria-label="${label}"]`)
const saves = (calls: { fn: string; args: Record<string, unknown> }[]) => calls.filter(c => c.fn === 'pricing_standard_save').map(c => c.args)

describe('the Standards page', () => {
  test('shows the five groups with your eight lists, all "Not entered yet" on the first day', async () => {
    const { ui } = await open()
    const text = ui.text()
    for (const s of ['Chairs', 'Beds', 'Sofas', 'Booth sofa, by seating capacity', 'Heights', 'Dining chair', 'Lounge chair', 'High chair', 'King size bed', 'Queen size bed', '2 seater sofa', '4 seater sofa', 'Every booth', 'Height of a dining table']) assert.ok(text.includes(s), s)
    assert.equal((text.match(/Not entered yet/g) ?? []).length, EMPTY.length)
    assert.equal(box(ui, 'Dining chair, without arms, width in inches').value, '')
    assert.equal(ui.all('button[aria-label^="Remove"]').length, 0)
  })

  test('a chair has width, depth and height; a bed its headboard; a booth capacity only a length; a height one number', async () => {
    const { ui } = await open()
    for (const l of ['Dining chair, without arms, width in inches', 'Dining chair, without arms, depth in inches', 'Dining chair, without arms, height in inches',
      'King size bed, headboard height in inches', 'Every booth, depth and height, depth in inches', 'Every booth, depth and height, height in inches', '4 seats, length in inches', 'Seat height, chair, height in inches']) box(ui, l)
    assert.equal(ui.all('input[aria-label^="4 seats"]').length, 1)
    assert.equal(ui.all('input[aria-label^="Seat height, chair"]').length, 1)
  })

  test('typing sizes shows the bar, Save writes them by key, and the page says it is kept', async () => {
    const { ui, calls } = await open()
    ui.type(box(ui, 'Dining chair, without arms, width in inches'), '20')
    ui.type(box(ui, 'Dining chair, without arms, depth in inches'), '21')
    ui.type(box(ui, 'Dining chair, without arms, height in inches'), '33')
    assert.match(ui.text(), /1 standard changed/)
    assert.match(ui.text(), /Dining chair, without arms new → 20 × 21 × 33 in/)
    assert.equal(saves(calls).length, 0)
    ui.click(ui.button('Save standard'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(saves(calls), [{ p_key: 'dining_no', p_a: 20, p_b: 21, p_c: 33, p_seats: null }])
    assert.match(ui.text(), /Dining chair, without arms is saved\. It is kept in Every change below/)
  })

  test('Cancel puts the boxes back and writes nothing', async () => {
    const { ui, calls } = await open()
    ui.type(box(ui, 'Lounge chair, width in inches'), '28')
    ui.click(ui.button('Cancel'))
    assert.ok(!/standard changed/.test(ui.text()))
    assert.equal(box(ui, 'Lounge chair, width in inches').value, '')
    assert.equal(saves(calls).length, 0)
  })

  test('a size that is not a number above zero is named and not saved; a half-filled row is still saved (a size can be left empty)', async () => {
    const { ui, calls } = await open()
    ui.type(box(ui, 'Lounge chair, width in inches'), 'abc')
    ui.click(ui.button('Save standard'))
    await ui.settle()
    assert.match(ui.text(), /A size for Lounge chair must be a number above zero/)
    assert.equal(saves(calls).length, 0)
    ui.type(box(ui, 'Lounge chair, width in inches'), '28')
    ui.click(ui.button('Save standard'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(saves(calls), [{ p_key: 'lounge', p_a: 28, p_b: null, p_c: null, p_seats: null }])
  })

  test('a saved size shows when it was saved, and a chair shows its seat height from Heights, or says it is missing', async () => {
    const rows = EMPTY.map(r => (r.key === 'dining_no' ? { ...r, a: 20, b: 21, c: 33 } : r.key === 'sh_chair' ? { ...r, a: 18 } : r.key === 'high_no' ? { ...r, a: 17, b: 19, c: 42 } : r))
    const { ui } = await open({ rows })
    const text = ui.text()
    assert.match(text, /Last saved .* · seat height 18 in, from Heights/)
    assert.match(text, /seat height not entered in Heights yet/)
    assert.equal(box(ui, 'Dining chair, without arms, depth in inches').value, '21')
  })

  test('clearing every box of a row saves it as cleared', async () => {
    const rows = EMPTY.map(r => (r.key === 'sh_chair' ? { ...r, a: 18 } : r))
    const { ui, calls } = await open({ rows })
    ui.type(box(ui, 'Seat height, chair, height in inches'), '')
    assert.match(ui.text(), /Seat height, chair 18 in → cleared/)
    ui.click(ui.button('Save standard'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(saves(calls), [{ p_key: 'sh_chair', p_a: null, p_b: null, p_c: null, p_seats: null }])
  })

  test('adds a booth capacity by seats, refuses a number outside 1 to 30, and says when it is already listed', async () => {
    const { ui, calls } = await open()
    ui.type(ui.one<HTMLInputElement>('input[placeholder="Seats, e.g. 10"]'), '10')
    ui.click(ui.button('Add'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(saves(calls), [{ p_key: null, p_a: null, p_b: null, p_c: null, p_seats: 10 }])
    ui.type(ui.one<HTMLInputElement>('input[placeholder="Seats, e.g. 10"]'), '31')
    ui.click(ui.button('Add'))
    await ui.settle()
    assert.match(ui.text(), /Give a number of seats from 1 to 30/)
    ui.type(ui.one<HTMLInputElement>('input[placeholder="Seats, e.g. 10"]'), '4')
    ui.click(ui.button('Add'))
    await ui.settle()
    assert.match(ui.text(), /4 seats is already listed/)
    assert.equal(saves(calls).length, 1)
  })

  test('a capacity the owner added can be removed; the eight lists have no remove button', async () => {
    const { ui, calls } = await open({ rows: [...EMPTY, S('booth_10', 'booth', '10 seats', '', false, 120)] })
    assert.equal(ui.all('button[aria-label^="Remove"]').length, 1)
    ui.click(ui.one('button[aria-label="Remove 10 seats"]'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(calls.find(c => c.fn === 'pricing_standard_remove')?.args, { p_key: 'booth_10' })
  })

  test('Every change lists who set what and when, with the sizes as written', async () => {
    const history: StandardChange[] = [{ id: 2, key: 'dining_no', name: 'Dining chair, without arms', a: 20, b: 21, c: 33, set_at: new Date().toISOString(), set_by_name: 'Nishant' }]
    const { ui } = await open({ history })
    assert.match(ui.text(), /Every change/)
    assert.match(ui.text(), /Dining chair, without arms 20 × 21 × 33 in from .*, set by Nishant/)
  })

  test('people without Create read the sizes as text, with no boxes or buttons', async () => {
    const rows = EMPTY.map(r => (r.key === 'sh_chair' ? { ...r, a: 18 } : r))
    const { ui } = await open({ may: false, rows })
    assert.match(ui.text(), /18 in/)
    assert.equal(ui.all('input').length, 0)
    assert.ok(!/Add a capacity|Save standard/.test(ui.text()))
    assert.match(ui.text(), /You can read the standards\. To change them, ask an admin for Create on Pricing/)
  })

  test('before the database part is applied it says so instead of an empty page', async () => {
    const { ui } = await open({ error: { code: 'PGRST202', message: 'Could not find the function public.pricing_standards_list' } })
    assert.match(ui.text(), /Standards are being set up: their database part has not been applied yet/)
  })
})
