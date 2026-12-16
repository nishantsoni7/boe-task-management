// Draft Orders (ClickUp), step 2: an old order's Excel as its payments and dispatch (BDPI). Invented figures only.

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { PiParseResult } from '@/lib/pi/types'
import type { QuotationSheet } from '@/lib/pi/quotationSheet'
import { bdpiFromQuotation } from './bdpiImport'
import { draftBdpiFromPi } from './clickupDraftBdpi'

const typed = { oldOrderNo: '601', clientName: 'Example Client', workbookName: '601.xlsx' }

const line = (row: number, quantity: number | null, costPerPiece: number | null, lineTotal: number | null) => ({
  row, sourceProductCode: null, productName: quantity === null ? null : `Product ${row}`, quantity, dimensions: null, material: null,
  costPerPiece, lineTotal, itemSequence: `B${row}`, customization: null, representativeImage: null, customizationImages: [],
})
const amount = (a: number | null) => ({ amount: a, text: null, zeroMeaning: null, cell: 'I1' })
const pi = (products: ReturnType<typeof line>[], blocking: { code: string; row: number }[] = [], warnings: string[] = []): PiParseResult => ({
  ok: true, blockingIssues: blocking, warnings: warnings.map(code => ({ code })),
  data: {
    header: { sourceOrderNumber: null, billToName: null, shipToName: null }, products, fabricFinish: null,
    commercial: { discount: 0, subtotalAfterDiscount: amount(2000), fabricCost: amount(null), packingCost: amount(null), transportation: amount(null),
      totalBeforeGst: amount(2000), gst: amount(360), grandTotal: amount(2360), grossProductAmount: 2000 },
    piTerms: { fabricResponsibility: null, commercialTermsNote: null },
  },
}) as unknown as PiParseResult

describe('a PI', () => {
  test('rows nobody ordered (quantity 0, or empty) are left out and said so', () => {
    const r = draftBdpiFromPi(pi([line(32, 2, 1000, 2000), line(33, 0, 500, 0), line(34, null, null, 0)], [
      { code: 'PRODUCT_QUANTITY_INVALID', row: 33 }, { code: 'PRODUCT_NAME_MISSING', row: 34 },
      { code: 'PRODUCT_QUANTITY_INVALID', row: 34 }, { code: 'PRODUCT_COST_INVALID', row: 34 },
    ]), typed)
    assert.ok(r.ok)
    assert.deepEqual(r.payload.items.map(i => i.item_sequence), ['B32'])
    assert.ok(r.notes.some(n => n.startsWith('2 line(s) with no quantity')))
  })

  test('a quantity with no price, or an amount with no quantity, refuses it and names the row', () => {
    const noPrice = draftBdpiFromPi(pi([line(32, 2, 1000, 2000), line(33, 4, null, 0)], [{ code: 'PRODUCT_COST_INVALID', row: 33 }]), typed)
    assert.deepEqual(noPrice, { ok: false, reason: 'In this Excel row 33 has no price.' })
    const money = draftBdpiFromPi(pi([line(32, 2, 1000, 2000), line(33, 0, 500, 500)], [{ code: 'PRODUCT_QUANTITY_INVALID', row: 33 }]), typed)
    assert.deepEqual(money, { ok: false, reason: 'In this Excel row 33 has no quantity.' })
  })

  test('totals that do not add up refuse it, whichever one is wrong', () => {
    for (const code of ['SUBTOTAL_MISMATCH', 'TOTAL_BEFORE_GST_MISMATCH', 'GST_MISMATCH', 'GRAND_TOTAL_MISMATCH', 'LINE_TOTAL_MISMATCH']) {
      assert.deepEqual(draftBdpiFromPi(pi([line(32, 2, 1000, 2000)], [], [code]), typed), { ok: false, reason: 'The totals of this Excel do not add up.' }, code)
    }
  })
})

describe('a quotation', () => {
  const sheet = (totals: [string, number][], over: Partial<QuotationSheet> = {}): QuotationSheet => ({
    title: null, client: 'From The Sheet', date: null, ref: null, orderNo: null, footnotes: [], problems: [],
    lines: [
      { row: 7, code: 'C1', name: 'Table', description: 'Round', quantity: 2, unitPrice: 1000, total: 2000, notes: null, image: null },
      { row: 8, code: 'C1', name: 'Stool', description: null, quantity: 1, unitPrice: 500, total: 500, notes: null, image: null },
    ],
    totals: totals.map(([label, a]) => ({ label, amount: a })), ...over,
  })

  test('before GST is the printed grand total less the tax, so an extra only in the grand total is still owed', () => {
    const r = bdpiFromQuotation(sheet([['Subtotal', 2500], ['Discount', -100], ['Tax (18%)', 468], ['Grand Total', 3068]]), typed)
    assert.ok(r.ok)
    const c = r.payload.commercial
    assert.deepEqual([c.gross_product_amount, c.discount_amount, c.subtotal_after_discount, c.total_before_gst, c.gst_amount, c.grand_total], [2500, 100, 2400, 2600, 468, 3068])
    assert.equal(r.payload.client_name, 'Example Client')
    assert.deepEqual(r.payload.items.map(i => i.item_sequence), ['C1', 'C1-R8'], 'a repeated code stays two lines')
  })

  test('no grand total: subtotal less discount; no total at all refuses it', () => {
    const r = bdpiFromQuotation(sheet([['Subtotal', 2500], ['Discount', 100]]), typed)
    assert.ok(r.ok && r.payload.commercial.total_before_gst === 2400 && r.payload.commercial.gst_amount === null)
    assert.equal(bdpiFromQuotation(sheet([]), typed).ok, false)
  })
})
