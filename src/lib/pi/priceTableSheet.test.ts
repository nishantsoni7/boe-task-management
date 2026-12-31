// Draft Orders (ClickUp): the price tables that are not a BOE PI (older layout, export, sample and status sheets).
// Every workbook is built in process from invented names and prices: the repository is public.
//
// Run: npm run test:file -- src/lib/pi/priceTableSheet.test.ts

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { zipSync } from 'fflate'
import { readPriceTable } from './priceTableSheet'
import { piSheetViewOfTable, tableSubtotal } from '@/lib/orders/clickupPiSheet'
import { readDraftBdpi } from '@/lib/orders/clickupDraftBdpi'
import { convertDraft } from '@/lib/orders/clickupSheetStore'
import type { SupabaseClient } from '@supabase/supabase-js'

type Cell = string | number | null
const bytesOf = (s: string) => new TextEncoder().encode(s)
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const letters = (i: number) => String.fromCharCode(65 + i)
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8])

function book(rows: Cell[][], opts: { tab?: string; pictures?: { col: number; row: number }[] } = {}): Uint8Array {
  const sheetData = rows.map((cells, r) => {
    const cs = cells.flatMap((v, c) => v === null ? [] : [typeof v === 'number'
      ? `<c r="${letters(c)}${r + 1}"><v>${v}</v></c>`
      : `<c r="${letters(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`])
    return `<row r="${r + 1}">${cs.join('')}</row>`
  }).join('')
  const pictures = opts.pictures ?? []
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<sheetData>${sheetData}</sheetData>${pictures.length ? '<drawing r:id="rIdDraw"/>' : ''}</worksheet>`
  const anchors = pictures.map((p, i) =>
    `<xdr:twoCellAnchor><xdr:from><xdr:col>${p.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${p.row - 1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>`
    + `<xdr:to><xdr:col>${p.col + 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${p.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`
    + `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 1}" name="Picture ${i + 1}"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rIdImg${i}"/></xdr:blipFill></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>`).join('')
  const parts: Record<string, Uint8Array> = {
    '[Content_Types].xml': bytesOf(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`),
    '_rels/.rels': bytesOf(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': bytesOf(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(opts.tab ?? 'Master')}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': bytesOf(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': bytesOf(sheetXml),
    'xl/sharedStrings.xml': bytesOf(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0" uniqueCount="0"/>`),
  }
  if (pictures.length) {
    parts['xl/worksheets/_rels/sheet1.xml.rels'] = bytesOf(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdDraw" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`)
    parts['xl/drawings/drawing1.xml'] = bytesOf(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors}</xdr:wsDr>`)
    parts['xl/drawings/_rels/drawing1.xml.rels'] = bytesOf(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${pictures.map((_p, i) => `<Relationship Id="rIdImg${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${i + 1}.png"/>`).join('')}</Relationships>`)
    pictures.forEach((_p, i) => { parts[`xl/media/image${i + 1}.png`] = PNG })
  }
  return zipSync(parts)
}

const read = async (rows: Cell[][], tab?: string) => {
  const t = await readPriceTable(book(rows, { tab }))
  assert.ok(t, 'the table was not found')
  return t
}

const HEADER: Cell[] = ['Code', 'Name', 'Quantity', 'Dimensions / Shape', 'Representative Image', 'Details', 'Original Price (INR)', 'Total Cost (INR)']
const line = (code: string, qty: number, rate: number): Cell[] => [code, 'Invented Chair', qty, '20 x 20', null, 'Teak and cane', rate, qty * rate]
const foot = (label: string, amount: number): Cell[] => [null, null, null, null, label, null, amount]
const OLD: Cell[][] = [
  ['Invented Project'], HEADER,
  line('X-1', 4, 1000), line('X-2', 2, 500), ['X-9', 'Placeholder', 0, null, null, null, 700, 0],
  ['Sub Total', null, null, null, null, null, null, 5000], ['(B) Total Packing Cost (As per Actual)', null, null, null, null, null, null, 200],
  ['Total', null, null, null, null, null, null, 5200], ['GST @ 18%', null, null, null, null, null, null, 936], ['Total Billing Amount', null, null, null, null, null, null, 6136],
  ['Total Cash', null, null, null, null, null, null, -99], ['After the totals', 'Not a line', 3, null, null, null, 9, 27],
]

describe('an older PI layout', () => {
  test('lines by heading, a zero quantity left out, nothing after the totals, totals as printed', async () => {
    const t = await read(OLD)
    assert.equal(t.currency, 'INR')
    assert.deepEqual(t.lines.map(l => [l.code, l.quantity, l.rate, l.total, l.material]), [['X-1', 4, 1000, 4000, 'Teak and cane'], ['X-2', 2, 500, 1000, 'Teak and cane']])
    assert.deepEqual(t.totals.map(x => [x.kind, x.amount]), [['subtotal', 5000], ['packing', 200], ['total', 5200], ['gst', 936], ['grand', 6136]])
    assert.deepEqual(t.problems, [])
    assert.deepEqual(tableSubtotal(t), { subtotal: 5000, grandTotal: 6136 })
  })

  test("another order's GST left in a copied template is not shown", async () => {
    const t = await read(OLD.map(r => (r[0] === 'GST @ 18%' ? ['GST @ 18%', null, null, null, null, null, null, 30000] : r)))
    assert.deepEqual(t.totals.map(x => x.kind), ['subtotal', 'packing', 'total'])
    assert.match(t.problems.join(' '), /GST printed on this sheet does not match/)
  })

  test('a discount comes off once, whether the printed subtotal is before or after it', async () => {
    for (const printed of [1000, 900]) {
      const t = await read([HEADER, line('X-1', 1, 1000), foot('Discount', 100), foot('Sub Total', printed)])
      assert.deepEqual([tableSubtotal(t).subtotal, t.problems.length], [900, 0])
    }
  })

  test('no total that agrees with the lines: the order keeps its ClickUp value', async () => {
    const none = await read([HEADER, line('X-1', 1, 1000)])
    assert.equal(tableSubtotal(none).subtotal, null)
    const wrong = await read([HEADER, line('X-1', 1, 1000), foot('Sub Total', 40)])
    assert.equal(tableSubtotal(wrong).subtotal, null)
    assert.match(wrong.problems.join(' '), /does not equal the sum of the lines/)
  })
})

describe('a sheet that is not in rupees', () => {
  const withPrice = (heading: string, extra: string[] = []): Cell[][] => [['Code', 'Name', 'Quantity', heading, ...extra], ['X-1', 'Invented Table', 2, 80]]

  test('any dollar, euro or dirham heading names the currency, even beside a column headed INR', async () => {
    assert.equal((await read(withPrice('Cost per piece (INR)', ['Cost per piece USD FOB']))).currency, 'USD')
    assert.equal((await read(withPrice('Original Price (EURO)'))).currency, 'EUR')
    assert.equal((await read(withPrice('Original Price (UAE)'))).currency, 'AED')
  })

  test('an internal list whose own price column says "Cost in INR" stays in rupees', async () => {
    assert.equal((await read(withPrice('Cost in INR', ['FOB (in EURO)']))).currency, 'INR')
  })

  test('shown in its own money, gives no rupee value, and can never start payments', async () => {
    const rows = [...withPrice('Original Price (USD)'), [null, null, null, 'Sub Total', 160]]
    const t = await read(rows)
    const view = piSheetViewOfTable(t, new Map())
    assert.equal(view.currency, 'USD')
    assert.deepEqual(view.totals, [{ label: 'Sub Total', value: '$160.00' }])
    assert.deepEqual(tableSubtotal(t), { subtotal: null, grandTotal: null })
    assert.equal((await readDraftBdpi(book(rows, { tab: 'Master' }), { oldOrderNo: '900', clientName: 'Example', workbookName: 'a.xlsx' })).ok, false)
  })
})

describe('which tab, and what is not a price table', () => {
  test('a status sheet on the first tab: material and finish together, its own picture column', async () => {
    const t = await readPriceTable(book([
      ['S.No.', 'Product Image', 'Product Name', 'Material', 'Finish', 'Quantity', 'Price', 'Amount'],
      [1, null, 'Invented Sofa', 'Acacia', 'Walnut', 2, 300, 600],
    ], { tab: 'Sheet1', pictures: [{ col: 1, row: 2 }] }))
    assert.equal(t?.lines[0].material, 'Acacia, Walnut')
    assert.ok(t?.lines[0].image)
  })

  test('no price column (a finishes or dispatch sheet) is not a list', async () => {
    assert.equal(await readPriceTable(book([['Code', 'Name', 'Quantity', 'Fabric Approval'], ['X-1', 'Invented Bed', 2, 'PENDING']], { tab: 'Sheet1' })), null)
  })

  test('a broken file is not a list', async () => {
    assert.equal(await readPriceTable(new TextEncoder().encode('not a workbook')), null)
  })
})

describe('which Excel of an order is saved', () => {
  const list = book([HEADER, line('X-1', 1, 1000)], { tab: 'Master' })
  const withTotals = book([HEADER, line('X-2', 1, 1000), foot('Sub Total', 1000)], { tab: 'Master' })

  test('a newer list without totals loses to the sheet that prints them', async () => {
    const stored: Record<string, Uint8Array> = { 't1/list.xlsx': list, 't1/pi.xlsx': withTotals }
    let saved: Record<string, unknown> = {}
    const service = {
      storage: { from: () => ({ download: async (p: string) => ({ data: new Blob([stored[p] as BlobPart]), error: null }), remove: async () => ({ error: null }) }) },
      rpc: async (_name: string, args: Record<string, unknown>) => { saved = args; return { data: [], error: null } },
    } as unknown as SupabaseClient
    const file = (id: string, day: string) => ({ id, name: id, uploaded_at: `2026-10-${day}T00:00:00.000Z`, uploaded_by: '', size: 10, sha256: '' })
    const r = await convertDraft(service, { draft_id: 'd1', clickup_id: 't1', picked_file_id: null, read_key: '2:a', files: [file('list.xlsx', '05'), file('pi.xlsx', '01')] })
    assert.equal(r.state, 'saved')
    assert.equal((saved.p_sheet as { file_id: string }).file_id, 'pi.xlsx')
  })
})

describe('an export sheet with two prices', () => {
  test('only the FOB columns and the FOB subtotal are read', async () => {
    const t = await read([
      ['Code', 'Name', 'Quantity', 'Details', 'Cost Per Piece Ex-Factory (USD)', 'Total Cost Ex-Factory (USD)', 'Cost Per Piece FOB (USD)', 'Total Cost FOB (USD)'],
      ['X-1', 'Invented Bench', 2, 'Teak', 50, 100, 60, 120],
      ['Sub Total Ex-Factory', null, null, null, null, 100, 'Sub Total FOB', 120],
    ], 'Master')
    assert.equal(t.lines[0].rate, 60)
    assert.equal(tableSubtotal(t).subtotal ?? piSheetViewOfTable(t, new Map()).totals[0].value, '$120.00')
    assert.equal(piSheetViewOfTable(t, new Map()).totals.length, 1)
  })
})
