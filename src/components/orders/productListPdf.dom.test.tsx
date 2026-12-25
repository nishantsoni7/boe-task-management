// The product list PDF (owner, 25 Dec 2026): which columns start on, what a tick changes on the sheet, and what each page's rows say.
//
// Run: npm run test:file -- src/components/orders/productListPdf.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { ProductListPdf } from './ProductListPdf'
import { PRODUCT_LIST_COLUMNS, orderListRows, productListLayout, quotationListRows, type ProductListColumn } from '@/lib/productList'
import type { PersistedProduct } from '@/lib/orders/draftsView'
import type { QuoteArea, QuoteLine } from '@/lib/quotations/math'

const product = (over: Partial<PersistedProduct> = {}): PersistedProduct => ({
  id: 'a', row: 32, itemSequence: 'B001', sourceProductCode: null, productName: 'Bar Stool', quantity: 10, dimensions: 'Seating height 30',
  material: 'MS', customization: 'Darker seat', costPerPiece: 6200, lineTotal: 62000, orderProductCode: '542-BE0001', ...over,
})
const line = (over: Partial<QuoteLine> = {}): QuoteLine => ({
  key: 'l1', area_key: 'r', name: '195-BE008 Booth Sofa', size_text: '30 x 18', spec: 'Brass legs', material: 'Oak', finish: 'Walnut', category: '',
  qty_mode: 'per_unit', qty: 2, unit_price: 100, tax_rate: 18, image_path: 'p.jpg', is_optional: false, client_note: '', internal_note: 'SECRET', ...over,
})
const room: QuoteArea = { key: 'r', name: 'Suite', style: '', multiplier: 3, unit_label: 'rooms' }

const rows = () => orderListRows([product(), product({ id: 'b', row: 33, orderProductCode: null })], r => (r === 32 ? 'main.jpg' : undefined), () => ['c1.jpg', undefined])
const openIt = () => {
  const ui = mount(createElement(ProductListPdf, { reference: 'Order 542', rows }))
  ui.click(ui.one('button'))
  return ui
}
const heads = () => Array.from(document.querySelectorAll('[role="dialog"] thead th[scope="col"]'), h => h.textContent)
const box = (label: string) => Array.from(document.querySelectorAll('[role="dialog"] label')).find(l => l.textContent === label)!.querySelector('input')!

describe('the product list PDF', () => {
  test('prices and customization pictures start off, Remarks starts on and is empty', () => {
    const ui = openIt()
    assert.deepEqual(heads(), ['Product code', 'Image', 'Product', 'Qty', 'Dimensions', 'Material', 'Customization', 'Remarks'])
    const sheet = document.querySelector('[role="dialog"] article')!
    assert.ok(!sheet.textContent!.includes('₹'))
    assert.equal(document.querySelector('[role="dialog"] tbody tr')!.lastElementChild!.textContent, '')
    ui.unmount()
  })
  test('a tick adds its column, a second takes it away, and with none there is nothing to print', () => {
    const ui = openIt()
    ui.click(box('Line total'))
    assert.ok(heads().includes('Line total'))
    assert.ok(document.querySelector('[role="dialog"] article')!.textContent!.includes('₹62,000'))
    ui.click(box('Line total'))
    assert.ok(!heads().includes('Line total'))
    for (const l of ['Product code', 'Image', 'Product', 'Qty', 'Dimensions', 'Material', 'Customization', 'Remarks (empty, to write in)']) ui.click(box(l))
    const print = Array.from(document.querySelectorAll('button')).find(b => b.textContent!.includes('Print / Save PDF'))!
    assert.equal(print.disabled, true)
    ui.unmount()
  })
  test('few columns print upright, many sideways, and the widths always fill the page', () => {
    const of = (...k: ProductListColumn[]) => productListLayout(new Set(k))
    assert.equal(of('code', 'image', 'qty', 'remarks').landscape, false)
    const all = productListLayout(new Set(PRODUCT_LIST_COLUMNS.map(c => c.key)))
    assert.equal(all.landscape, true)
    for (const l of [all, of('image')]) assert.ok(Math.abs(l.columns.reduce((s, c) => s + c.width, 0) - 100) < 0.001)
    assert.deepEqual(of('qty', 'code').columns.map(c => c.key), ['code', 'qty'], 'the order is the sheet’s, not the ticking’s')
  })
  test('an order row: its product code, or the item code on a PI draft; a picture that could not be signed is left out', () => {
    const [a, b] = rows()
    assert.equal(a.code, '542-BE0001')
    assert.equal(b.code, 'B001')
    assert.equal(b.image, null)
    assert.deepEqual(a.pictures, ['c1.jpg'])
  })
  test('a quotation row: room, quantity for every room, code apart from the name, fabric and finish with the remarks, no internal note', () => {
    const [r, o] = quotationListRows([room], [line(), line({ key: 'l2', area_key: null, name: 'Lamp', unit_price: null, is_optional: true })], 'in', p => `u/${p}`)
    assert.deepEqual([r.group, r.code, r.name, r.qty, r.total, r.image], ['Suite', '195-BE008', 'Booth Sofa', 6, 600, 'u/p.jpg'])
    assert.equal(r.dimensions, '30 x 18 in')
    assert.equal(r.customization, 'Finish: Walnut\nBrass legs')
    assert.ok(!JSON.stringify(r).includes('SECRET'))
    assert.deepEqual([o.group, o.name, o.total], ['Other products', 'Lamp (optional)', null])
  })
})
