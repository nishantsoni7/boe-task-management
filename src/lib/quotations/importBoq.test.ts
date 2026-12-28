// Phase 3, Import: client BOQs into review rows, and review rows into the quotation. Every fixture is invented in
// shape after a real designer BOQ (room-type title rows, Sr No / Description / Size / Qty / Remarks columns).

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { addToQuote, gridFromText, priceOf, qtyOf, readGrid, roomsOf, type Cell } from './importBoq'
import { ImportError, pastedIsTable, pricedRows, readFailure, readPastedText, readSpreadsheet } from './importFile'

describe('pasted text: a table is read here, a message goes to the AI reader (6 Dec 2026)', () => {
  test('rows copied from Excel with their headings are a table', () => {
    assert.equal(pastedIsTable('Description\tSize\tQty\nKing bed\t6\'0" x 6\'6"\t56'), true)
  })
  test('the owner\'s WhatsApp example is a message, not a table', () => {
    const msg = 'Big long table -- 12 nos \nWidth:70cm\nHeight:31cm\nLength:201cm\n\nSmall long table - 8 nos \nLength- 120 cm \nWidth - 70cm \nHeight - 31cm'
    assert.equal(pastedIsTable(msg), false)
    assert.equal(pastedIsTable('Need 20 dining chairs in teak, cane back, for our cafe in Jaipur'), false)
  })
})

const BOQ: Cell[][] = [
  ['Example Resort – Typical Rooms BOQ'],
  [],
  ['Sr. No.', 'Description of Item', 'Size (L x W x H)', 'Material / Specification', 'Qty (Nos)', 'Remarks'],
  [null, 'CORPORATE ROOM (18 ROOMS)'],
  [1, 'Twin bed with back panel', `4'0" x 6'6" x 1'6"`, 'Sheesham wood', 18, 'Pair per room'],
  [2, 'Bedside table', `1'6" x 1'6"`, 'Sheesham wood', 36, ''],
  [3, 'TV unit', '', 'MDF + veneer', 18, ''],
  [null, 'BOHO ROOM (56 ROOMS)'],
  [4, 'King bed', `6'0" x 6'6"`, 'Cane + teak', 56, ''],
  [5, 'Wardrobe', `6'0" x 2'0" x 7'0"`, 'Ply + laminate', 39, 'Only in larger rooms'],
  [6, 'Luggage rack', '', '', null, ''],
  [null, 'Grand Total'],
]

describe('reading a BOQ grid', () => {
  test('finds the heading row and the room titles, and turns room-type totals into per-room quantities', () => {
    const { rows, headerRow } = readGrid(BOQ)
    assert.equal(headerRow, 3)
    assert.deepEqual(rows.map(r => [r.room, r.rooms, r.name]), [
      ['CORPORATE ROOM', 18, 'Twin bed with back panel'], ['CORPORATE ROOM', 18, 'Bedside table'], ['CORPORATE ROOM', 18, 'TV unit'],
      ['BOHO ROOM', 56, 'King bed'], ['BOHO ROOM', 56, 'Wardrobe'], ['BOHO ROOM', 56, 'Luggage rack'],
    ])
    // 36 bedside tables over 18 rooms → 2 per room (marked: the file did not say which it meant)
    assert.deepEqual([rows[1].qty, rows[1].qtyMode, rows[1].doubtful.includes('qty')], [2, 'per_unit', true])
    // 39 wardrobes in 56 rooms does not divide: kept as written and marked
    assert.deepEqual([rows[4].qty, rows[4].doubtful.includes('qty')], [39, true])
    // no quantity at all: marked
    assert.deepEqual([rows[5].qty, rows[5].doubtful], [null, ['qty', 'size']])
    assert.equal(rows[0].material, 'Sheesham wood')
    assert.equal(rows[0].note, 'Pair per room')
    assert.equal(rows[0].source, 'Row 5')
  })

  test('BOE\'s own quotation Excel: Product is the name, Description gives size and material (9 Dec 2026)', () => {
    const grid: Cell[][] = [
      ['PRODUCTS'],
      ['#', 'IMAGE', 'PRODUCT', 'DESCRIPTION', 'QTY', 'UNIT PRICE', 'LINE TOTAL'],
      [1, null, 'CONTEMPORARY/ BED', `BED: 4' x 6'6" x 1'6" - ASH VENEER, METAL LEG\nBACK PANEL: 11'6"x3'6"x3" - ASH VENEER`, 18, 64000, null],
      [2, null, 'CONTEMPORARY/ BEDSIDE TABLE', `2'4" x 1'6" x 1'6"H - ASH WOOD AND MS LEGS`, 18, 10800, null],
      [3, null, 'BOHO/ BEDSIDE TABLE', `1'6" x 1'6" x 1'6"- ASH WOOD and ASH VENEER and MS Legs`, 112, 11900, null],
      [4, null, 'BOHO TV Unit', 'Fluted shutters', 14, 9000, null],
      [5, null, 'BOHO LUGGAGE RACK', `6'0" x 2'7" x 2'0" Ash Wood Veneer\nNote: LUGGAGE RACK - Wood`, 56, 23200, null],
      [6, null, 'MDF SHELF', '18 x 20 MDF', 2, 900, null],
    ]
    const { rows, headerRow } = readGrid(grid)
    assert.equal(headerRow, 2)
    assert.deepEqual(rows.map(r => [r.name, r.size, r.material, r.spec, r.price]), [
      // two pieces in one cell (10 Dec 2026, owner's pick): each piece labelled in both boxes
      ['CONTEMPORARY/ BED', 'Bed 48 × 78 × 18; Back panel 138 × 42 × 3', 'Bed: ASH VENEER, METAL LEG; Back panel: ASH VENEER', '', 64000],
      ['CONTEMPORARY/ BEDSIDE TABLE', '28 × 18 × 18', 'ASH WOOD AND MS LEGS', '', 10800], // the "H" of 1'6"H no longer stops inches
      ['BOHO/ BEDSIDE TABLE', '18 × 18 × 18', 'ASH WOOD and ASH VENEER and MS Legs', '', 11900],
      ['BOHO TV Unit', '', '', 'Fluted shutters', 9000],
      ['BOHO LUGGAGE RACK', '72 × 31 × 24', 'Ash Wood Veneer', 'Note: LUGGAGE RACK - Wood', 23200], // no dash; the note line goes to Remarks
      ['MDF SHELF', '18 x 20', 'MDF', '', 900], // the M of MDF is not taken for metres
    ])
    // pieces too long for the boxes stay whole in Remarks rather than being cut
    const long = readGrid([['Product', 'Description', 'Qty'], ['Set', `A: 1' x 1' - ${'oak '.repeat(20)}\nB: 2' x 2' - ${'teak '.repeat(20)}`, 1]]).rows[0]
    assert.deepEqual([long.size, long.material, long.spec.split('\n').length], ['', '', 2])
    // a sheet whose only name column is "Description" still reads it as the name
    assert.equal(readGrid([['Description', 'Qty'], ['Sofa', 2]]).rows[0].name, 'Sofa')
  })

  test('room counts and quantities are read from the usual ways of writing them', () => {
    assert.equal(roomsOf('BOHO ROOM (56 ROOMS)'), 56)
    assert.equal(roomsOf('Suite – 4 keys'), 4)
    assert.equal(roomsOf('Deluxe room x 22'), 22)
    assert.equal(roomsOf('Lobby'), null)
    assert.equal(qtyOf('2 nos'), 2)
    assert.equal(qtyOf('1,200'), 1200)
    assert.equal(qtyOf('-'), null)
  })

  test('pasted rows from Excel (tabs) read the same way; a list without headings still gives products', () => {
    const pasted = readPastedText('Description\tSize\tQty\nDining chair\t18" x 20"\t40\nDining table\t72 x 36\t10')
    assert.deepEqual(pasted.rows.map(r => [r.name, r.size, r.qty, r.qtyMode]), [['Dining chair', '18" x 20"', 40, 'fixed'], ['Dining table', '72 x 36', 10, 'fixed']])
    const loose = readGrid(gridFromText('Lounge chair   30 x 30   12\nCoffee table   48 x 24   3'))
    assert.deepEqual(loose.rows.map(r => [r.name, r.qty]), [['Lounge chair', 12], ['Coffee table', 3]])
  })
})

describe('L | W | H headings', () => {
  const head = ['S/O', 'Item', 'L', 'W', 'H', 'Image', 'QTY', 'UNIT']
  test('three numbers make one size', () => {
    const { rows } = readGrid([head, [1, 'Table', 1350, 900, 750, null, 14, 'PCS']])
    assert.deepEqual(rows.map(r => [r.name, r.size, r.material, r.qty]), [['Table', '1350 x 900 x 750', '', 14]])
  })
  test('a whole size typed under L and a description under H are told apart', () => {
    const { rows } = readGrid([head, [1, '桌子', '圆900* 1050', null, '桌面油漆颜色按样 ，斜边\n底脚铁艺黑色 单柱*1', null, 4, 'PCS']])
    assert.deepEqual(rows.map(r => [r.size, r.material]), [['圆900* 1050', '桌面油漆颜色按样 ，斜边 底脚铁艺黑色 单柱*1']])
  })
})

describe('an old .xls file with pictures', () => {
  // The smallest workbook that holds one: records written by hand, as no library here writes .xls pictures.
  const le = (n: number, size: number) => Array.from({ length: size }, (_, i) => (n >>> (8 * i)) & 255)
  const record = (id: number, data: number[]) => [...le(id, 2), ...le(data.length, 2), ...data]
  const shape = (type: number, body: number[], head = 0) => [...le(head, 2), ...le(type, 2), ...le(body.length, 4), ...body]
  const png = [0x89, 0x50, 0x4e, 0x47, 1, 2, 3]
  const blip = shape(0xf01e, [...Array(17).fill(0), ...png], 0x6e0 << 4)
  const group = shape(0xf007, [...Array(36).fill(0), ...blip], 2)
  // Top edge low in row index 1: the picture belongs to the next one (sheet row 3).
  const placed = shape(0xf004, [...shape(0xf00b, [...le(0x4104, 2), ...le(1, 4)], 0x13), ...shape(0xf010, [0, 0, 1, 0, 0, 0, 1, 0, 200, 0, 2, 0, 0, 0, 3, 0, 0, 0])], 15)

  test('each picture comes out whole, on the row it sits on', async () => {
    const XLSX = await import('xlsx')
    const { xlsPicturesBySheet } = await import('./xlsPictures')
    const bof = record(0x809, [0, 6, 5, 0])
    const globals = (at: number) => [...bof, ...record(0x85, [...le(at, 4), 0, 0, 1, 0, 65]), ...record(0xeb, group), ...record(0x0a, [])]
    const book = [...globals(globals(0).length), ...bof, ...record(0xec, placed), ...record(0x0a, [])]
    const { CFB } = (XLSX as unknown as { default?: typeof XLSX }).default ?? XLSX
    const cfb = CFB.utils.cfb_new()
    CFB.utils.cfb_add(cfb, '/Workbook', Uint8Array.from(book))
    const found = xlsPicturesBySheet(XLSX, new Uint8Array(CFB.write(cfb, { type: 'array' }) as ArrayLike<number>), ['A']).get('A') ?? []
    assert.deepEqual(found.map(p => [p.row, p.col, p.blob.type]), [[3, 1, 'image/png']])
    assert.deepEqual([...new Uint8Array(await found[0].blob.arrayBuffer())], png)
  })
})

describe('an .xlsx file with pictures', () => {
  test('rows and the picture anchored on a row come through together', async () => {
    const mod = await import('exceljs')
    const ExcelJS = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod
    const wb = new ExcelJS.Workbook()
    wb.addWorksheet('Cover').addRow(['Example cover sheet'])
    const ws = wb.addWorksheet('BOQ')
    ws.addRow(['Item', 'Image', 'Size', 'Qty'])
    ws.addRow(['Arm chair', null, '30 x 30', 4])
    ws.addRow(['Side table', null, '18 x 18', 2])
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
    const id = wb.addImage({ base64: png.toString('base64'), extension: 'png' })
    ws.addImage(id, { tl: { col: 1, row: 2 }, ext: { width: 40, height: 40 } }) // row index 2 = sheet row 3
    const bytes = await wb.xlsx.writeBuffer()
    const res = await readSpreadsheet(new File([bytes as ArrayBuffer], 'boq.xlsx'))
    assert.deepEqual(res.rows.map(r => [r.name, r.qty, r.picture]), [['Arm chair', 4, null], ['Side table', 2, 0]])
    assert.equal(res.pictures.length, 1)
    assert.match(res.note, /sheet "BOQ"/)
  })
})

// Shaped after the owner's real PIs (the headings as BOE writes them; the products invented).
const PI: Cell[][] = [
  ['PI from quotation QT-1'], [], ['Order no:-'],
  ['Code', 'Name', 'Quantity', 'Dimension in inches\n& Shape', 'Representative Image', null, 'Material', 'Cost per piece (INR)', 'Total Cost (INR)', null, 'Customization', 'Price in White Ash', 'Cost per piece (USD)'],
  ['AB001-B001', 'Chair', 40, 'Standard Dimension seating height 18"', null, null, 'Acacia wood and upholstery', 4800, 192000, 'B001', 'With arms', 5100, 60],
  ['AB001-B002', 'Bed Option -01', 12, 'king size', null, null, 'Acacia wood', '₹ 25,500', 306000, 'B002', null, null, null],
  ['AB001-B003', 'Booth sofa', 0, 'Length -60"', null, null, 'Acacia wood', 25100, 0, 'B003', '', null, null],
  [null, null, null, null, null, null, 'Discount', null, 1000],
  [null, null, null, null, null, null, 'Sub Total', null, 497000],
]

describe('a BOE PI', () => {
  test('brings the price, the material, the size and the customization of every product, and not the footer or the other price columns', () => {
    const { rows } = readGrid(PI)
    assert.deepEqual(rows.map(r => [r.name, r.qty, r.size, r.material, r.price, r.spec]), [
      ['Chair', 40, 'Standard Dimension seating height 18"', 'Acacia wood and upholstery', 4800, 'With arms'],
      ['Bed Option -01', 12, 'king size', 'Acacia wood', 25500, ''],
      ['Booth sofa', null, 'Length -60"', 'Acacia wood', 25100, ''], // quantity 0 (an option): kept, marked
    ])
    assert.ok(rows[2].doubtful.includes('qty'))
    assert.ok(rows.every(r => !r.doubtful.includes('price')))
  })

  test('"Original Price" and a bare "Cost" are the price too; a price missing on one product is marked', () => {
    const old = readGrid([['Code', 'Name', 'Quantity', 'Dimensions / Shape', 'Original Price (INR)', 'Total Cost (INR)'], ['A', 'Table', 4, '54 x 30', 30500, 122000], ['B', 'Stool', 2, '18 x 18', null, null]])
    assert.deepEqual(old.rows.map(r => [r.price, r.doubtful.includes('price')]), [[30500, false], [null, true]])
    const bare = readGrid([['CODE', 'DESCRIPTION', 'QUANTITY', 'MATERIAL', 'Cost', 'Amount'], ['A', 'Console', 3, 'Teak', 9000, 27000]])
    assert.deepEqual(bare.rows.map(r => r.price), [9000])
  })

  test('a column headed only "Price" or "Rate" is read but shaded, and a template heading in the same sheet always wins', () => {
    for (const head of ['Rate', 'Price', 'BOE - Price', 'Net Rate', 'Pricing (Ex-Factory)', 'Amount per pc.']) {
      const g = readGrid([['Description', 'Qty', head], ['Bed', 5, 800]])
      assert.deepEqual([head, g.rows[0].price, g.rows[0].doubtful.includes('price')], [head, 800, true])
    }
    const both = readGrid([['Name', 'Quantity', 'Rate', 'Cost per piece (INR)'], ['Bed', 5, 800, 900]])
    assert.deepEqual([both.rows[0].price, both.rows[0].doubtful.includes('price')], [900, false])
  })

  test('a dollar column and a second price column are not the price', () => {
    const dollars = readGrid([['Name', 'Quantity', 'Cost per piece (USD)'], ['Bed', 5, 80]])
    assert.equal(dollars.rows[0].price, null)
    const second = readGrid([['Name', 'Quantity', 'Cost per piece (INR) - additional PU cost', 'Total'], ['Bed', 5, 700, 3500]])
    assert.equal(second.rows[0].price, null)
    const alternative = readGrid([['Name', 'Quantity', 'Cost per piece (INR)', 'Price in White Ash'], ['Bed', 5, 700, 800]])
    assert.equal(alternative.rows[0].price, 700) // the template heading beats the alternative offer to its right
  })

  test('a price is whole rupees, from the usual ways of writing it, and never a figure the database refuses', () => {
    assert.equal(priceOf('₹ 24,000'), 24000)
    assert.equal(priceOf(24000.6), 24001)
    assert.equal(priceOf(0), null)
    assert.equal(priceOf('As per actual'), null)
    assert.equal(priceOf(null), null)
    assert.equal(priceOf(1e12), null)
  })

  test('goes onto the quotation line as its price, and a pasted PI table reads the same way', () => {
    const out = addToQuote(readGrid(PI).rows, [])
    assert.deepEqual(out.lines.map(l => l.unit_price), [4800, 25500, 25100])
    assert.equal(out.lines[0].spec, 'With arms')
    const pasted = readPastedText('Name\tQuantity\tCost per piece (INR)\nChair\t40\t4800')
    assert.deepEqual(pasted.rows.map(r => [r.name, r.qty, r.price]), [['Chair', 40, 4800]])
  })

  test('an .xlsx PI comes through whole: price, customization and the picture on its row', async () => {
    const mod = await import('exceljs')
    const ExcelJS = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Master')
    ws.addRow(['Code', 'Name', 'Quantity', 'Dimension in inches & Shape', 'Representative Image', '', 'Material', 'Cost per piece (INR)', 'Total Cost (INR)', '', 'Customization'])
    ws.addRow(['AB001-B001', 'Chair', 40, 'Standard Dimension', null, null, 'Acacia wood', 4800, 192000, 'B001', 'With arms'])
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
    // A customization picture further right is added FIRST: the representative image (column E, the leftmost) must still win.
    const custom = Buffer.concat([png, Buffer.from('0000', 'hex')])
    ws.addImage(wb.addImage({ base64: custom.toString('base64'), extension: 'png' }), { tl: { col: 10, row: 1 }, ext: { width: 40, height: 40 } })
    ws.addImage(wb.addImage({ base64: png.toString('base64'), extension: 'png' }), { tl: { col: 4, row: 1 }, ext: { width: 40, height: 40 } })
    const res = await readSpreadsheet(new File([await wb.xlsx.writeBuffer() as ArrayBuffer], 'pi.xlsx'))
    assert.deepEqual(res.rows.map(r => [r.name, r.qty, r.material, r.price, r.spec]), [['Chair', 40, 'Acacia wood', 4800, 'With arms']])
    assert.equal(res.pictures.length, 2)
    assert.equal(res.pictures[res.rows[0].picture!].size, png.length) // the column E picture, not the longer one in column K
  })

  test('a row with a Code is a product even with no quantity, a row without one is a room title; headless text beside Customization is a side note', () => {
    const { rows } = readGrid([
      ['Code', 'Name', 'Quantity', 'Dimension', 'Cost per piece (INR)', 'Customization', null, null],
      [null, 'BOHO ROOM (4 ROOMS)'],
      ['SB04-B001', 'Chair', 4, '30 x 30', 4800, 'With arms', 'Price given was for 30 pieces', 12],
      ['SB04-B012', 'Barbecue Table'], // no quantity yet, but it has a code: a product
    ])
    // 4 chairs in the file over 4 rooms = 1 per room
    assert.deepEqual(rows.map(r => [r.name, r.room, r.rooms, r.qty, r.internalNote]), [['Chair', 'BOHO ROOM', 4, 1, 'Price given was for 30 pieces'], ['Barbecue Table', 'BOHO ROOM', 4, null, '']])
    assert.ok(rows[1].doubtful.includes('qty'))
    assert.equal(addToQuote(rows, []).lines[0].internal_note, 'Price given was for 30 pieces')
    assert.equal(addToQuote([{ ...rows[0], internalNote: 'n'.repeat(1500) }], []).lines[0].internal_note.length, 1000)
  })

  test('the tab that carries the BOE price wins over a helper tab with more rows (the Santosh Hotel PI)', async () => {
    const mod = await import('exceljs')
    const ExcelJS = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod
    const wb = new ExcelJS.Workbook()
    // The real PI's shape: Master first, then helper tabs that list the same products with no BOE price, one row more.
    const master = wb.addWorksheet('Master')
    master.addRow(['Code', 'Name', 'Quantity', 'Dimension in inches', 'Representative Image', null, 'Material', 'Cost per piece (INR)', 'Total Cost (INR)', null, 'Customization'])
    master.addRow(['SB04-B001', 'Chair', 28, 'Standard Dimension', null, null, 'Mild Steel, Rope', 4900, 137200, 'B001', null, 'For 30 pieces'])
    master.addRow(['SB04-B002', 'Sofa Chamber', 24, 'Length - 56', null, null, 'Natural Cane', 34000, 816000, 'B002', 'Each chamber will have 2 - 2seater sofas'])
    master.addRow(['SB04-B012', 'Barbecue Table', null, null, null, null, null, null, null, 'B012', 'Tile top as Koren White'])
    master.addRow(['SB04-B013', 'Table Outdoor', 2, 'Length - 78', null, null, 'Cast Iron Base', null, null, 'B013', 'Tile as peppercorn White'])
    const helper = wb.addWorksheet('Packing cost and Fabric Cost')
    helper.addRow(['Code', 'Name', 'Quantity', 'Dimension in inches & Shape', 'Representative Image', null, 'Material', 'Fabric Per pc', 'Total fabric'])
    for (const [i, n] of ['Chair', 'Sofa Chamber', 'Barbecue Table', 'Table Outdoor', 'Chair'].entries()) helper.addRow([`SB04-B00${i}`, n, i + 1, '30 x 30', null, null, 'Steel', null, 0])
    const res = await readSpreadsheet(new File([await wb.xlsx.writeBuffer() as ArrayBuffer], 'pi.xlsx'))
    assert.match(res.note, /sheet "Master"/)
    assert.deepEqual(res.rows.map(r => [r.name, r.room, r.qty, r.price, r.spec, r.internalNote]), [
      ['Chair', '', 28, 4900, '', 'For 30 pieces'],
      ['Sofa Chamber', '', 24, 34000, 'Each chamber will have 2 - 2seater sofas', ''],
      ['Barbecue Table', '', null, null, 'Tile top as Koren White', ''], // a product, not a room title that swallows the next row
      ['Table Outdoor', '', 2, null, 'Tile as peppercorn White', ''],
    ])
  })

  test('tab choice: a client\'s short rate summary does not beat its full list, and without any price the longer tab still wins', async () => {
    const mod = await import('exceljs')
    const ExcelJS = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod
    const wb = new ExcelJS.Workbook()
    const list = wb.addWorksheet('Full list')
    list.addRow(['Item', 'Qty', 'Size'])
    for (const n of ['Bed', 'Desk', 'Chair']) list.addRow([n, 2, '30 x 30'])
    const summary = wb.addWorksheet('Summary')
    summary.addRow(['Item', 'Qty', 'Rate'])
    summary.addRow(['Bed', 2, 900])
    const res = await readSpreadsheet(new File([await wb.xlsx.writeBuffer() as ArrayBuffer], 'boq.xlsx'))
    assert.match(res.note, /sheet "Full list"/)
    assert.equal(pricedRows(res.rows), 0)
  })
})

describe('adding to the quotation', () => {
  test('one room type per room (an existing one reused), unticked rows left out, a client BOQ brings no prices, limits kept', () => {
    const { rows } = readGrid(BOQ)
    rows[2].include = false
    rows[0].size = 'y'.repeat(200)
    const existing = [{ key: 'old', name: 'Boho room', style: '', multiplier: 56, unit_label: 'rooms' }]
    const out = addToQuote(rows, existing, new Map([[rows[3].id, '00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000002.jpg']]))
    assert.deepEqual(out.areas.map(a => [a.name, a.multiplier]), [['Boho room', 56], ['CORPORATE ROOM', 18]])
    assert.equal(out.lines.length, 5)
    assert.ok(out.lines.every(l => l.unit_price === null))
    assert.equal(out.lines[2].area_key, 'old')
    assert.equal(out.lines[0].size_text.length, 80)
    assert.ok(out.lines[2].image_path?.endsWith('.jpg'))
    assert.equal(out.lines[4].qty, 1) // no quantity in the file: 1, still marked in review
  })
})

describe('when the spreadsheet reader could not be downloaded', () => {
  const STALE = 'Failed to load chunk /_next/static/chunks/0rvqm0vktswnk.js?dpl=dpl_DyRasTPW93qKP9m1euDp32T65GTv from module 342078'

  test('says to reload, offers the button, and never prints the loader error text', () => {
    for (const e of [new Error(STALE), Object.assign(new Error('x'), { name: 'ChunkLoadError' }), new TypeError('Failed to fetch dynamically imported module: https://x/y.js')]) {
      const f = readFailure(e, 'Could not read the file.')
      assert.equal(f.reload, true)
      assert.match(f.text, /Reload the page/)
      assert.doesNotMatch(f.text, /chunk|dpl_|module 342078|\.js/i)
    }
  })

  test('keeps every other message as it was, with no reload button', () => {
    assert.deepEqual(readFailure(new ImportError('This file could not be opened as a spreadsheet.'), 'fallback'), { text: 'This file could not be opened as a spreadsheet.', reload: false })
    assert.deepEqual(readFailure(new Error('No connection. Check the network and try again.'), 'fallback'), { text: 'No connection. Check the network and try again.', reload: false })
    assert.deepEqual(readFailure('boom', 'Could not read the file.'), { text: 'Could not read the file.', reload: false })
    assert.deepEqual(readFailure(null, 'Could not read the file.'), { text: 'Could not read the file.', reload: false })
  })

  test('the dialog reloads only when the person presses the button, never by itself', async () => {
    const { readFileSync } = await import('node:fs')
    const dialog = readFileSync('src/components/quotations/ImportDialog.tsx', 'utf8')
    assert.match(dialog, /readFailure\(e, /)
    assert.equal(dialog.match(/location\.reload\(\)/g)?.length, 1)
    assert.match(dialog, /onClick=\{\(\) => window\.location\.reload\(\)\}>Reload page</)
  })
})
