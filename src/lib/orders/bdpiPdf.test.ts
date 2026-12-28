import test from 'node:test'
import assert from 'node:assert/strict'

import { bdpiFromPdfReading } from './bdpiPdf'

const reading = (over: Record<string, unknown> = {}) => ({
  order_number: '477', client_name: 'Grand Bell',
  items: [
    { product_name: 'Sofa', quantity: 4, rate: 16500, line_total: 66000 },
    { product_name: 'Chair', quantity: 10, rate: 2000, line_total: 20000 },
  ],
  gross_product_amount: 86000, discount_amount: 0, packing_cost: 4000, transportation_amount: 2000,
  total_before_gst: 92000, gst_amount: 16560, grand_total: 108560, ...over,
})

test('a reading that adds up becomes a BDPI; typed values win', () => {
  const r = bdpiFromPdfReading(reading(), { clientName: 'Typed Client' })
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.payload.old_order_no, '477')
  assert.equal(r.payload.client_name, 'Typed Client')
  assert.equal(r.payload.commercial.subtotal_after_discount, 86000)
  assert.deepEqual(r.payload.items.map(i => i.item_sequence), ['R1', 'R2'])
})

test('a figure that does not add up refuses the PDF', () => {
  const line = { product_name: 'Sofa', quantity: 4, rate: 16500, line_total: 66600 }
  for (const over of [
    { items: [line] },
    { gross_product_amount: 90000 },
    { total_before_gst: 95000 },
    { grand_total: 118560 },
    { grand_total: null },
    { items: [] },
    { items: [{ product_name: 'Sofa', quantity: null, rate: 1, line_total: 1 }] },
  ]) assert.equal(bdpiFromPdfReading(reading(over), {}).ok, false, JSON.stringify(over))
  assert.equal(bdpiFromPdfReading(null, {}).ok, false)
})

// The "Before Dispatch Proforma Invoice" layout (old order 477): part of the money is cash, outside the GST bill.
test('a part-billed PI is accepted and the grand total includes the cash part', () => {
  const r = bdpiFromPdfReading(reading({
    items: [{ product_name: 'Bed', quantity: 1, rate: 2540500, line_total: null, packing_cost_per_piece: 1100 }],
    gross_product_amount: 2540500, fabric_cost: 39000, packing_cost: 57300, transportation_amount: null,
    total_before_gst: 2636800, gst_amount: 474520, grand_total: 3110742, cash_amount: 578,
  }), {})
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.payload.commercial.grand_total, 3111320)
  assert.equal(r.payload.items[0].packing_cost_per_piece, 1100)
})
