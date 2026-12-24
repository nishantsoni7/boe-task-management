/**
 * A quotation's drawings and documents on its PI and Order (23 Dec 2026).
 * Run: npm run test:file -- src/components/orders/quotationFiles.dom.test.tsx
 */
import { mount } from '@/lib/testing/domHarness'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { ProductFilesLink, QuotationFilesCard, filesByProduct, type PiQuotationFiles } from './QuotationFiles'

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'test'

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })
const show = (el: Parameters<typeof mount>[0]) => { const ui = mount(el); cleanup = () => ui.unmount(); return ui }

const file = (name: string) => ({ path: `u/1-${name}`, name, size: 1200 })
const FILES: PiQuotationFiles = {
  documents: [file('brief.docx')],
  products: [{ name: 'Deluxe · Bed', files: [file('bed.dwg'), file('bed.pdf')] }, { name: 'Chair', files: [file('chair.pdf')] }, { name: 'Chair', files: [] }, { name: 'Lamp', files: [] }],
}

test('the paperclip count needs a name that fits exactly one product on both sides', () => {
  const pi = (...names: (string | null)[]) => names.map((productName, i) => ({ id: `${i}`, productName }))
  assert.deepEqual([...filesByProduct(FILES, pi('deluxe ·  Bed ', 'Lamp', null))], [['0', 2]])
  assert.equal(filesByProduct(FILES, pi('Chair')).size, 0, 'two chairs were quoted, so one chair on the PI could be either')
  assert.equal(filesByProduct(FILES, pi('Deluxe · Bed', 'Deluxe · Bed')).size, 0)
  assert.equal(filesByProduct(FILES, pi('Deluxe · Bed, king')).size, 0, 'renamed on the PI')
  assert.equal(filesByProduct(null, pi('Deluxe · Bed')).size, 0)
})

test('the card lists every file, client documents first, and leaves out products without files', () => {
  const ui = show(createElement(QuotationFilesCard, { files: FILES }))
  assert.match(ui.text(), /4 files.*Team only.*Client documents.*brief\.docx.*Deluxe · Bed.*bed\.dwg.*bed\.pdf.*Chair.*chair\.pdf/)
  assert.doesNotMatch(ui.text(), /Lamp/)
})

test('no files draws nothing; a failed read is said, never silent', () => {
  assert.equal(show(createElement(QuotationFilesCard, { files: null })).text(), '')
  cleanup?.()
  assert.equal(show(createElement(QuotationFilesCard, { files: { documents: [], products: [{ name: 'Lamp', files: [] }] } })).text(), '')
  cleanup?.()
  assert.match(show(createElement(QuotationFilesCard, { files: 'failed' })).text(), /could not be read/)
})

test('beside a product: the count, or nothing', () => {
  assert.match(show(createElement(ProductFilesLink, { count: 2, product: 'Bed' })).text(), /2 files/)
  cleanup?.()
  assert.equal(show(createElement(ProductFilesLink, { count: undefined, product: 'Bed' })).text(), '')
})
