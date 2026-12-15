// The Excel of a quotation that the salesperson sends a client (owner, 18 Nov 2026: "make it more appealing with product images,
// so in case some client asks for Excel to edit the data, we should be able to do that"). Replaces the plain grid of 13 Nov.
//
// SHEETS: "Quotation" (below); "Fabric and packing" when a product has a per-piece fabric or packing figure (6 Dec 2026: the working, one
// row per product, live formulas tied to the first sheet); "Client choices" when a product has a choice (no prices on it since 6 Dec 2026).
//
// WHAT IT IS: one styled sheet that looks like the printed quotation (logo, details, a table with a picture beside each product,
// the totals) and still works as a spreadsheet. Amount, Subtotal, Discount, each GST line and the Total are LIVE FORMULAS, so a
// client can change a quantity, a rate, the discount, or set "Counted in total" to No, and everything below follows.
// Every formula cell also carries the value the app computed (computeTotals), so a viewer that does not calculate (a phone
// preview, a mail client) shows the same figures as the PDF, and the formulas repeat computeTotals' rounding step for step.
//
// LAYOUT (owner's corrections, same day): nothing is frozen; GST is shown only in the totals at the bottom, not on each product
// row; Qty is a plain number; Remarks is the last column, in its own colour; Name, Material and Remarks are narrow. GST is one line, 18% of the taxable value.
//
// WHAT IT NEVER HAS: the Finish, the internal notes, a cost, the client's own phone or e-mail, a picture path. The salesperson's own
// name, role, phone and e-mail are on it, as on the PDF. Pictures are the ones the client sees (the logo mark on or off).

import type { Workbook } from 'exceljs'
import { computeTotals, costingViewOf, type QuoteArea, type QuoteLine, type QuoteMoney } from './math'
import { cellChoices, choiceWords, choicesIntro, sourceText, statusText } from './choicesDoc'
import { costingSheetOf, fabricLine, sheetChoicePages, type FabricRow, type PackingRow } from './costingDoc'
import { groupsOf } from './documentPlan'
import { DEFAULT_CLIENT_NOTE, EXPECTATIONS, EXPECTATIONS_TITLE, TERMS, type TermBlock } from './terms'

/** The first standard term, in the owner's words (18 Nov 2026). */
export const PRICE_TERM = 'Given prices are ex-factory. GST and Packing will be extra as applicable.'

export type WorkbookHead = {
  quoteNo: string
  clientName: string
  projectName: string
  issuedOn: string
  validUntilOn: string
  /** 'in' or 'cm': the heading of the size column. */
  unit: string
  transportNote: string
  /** The notes the client sees (never the internal notes). */
  notes: string
  /** The salesperson, as on the PDF. */
  preparedBy: { name: string; title: string; phone: string; email: string }
}

export type SheetPicture = { bytes: Uint8Array; width: number; height: number }
export type WorkbookInput = {
  head: WorkbookHead
  money: QuoteMoney
  areas: readonly QuoteArea[]
  lines: readonly QuoteLine[]
  /** By picture path. A path with no entry leaves that product's picture cell empty. */
  pictures: ReadonlyMap<string, SheetPicture>
  logo?: SheetPicture | null
  /** The bank account and UPI QR (20270807000000), printed below the totals; nothing prints when it is absent or empty. */
  payment?: { account_holder: string; bank: string; account_no: string; ifsc: string; branch: string; upi_id: string } | null
  qr?: SheetPicture | null
  /**
   * The print page's choices, as for the PDF (owner, 10 Dec 2026). `prices` false: no rate, amount or total is written anywhere (the
   * columns are hidden AND empty, so unhiding shows nothing), and no Fabric and packing sheet or bank block. `withGst` false: the totals
   * end at "Total before GST". `priceNote`: a line just above the totals. Absent: the full quotation, as the builder downloads it.
   */
  options?: { prices?: boolean; withGst?: boolean; priceNote?: string }
}

export const BRAND = 'B9472E'
const SAND = 'F4EFE9'
const LINE = 'E4DED7'
const INK = '262B2B'
const MUTED = '6B706F'
/** Remarks: its own colour, so a client's eye finds it. */
const REMARKS_HEAD = '4A5658'
const REMARKS_BODY = 'EDF1F0'

/** The columns, left to right: A..J. */
export const COLUMNS = ['No.', 'Picture', 'Product', 'Size', 'Material', 'Qty', 'Rate (₹)', 'Amount (₹)', 'Counted in total', 'Remarks'] as const
const WIDTHS = [5, 17.5, 22, 14, 16, 8, 13, 15, 11, 24]
const COL = { no: 1, pic: 2, name: 3, size: 4, material: 5, qty: 6, rate: 7, amount: 8, counted: 9, remarks: 10 } as const
const LAST = COL.remarks

/** Indian grouping (12,34,567), rupees. */
export const RUPEES = '[>=10000000]"₹"##\\,##\\,##\\,##0;[>=100000]"₹"##\\,##\\,##0;"₹"##,##0'
const PCT = '0.##"%"'

const ROW_PICTURE = 88
const ROW_PLAIN = 36
const PIC_MAX_W = 112
const PIC_MAX_H = 108

// base64 works for ExcelJS in the browser and in Node alike (a Node Buffer does not exist in the browser).
function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const imageType = (b: Uint8Array): 'png' | 'jpeg' => (b[0] === 0x89 && b[1] === 0x50 ? 'png' : 'jpeg')

/** The size a picture is drawn at: it fits the cell box, keeps its shape, and is never enlarged. */
export function fitPicture(w: number, h: number, maxW = PIC_MAX_W, maxH = PIC_MAX_H): { width: number; height: number } {
  if (!(w > 0 && h > 0)) return { width: maxW, height: maxH }
  const k = Math.min(1, maxW / w, maxH / h)
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

/** Lines of text a cell of this width (in characters) wraps to; used to give a row the height its words need. */
export function wrappedLines(text: string, widthChars: number): number {
  return text.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / Math.max(1, widthChars - 1))), 0)
}

const areaLabel = (a: QuoteArea) =>
  `${a.name}${a.style ? ` · ${a.style}` : ''}${a.multiplier > 1 ? ` × ${a.multiplier} ${a.unit_label}` : ''}`

const thin = { style: 'thin' as const, color: { argb: 'FF' + LINE } }
const box = { top: thin, left: thin, bottom: thin, right: thin }

/** The file name: the quotation number, which is a plain code (QT-NS-01006), kept safe for every file system. */
export function clientSheetFileName(quoteNo: string): string {
  const safe = quoteNo.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'quotation'
  return `${safe} quotation.xlsx`
}

// ── the sheet "Fabric and packing": the working, product by product (owner, 6 Dec 2026, with a screenshot of the builder's Fabric and packing
// table: "it should be as in second screenshot") ────────────────────────────────────────────────────────────────────────────────────
// Until then the per-piece prices were words on the Client choices sheet. One row per product that has a fabric or a packing figure: Qty,
// metres per piece, rate per metre, fabric per piece, fabric × qty, packing type, packing per piece, packing × qty, and a totals row.
// The amounts are live formulas like the first sheet's; Qty reads the first sheet's Qty cell, and the first sheet's Fabric and Packing
// totals read this sheet's totals row, so the workbook stays one calculation. An optional product is shown and not counted.
export const FP_SHEET = 'Fabric and packing'
export const FP_COLUMNS = ['No.', 'Picture', 'Product and its fabric', 'Qty', 'Metres / pc', '₹ / metre', 'Fabric / pc', 'Fabric × qty', 'Type', 'Packing / pc', 'Packing × qty'] as const
const FP_WIDTHS = [5, 9, 30, 8, 11, 11, 13, 15, 26, 13, 15]
const FP = { no: 1, pic: 2, name: 3, qty: 4, metres: 5, rate: 6, fper: 7, ftotal: 8, ptype: 9, pper: 10, ptotal: 11 } as const
/** The first product row: the title is row 1, the quotation row 2, the intro row 3, the two heading rows 5 and 6. */
const FP_FIRST = 7
type FpRow = { line: QuoteLine; fabric?: FabricRow; packing?: PackingRow }
type FpPlan = { rows: FpRow[]; totalRow: number; fabricTotal: number; packingTotal: number }

/** The products with a fabric or a packing figure, in the order of the first sheet, and where the totals row will be. */
function fabricPackingPlan(input: WorkbookInput): FpPlan | null {
  // the builder's line carries its costing: the view is worked out from it here (as toLines does on load), so an edit made after loading
  // is never printed stale. A line without one (a client copy) keeps the view it came with.
  const lines = input.lines.map(l => (l.costing ? { ...l, costingView: Object.keys(l.costing).length ? costingViewOf(l) : undefined } : l))
  const sheet = costingSheetOf(input.areas, lines)
  // the amount is rounded once from quantity × metres × rate, as lineCost does, so it is what the formula in the cell gives
  const fabric = sheet.fabric.map(x => (x.metres !== undefined && x.rate !== undefined ? { ...x, total: Math.round(x.qty * x.metres * x.rate) } : x))
  const f = new Map(fabric.map(x => [x.line.key, x])), p = new Map(sheet.packing.map(x => [x.line.key, x]))
  const rows = groupsOf(input.areas, lines).flatMap(g => g.lines).filter(l => f.has(l.key) || p.has(l.key)).map(l => ({ line: l, fabric: f.get(l.key), packing: p.get(l.key) }))
  const fabricTotal = fabric.reduce((t, x) => t + (x.line.is_optional ? 0 : x.total), 0)
  return rows.length ? { rows, totalRow: FP_FIRST + rows.length, fabricTotal, packingTotal: sheet.packingTotal } : null
}

function addFabricPackingSheet(wb: Workbook, input: WorkbookInput, plan: FpPlan, qtyRowOf: ReadonlyMap<string, number>, imageOf: ReadonlyMap<string, number>): void {
  const ws = wb.addWorksheet(FP_SHEET, {
    views: [{ showGridLines: false }],
    properties: { defaultRowHeight: 20 },
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } },
    headerFooter: { oddFooter: '&L&8Best of Exports&R&8Page &P of &N' },
  })
  FP_WIDTHS.forEach((w, i) => { ws.getColumn(i + 1).width = w })
  const LASTC = FP_WIDTHS.length
  const font = (o: { size?: number; bold?: boolean; italic?: boolean; color?: string } = {}) => ({ name: 'Calibri', size: o.size ?? 10.5, bold: !!o.bold, italic: !!o.italic, color: { argb: 'FF' + (o.color ?? INK) } })
  const solid = (rgb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF' + rgb } })
  const col = (c: number) => String.fromCharCode(64 + c)

  ws.mergeCells(1, 1, 1, LASTC)
  const title = ws.getCell(1, 1)
  title.value = 'FABRIC AND PACKING'
  title.font = font({ size: 22, bold: true, color: BRAND })
  title.alignment = { vertical: 'middle' }
  ws.getRow(1).height = 40
  for (let c = 1; c <= LASTC; c++) ws.getCell(1, c).border = { bottom: { style: 'medium', color: { argb: 'FF' + BRAND } } }
  ws.mergeCells(2, 1, 2, LASTC)
  const sub = ws.getCell(2, 1)
  sub.value = [`Quotation ${input.head.quoteNo}`, input.head.clientName, input.head.projectName].filter(Boolean).join('  ·  ')
  sub.font = font({ size: 11, bold: true })
  ws.getRow(2).height = 22
  ws.mergeCells(3, 1, 3, LASTC)
  const intro = ws.getCell(3, 1)
  intro.value = 'How the Fabric and Packing lines of the quotation are worked out: each is priced per piece and multiplied by the product’s quantity.'
  intro.font = font({ size: 10, italic: true, color: MUTED })
  ws.getRow(3).height = 20

  // two heading rows: Fabric and Packing sit over their columns; the first four columns span both rows
  const head = (r: number, c: number, text: string, align: 'left' | 'center' | 'right') => {
    const cell = ws.getCell(r, c)
    cell.value = text
    cell.font = font({ bold: true, color: 'FFFFFF' })
    cell.fill = solid(BRAND)
    cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true, indent: align === 'center' ? 0 : 1 }
  }
  const TOP = FP_FIRST - 2, SUB = FP_FIRST - 1
  for (let c = 1; c <= LASTC; c++) for (const r of [TOP, SUB]) { ws.getCell(r, c).fill = solid(BRAND); ws.getCell(r, c).border = box }
  for (const c of [FP.no, FP.pic, FP.name, FP.qty]) { ws.mergeCells(TOP, c, SUB, c); head(TOP, c, FP_COLUMNS[c - 1], c === FP.name ? 'left' : 'center') }
  ws.mergeCells(TOP, FP.metres, TOP, FP.ftotal); head(TOP, FP.metres, 'Fabric', 'center')
  ws.mergeCells(TOP, FP.ptype, TOP, FP.ptotal); head(TOP, FP.ptype, 'Packing', 'center')
  for (let c: number = FP.metres; c <= LASTC; c++) head(SUB, c, FP_COLUMNS[c - 1], c === FP.ptype ? 'left' : 'right')
  ws.getRow(TOP).height = 22
  ws.getRow(SUB).height = 24
  ws.pageSetup.printTitlesRow = `${TOP}:${SUB}`

  const money = (n: number) => (Number.isInteger(n) ? RUPEES : '"₹"#,##0.00') // a price per piece keeps its paise (₹416.25)
  const counted = { qty: [] as string[], fabric: [] as string[], packing: [] as string[] }
  let qtySum = 0
  plan.rows.forEach(({ line: l, fabric: f, packing: p }, i) => {
    const r = FP_FIRST + i
    const opt = l.is_optional
    const pic = l.image_path ? input.pictures.get(l.image_path) : undefined
    const qty = (f ?? p)!.qty
    const under = [f ? fabricLine(f) : p?.area?.name ?? '', opt ? 'Optional, not in the total' : ''].filter(Boolean)
    ws.getRow(r).height = Math.max(pic ? 42 : 30, 14 * (wrappedLines(l.name, FP_WIDTHS[FP.name - 1]) + under.reduce((n, w) => n + wrappedLines(w, FP_WIDTHS[FP.name - 1]), 0), wrappedLines(p?.type ?? '', FP_WIDTHS[FP.ptype - 1])) + 8)
    const put = (c: number, v: string | number | { formula: string; result: number } | null, o: { fmt?: string; align?: 'left' | 'center' | 'right'; bold?: boolean; words?: boolean } = {}) => {
      const cell = ws.getCell(r, c)
      cell.value = v
      cell.font = font({ bold: o.bold, italic: opt || o.words, color: opt || o.words ? MUTED : INK })
      cell.alignment = { horizontal: o.align ?? 'right', vertical: 'middle', wrapText: true, indent: o.align === 'center' ? 0 : 1 }
      cell.border = box
      if (o.fmt) cell.numFmt = o.fmt
    }
    for (let c = 1; c <= LASTC; c++) ws.getCell(r, c).border = box
    put(FP.no, i + 1, { fmt: '0', align: 'center' })
    const name = ws.getCell(r, FP.name)
    name.value = { richText: [{ font: font({ bold: true, italic: opt, color: opt ? MUTED : INK }), text: l.name }, ...under.map(w => ({ font: font({ size: 9.5, color: MUTED }), text: '\n' + w }))] }
    name.alignment = { vertical: 'middle', wrapText: true, indent: 1 }
    // the quantity is the first sheet's own cell, so a quantity changed there changes fabric and packing here
    const qtyRow = qtyRowOf.get(l.key)
    put(FP.qty, qtyRow ? { formula: `Quotation!$F$${qtyRow}`, result: qty } : qty, { fmt: 'General', align: 'center', bold: true })
    const Q = `${col(FP.qty)}${r}`
    if (f && f.per === undefined) {
      ws.mergeCells(r, FP.metres, r, FP.ftotal)
      put(FP.metres, f.words, { align: 'center', words: true })
    } else if (f) {
      const full = f.metres !== undefined && f.rate !== undefined
      if (full) { put(FP.metres, f.metres!, { fmt: 'General' }); put(FP.rate, f.rate!, { fmt: money(f.rate!) }) }
      put(FP.fper, full ? { formula: `ROUND(${col(FP.metres)}${r}*${col(FP.rate)}${r},2)`, result: f.per! } : f.per!, { fmt: money(f.per!) })
      put(FP.ftotal, { formula: full ? `ROUND(${Q}*${col(FP.metres)}${r}*${col(FP.rate)}${r},0)` : `ROUND(${Q}*${col(FP.fper)}${r},0)`, result: f.total }, { fmt: RUPEES, bold: true })
      if (!opt) counted.fabric.push(`${col(FP.ftotal)}${r}`)
    }
    if (p) {
      put(FP.ptype, p.type || null, { align: 'left' })
      if (p.per === undefined) {
        ws.mergeCells(r, FP.pper, r, FP.ptotal)
        put(FP.pper, p.words, { align: 'center', words: true })
      } else {
        put(FP.pper, p.per, { fmt: money(p.per) })
        put(FP.ptotal, { formula: `ROUND(${Q}*${col(FP.pper)}${r},0)`, result: p.total }, { fmt: RUPEES, bold: true })
        if (!opt) counted.packing.push(`${col(FP.ptotal)}${r}`)
      }
    }
    if (!opt) { counted.qty.push(Q); qtySum += qty }
    const id = l.image_path ? imageOf.get(l.image_path) : undefined
    if (pic && id !== undefined) {
      const fit = fitPicture(pic.width, pic.height, 54, 46)
      // centred in the picture cell: column B is about 68 px wide, the row at least 56 px high
      ws.addImage(id, { tl: { col: FP.pic - 1 + Math.max(0, (68 - fit.width) / 2 / 68), row: r - 1 + Math.max(0, (56 - fit.height) / 2 / 56) }, ext: fit })
    }
  })

  const T = plan.totalRow
  const sum = (cells: string[]) => (cells.length ? cells.join('+') : '0')
  ws.mergeCells(T, 1, T, FP.name)
  for (let c = 1; c <= LASTC; c++) {
    const cell = ws.getCell(T, c)
    cell.fill = solid(SAND)
    cell.font = font({ size: 11, bold: true })
    cell.border = { ...box, top: { style: 'medium', color: { argb: 'FF' + INK } } }
    cell.alignment = { horizontal: c === 1 ? 'left' : c === FP.qty ? 'center' : 'right', vertical: 'middle', indent: c === FP.qty ? 0 : 1 }
  }
  ws.getCell(T, 1).value = 'All pieces'
  ws.getCell(T, FP.qty).value = { formula: sum(counted.qty), result: qtySum }
  ws.getCell(T, FP.ftotal).value = { formula: sum(counted.fabric), result: plan.fabricTotal }
  ws.getCell(T, FP.ptotal).value = { formula: sum(counted.packing), result: plan.packingTotal }
  for (const c of [FP.ftotal, FP.ptotal]) ws.getCell(T, c).numFmt = RUPEES
  ws.getRow(T).height = 26

  ws.mergeCells(T + 2, 1, T + 2, LASTC)
  const how = ws.getCell(T + 2, 1)
  how.value = 'Both totals are the Fabric and Packing lines of the quotation (sheet “Quotation”), before GST. To change them in Excel: edit Metres / pc, ₹ / metre or Packing / pc here, or the Qty on the Quotation sheet.'
  how.font = font({ size: 9, italic: true, color: MUTED })
  how.alignment = { wrapText: true, vertical: 'top' }
  ws.getRow(T + 2).height = 26
}

// ── the sheet "Client choices" (owner, 18 Nov 2026, layout 2: one table, a row per product) ───────────────────────────────────────────
// Only when some product has a choice. Confirmed and to-confirm both print; the choice's own note never does. A swatch sits at the top of
// its cell, the words under it. Since 6 Dec 2026 it carries no prices: they are on the Fabric and packing sheet, as in the second PDF.
const CONFIRMED_FILL = 'E3EBDD', WAITING_FILL = 'F2E4C9'
function addChoicesSheet(wb: Workbook, input: WorkbookInput): void {
  // the same rows and columns as the choices pages of the second PDF (20270828000000); fewer columns are wider, so the sheet keeps its width
  const { cols, pages } = sheetChoicePages(input.areas, input.lines)
  const rows = pages.flat()
  if (rows.length === 0) return
  const CW = Math.max(25, Math.floor(100 / cols.length))
  const CH_WIDTHS = [5, 26, ...cols.map(() => CW)]
  const ws = wb.addWorksheet('Client choices', {
    views: [{ showGridLines: false }],
    properties: { defaultRowHeight: 20 },
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } },
    headerFooter: { oddFooter: '&L&8Best of Exports&R&8Page &P of &N' },
  })
  CH_WIDTHS.forEach((w, i) => { ws.getColumn(i + 1).width = w })
  const LASTC = CH_WIDTHS.length
  const font = (o: { size?: number; bold?: boolean; italic?: boolean; color?: string } = {}) => ({ name: 'Calibri', size: o.size ?? 10.5, bold: !!o.bold, italic: !!o.italic, color: { argb: 'FF' + (o.color ?? INK) } })

  ws.mergeCells(1, 1, 1, LASTC)
  const title = ws.getCell(1, 1)
  title.value = 'CLIENT CHOICES'
  title.font = font({ size: 22, bold: true, color: BRAND })
  title.alignment = { vertical: 'middle' }
  ws.getRow(1).height = 40
  for (let c = 1; c <= LASTC; c++) ws.getCell(1, c).border = { bottom: { style: 'medium', color: { argb: 'FF' + BRAND } } }
  ws.mergeCells(2, 1, 2, LASTC)
  const sub = ws.getCell(2, 1)
  sub.value = [`Quotation ${input.head.quoteNo}`, input.head.clientName, input.head.projectName].filter(Boolean).join('  ·  ')
  sub.font = font({ size: 11, bold: true })
  ws.getRow(2).height = 22
  ws.mergeCells(3, 1, 3, LASTC)
  const intro = ws.getCell(3, 1)
  intro.value = choicesIntro([])
  intro.font = font({ size: 10, italic: true, color: MUTED })
  intro.alignment = { wrapText: true, vertical: 'top' }
  ws.getRow(3).height = 20

  const headRow = 5
  ws.getRow(headRow).height = 26
  ;['No.', 'Product', ...cols.map(c => c.label)].forEach((name, i) => {
    const c = ws.getCell(headRow, i + 1)
    c.value = name
    c.font = font({ size: 10.5, bold: true, color: 'FFFFFF' })
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND } }
    c.alignment = { horizontal: i === 0 ? 'center' : 'left', vertical: 'middle' }
    c.border = box
  })
  ws.pageSetup.printTitlesRow = `${headRow}:${headRow}`

  let r = headRow
  rows.forEach((row, idx) => {
    r++
    const cells = cols.map(col => cellChoices(row.line, col, cols))
    // a cell's lines: per choice its name ("Other choices" only), its words and "source · status", a blank line between two choices
    const wordsOf = (items: (typeof cells)[number], other: boolean) => items.flatMap((x, n) => [...(n ? [''] : []), ...(other ? [x.label] : []), ...choiceWords(x.c), `${sourceText(x.c)} · ${statusText(x.c)}`])
    const lineCount = (i: number) => (cells[i].length ? wordsOf(cells[i], !!cols[i].other).reduce((n, w) => n + wrappedLines(w, CW), 0) : 1)
    const body = Math.max(wrappedLines(row.line.name, CH_WIDTHS[1]) + (row.area || row.line.is_optional ? 1 : 0), ...cols.map((_, i) => lineCount(i)))
    const photo = cells.some(items => items[0]?.c.photo && input.pictures.get(items[0].c.photo))
    ws.getRow(r).height = Math.max(photo ? 0 : 36, 14.5 * body + 10 + (photo ? 56 : 0))
    const no = ws.getCell(r, 1)
    no.value = idx + 1
    no.font = font()
    no.alignment = { horizontal: 'center', vertical: 'middle' }
    no.border = box
    const pc = ws.getCell(r, 2)
    pc.value = { richText: [{ font: font({ bold: true }), text: row.line.name }, ...((row.area || row.line.is_optional) ? [{ font: font({ size: 9.5, color: MUTED }), text: '\n' + [row.area?.name, row.line.is_optional ? 'Optional' : ''].filter(Boolean).join(' · ') }] : [])] }
    pc.alignment = { vertical: 'top', wrapText: true }
    pc.border = box
    cols.forEach((col, i) => {
      const items = cells[i]
      const cell = ws.getCell(r, 3 + i)
      cell.border = box
      if (!items.length) {
        cell.value = 'Not used'
        cell.font = font({ italic: true, color: MUTED })
        cell.alignment = { vertical: 'top' }
        return
      }
      const parts = items.flatMap(({ label, c }, n) => {
        const words = choiceWords(c)
        return [
          ...(col.other ? [{ font: font({ size: 9, bold: true, color: MUTED }), text: label.toUpperCase() }] : []),
          ...(words[0] ? [{ font: font({ bold: true }), text: words[0] }] : []),
          ...words.slice(1).map(w => ({ font: font({ size: 10 }), text: w })),
          { font: font({ size: 9, color: MUTED }), text: `${sourceText(c)} · ${statusText(c)}` },
        ].map((p, j) => ({ ...p, text: (j ? '\n' : n ? '\n\n' : '') + p.text }))
      })
      cell.value = { richText: parts }
      const c = items[0].c
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + (items.every(x => x.c.status === 'confirmed') ? CONFIRMED_FILL : WAITING_FILL) } }
      cell.alignment = { vertical: 'bottom', wrapText: true }
      const pic = c.photo ? input.pictures.get(c.photo) : undefined
      if (pic) {
        const id = wb.addImage({ base64: toBase64(pic.bytes), extension: imageType(pic.bytes) })
        ws.addImage(id, { tl: { col: 2 + i + 0.06, row: r - 1 + 0.04 }, ext: fitPicture(pic.width, pic.height, 96, 56) })
      }
    })
  })

  r += 2
  const mid = LASTC >= 5 ? 3 : 2 // one or two choice columns leave fewer columns to split
  for (const [from, to, text] of [[1, mid, 'For the client: name, date and signature'], [mid + 1, LASTC, 'For Best of Exports: name and date']] as const) {
    if (to > from) { ws.mergeCells(r, from, r, to); ws.mergeCells(r + 1, from, r + 1, to) }
    const line = ws.getCell(r, from)
    line.border = { bottom: { style: 'thin', color: { argb: 'FF' + INK } } }
    const cap = ws.getCell(r + 1, from)
    cap.value = text
    cap.font = font({ size: 9, color: MUTED })
  }
  ws.getRow(r).height = 40
}

/** The workbook, as bytes ready to save. */
export async function buildClientWorkbook(input: WorkbookInput): Promise<Uint8Array> {
  const mod = await import('exceljs')
  const ExcelJS = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod
  const wb: Workbook = new ExcelJS.Workbook()
  wb.creator = 'Best of Exports'
  wb.title = `Quotation ${input.head.quoteNo}`
  wb.calcProperties.fullCalcOnLoad = true
  const ws = wb.addWorksheet('Quotation', {
    views: [{ showGridLines: false }], // nothing frozen (owner, 18 Nov 2026)
    properties: { defaultRowHeight: 20 },
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } },
    headerFooter: { oddFooter: '&L&8Best of Exports&R&8Page &P of &N' },
  })
  WIDTHS.forEach((w, i) => { ws.getColumn(i + 1).width = w })

  const { head, money, areas, lines } = input
  const prices = input.options?.prices !== false
  const withGst = input.options?.withGst !== false
  const priceNote = prices ? (input.options?.priceNote ?? '').trim() : ''
  const t = computeTotals(money, areas, lines)
  const fp = prices ? fabricPackingPlan(input) : null
  const qtyRowOf = new Map<string, number>(), imageOf = new Map<string, number>() // for the Fabric and packing sheet: a product's row here, and its picture (stored once)

  // ── the title band and the details ─────────────────────────────────────────────────────────────────
  ws.getRow(1).height = 56
  if (input.logo) {
    const id = wb.addImage({ base64: toBase64(input.logo.bytes), extension: imageType(input.logo.bytes) })
    const f = fitPicture(input.logo.width, input.logo.height, 78, 52)
    ws.addImage(id, { tl: { col: 0.15, row: 0.06 }, ext: f })
  }
  ws.mergeCells(1, 3, 1, LAST)
  const title = ws.getCell(1, 3)
  title.value = 'QUOTATION'
  title.font = { name: 'Calibri', size: 26, bold: true, color: { argb: 'FF' + BRAND } }
  title.alignment = { horizontal: 'right', vertical: 'middle' }
  for (let c = 1; c <= LAST; c++) ws.getCell(1, c).border = { bottom: { style: 'medium', color: { argb: 'FF' + BRAND } } }

  const label = (r: number, c: number, text: string, to = c) => {
    if (to > c) ws.mergeCells(r, c, r, to)
    const cell = ws.getCell(r, c)
    cell.value = text
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF' + MUTED } }
    cell.alignment = { vertical: 'middle' }
  }
  const value = (r: number, c: number, text: string, to = c, bold = false) => {
    if (to > c) ws.mergeCells(r, c, r, to)
    const cell = ws.getCell(r, c)
    cell.value = text || '—'
    cell.font = { name: 'Calibri', size: 11, bold, color: { argb: 'FF' + INK } }
    cell.alignment = { vertical: 'middle', wrapText: true }
  }
  const p = head.preparedBy
  const contact = [p.phone, p.email].filter(Boolean).join('  ·  ')
  const left: [string, string, boolean][] = [['Quotation no.', head.quoteNo, true], ['Prepared for', head.clientName, true], ['Project', head.projectName, false], ['Date', head.issuedOn, false]]
  const right: [string, string, boolean][] = [['Valid until', head.validUntilOn, false], ['Prepared by', [p.name, p.title].filter(Boolean).join(', '), true], ['Contact', contact, false], ...(prices ? [['Prices', withGst ? 'In Indian rupees, GST as shown below' : 'In Indian rupees, before GST', false] as [string, string, boolean]] : [])]
  left.forEach(([l, v, b], i) => { const r = 3 + i; ws.getRow(r).height = 20; label(r, 1, l, 2); value(r, 3, v, 4, b) })
  right.forEach(([l, v, b], i) => { const r = 3 + i; label(r, 5, l); value(r, 6, v, LAST, b) })

  // ── the table ────────────────────────────────────────────────────────────────────────────────────────
  const headRow = 8
  ws.getRow(headRow).height = 30
  COLUMNS.forEach((name, i) => {
    const c = ws.getCell(headRow, i + 1)
    c.value = i === COL.size - 1 ? `Size (${head.unit})` : name
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + (i === COL.remarks - 1 ? REMARKS_HEAD : BRAND) } }
    c.alignment = { horizontal: i >= COL.qty - 1 && i !== COL.remarks - 1 ? 'center' : 'left', vertical: 'middle', wrapText: true }
    c.border = box
  })
  ws.pageSetup.printTitlesRow = `${headRow}:${headRow}`
  // without prices the three money columns are hidden and nothing is written in them (a hidden column a client unhides shows nothing)
  if (!prices) for (const c of [COL.rate, COL.amount, COL.counted]) { ws.getColumn(c).hidden = true; ws.getCell(headRow, c).value = null }

  const known = new Set(areas.map(a => a.key))
  const groups: { label: string; lines: QuoteLine[] }[] = [
    ...areas.map(a => ({ label: areaLabel(a), lines: lines.filter(l => l.area_key === a.key) })),
    { label: '', lines: lines.filter(l => !l.area_key || !known.has(l.area_key)) },
  ].filter(g => g.lines.length > 0)

  let r = headRow
  let n = 0
  const firstRow = headRow + 1
  for (const g of groups) {
    if (g.label) {
      r++
      ws.mergeCells(r, 1, r, LAST)
      const gc = ws.getCell(r, 1)
      gc.value = g.label
      gc.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF' + INK } }
      gc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + SAND } }
      gc.alignment = { vertical: 'middle' }
      ws.getRow(r).height = 24
      for (let c = 1; c <= LAST; c++) ws.getCell(r, c).border = box
    }
    for (const l of g.lines) {
      r++
      n++
      const pic = l.image_path ? input.pictures.get(l.image_path) : undefined
      const opt = l.is_optional
      const nameText = opt ? `${l.name}\n(optional, not in the total)` : l.name
      const remarksText = [l.spec, l.client_note].filter(x => x.trim()).join(' · ')
      // the row is as tall as its tallest wrapped text needs (14 pt a line), and tall enough for the picture
      const words = Math.max(wrappedLines(nameText, WIDTHS[COL.name - 1]), wrappedLines(l.material, WIDTHS[COL.material - 1]), wrappedLines(l.size_text, WIDTHS[COL.size - 1]), wrappedLines(remarksText, WIDTHS[COL.remarks - 1]))
      ws.getRow(r).height = Math.max(pic ? ROW_PICTURE : ROW_PLAIN, 14 * words + 8)
      const font = (bold = false) => ({ name: 'Calibri', size: 10.5, bold, italic: opt, color: { argb: 'FF' + (opt ? MUTED : INK) } })
      const put = (c: number, v: string | number | { formula: string; result: number } | null, fmt?: string, align: 'left' | 'center' | 'right' = 'left', bold = false) => {
        const cell = ws.getCell(r, c)
        cell.value = v
        cell.font = font(bold)
        cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true }
        cell.border = box
        if (fmt) cell.numFmt = fmt
      }
      put(COL.no, n, '0', 'center')
      put(COL.pic, null)
      put(COL.name, nameText, undefined, 'left', true)
      put(COL.size, l.size_text || null)
      put(COL.material, l.material || null)
      put(COL.qty, t.lineQty[l.key], 'General', 'center') // General: 56 reads 56, never "56."
      qtyRowOf.set(l.key, r)
      if (prices) {
        put(COL.rate, Number(l.unit_price) || 0, RUPEES, 'right')
        put(COL.amount, { formula: `ROUND(F${r}*G${r},0)`, result: t.lineTotal[l.key] }, RUPEES, 'right', true)
        put(COL.counted, opt ? 'No' : 'Yes', undefined, 'center')
        ws.getCell(r, COL.counted).dataValidation = { type: 'list', allowBlank: false, formulae: ['"Yes,No"'], showErrorMessage: true, errorTitle: 'Counted in total', error: 'Choose Yes or No.' }
      }
      put(COL.remarks, remarksText || null)
      ws.getCell(r, COL.remarks).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + REMARKS_BODY } }
      if (pic) {
        const id = imageOf.get(l.image_path!) ?? wb.addImage({ base64: toBase64(pic.bytes), extension: imageType(pic.bytes) })
        imageOf.set(l.image_path!, id)
        const f = fitPicture(pic.width, pic.height)
        // centred in the picture cell: column B is about 126 px wide, the row at least 117 px high
        ws.addImage(id, { tl: { col: 1 + Math.max(0, (126 - f.width) / 2 / 126), row: r - 1 + Math.max(0, (117 - f.height) / 2 / 117) }, ext: f })
      }
    }
  }
  const lastRow = r
  const rng = (col: string) => `$${col}$${firstRow}:$${col}$${lastRow}`

  // ── the totals: the only place GST appears ────────────────────────────────────────────────────────
  if (prices) { // no totals at all in a copy without prices (the block below is not re-indented, to keep the diff small)
  if (priceNote) {
    // the print page's note, just above the totals (owner, 10 Dec 2026)
    r += 2
    ws.mergeCells(r, 1, r, LAST)
    const c = ws.getCell(r, 1)
    c.value = priceNote
    c.font = { name: 'Calibri', size: 10.5, italic: true, color: { argb: 'FF' + INK } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + SAND } }
    c.border = { left: { style: 'thick', color: { argb: 'FF' + BRAND } } }
    c.alignment = { vertical: 'middle', wrapText: true, indent: 1 }
    ws.getRow(r).height = Math.max(22, 15 * wrappedLines(priceNote, 125) + 8)
  }
  r += 2
  const total =(name: string, f: { formula: string; result: number } | number, opts: { bold?: boolean; pct?: number; strong?: boolean } = {}): number => {
    ws.mergeCells(r, COL.size, r, COL.qty)
    const lab = ws.getCell(r, COL.size)
    lab.value = name
    lab.font = { name: 'Calibri', size: opts.strong ? 12 : 10.5, bold: !!(opts.bold || opts.strong), color: { argb: 'FF' + INK } }
    lab.alignment = { horizontal: 'right', vertical: 'middle' }
    if (opts.pct !== undefined) {
      const pc = ws.getCell(r, COL.rate)
      pc.value = opts.pct
      pc.numFmt = PCT
      pc.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF' + BRAND } }
      pc.alignment = { horizontal: 'center', vertical: 'middle' }
      pc.border = box
    }
    const cell = ws.getCell(r, COL.amount)
    cell.value = f
    cell.numFmt = RUPEES
    cell.font = { name: 'Calibri', size: opts.strong ? 12.5 : 10.5, bold: !!(opts.bold || opts.strong), color: { argb: 'FF' + (opts.strong ? 'FFFFFF' : INK) } }
    cell.alignment = { horizontal: 'right', vertical: 'middle' }
    cell.border = box
    ws.getRow(r).height = opts.strong ? 28 : 21
    if (opts.strong) {
      for (let c = COL.size; c <= COL.amount; c++) ws.getCell(r, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND } }
      lab.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } }
    }
    return r
  }
  const A = 'H' // the amount column
  // with a discount: Products total, Less: Discount, then Sub total, the products after it (owner, 15 Dec 2026)
  const amountOff = money.discount_amount != null // a ₹ discount is a typed amount, as fabric and packing are
  const hasDiscount = amountOff ? t.discount > 0 : money.discount_pct > 0
  const subRow = total(hasDiscount ? 'Products total' : 'Subtotal', { formula: `SUMIFS(${rng('H')},${rng('I')},"Yes")`, result: t.subtotal }, { bold: true })
  let discRow = 0
  if (hasDiscount) {
    r++
    discRow = amountOff
      ? total('Less: Discount', t.discount)
      : total('Less: Discount', { formula: `ROUND(${A}${subRow}*G${r}/100,0)`, result: t.discount }, { pct: Number(money.discount_pct) })
    r++
    total('Sub total', { formula: `${A}${subRow}-${A}${discRow}`, result: t.subtotal - t.discount }, { bold: true })
  }
  const extraRows: number[] = []
  // the two lines read the totals row of the Fabric and packing sheet when they ARE its sums; a typed amount stays a typed amount
  const fromSheet = (amount: number, sum: number | undefined, column: string) => (fp && sum === amount ? { formula: `'${FP_SHEET}'!$${column}$${fp.totalRow}`, result: amount } : amount)
  if (money.fabric_amount > 0) { r++; extraRows.push(total('Fabric', fromSheet(money.fabric_amount, fp?.fabricTotal, 'H'))) }
  if (money.packing_amount > 0) { r++; extraRows.push(total('Packing', fromSheet(money.packing_amount, fp?.packingTotal, 'K'))) }
  r++
  const taxableF = `${A}${subRow}${discRow ? `-${A}${discRow}` : ''}${extraRows.map(x => `+${A}${x}`).join('')}`
  if (withGst) {
    const taxRow = total('Taxable value', { formula: taxableF, result: t.taxable }, { bold: true })
    const gstRows: number[] = []
    for (const g of t.gst) { r++; gstRows.push(total(`GST @${g.rate}%`, { formula: `ROUND(${A}${taxRow}*${g.rate}/100,0)`, result: g.gst })) }
    r++
    total('Total including GST', { formula: `${A}${taxRow}${gstRows.map(x => `+${A}${x}`).join('')}`, result: t.grand }, { strong: true })
  } else {
    total('Total before GST', { formula: taxableF, result: t.taxable }, { strong: true })
    r++
    ws.mergeCells(r, COL.size, r, COL.amount)
    const g = ws.getCell(r, COL.size)
    g.value = 'GST @18% extra, as applicable'
    g.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF' + MUTED } }
    g.alignment = { horizontal: 'right', vertical: 'middle' }
  }
  }

  // ── payment details and the UPI QR (owner, 18 Nov 2026) ─────────────────────────────────────────────
  const pay = input.payment
  if (prices && pay && (pay.account_no || pay.upi_id)) {
    r += 2
    ws.mergeCells(r, 1, r, LAST)
    const ph = ws.getCell(r, 1)
    ph.value = 'Pay by bank transfer or UPI'
    ph.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF' + INK } }
    ph.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + SAND } }
    ph.alignment = { vertical: 'middle' }
    ws.getRow(r).height = 24
    const first = r + 1
    for (const [k, v] of [['Account name', pay.account_holder], ['Bank', pay.bank], ['Account no.', pay.account_no], ['IFSC', pay.ifsc], ['Branch', pay.branch], ['UPI ID', pay.upi_id]] as [string, string][]) {
      if (!v) continue
      r++
      label(r, 1, k, 2)
      value(r, 3, v, 5, true)
      ws.getRow(r).height = 21
    }
    if (input.qr) {
      for (let x = r + 1; x < first + 6; x++) ws.getRow(x).height = 21 // room for the QR beside the details
      r = Math.max(r, first + 5)
      const id = wb.addImage({ base64: toBase64(input.qr.bytes), extension: imageType(input.qr.bytes) })
      const f = fitPicture(input.qr.width, input.qr.height, 120, 120)
      ws.addImage(id, { tl: { col: 6.2, row: first - 1 + 0.15 }, ext: f })
    }
  }

  // ── transport and notes, then the way to use it ─────────────────────────────────────────────────────
  const note = (name: string, text: string) => {
    r += 2
    ws.mergeCells(r, 1, r, 2)
    label(r, 1, name)
    ws.mergeCells(r, 3, r, LAST)
    const c = ws.getCell(r, 3)
    c.value = text
    c.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF' + INK } }
    c.alignment = { vertical: 'top', wrapText: true }
    ws.getRow(r).height = Math.max(20, 15 * Math.ceil(text.length / 100))
  }
  if (head.transportNote.trim()) note('Transport', head.transportNote.trim())
  // The standard note is already the first term below, so it is not printed twice.
  if (head.notes.trim() && head.notes.trim() !== DEFAULT_CLIENT_NOTE) note('Notes', head.notes.trim())
  // ── the standard terms (owner, 18 Nov 2026: they must be in the Excel too) ─────────────────────────
  const TEXT_CHARS = 130 // characters of 10.5 pt text that fit across A..J
  const termsBlock = (heading: string, items: readonly TermBlock[], lead?: string) => {
    r += 2
    ws.mergeCells(r, 1, r, LAST)
    const h = ws.getCell(r, 1)
    h.value = heading
    h.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF' + INK } }
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + SAND } }
    h.alignment = { vertical: 'middle', wrapText: true }
    ws.getRow(r).height = Math.max(24, 14.5 * Math.ceil(heading.length / TEXT_CHARS) + 8)
    const entries: { title: string; text: string; no: string }[] = [
      ...(lead ? [{ title: '', text: lead, no: '' }] : []),
      ...items.map((it, i) => ({ ...it, no: `${i + 1}. ` })),
    ]
    for (const e of entries) {
      r++
      ws.mergeCells(r, 1, r, LAST)
      const c = ws.getCell(r, 1)
      const font = { name: 'Calibri', size: 10.5, color: { argb: 'FF' + INK } }
      c.value = { richText: [...(e.title ? [{ font: { ...font, bold: true }, text: `${e.no}${e.title}: ` }] : []), { font: { ...font, bold: !e.title }, text: e.text }] }
      c.alignment = { vertical: 'top', wrapText: true }
      ws.getRow(r).height = Math.max(20, 14.5 * Math.ceil((e.no.length + e.title.length + 2 + e.text.length) / TEXT_CHARS) + 6)
    }
  }
  termsBlock('Terms and conditions', TERMS, prices ? PRICE_TERM : undefined)
  termsBlock(EXPECTATIONS_TITLE, EXPECTATIONS)
  r += 2
  ws.mergeCells(r, 1, r, LAST)
  const how = ws.getCell(r, 1)
  how.value = prices ? 'To change this quotation in Excel: edit Qty, Rate (₹), the discount % or “Counted in total”. Amounts and totals recalculate.' : 'This copy lists the products and their specifications, without prices.'
  how.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF' + MUTED } }
  if (fp) addFabricPackingSheet(wb, input, fp, qtyRowOf, imageOf)
  addChoicesSheet(wb, input)
  return new Uint8Array(await wb.xlsx.writeBuffer())
}
