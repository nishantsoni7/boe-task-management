/**
 * ONE PI VERSION'S PDF, FROM ITS OWN CONTENT (20270116000000) — the pure half.
 *
 * Offline. The client's print page (src/app/orders/[id]/client-pdf/[versionId],
 * the quotation's format since 14 Dec 2026) reads and renders; this proves WHAT
 * it is given for each kind of version.
 *
 * Run:
 *   npx tsx --test src/lib/orders/piVersionPdf.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PI_VERSION_PDF_VIEW_LABEL,
  VERSION_CONTENT_NOT_RECORDED,
  piVersionPdfFilename,
  piVersionPdfHref,
  piVersionPdfOrderNumber,
  piVersionPdfSource,
} from './piVersionPdf'

const SUB = '11111111-1111-4111-8111-111111111111'
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
// A canonical key (src/lib/orders/piImageKey.ts): the whole shape, hash included.
const pic = (id: string) => `submissions/${SUB}/images/${id}/representative/0-${'a'.repeat(64)}.png`

describe('a REPLACED version prints what was in force, with its own codes', () => {
  const detail = {
    source: 'captured',
    content: {
      submission: { client_name: 'Meridian', grand_total: 60000, source_workbook_name: 'PI.xlsx' },
      items: [
        { id: B, source_row: 33, item_sequence: 'B002', product_name: 'Stool', quantity: 2, cost_per_piece: 10000, total_amount: 20000, sort_order: 1 },
        { id: A, source_row: 32, item_sequence: 'B001', product_name: 'Chair', quantity: 2, cost_per_piece: 10000, total_amount: 20000, sort_order: 0 },
      ],
      images: [
        { item_id: A, role: 'representative', storage_path: pic(A) },
        { item_id: B, role: 'representative', storage_path: 'submissions/someone-else/images/x.png' },
        // A key that STARTS with this PI's folder and climbs out of it (review H1).
        { item_id: C, role: 'representative', storage_path: `submissions/${SUB}/images/../../../finance-proofs/other-client.png` },
      ],
      codes: { [A]: 1, [B]: 2 },
    },
  }
  const src = piVersionPdfSource({ detail, submissionId: SUB, orderDisplayNumber: '0524', liveCodes: new Map() })

  test('its lines, in their own order', () => {
    assert.ok(src.ok)
    if (!src.ok) return
    assert.deepEqual(src.items.map(i => i.product_name), ['Chair', 'Stool'])
    assert.equal(src.submission.client_name, 'Meridian')
  })
  test('the codes it held then — the removed stool keeps BE0002 on V1\'s PDF', () => {
    if (!src.ok) return
    assert.equal(src.productCodes.get(A), '524-BE0001')
    assert.equal(src.productCodes.get(B), '524-BE0002')
  })
  test('only pictures inside this PI\'s own folder are read', () => {
    if (!src.ok) return
    assert.equal(src.pictureByItem.get(A), pic(A))
    assert.equal(src.pictureByItem.has(B), false)
    assert.equal(src.pictureByItem.has(C), false, 'a traversal key is never read')
  })
})

describe('an EDITED version never borrows V1\'s workbook', () => {
  test('its details come from its proposal, and no workbook is named', () => {
    const src = piVersionPdfSource({
      detail: {
        source: 'proposal',
        content: {
          payload: {
            header: { client_name: 'Meridian' },
            commercial: { grand_total: 59000 },
            items: [{ id: C, source_row: 34, item_sequence: 'B004', product_name: 'Bench', quantity: 1, cost_per_piece: 15000, total_amount: 15000, sort_order: 0 }],
            item_images: [{ item_id: C, role: 'representative', storage_path: pic(C) }],
            source: { workbook_path: `submissions/${SUB}/original/v1.xlsx`, workbook_name: 'V1.xlsx' },
          },
          terms: { fabric_responsibility: 'boe' },
        },
      },
      submissionId: SUB, orderDisplayNumber: '0524', liveCodes: new Map([[C, '524-BE0004']]),
    })
    assert.ok(src.ok)
    if (!src.ok) return
    assert.equal(src.submission.source_workbook_name, null)
    assert.equal(src.submission.source_workbook_path, null)
    assert.equal(src.submission.fabric_responsibility, 'boe')
    assert.equal(src.productCodes.get(C), '524-BE0004')
    assert.equal(src.pictureByItem.get(C), pic(C))
  })
})

describe('a version replaced before content was recorded is refused, in words', () => {
  for (const source of ['snapshot', 'none']) {
    test(source, () => {
      const src = piVersionPdfSource({ detail: { source, content: { items: [] } }, submissionId: SUB, orderDisplayNumber: '0524', liveCodes: new Map() })
      assert.equal(src.ok, false)
      if (src.ok) return
      assert.equal(src.message, VERSION_CONTENT_NOT_RECORDED)
    })
  }
})

describe('the actions and the file', () => {
  test('labels say what they open', () => {
    assert.equal(PI_VERSION_PDF_VIEW_LABEL(2), 'View PI V2 (PDF)')
  })
  test('the print page, and a filename a person recognises', () => {
    assert.equal(piVersionPdfHref('o', 'v', false), '/orders/o/client-pdf/v')
    assert.equal(piVersionPdfHref('o', 'v', true), '/orders/o/client-pdf/v?download=1')
    assert.equal(piVersionPdfFilename('524', 2), 'Order-524-PI-V2.pdf')
    assert.equal(piVersionPdfFilename('5"2;4', 1), 'Order-524-PI-V1.pdf', 'nothing can break out of the header')
  })
})

describe('each version prints the Order number stored on it (20270201000000)', () => {
  test('a version issued before keeps "526"; one created since prints "0526"', () => {
    assert.equal(piVersionPdfOrderNumber('526'), '526')
    assert.equal(piVersionPdfOrderNumber('0526'), '0526', 'the stored four-digit form is printed as it is')
    assert.equal(piVersionPdfFilename(piVersionPdfOrderNumber('526')!, 2), 'Order-526-PI-V2.pdf')
    assert.equal(piVersionPdfFilename(piVersionPdfOrderNumber('0526')!, 2), 'Order-0526-PI-V2.pdf')
  })
  test('nothing usable stored reads as missing, never as a guess', () => {
    for (const missing of [null, undefined, '', '   ']) {
      assert.equal(piVersionPdfOrderNumber(missing), null, JSON.stringify(missing))
    }
  })
})

describe('the print page prints the stored number, and refuses without one', () => {
  const page = readFileSync('src/app/orders/[id]/client-pdf/[versionId]/page.tsx', 'utf8').replace(/\r\n/g, '\n')
  test('the version is read, as the reader, with its stored number', () => {
    assert.ok(page.includes(".from('order_pi_versions').select('id, order_id, submission_id, version_number, pdf_order_number, client_fabric:proposal->client_fabric')"))
    assert.ok(page.includes('const orderNumber = piVersionPdfOrderNumber(version.pdf_order_number)'))
  })
  test('the document and the filename use that one value', () => {
    assert.equal((page.match(/const orderNumber =/g) ?? []).length, 1, 'orderNumber is set once')
    assert.ok(page.includes('piVersionPdfFilename(orderNumber, version.version_number)'), 'the filename')
    assert.ok(page.includes('orderNumber, versionNumber: version.version_number'), 'the document')
  })
  test('the Order\'s number is never formatted for the PDF: it would rewrite issued PDFs', () => {
    assert.equal(/formatOrderOperationalNumber/.test(page), false)
    assert.equal(/orderNumber\s*=\s*[^\n]*display_number/.test(page), false)
  })
  test('a missing value is refused before the content is read', () => {
    const refusal = page.indexOf('if (!orderNumber) return fail(')
    assert.ok(refusal > 0 && refusal < page.indexOf("rpc('order_pi_version_detail'"))
  })
  test('the version must belong to this Order\'s PI, and the content is asked for as the reader', () => {
    assert.ok(page.includes('version.order_id !== id || version.submission_id !== submissionId'))
    assert.ok(page.includes("supabase.rpc('order_pi_version_detail', { p_version_id: versionId })"))
    assert.equal(/adminClient|service_role|SERVICE_ROLE/.test(page), false, 'nothing is read with the service role')
    assert.equal(/loadApprovedWorkbook|buildConfirmedWorkbook|source_workbook_path/.test(page), false, 'never from the workbook')
  })
})

describe('a product code is never clipped (found in the walkthrough)', () => {
  test('a row without a photo is tall enough for a two-line code', async () => {
    const { measureRowHeight } = await import('./confirmedPdf')
    const row = { code: '5-BE0004', hasImage: false, name: 'Bar stool', dimensions: '', material: '', customization: '' }
    const oneLine = measureRowHeight({ ...row, code: 'B001' } as never, 9)
    assert.ok(measureRowHeight(row as never, 9) > oneLine, '"5-BE0004" wraps to two lines, and the row makes room')
  })
})
