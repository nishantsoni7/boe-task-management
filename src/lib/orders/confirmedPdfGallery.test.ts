import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'

import { buildConfirmedPdfModel } from './confirmedPdf'
import {
  PDF_GALLERY_BAND_H, PDF_GALLERY_BOTTOM, PDF_GALLERY_HEADING_H, PDF_GALLERY_MAX, PDF_GALLERY_TOP,
  customizationGallery, paginateGallery, type PdfGalleryBlock,
} from './confirmedPdfGallery'
import { renderConfirmedPdf } from './confirmedPdfRender'
import type { PersistedItem } from './draftsView'
import type { OrderPiRow } from './orderPiHandoff'

const SUB = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const ITEM = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`
const HASH = 'a'.repeat(64)
const key = (n: number, pos: number, role = 'customization') => `submissions/${SUB}/images/${ITEM(n)}/${role}/${pos}-${HASH}.jpg`

const sub = {
  id: SUB, client_name: 'Marigold', bill_to_name: 'Marigold', ship_to_name: 'Site', creation_date: '2026-07-01',
  source_created_by: 'R', contact_number: '1', billing_address: 'A', shipping_address: 'B', order_confirmation_date: '2026-07-04',
  dispatch_commitment: '6 weeks', gross_product_amount: '100', discount_amount: '0', subtotal_after_discount: '100',
  fabric_cost: '0', fabric_cost_meaning: 'not_applicable', packing_cost: '0', packing_cost_meaning: 'included',
  packing_cost_text: 'Inclusive', transportation_amount: '0', total_before_gst: '100', gst_amount: '18', grand_total: '118',
  billing_percentage: '65',
} as unknown as OrderPiRow

const items = (n: number): PersistedItem[] => Array.from({ length: n }, (_v, i) => ({
  id: ITEM(i), source_row: 32 + i, item_sequence: String(i + 1), product_name: `Chair ${i + 1}`, quantity: 1,
  dimensions: '1', material: 'Teak', customization: null, cost_per_piece: '100', total_amount: '100', sort_order: i,
})) as PersistedItem[]

const rowsFor = (n: number, count: number) =>
  Array.from({ length: count }, (_v, i) => ({ item_id: ITEM(n), role: 'customization', position: i + 1, storage_path: key(n, i + 1), note: i === 0 ? 'Gold edge' : null }))

const model = (n: number) => buildConfirmedPdfModel({ orderNumber: '0001', submission: sub, items: items(n) })

describe('customizationGallery', () => {
  test('numbers pictures by order, keeps notes, drops foreign keys and the main photo', () => {
    const rows = [
      ...rowsFor(0, 2),
      { item_id: ITEM(0), role: 'customization', position: 3, storage_path: key(1, 3), note: 'wrong item' },
      { item_id: ITEM(0), role: 'representative', position: 0, storage_path: key(0, 0, 'representative'), note: null },
    ]
    const [b, ...rest] = customizationGallery({ items: items(2), products: model(2).products, rows, submissionId: SUB })
    assert.equal(rest.length, 0)
    assert.deepEqual(b.pictures.map(p => [p.number, p.note]), [[1, 'Gold edge'], [2, '']])
    assert.equal(b.name, 'Chair 1')
  })

  test('prints at most eight pictures a product', () => {
    const [b] = customizationGallery({ items: items(1), products: model(1).products, rows: rowsFor(0, 12), submissionId: SUB })
    assert.equal(b.pictures.length, PDF_GALLERY_MAX)
  })

  test('another PI never gets its pictures read', () => {
    const none = customizationGallery({ items: items(1), products: model(1).products, rows: rowsFor(0, 2), submissionId: 'ffffffff-0000-4000-8000-000000000000' })
    assert.deepEqual(none, [])
  })
})

describe('paginateGallery', () => {
  const block = (n: number, count: number): PdfGalleryBlock => ({
    code: `C${n}`, name: `P${n}`, pictures: Array.from({ length: count }, (_v, i) => ({ number: i + 1, path: `p${n}-${i}`, note: '' })),
  })

  test('every picture is placed once, in order, and no page overflows', () => {
    const blocks = [block(1, 8), block(2, 8), block(3, 5), block(4, 8)]
    const pages = paginateGallery(blocks)
    assert.ok(pages.length > 1)
    const seen: string[] = []
    for (const page of pages) {
      let y = PDF_GALLERY_TOP
      for (const pl of page.placements) {
        y += PDF_GALLERY_HEADING_H + Math.ceil(pl.pictures.length / 3) * PDF_GALLERY_BAND_H
        seen.push(...pl.pictures.map(p => p.path))
      }
      assert.ok(y <= PDF_GALLERY_BOTTOM, `page ends at ${y}`)
    }
    assert.deepEqual(seen, blocks.flatMap(b => b.pictures.map(p => p.path)))
  })

  test('nothing to show gives no pages', () => assert.deepEqual(paginateGallery([]), []))
})

describe('the rendered PDF', () => {
  const jpeg = () => sharp({ create: { width: 40, height: 30, channels: 3, background: '#b44' } }).jpeg().toBuffer()
  const pageCount = (b: Buffer) => (b.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length
  const meta = { title: 'Order 0001' }

  test('picture pages follow the table; an unreadable picture is left out, and two renders match', async () => {
    const m = model(2)
    const gallery = customizationGallery({ items: items(2), products: m.products, rows: [...rowsFor(0, 3), ...rowsFor(1, 1)], submissionId: SUB })
    const plain = await renderConfirmedPdf({ model: m, metadata: meta })
    const img = await jpeg()
    const withPics = await renderConfirmedPdf({ model: m, metadata: meta, gallery, loadGalleryImage: async () => img })
    assert.equal(pageCount(withPics), pageCount(plain) + 1)
    const again = await renderConfirmedPdf({ model: m, metadata: meta, gallery, loadGalleryImage: async () => img })
    assert.ok(withPics.equals(again))
    const unreadable = await renderConfirmedPdf({ model: m, metadata: meta, gallery, loadGalleryImage: async () => null })
    assert.equal(pageCount(unreadable), pageCount(plain))
  })
})
