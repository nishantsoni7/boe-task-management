/**
 * A PI version as the client's document, in the quotation's format (owner, 14 Dec 2026): what piClientDocument hands
 * QuotationDocument, and what the client then reads. The Grand Total printed must be the PI's own grand_total, every row
 * must add up to it, and nothing internal (dates of the Order, billing, the client's phone, Operations) may reach the page.
 *
 * Run:
 *   npm run test:file -- src/lib/orders/piClientDocument.test.tsx
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { QuotationDocument, type DocData } from '@/components/quotations/QuotationDocument'
import { formatINR } from '@/lib/currency'
import { piPdfChoice, piClientDocument, PI_PDF_ACCEPTED_LABEL, PI_PDF_PENDING_LABEL } from './piClientDocument'
import { piVersionPdfSource } from './piVersionPdf'
import { BOE_STANDARD_COMMERCIAL_TERMS } from './piTerms'
import type { PersistedItem } from './draftsView'

const SUB = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const pic = (id: string) => `submissions/${SUB}/images/${id}/representative/0-${'a'.repeat(64)}.png`
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

// A realistic PI as Edit PI stores it (piEdit.ts): paise kept, the discount an amount, transport inside Total before GST,
// GST 18% of that, and the numbers as Postgres numeric returns them (strings). Every internal field is filled in too.
const ITEMS: PersistedItem[] = [
  { id: A, source_row: 32, item_sequence: 'B001', product_name: 'Ravello Lounge Chair', quantity: '12', dimensions: '30 x 32 x 34',
    material: 'Teak', customization: 'Cushion in client fabric; Brass caps', cost_per_piece: '18500.00', total_amount: '222000.00', sort_order: 0 },
  { id: B, source_row: 33, item_sequence: 'B002', product_name: 'Torino Dining Table', quantity: 3, dimensions: '72 x 36 x 30',
    material: 'Ash', customization: null, cost_per_piece: '42750.50', total_amount: '128251.50', sort_order: 1 },
  { id: C, source_row: 34, item_sequence: 'B003', product_name: 'Bar Stool', quantity: 8, dimensions: '18 x 18 x 30',
    material: 'Iron', customization: '', cost_per_piece: 9999, total_amount: 79992, sort_order: 2 },
]
const SUBMISSION = {
  client_name: 'Aurora Hospitality', bill_to_name: 'Aurora Hotels Pvt Ltd', bill_to_gst: '08AAACA1234A1Z5',
  source_created_by: 'Nishant Soni', contact_number: '+91 90000 00001',
  gross_product_amount: '430243.50', discount_amount: '15000.00', subtotal_after_discount: '415243.50',
  fabric_cost: '24000.00', fabric_cost_meaning: 'numeric', fabric_cost_text: null,
  packing_cost: '0.00', packing_cost_meaning: 'included', packing_cost_text: null,
  transportation_amount: '6500.00', transportation_text: null,
  total_before_gst: '445743.50', gst_amount: '80233.83', grand_total: '525977.33',
  fabric_responsibility: 'client', commercial_terms_note: BOE_STANDARD_COMMERCIAL_TERMS,
  // internal: never on a client's copy
  order_confirmation_date: '2026-09-23', due_date: '2026-09-29', dispatch_commitment: 'Within 6 weeks of confirmation',
  billing_percentage: '73', bill_to_phone: '+91 98290 11111', ship_to_phone: '+91 98290 22222', client_city: 'Udaipur',
  payment_terms: 'INTERNAL-PAYMENT-TERMS',
}
const INTERNAL = ['2026-09-23', '2026-09-29', '23 Sep 2026', '29 Sep 2026', 'Within 6 weeks', '73%', '98290', 'Udaipur', 'INTERNAL-PAYMENT-TERMS']

const build = (over: Partial<Parameters<typeof piClientDocument>[0]> = {}): DocData => piClientDocument({
  submission: SUBMISSION, items: ITEMS,
  pictureByItem: new Map([[A, pic(A)], [B, pic(B)]]),
  productCodes: new Map([[A, '551-BE0001'], [B, '551-BE0002'], [C, '551-BE0003']]),
  orderNumber: '0551', versionNumber: 2, issuedAt: '2026-12-14T05:00:00Z', validDays: 7, ...over,
})
const render = (doc: DocData) => renderToStaticMarkup(<QuotationDocument doc={doc} pictureUrl={p => `https://signed.test/${p}`} />)

describe('the figures are the PI\'s own', () => {
  const doc = build()
  test('the Grand Total is the PI\'s grand_total, and every row adds up to it', () => {
    const t = doc.totals!
    assert.equal(t.grand, 525977.33)
    assert.equal(t.subtotal, 430243.5)
    assert.equal(t.discount, 15000)
    assert.equal(t.taxable, 445743.5)
    assert.deepEqual(t.gst, [{ rate: 18, base: 445743.5, gst: 80233.83 }])
    assert.equal(Math.round((t.subtotal - t.discount + doc.fabric_amount + doc.packing_amount + doc.transport_amount!) * 100) / 100, t.taxable)
    assert.equal(Math.round((t.taxable + t.gstTotal) * 100) / 100, t.grand)
    assert.equal(t.pieces, 23)
    assert.deepEqual(t.lineTotal, { [A]: 222000, [B]: 128251.5, [C]: 79992 }, 'each line\'s amount as stored, paise kept')
  })
  test('the printed totals: the PI\'s rows, its GST rate, and its Grand Total', () => {
    const page = text(render(doc))
    const at = (s: string) => { const i = page.indexOf(s); assert.ok(i > 0, s); return i }
    assert.ok(at(`Products total ${formatINR(430243.5)}`) < at(`Discount − ${formatINR(15000)}`), 'a discount AMOUNT, said without a made-up percentage')
    assert.ok(at(`Discount − ${formatINR(15000)}`) < at(`Sub total ${formatINR(415243.5)}`), 'then the products after the discount (owner, 15 Dec 2026)')
    assert.ok(at(`Sub total ${formatINR(415243.5)}`) < at(`Fabric ${formatINR(24000)}`))
    assert.ok(at(`Fabric ${formatINR(24000)}`) < at(`Transport ${formatINR(6500)}`))
    assert.ok(at(`Transport ${formatINR(6500)}`) < at(`Taxable value ${formatINR(445743.5)}`))
    assert.ok(at(`GST @18% ${formatINR(80233.83)}`) < at(`Grand total ${formatINR(525977.33)}`))
    assert.ok(page.includes('Packing: Included'), 'a worded cost is said in the notes, not as ₹0')
    assert.ok(!/Discount \d/.test(page))
  })
  test('a PI at another GST rate prints that rate', () => {
    const t = build({ submission: { ...SUBMISSION, gst_amount: '53489.22', grand_total: '499232.72' } }).totals!
    assert.deepEqual(t.gst, [{ rate: 12, base: 445743.5, gst: 53489.22 }])
    assert.equal(t.grand, 499232.72)
  })
})

describe('the products', () => {
  const doc = build()
  test('in the PI\'s order, the Order Product Code over the name, the size, the material and the customization as the list', () => {
    assert.deepEqual(doc.lines.map(l => l.name), ['551-BE0001 Ravello Lounge Chair', '551-BE0002 Torino Dining Table', '551-BE0003 Bar Stool'])
    const l = doc.lines[0]
    assert.equal(l.size_text, '30 x 32 x 34')
    assert.equal(l.material, 'Teak')
    assert.equal(l.spec, 'Cushion in client fabric; Brass caps')
    assert.equal(l.qty, 12)
    assert.equal(l.unit_price, 18500)
    const page = text(render(doc))
    assert.ok(page.includes('551-BE0001') && page.includes('Ravello Lounge Chair') && page.includes('Brass caps'))
  })
  test('a line without a picture has none, and draws no empty frame', () => {
    assert.equal(doc.lines[2].image_path, null)
    const html = render(doc)
    assert.equal((html.match(/https:\/\/signed\.test\//g) ?? []).length, 2, 'two product pictures, no third')
  })
  test('a code in another shape is left off rather than read as part of the name', () => {
    const lines = build({ productCodes: new Map([[A, 'B001']]) }).lines
    assert.equal(lines[0].name, 'Ravello Lounge Chair')
    assert.equal(lines[1].name, 'Torino Dining Table', 'no code, the name alone')
  })
})

describe('the client\'s copy says nothing internal', () => {
  test('no Order dates, billing percentage, client phone, city or payment terms; nothing about Operations', () => {
    const doc = build()
    const page = render(doc)
    for (const bad of INTERNAL) {
      assert.ok(!JSON.stringify(doc).includes(bad), `the document data carries ${bad}`)
      assert.ok(!page.includes(bad), `the page prints ${bad}`)
    }
    // (the standard terms do say "Pending payment", "resume operations" and "aligned once complete payment": the app's own words must not appear)
    assert.ok(!/pending approval|from Operations|awaiting|accepted/i.test(text(page)), 'not a word about where the version stands')
    assert.ok(!/Not Aligned|ERP/.test(text(page)))
  })
  test('the salesperson\'s own number, the Order reference and the version; the standard terms are the quotation\'s own pages', () => {
    const doc = build()
    assert.equal(doc.salesperson, 'Nishant Soni')
    assert.equal(doc.salesperson_phone, '+91 90000 00001')
    assert.equal(doc.quote_no, 'Order 0551')
    assert.equal(doc.version_no, 2)
    assert.equal(doc.company_name, 'Aurora Hotels Pvt Ltd')
    assert.ok(!(doc.notes ?? '').includes(BOE_STANDARD_COMMERCIAL_TERMS.slice(0, 40)))
    assert.ok((doc.notes ?? '').includes('Packing: Included'))
    const own = build({ submission: { ...SUBMISSION, commercial_terms_note: 'Delivery to site by the client.' } })
    assert.ok((own.notes ?? '').includes('Delivery to site by the client.'), 'a PI\'s own terms are kept')
  })
  test('a fabric cost in words is said in words', () => {
    const doc = build({ submission: { ...SUBMISSION, fabric_cost: null, fabric_cost_meaning: 'text', fabric_cost_text: 'As per actual' } })
    assert.equal(doc.fabric_amount, 0)
    assert.ok((doc.notes ?? '').includes('Fabric: As per actual'))
  })
})

describe('a replaced version prints from its captured content', () => {
  test('the content captured when V2 replaced it, with the codes it held then', () => {
    const src = piVersionPdfSource({
      detail: { source: 'captured', content: {
        submission: { ...SUBMISSION, grand_total: '474800.00' },
        items: [ITEMS[1], ITEMS[0]],
        images: [{ item_id: A, role: 'representative', position: 0, storage_path: pic(A) }],
        codes: { [A]: 1, [B]: 2 },
      } },
      submissionId: SUB, orderDisplayNumber: '0551', liveCodes: new Map(),
    })
    assert.equal(src.ok, true)
    if (!src.ok) return
    const doc = piClientDocument({
      submission: src.submission as unknown as Record<string, unknown>, items: src.items, pictureByItem: src.pictureByItem,
      productCodes: src.productCodes, orderNumber: '0551', versionNumber: 1, issuedAt: '2026-12-14T05:00:00Z', validDays: 7,
    })
    assert.equal(doc.totals!.grand, 474800)
    assert.deepEqual(doc.lines.map(l => l.name), ['551-BE0001 Ravello Lounge Chair', '551-BE0002 Torino Dining Table'])
    assert.equal(doc.lines[0].image_path, pic(A))
    assert.equal(doc.lines[1].image_path, null)
    assert.ok(text(render(doc)).includes(`Grand total ${formatINR(474800)}`))
  })
})

describe('the PDF choice while a version waits for Operations', () => {
  const V1 = { id: 'v1', versionNumber: 1 }
  const V2 = { id: 'v2', versionNumber: 2 }
  const accepted = (id: string, n: number) => ({ status: 'accepted' as const, pi_version_id: id, version_number: n })
  const live = (id: string, status: 'awaiting' | 'accepted' | 'clarification_needed') => ({ pi_version_id: id, status })
  test('V2 in force and waiting (or sent back): V2 pending, and the V1 Operations accepted', () => {
    for (const status of ['awaiting', 'clarification_needed'] as const) {
      assert.deepEqual(piPdfChoice({ current: V2, proposal: null, handoffs: { live: live('v2', status), history: [accepted('v1', 1)] } }),
        { pending: V2, accepted: V1 }, status)
    }
  })
  test('V2 staged, approved by an admin and waiting for Operations: V2 pending, and the V1 in force they accepted', () => {
    assert.deepEqual(piPdfChoice({ current: V1, proposal: { ...V2, status: 'admin_approved' }, handoffs: { live: live('v1', 'accepted'), history: [] } }),
      { pending: V2, accepted: V1 })
    assert.equal(piPdfChoice({ current: V1, proposal: { ...V2, status: 'pending' }, handoffs: { live: live('v1', 'accepted'), history: [] } }), null,
      'still with the admin: not waiting for Operations yet')
  })
  test('no choice once accepted, without a handoff, when nothing was ever accepted, or when the handoff is another version\'s', () => {
    assert.equal(piPdfChoice({ current: V2, proposal: null, handoffs: { live: live('v2', 'accepted'), history: [accepted('v1', 1)] } }), null)
    assert.equal(piPdfChoice({ current: V2, proposal: null, handoffs: { live: null, history: [accepted('v1', 1)] } }), null)
    assert.equal(piPdfChoice({ current: V2, proposal: null, handoffs: { live: live('v2', 'awaiting'), history: [{ ...accepted('v1', 1), status: 'awaiting' }] } }), null)
    assert.equal(piPdfChoice({ current: V2, proposal: null, handoffs: { live: live('v1', 'awaiting'), history: [accepted('v1', 1)] } }), null)
  })
  test('the newest accepted one is offered', () => {
    const V3 = { id: 'v3', versionNumber: 3 }
    assert.deepEqual(piPdfChoice({ current: V3, proposal: null, handoffs: { live: live('v3', 'awaiting'), history: [accepted('v2', 2), accepted('v1', 1)] } }),
      { pending: V3, accepted: V2 })
  })
  test('the words, said in the app only', () => {
    assert.equal(PI_PDF_PENDING_LABEL(2), 'PI V2 · pending approval from Operations')
    assert.equal(PI_PDF_ACCEPTED_LABEL(1), 'PI V1 · accepted')
  })
})

describe('an export PI', () => {
  test('every price the client reads is in dollars, with the rupees and rate once beside the total', () => {
    const at = (n: number) => String(Math.round(n * 93 * 100) / 100)
    const doc = build({
      submission: { ...SUBMISSION, usd_rate: '93', gross_product_amount: at(240), discount_amount: '0', subtotal_after_discount: at(240),
        fabric_cost: null, fabric_cost_meaning: 'notApplicable', packing_cost: null, packing_cost_meaning: 'notApplicable', transportation_amount: null,
        total_before_gst: at(240), gst_amount: '0', grand_total: at(240) },
      items: [{ ...ITEMS[0], quantity: 12, cost_per_piece: at(20), total_amount: at(240) }],
    })
    assert.equal(doc.totals!.grand, 240)
    const html = text(render(doc))
    assert.match(html, /\$20\b/)
    assert.match(html, /\$240\b/)
    assert.equal(html.split('₹22,320 at ₹93 per dollar').length - 1, 1)
    assert.equal(html.replace('₹22,320 at ₹93 per dollar', '').includes('₹'), false)
  })
})
