/**
 * Files on a quotation (23 Dec 2026): what may be added, the cards on a product, and the documents strip on top.
 * Run: npm run test:file -- src/components/quotations/files.dom.test.tsx
 */
import { mount } from '@/lib/testing/domHarness'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement, useState } from 'react'
import '@/lib/testing/cssModuleStub'
import { saveDoc, toLines, type Header } from '@/lib/quotations/api'
import { FILE_MAX_BYTES, refusal, type QuoteDocument, type QuoteFile } from '@/lib/quotations/files'
import type { QuoteLine } from '@/lib/quotations/math'
import { LineRow } from './ProductLine'
import { DocumentsRow } from './Files'

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })
const noop = () => {}

const drawing: QuoteFile = { path: 'u/1-headboard.pdf', name: 'headboard.pdf', size: 1200 }
const LINE: QuoteLine = {
  key: 'l1', area_key: null, name: 'King bed', size_text: '', spec: '', material: '', finish: '', category: '',
  qty_mode: 'fixed', qty: 1, unit_price: 100, tax_rate: 18, image_path: null, is_optional: false, client_note: '', internal_note: '',
}

test('what may be added: CAD drawings and photos yes; video, empty and over 25 MB no, in words', () => {
  assert.equal(refusal({ name: 'Plan.DWG', size: 10 }), null)
  assert.equal(refusal({ name: 'site.jpg', size: FILE_MAX_BYTES }), null)
  assert.match(refusal({ name: 'walk.mp4', size: 10 })!, /not a kind we keep/)
  assert.match(refusal({ name: 'a.pdf', size: 0 })!, /empty/)
  assert.match(refusal({ name: 'a.pdf', size: FILE_MAX_BYTES + 1 })!, /over 25/)
})

test('a save sends the files and reading brings them back', () => {
  const doc = saveDoc({ discount_pct: 0, fabric_amount: 0, packing_amount: 0 } as Header, [], [{ ...LINE, files: [drawing] }, LINE], 'x')
  assert.deepEqual(doc.lines.map(l => l.files), [[drawing], []])
  const row = { ...LINE, area_id: null, qty_per_unit: null, qty_fixed: 1, files: [drawing] } as unknown as Parameters<typeof toLines>[0][number]
  assert.deepEqual(toLines([row])[0].files, [drawing])
})

function Row({ start, editable = true, on = true }: { start: QuoteLine; editable?: boolean; on?: boolean }) {
  const [l, setL] = useState(start)
  return createElement(LineRow, {
    l, n: 1, area: null, unit: 'in', editable, qty: 1, total: 100, first: true, last: true, url: p => p, choicesOpen: false, onChoicesOpen: noop,
    onChange: p => setL(x => ({ ...x, ...p })), onUpload: noop, onImprove: noop, onView: noop, onRemove: noop, onMove: noop, onDuplicate: noop,
    onAddFile: async f => { setL(x => ({ ...x, files: [...(x.files ?? []), { path: f.name, name: f.name, size: f.size }] })) }, onOpenFile: on ? noop : undefined,
  })
}

describe('a product', () => {
  test('its files show without a click, and a removed one comes back with Undo', () => {
    const ui = mount(createElement(Row, { start: { ...LINE, files: [drawing] } })); cleanup = () => ui.unmount()
    assert.match(ui.text(), /Drawings and files \(1\)/); assert.match(ui.text(), /Team only/)
    ui.click(ui.one('button[aria-label="Remove headboard.pdf"]'))
    assert.doesNotMatch(ui.text(), /Drawings and files/)
    ui.click(ui.button('Undo'))
    assert.match(ui.text(), /Drawings and files \(1\)/)
  })
  test('dropping two files at once adds the good one and says why the other was not', async () => {
    const ui = mount(createElement(Row, { start: LINE })); cleanup = () => ui.unmount()
    const row = ui.one('#line-l1')
    const e = new (row.ownerDocument.defaultView!).Event('drop', { bubbles: true, cancelable: true })
    Object.assign(e, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'side view.dxf'), new File(['x'], 'walk.mp4')] } })
    await act(async () => { row.dispatchEvent(e) })
    await ui.settle()
    assert.match(ui.text(), /Drawings and files \(1\)/); assert.match(ui.text(), /side view\.dxf/)
    assert.match(ui.one('[role="alert"]').textContent!, /walk\.mp4: not a kind we keep/)
  })
  test('a reader sees files but cannot attach or remove; before the migration nothing shows', () => {
    const read = mount(createElement(Row, { start: { ...LINE, files: [drawing] }, editable: false }))
    assert.match(read.text(), /headboard\.pdf/); assert.doesNotMatch(read.text(), /Attach drawing/)
    assert.equal(read.all('button[aria-label^="Remove headboard"]').length, 0)
    read.unmount()
    const off = mount(createElement(Row, { start: LINE, on: false })); cleanup = () => off.unmount()
    assert.doesNotMatch(off.text(), /Attach drawing/)
  })
})

describe('the documents strip', () => {
  const doc: QuoteDocument = { ...drawing, name: 'brief.docx', id: 'd1', added_at: '2026-12-23T06:00:00Z', added_by: 'Priya' }
  const strip = (docs: QuoteDocument[], editable = true) => createElement(DocumentsRow, { docs, editable, onAdd: async () => {}, onRemove: async () => {}, onRestore: async () => {}, onOpen: noop })
  test('says how many, from whom and when; quiet when empty; absent for a reader with none', () => {
    const ui = mount(strip([doc])); cleanup = () => ui.unmount()
    assert.match(ui.text(), /1 document attached\. Read before pricing\./); assert.match(ui.text(), /Priya · 23 Dec/)
    ui.render(strip([])); assert.match(ui.text(), /No documents yet/)
    ui.render(strip([], false)); assert.equal(ui.all('#q-docs').length, 0)
  })
})
