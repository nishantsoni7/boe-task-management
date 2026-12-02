// The check screen of "Upload workings": what it asks for before a sheet may be submitted. Every rupee is made up.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { badgeOf, CheckSheet, money, type Item } from './UploadWorkings'
import { sheetBoxes, sheetForm, sheetLines, parseSheet, CORRECTED, type Priced } from '@/lib/pricing/training/workings'
import type { PartRate } from '@/lib/pricing/partRates'

const row = (element: string, kind: string, amount: number, reasoning = '') => ({ element, kind, way: 'amount', amount, reasoning })
const rate = (key: string, value: number): PartRate => ({ key, name: key, detail: '', unit: '%', grp: 'percent', seeded: true, rate: value, updated_at: '', updated_by_name: null })

function item(name: string, priced: Priced = 'without', over: Partial<Item> = {}): Item {
  const reading = parseSheet({ name, moq: 25, stated_total: 2500, missing: ['A mark by the legs is not explained.'],
    rows: [row('Wood', 'structure', 2000), row('Upholstery, seat', 'material', 500, CORRECTED)] })!
  const lines = sheetLines(reading)
  return { key: 1, page: { n: 1, label: 'sheet.jpg' } as Item['page'], url: 'blob:sheet', status: 'read', busy: false, error: '', issues: [], priced,
    reading, form: sheetForm(reading), lines, boxes: sheetBoxes(name, priced, lines, [rate('oh', 20), rate('mg', 20)]), box: null, picture: null, caseId: null, ...over }
}
const html = (it: Item) => renderToStaticMarkup(<CheckSheet item={it} woods={['Teak']} change={() => {}} onBox={() => {}} onPriced={() => {}} onRetry={() => {}} onSubmit={() => {}} onLater={() => {}} />)
const submit = (h: string) => /<button[^>]*>Submit this product<\/button>/.exec(h)![0]

describe('checking a read sheet', () => {
  it('a chair is ready: cost, the chair percentages, the selling price and the minimum order', () => {
    const it0 = item('Armchair')
    assert.deepEqual(money(it0), { cost: 2500, overhead: 500, margin: 500, total: 3500 })
    assert.deepEqual(badgeOf(it0), ['Ready', 'boe-badge-completed'])
    const h = html(it0)
    for (const s of ['Lounge / arm chair', 'Filled from your chair rates.', '25 pieces or more', '3,500', 'The rows add up to', CORRECTED, 'A mark by the legs', 'upholstery amounts include the fabric', 'Choose the wood']) assert.ok(h.includes(s), s)
    assert.ok(!submit(h).includes('disabled'))
  })

  it('a bench waits for a percentage and cannot be submitted, only left for later', () => {
    const it0 = item('Cane-back bench')
    assert.deepEqual(badgeOf(it0), ['Needs %', 'boe-badge-waiting'])
    const h = html(it0)
    assert.ok(h.includes('Needs you before it can be submitted') && h.includes('Enter a percentage'))
    assert.ok(submit(h).includes('disabled'))
    assert.ok(h.includes('>Leave for later<'))
  })

  it('with overhead and margin: nothing is added and no percentage is asked', () => {
    const it0 = item('Cane-back bench', 'with')
    assert.deepEqual(money(it0), { cost: null, overhead: 0, margin: 0, total: 2500 })
    const h = html(it0)
    assert.ok(h.includes('With overhead and margin') && h.includes('Nothing is added.') && !h.includes('Needs you before'))
    assert.ok(!submit(h).includes('disabled'))
  })

  it('a sheet that could not be read can be read again', () => {
    const h = html(item('Armchair', 'without', { status: 'failed', error: 'The sheet could not be read.' }))
    assert.ok(h.includes('The sheet could not be read.') && h.includes('>Read it again<') && !h.includes('Submit this product'))
  })
})
