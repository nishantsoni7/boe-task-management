// What Find an order draws: each found order with its source, salesperson, items
// and value left, and Add only when it can be added (not on the sheet, not added
// already, products saved, something left to pack). Orders are invented.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { FindResults, whyNot } from './FindDialog'
import type { Found } from '@/lib/orders/dispatchPlan/model'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const noop = () => undefined
const F = (over: Partial<Found>): Found => ({
  source: 'confirmed', no: '546', client: 'New Hotel', agent: 'Mohit Sharma', status: 'running', state: null,
  lines: [{ code: '546-BE0001', row: 1, item: 'Sofa', qty: 3, rate: 20000, sent: 1 }], ...over,
})
const has = (no: string) => (no === '457' ? 'sheet' : no === '500' ? 'added' : null)

test('a found order shows where it is from, who sold it, what is left, and Add', () => {
  const t = text(renderToStaticMarkup(<FindResults found={[F({})]} has={has} onAdd={noop} />))
  assert.match(t, /546 New Hotel Confirmed · Mohit · running · 1 item left ₹40,000 Add/)
})

test('Add only when it can be added; otherwise the reason', () => {
  assert.equal(whyNot(F({ no: '457' }), has), 'On the sheet')
  assert.equal(whyNot(F({ no: '500' }), has), 'Added')
  assert.equal(whyNot(F({ source: 'clickup', state: 'not_read', lines: [] }), has), 'Products not saved')
  assert.equal(whyNot(F({ source: 'clickup', state: 'saved', status: 'Dispatched' }), has), 'Dispatched')
  assert.equal(whyNot(F({ lines: [{ code: '546-BE0001', row: 1, item: 'Sofa', qty: 3, rate: 20000, sent: 3 }] }), has), 'Nothing left to pack')
  assert.equal(whyNot(F({ source: 'clickup', no: '487', state: 'saved' }), has), null)
  const t = text(renderToStaticMarkup(<FindResults found={[F({ no: '457' }), F({ source: 'clickup', no: '301', state: 'no_excel', lines: [] })]} has={has} onAdd={noop} />))
  assert.match(t, /457 New Hotel Confirmed · Mohit · running · 1 item left ₹40,000 On the sheet/)
  assert.match(t, /301 New Hotel Old order · Mohit · running Products not saved/)
  assert.doesNotMatch(t, /Add/)
})

test('nothing found says so', () => {
  assert.equal(text(renderToStaticMarkup(<FindResults found={[]} has={has} onAdd={noop} />)), 'No Confirmed Order or Old Order matches.')
})
