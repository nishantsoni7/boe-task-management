/**
 * WHAT A CLIENT DOCUMENT ACTUALLY SAYS — read back out of REAL PDF BYTES.
 *
 * Two rules for the generated client PDFs (20270122000000):
 *
 *   1. NO confirmation date and NO due date — from ANY source: not the
 *      app-entered dates (Sales' internal answers) and not the dates the
 *      uploaded workbook stated. The internal middleman answer is never
 *      printed either.
 *   2. The deduction row: LEFT OFF when zero or blank; "Discount" when
 *      non-zero — never "Design Fee" — whatever the workbook called it. The
 *      figures do not change.
 *
 * A column-list test cannot prove either, because one record read feeds both
 * the internal screens and the documents. So this renders the two generated
 * PDFs a client can receive, through the real builders and pdfkit, with every
 * date source populated with distinctive values, and searches the text drawn:
 *
 *   the confirmed-order PDF   POST /api/orders/[id]/documents  (buildConfirmedPdfModel)
 *   the PI version's client copy, in the quotation's format since 14 Dec 2026
 *                             /orders/[id]/client-pdf/[versionId] (piVersionPdfSource →
 *                             piClientDocument → QuotationDocument, saved by the
 *                             browser), for a live row and for a captured version:
 *                             its pages are read back as rendered markup
 *
 * NOT generated here, and NOT changed by this work: the ORIGINAL uploaded
 * workbook (served byte-for-byte by signed URL) and the confirmed Excel copy
 * (the workbook with only the Order number and corrected cells rewritten).
 * Whatever dates and wording the uploaded workbook contains, those files still
 * contain — sharing them shares that.
 *
 * Run: npx tsx --test src/lib/orders/clientDocumentPrivacy.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import { buildConfirmedPdfModel } from './confirmedPdf'
import { renderConfirmedPdf } from './confirmedPdfRender'
import { CONFIRMED_EDITABLE_CELLS } from './confirmedWorkbook'
import { piVersionPdfSource } from './piVersionPdf'
import { piClientDocument } from './piClientDocument'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { QuotationDocument } from '@/components/quotations/QuotationDocument'
import type { PersistedItem } from './draftsView'
import type { OrderPiRow } from './orderPiHandoff'

const SUB = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const METADATA = { title: 'Confirmed Order BOE/0001' }

// Every date source populated, each with a distinctive day.
const DATES = {
  order_confirmation_date: '2026-09-23',            // app-entered (internal)
  due_date: '2026-09-29',                           // app-entered (internal)
  workbook_order_confirmation_date: '2026-09-21',   // what the workbook stated
  workbook_due_date: '2026-11-27',                  // what the workbook stated
  dispatch_commitment: '6 weeks from date of confirmation',
}
const DATE_TEXT = ['23 Sep 2026', '29 Sep 2026', '21 Sep 2026', '27 Nov 2026',
  '2026-09-23', '2026-09-29', '2026-09-21', '2026-11-27']

const INTERNAL = {
  middleman_commission: 'yes',
  middleman_recipient: 'Zephyrine Quillfeather',
  middleman_commission_basis: 'amount',
  middleman_commission_amount: '43217.00',
  internal_details_confirmed_at: '2026-09-26T11:00:00Z',
  internal_details_confirmed_by: '5a1e5a1e-0000-4000-8000-00000000a001',
}
const INTERNAL_TEXT = ['Zephyrine', 'Quillfeather', '43,217', 'iddleman', 'ommission']

function row(over: Record<string, unknown> = {}): OrderPiRow {
  return {
    id: SUB,
    client_name: 'Marigold Interiors',
    bill_to_name: 'Marigold Interiors Pvt Ltd',
    ship_to_name: null,
    creation_date: '2026-07-01',
    source_created_by: 'R. Sharma',
    contact_number: '+91 98200 11223',
    bill_to_phone: null, ship_to_phone: null,
    billing_address: 'Plot 4, MIDC', shipping_address: null,
    client_city: 'Pune',
    bill_to_gst: null, ship_to_gst: null,
    discount_label: 'Design Fees',               // what the workbook printed
    gross_product_amount: '3494400.00',
    discount_amount: '94300.00',
    subtotal_after_discount: '3400100.00',
    fabric_cost: '0', fabric_cost_meaning: 'not_applicable', fabric_cost_text: null,
    packing_cost: '169960.00', packing_cost_meaning: 'numeric', packing_cost_text: null,
    transportation_amount: null, transportation_text: 'as applicable',
    total_before_gst: '3570060.00',
    gst_amount: '642610.80',
    grand_total: '4212670.80',
    commercial_terms_note: 'Given prices are ex-factory.',
    fabric_responsibility: 'boe',
    billing_percentage: null,
    source_workbook_name: null,
    source_workbook_path: null,
    ...DATES,
    ...INTERNAL,
    ...over,
  } as unknown as OrderPiRow
}

const ITEMS: PersistedItem[] = [{
  id: 'item-0', source_row: 32, item_sequence: '1', product_name: 'Cane Lounge Chair',
  quantity: 1, dimensions: null, material: null, customization: null,
  cost_per_piece: '3494400.00', total_amount: '3494400.00', sort_order: 0,
} as unknown as PersistedItem]

/** The text pdfkit drew: inflate the Flate streams, decode each TJ run. */
function pdfText(buf: Buffer): string {
  const raw = buf.toString('latin1')
  let inflated = ''
  let at = 0
  for (;;) {
    const start = raw.indexOf('stream', at)
    if (start < 0) break
    let from = start + 'stream'.length
    if (raw[from] === '\r') from++
    if (raw[from] === '\n') from++
    const end = raw.indexOf('endstream', from)
    if (end < 0) break
    try { inflated += zlib.inflateSync(Buffer.from(buf.subarray(from, end))).toString('latin1') }
    catch { /* a font or an image */ }
    at = end + 'endstream'.length
  }
  return inflated.replace(/\[([^\]]*)\]\s*TJ/g, (_m, body: string) =>
    [...body.matchAll(/<([0-9a-fA-F]+)>/g)].map(h => Buffer.from(h[1], 'hex').toString('latin1')).join(''))
}

async function rendered(submission: OrderPiRow): Promise<string> {
  const model = buildConfirmedPdfModel({ orderNumber: 'BOE/0525', submission, items: ITEMS })
  return pdfText(await renderConfirmedPdf({ model, metadata: METADATA }))
}

function assertNoDatesOrInternal(text: string, where: string) {
  assert.ok(!/CONFIRM DATE|DUE DATE|Confirm date|Due date/.test(text), `${where} has a date line`)
  for (const t of DATE_TEXT) assert.ok(!text.includes(t), `${where} printed the date "${t}"`)
  assert.ok(!text.includes('6 weeks'), `${where} printed the dispatch commitment`)
  for (const t of INTERNAL_TEXT) assert.ok(!text.includes(t), `${where} printed internal text "${t}"`)
}

describe('the confirmed-order PDF and the live PI version PDF (same builder, same row)', () => {
  test('the extraction works — the PDF says what it obviously says', async () => {
    const text = await rendered(row())
    assert.ok(text.includes('BOE/0525'))
    assert.ok(text.includes('Marigold Interiors'))
    assert.ok(text.includes('42,12,670.80'), 'the grand total is there')
  })

  test('NO date from the app or the workbook, and no middleman detail — with every source populated', async () => {
    assertNoDatesOrInternal(await rendered(row()), 'the confirmed PDF')
  })

  test('the ₹94,300 case: printed as "Discount", never "Design Fee", figures unchanged', async () => {
    // The workbook said "Design Fees"; the generated PI follows the convention.
    const text = await rendered(row())
    assert.ok(/\bDiscount\b/.test(text))
    assert.ok(!/Design Fee/i.test(text), 'no Design Fee label for a non-zero deduction')
    assert.ok(text.includes('Rs. 94,300'), 'the same amount')
    assert.ok(text.includes('Subtotal after discount'))
    assert.ok(text.includes('Rs. 34,00,100'), 'the same subtotal — deducted')
    assert.ok(text.includes('Rs. 35,70,060') && text.includes('Rs. 42,12,670.80'), 'the totals are untouched')
  })

  test('the zero case: the row is left off entirely, whatever it was called', async () => {
    for (const discount_amount of ['0', '0.00', null]) {
      const text = await rendered(row({ discount_amount, subtotal_after_discount: '3494400.00' }))
      assert.ok(!/\bDiscount\b/.test(text), `no Discount row (${String(discount_amount)})`)
      assert.ok(!/Design Fee/i.test(text), `no Design Fee row (${String(discount_amount)})`)
      assert.ok(!text.includes('Rs. 0 '), 'no zero row')
      // ...and the next line says what it is: a subtotal, not one "after" a
      // discount that is not there. The figure is the workbook's own.
      assert.ok(!/after discount/i.test(text), `no "after discount" (${String(discount_amount)})`)
      assert.ok(/\bSubtotal\b/.test(text) && text.includes('Rs. 34,94,400'), `"Subtotal" with the same figure (${String(discount_amount)})`)
    }
  })
})

describe('the PI version\'s client copy (the quotation\'s format), live and CAPTURED', () => {
  const clientCopy = (submission: OrderPiRow) => {
    const src = piVersionPdfSource({
      detail: { source: 'captured', content: { submission, items: ITEMS, images: [], codes: {} } },
      submissionId: SUB, orderDisplayNumber: '0525', liveCodes: new Map(),
    })
    assert.equal(src.ok, true)
    if (!src.ok) throw new Error('unreachable')
    const doc = piClientDocument({
      submission: src.submission as unknown as Record<string, unknown>, items: src.items, pictureByItem: src.pictureByItem,
      productCodes: src.productCodes, orderNumber: '0525', versionNumber: 2, issuedAt: '2026-12-14T05:00:00Z', validDays: 7,
    })
    const html = renderToStaticMarkup(createElement(QuotationDocument, { doc, pictureUrl: (p: string) => p }))
    return { data: JSON.stringify(doc), text: html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ') }
  }
  test('a version carrying every date and the middleman answers prints none of them', () => {
    const { data, text } = clientCopy(row())
    assert.ok(text.includes('Cane Lounge Chair') && text.includes('Order 0525'), 'the version rendered')
    assert.ok(text.includes('₹42,12,670.8'), 'its own Grand Total')
    assertNoDatesOrInternal(text, 'the client copy')
    assertNoDatesOrInternal(data, 'the client copy\'s data')
    assert.ok(/\bDiscount\b/.test(text) && !/Design Fee/i.test(text))
  })
  test('the print page dates the copy the day it is made, from no Order or PI date', () => {
    const page = fs.readFileSync('src/app/orders/[id]/client-pdf/[versionId]/page.tsx', 'utf8')
    assert.ok(page.includes('issuedAt: new Date().toISOString()'))
    assert.ok(!/confirm_date|due_date|order_confirmation_date|dispatch_commitment/.test(page))
  })
})

/** The day (YYYYMMDD) of CreationDate and ModDate. pdfkit writes each as an
 *  indirect object — `/CreationDate 13 0 R` … `13 0 obj (D:…) endobj`. */
function metadataDays(raw: string): string[] {
  return [...raw.matchAll(/\/(CreationDate|ModDate)\s+(\d+) 0 R/g)].map(m => {
    const obj = new RegExp(`(?:^|\\n)${m[2]} 0 obj\\s*\\(D:(\\d{8})`).exec(raw)
    return obj ? obj[1] : 'unresolved'
  })
}

describe('the PDF FILE, not only its pages: no date in its metadata', () => {
  // A PDF's CreationDate / ModDate are one "Document properties" click away.
  // Both routes used to stamp the Order's confirm date there — the internal
  // confirmation date. The renderer now stamps one fixed instant and takes no
  // date from any caller (PdfMetadata has no date field).
  test('CreationDate and ModDate are the Unix epoch, and no 2026 date is anywhere in the file', async () => {
    const model = buildConfirmedPdfModel({ orderNumber: 'BOE/0525', submission: row(), items: ITEMS })
    const raw = (await renderConfirmedPdf({ model, metadata: METADATA })).toString('latin1')
    assert.deepEqual(metadataDays(raw), ['19700101', '19700101'], 'both metadata dates are the fixed epoch')
    assert.ok(!/D:2026/.test(raw), 'no 2026 date is stamped anywhere')
    for (const t of ['2026-09-23', '2026-09-29', '20260923', '20260929']) {
      assert.ok(!raw.includes(t), `the file does not carry ${t}`)
    }
  })

  test('the PDF route passes no date to the renderer', () => {
    for (const route of ['src/app/api/orders/[id]/documents/route.ts']) {
      const source = fs.readFileSync(route, 'utf8').replace(/\r/g, '')
      const at = source.indexOf('metadata: {')
      assert.ok(at > -1, `${route} renders with metadata`)
      const block = source.slice(at, source.indexOf('}', at))
      assert.ok(!/date|confirm_date|due_date/.test(block), `${route} passes no date in its PDF metadata`)
    }
  })
})

describe('the confirmed Excel: only the Order number and the template cells are written', () => {
  // The confirmed Excel is the uploaded workbook with the Order number and the
  // record's corrections written into NAMED cells; buildConfirmedWorkbook
  // REFUSES any other key (WORKBOOK_UNSUPPORTED). So no app date and no
  // commission can reach it unless one of these names does.
  test('no editable cell is a date or an internal detail', () => {
    for (const key of Object.keys(CONFIRMED_EDITABLE_CELLS)) {
      assert.ok(!/date|due|confirm|middleman|commission|internal/i.test(key), `${key} must not be a writable Excel cell`)
    }
  })

  test('the documents route hands the workbook exactly those cells, nothing else', () => {
    const source = fs.readFileSync('src/app/api/orders/[id]/documents/route.ts', 'utf8').replace(/\r/g, '')
    const at = source.indexOf('const corrections = {')
    assert.ok(at > -1, 'the corrections object is where the route builds it')
    const block = source.slice(at, source.indexOf('\n  }', at))
    const keys = [...block.matchAll(/^\s+([a-z_]+):/gm)].map(m => m[1]).sort()
    assert.deepEqual(keys, Object.keys(CONFIRMED_EDITABLE_CELLS).sort())
  })
})
