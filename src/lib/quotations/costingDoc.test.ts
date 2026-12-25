/**
 * The second PDF beside the quotation (owner, 5 Dec 2026): the Fabric and packing sheet. Its rows and totals, which rows go on which A4
 * page, the choices pages that moved into it, and how the one print page saves two PDFs.
 * Run: npm run test:file -- src/lib/quotations/costingDoc.test.ts
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  FREE_WORDS, SHEET_BAND_UNITS, SHEET_FIRST_UNITS, SHEET_GAP_UNITS, SHEET_HEAD_UNITS, SHEET_NEXT_UNITS, SHEET_ROW_UNITS, SHEET_TOTAL_UNITS, WAIT_WORDS,
  costingSheetOf, fabricLine, hasCostingSheet, hasSheet, metresText, planSheetPages, sheetChoicePages, sheetName, sheetRowUnits,
} from './costingDoc'
import type { CostingView, QuoteArea, QuoteLine } from './math'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const AREAS: QuoteArea[] = [{ key: 'a', name: 'Lounge', style: '', multiplier: 10, unit_label: 'rooms' }, { key: 'b', name: 'Bar', style: '', multiplier: 1, unit_label: 'area' }]
const L = (n: number, over: Partial<QuoteLine> = {}): QuoteLine => ({
  key: `l${n}`, area_key: null, name: `195-BE00${n} Chair`, size_text: '', spec: '', material: '', finish: '', category: '', qty_mode: 'fixed', qty: 4, unit_price: 1000,
  tax_rate: 18, image_path: 'u/p.jpg', is_optional: false, client_note: '', internal_note: '', ...over,
})
const VIEW: CostingView = { fabric: { per: 325 }, packing: { type: 'Foam wrap', per: 450 } }
const FAB = { fabric: { source: 'catalog' as const, status: 'to_confirm' as const, name: 'Sula 117', code: 'green' } }
/** A copy since 20270914000000 (the staff print page and the client link alike): the view carries the metres and the rate (0.5 m at ₹650). */
const staff = (n: number, over: Partial<QuoteLine> = {}) => L(n, { costingView: { ...VIEW, fabric: { per: 325, metres: 0.5, rate: 650 } }, choices: FAB, ...over })
/** A version sent before it: only the per-piece figure. */
const client = (n: number, over: Partial<QuoteLine> = {}) => L(n, { costingView: VIEW, choices: FAB, ...over })

describe('the rows and the totals', () => {
  test('a view with the metres and the rate prints the long sum; an older copy with only the per-piece figure prints the short one; the line\'s own costing is not read', () => {
    const s = costingSheetOf([], [staff(1), staff(2, { qty: 6 })])
    assert.equal(s.full, true)
    assert.deepEqual(s.fabric.map(r => [r.code, r.name, r.qty, r.metres, r.rate, r.per, r.total]), [['195-BE001', 'Chair', 4, 0.5, 650, 325, 1300], ['195-BE002', 'Chair', 6, 0.5, 650, 325, 1950]])
    assert.deepEqual([s.fabricTotal, s.fabricMetres, s.fabricPieces, s.packingTotal, s.packingPieces], [3250, 5, 10, 4500, 10])
    const c = costingSheetOf([], [client(1)])
    assert.equal(c.full, false)
    assert.equal(c.fabric[0].metres, undefined); assert.equal(c.fabric[0].rate, undefined)
    assert.deepEqual([c.fabric[0].per, c.fabric[0].total, c.fabricMetres], [325, 1300, 0])
    assert.equal(costingSheetOf([], [staff(1), client(2)]).full, false, 'one priced row without its metres: every row prints the short sum')
    assert.equal(costingSheetOf([], [client(1, { costing: { fabric: { metres: 0.5, rate: 650 } } })]).full, false, 'the sheet draws what the copy\'s view carries, nothing else')
  })
  test('the pieces are the quotation\'s own quantity (per room × rooms), and the rows follow the products table, room type by room type', () => {
    const s = costingSheetOf(AREAS, [staff(1), staff(2, { area_key: 'b' }), staff(3, { area_key: 'a', qty_mode: 'per_unit', qty: 2 })])
    assert.deepEqual(s.fabric.map(r => [r.line.key, r.qty, r.area?.name ?? '']), [['l3', 20, 'Lounge'], ['l2', 4, 'Bar'], ['l1', 4, '']])
    assert.equal(fabricLine(s.fabric[0]), 'Lounge · Fabric: Sula 117 · green')
    assert.equal(fabricLine(costingSheetOf([], [client(1, { choices: undefined })]).fabric[0]), '')
  })
  test('no charge and a price still to come print words and add nothing; an optional product is shown and not counted', () => {
    const s = costingSheetOf([], [
      client(1, { costingView: { fabric: { free: true } } }),
      client(2, { costingView: { fabric: { wait: true }, packing: { type: 'Crate', wait: true } } }),
      client(3, { is_optional: true }),
      client(4, { costingView: { packing: { per: 400 } } }),
      L(5),
    ])
    assert.deepEqual(s.fabric.map(r => [r.line.key, r.words, r.total]), [['l1', FREE_WORDS, 0], ['l2', WAIT_WORDS, 0], ['l3', '', 1300]])
    assert.deepEqual(s.packing.map(r => [r.line.key, r.type, r.words, r.total]), [['l2', 'Crate', WAIT_WORDS, 0], ['l3', 'Foam wrap', '', 1800], ['l4', '', '', 1600]])
    assert.deepEqual([s.fabricTotal, s.fabricPieces, s.packingTotal, s.packingPieces], [0, 8, 1600, 8])
    assert.equal(s.full, false)
  })
  test('the amount is rounded to the rupee per row, and the metres print with at most two decimals', () => {
    assert.equal(costingSheetOf([], [client(1, { qty: 3, costingView: { fabric: { per: 333.335 } } })]).fabric[0].total, 1000)
    assert.deepEqual([metresText(0.5), metresText(1.6 * 3), metresText(1234.567)], ['0.5 m', '4.8 m', '1,234.57 m'])
  })
})

describe('which page holds which rows', () => {
  const sheet = (n: number, over: (i: number) => Partial<QuoteLine> = () => ({})) => costingSheetOf([], Array.from({ length: n }, (_, i) => staff(i + 1, { key: `k${i}`, ...over(i) })))
  test('the owner\'s four products are one page: both tables, their totals and the band (as drawn on 5 Dec 2026)', () => {
    const pages = planSheetPages(sheet(4))
    assert.equal(pages.length, 1)
    assert.deepEqual(pages[0].blocks.map(b => [b.table, b.rows.length, b.continued, b.total]), [['fabric', 4, false, true], ['packing', 4, false, true]])
    assert.equal(pages[0].summary, true)
  })
  test('a long quotation: every row once and in order, a table that runs over is "continued", its total is with its last rows, the band is printed once', () => {
    for (const n of [5, 9, 12, 13, 23, 60]) {
      const s = sheet(n, i => ({ name: i % 7 === 3 ? '195-BE13 Hand-carved Sheesham wood sofa three seater with arms' : `195-BE0${i} Chair`, image_path: i % 6 === 5 ? null : 'u/p.jpg' }))
      const pages = planSheetPages(s)
      for (const table of ['fabric', 'packing'] as const) {
        const blocks = pages.flatMap(p => p.blocks.filter(b => b.table === table))
        assert.deepEqual(blocks.flatMap(b => b.rows.map(r => r.line.key)), s[table].map(r => r.line.key), `${table}, ${n} products`)
        assert.deepEqual(blocks.map(b => b.continued), blocks.map((_, i) => i > 0))
        assert.deepEqual(blocks.map(b => b.total), blocks.map((_, i) => i === blocks.length - 1), 'only the last part carries the total')
        assert.ok(blocks.every(b => b.rows.length > 0), 'a total never stands alone')
      }
      assert.deepEqual(pages.map(p => p.summary), pages.map((_, i) => i === pages.length - 1))
      pages.forEach((p, i) => {
        const used = p.blocks.reduce((t, b) => t + SHEET_HEAD_UNITS + SHEET_GAP_UNITS + (b.total ? SHEET_TOTAL_UNITS : 0)
          + (b.table === 'fabric' ? b.rows.reduce((k, r) => k + sheetRowUnits(r, fabricLine(r)), 0) : b.rows.reduce((k, r) => k + sheetRowUnits(r, r.area?.name ?? ''), 0)), 0) + (p.summary ? SHEET_BAND_UNITS : 0)
        assert.ok(used <= (i === 0 ? SHEET_FIRST_UNITS : SHEET_NEXT_UNITS), `${n} products, page ${i + 1}: ${used}`)
      })
    }
  })
  test('only packing prices: one table, no fabric block; nothing priced: still one page for the band line', () => {
    const pages = planSheetPages(costingSheetOf([], [client(1, { costingView: { packing: { per: 400 } } })]))
    assert.deepEqual(pages.map(p => p.blocks.map(b => b.table)), [['packing']])
  })
  test('a row is never planned shorter than it was drawn: 7.79 plain, 13.87 for a 53-character name with its fabric line, 11.8 without', () => {
    const [short, long] = sheet(2, i => ({ name: i ? '195-BE13 Hand-carved Sheesham wood sofa three seater with arms' : '195-BE008 Booth Sofa' })).fabric
    assert.equal(sheetRowUnits(short, fabricLine(short)), SHEET_ROW_UNITS); assert.ok(SHEET_ROW_UNITS >= 7.79)
    assert.ok(sheetRowUnits(long, fabricLine(long)) >= 13.87); assert.ok(sheetRowUnits(long) >= 11.8)
    assert.ok(SHEET_FIRST_UNITS <= 106.57 && SHEET_NEXT_UNITS <= 118.03, 'the room the sheet really has under its headline and on a later page')
  })
})

describe('the choices pages, and whether there is a second PDF at all', () => {
  test('only products that have a choice are listed, and their price words are left to the two tables', () => {
    const { cols, pages } = sheetChoicePages([], [client(1), client(2, { choices: undefined }), L(3, { choices: { finish: { source: 'catalog', code: 'W-04', status: 'confirmed' } } })])
    assert.deepEqual(cols.map(c => c.label), ['Fabric', 'Finish'])
    assert.deepEqual(pages.flat().map(r => r.line.key), ['l1', 'l3'])
    assert.ok(pages.flat().every(r => r.line.costingView === undefined))
    assert.deepEqual(sheetChoicePages([], [client(1, { choices: undefined })]).pages, [])
  })
  test('the second PDF exists for prices or for choices, and is named after what it holds', () => {
    assert.deepEqual([hasCostingSheet([L(1)]), hasSheet([L(1)])], [false, false])
    assert.deepEqual([hasCostingSheet([client(1)]), hasSheet([client(1)]), sheetName([client(1)])], [true, true, 'fabric and packing'])
    const onlyChoice = [L(1, { choices: FAB })]
    assert.deepEqual([hasCostingSheet(onlyChoice), hasSheet(onlyChoice), sheetName(onlyChoice)], [false, true, 'client choices'])
  })
})

describe('two PDFs from one page', () => {
  const screens = read('src/components/quotations/DocumentScreens.tsx') + read('src/lib/savePdf.ts')
  const css = read('src/components/quotations/document.module.css')
  test('the print page and the client link draw the sheet under the quotation, from the same copy', () => {
    assert.equal((screens.match(/<CostingDocument /g) ?? []).length, 2)
    assert.ok(screens.includes('<CostingDocument pictureUrl={pictureUrl} doc={doc} />') && screens.includes('<CostingDocument doc={q.data} pictureUrl={path => pictureSrc(supabase, path, { token })} />'))
  })
  test('a second download button appears only when there is a sheet; it marks <html>, names the file after the sheet, and the mark is taken off after printing', () => {
    for (const x of ["const second = hasSheet(lines) ? sheetName(lines) : ''", "{second ? 'Download quotation PDF' : 'Download PDF'}", 'savePdf(`${fileName} ${second}`, true)', 'Download {second} PDF',
      "if (sheet) document.documentElement.dataset.printDoc = 'sheet'", 'delete document.documentElement.dataset.printDoc']) assert.ok(screens.includes(x), x)
  })
  test('print shows one document: the quotation unless <html> asks for the sheet, so plain Ctrl+P is still the quotation', () => {
    const print = css.slice(css.indexOf('@media print {'), css.indexOf('@media screen and (max-width: 800px)'))
    assert.ok(print.includes(":global(html:not([data-print-doc='sheet'])) .sheetDoc { display: none; }"))
    assert.ok(print.includes(":global(html[data-print-doc='sheet']) .doc:not(.sheetDoc) { display: none; }"))
    assert.ok(read('src/components/quotations/CostingDocument.tsx').includes('className={`${d.doc} ${d.sheetDoc}`}'))
  })
  test('the picture tiles are square and the photo is fitted inside whole, so its width or its height is fully used (owner, 5 Dec 2026)', () => {
    for (const cls of ['.tb', '.fpic']) {
      const box = new RegExp(`\\${cls} \\{[^}]*width: calc\\(([\\d.]+) \\* var\\(--u\\)\\); height: calc\\(([\\d.]+) \\* var\\(--u\\)\\)`).exec(css)
      assert.ok(box && box[1] === box[2], `${cls} is a square`)
      assert.match(css, new RegExp(`\\${cls} img \\{[^}]*inset: 0;[^}]*object-fit: contain`), `${cls}: no margin inside the tile, nothing cropped`)
    }
  })
  test('the name box of a sheet row has a fixed width, which the page plan relies on', () => {
    assert.ok(css.includes('.fprod > div:last-child { flex: none; width: calc(16.5 * var(--u)); }'))
  })
})
