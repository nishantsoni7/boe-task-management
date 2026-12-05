// The "Fabric and packing" sheet: a second PDF beside the quotation (owner, 5 Dec 2026: "giving a full page for this is not worth ...
// a separate document ... a very small image of the product, the per piece fabric quantity, how much fabric quantity we have considered,
// the calculation for that, and similarly for the packaging"). The quotation keeps only the two totals. Pure: the print page and the client
// link draw the same rows and the same pages.
//
// Fabric per piece × pieces = fabric considered × rate per metre = amount. The metres and the rate travel in the copy's `costingView`
// (20270914000000) for the staff print page and the client link alike; a version sent before that carries only the per-piece figure, so its
// table is per piece × pieces = amount.

import { choiceCounts, lineQty, type QuoteArea, type QuoteLine } from './math'
import { groupsOf, splitCode } from './documentPlan'
import { choiceColumns, choiceRowsOf, planChoicePages, type ChoiceColumn, type ChoiceRow } from './choicesDoc'

type Row = { line: QuoteLine; area: QuoteArea | null; qty: number; code: string; name: string }
/** `words` replaces the amount when there is none: the client's own fabric, or a price still to come. */
export type FabricRow = Row & { fabric: string; metres?: number; rate?: number; per?: number; total: number; words: string }
export type PackingRow = Row & { type: string; per?: number; total: number; words: string }
export type CostingSheet = {
  fabric: FabricRow[]; packing: PackingRow[]
  /** every priced fabric row has its metres and its rate: the long calculation is printed */
  full: boolean
  fabricTotal: number; fabricMetres: number; fabricPieces: number; packingTotal: number; packingPieces: number
}

export const WAIT_WORDS = 'Price to be confirmed'
export const FREE_WORDS = 'No charge'

/** A product has a place on the sheet once it has a per-piece fabric or packing figure. */
export const hasCostingSheet = (lines: readonly QuoteLine[]): boolean => lines.some(l => !!l.costingView)

const round2 = (n: number) => Math.round(n * 100) / 100

/** The rows of the two tables, in the order of the products table. Optional products are shown and not counted, as in the quotation. */
export function costingSheetOf(areas: readonly QuoteArea[], lines: readonly QuoteLine[]): CostingSheet {
  const fabric: FabricRow[] = [], packing: PackingRow[] = []
  for (const g of groupsOf(areas, lines)) {
    for (const line of g.lines) {
      const v = line.costingView
      if (!v) continue
      const row: Row = { line, area: g.area, qty: lineQty(line, areas), ...splitCode(line.name) }
      if (v.fabric) {
        const f = line.choices?.fabric, c = v.fabric
        const per = c.per
        const known = per !== undefined && !!c.metres && c.rate !== undefined
        fabric.push({
          ...row, fabric: [f?.name, f?.code].map(x => (x ?? '').trim()).filter(Boolean).join(' · '),
          ...(known ? { metres: c.metres, rate: c.rate } : {}), ...(per !== undefined ? { per } : {}),
          total: per !== undefined ? Math.round(row.qty * per) : 0,
          words: per !== undefined ? '' : v.fabric.free ? FREE_WORDS : WAIT_WORDS,
        })
      }
      if (v.packing) {
        const per = v.packing.wait ? undefined : v.packing.per
        packing.push({ ...row, type: v.packing.type ?? '', ...(per !== undefined ? { per } : {}), total: per !== undefined ? Math.round(row.qty * per) : 0, words: per !== undefined ? '' : WAIT_WORDS })
      }
    }
  }
  const counted = <T extends Row>(rows: T[]) => rows.filter(r => !r.line.is_optional)
  const priced = fabric.filter(r => r.per !== undefined)
  return {
    fabric, packing, full: priced.length > 0 && priced.every(r => r.metres !== undefined),
    fabricTotal: counted(fabric).reduce((t, r) => t + r.total, 0),
    fabricMetres: round2(counted(fabric).reduce((t, r) => t + (r.metres ?? 0) * r.qty, 0)),
    fabricPieces: counted(fabric).reduce((t, r) => t + r.qty, 0),
    packingTotal: counted(packing).reduce((t, r) => t + r.total, 0),
    packingPieces: counted(packing).reduce((t, r) => t + r.qty, 0),
  }
}

export const metresText = (n: number): string => `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })} m`
/** The line under a product's name: its room type, and the fabric it is priced for. */
export const fabricLine = (r: FabricRow): string => [r.area?.name, r.fabric ? `Fabric: ${r.fabric}` : ''].filter(Boolean).join(' · ')

// ── Which A4 page holds which rows ───────────────────────────────────────────────────────────────────
// Page units as in documentPlan.ts (1 unit = 1% of the page width; A4 is 141.4 tall). MEASURED in the A4 render of 5 Dec 2026: a table's
// heading and column heads 7.06, a row 7.79 (a 6.2-unit picture and its padding), the total line 4.87, the gap under every table 2.4, the
// three-part band with its line of small print 13.6; the first page has 106.6 units of room under its headline, a later page 118.0.
export const SHEET_HEAD_UNITS = 7, SHEET_ROW_UNITS = 7.8, SHEET_TOTAL_UNITS = 5.2, SHEET_GAP_UNITS = 2.4, SHEET_BAND_UNITS = 13.7
export const SHEET_FIRST_UNITS = 106, SHEET_NEXT_UNITS = 117
// the name's box is 16.5 units wide on every page (document.module.css, .fprod): a 53-character name is four lines, 13.87 units with its sub-line
const NAME_CHARS = 14, SUB_CHARS = 24
const wraps = (t: string, chars: number) => (t ? Math.ceil(t.length / chars) : 0)
/** A row grows when its name or the line under it wraps. */
export const sheetRowUnits = (r: Row, sub = ''): number =>
  Math.max(SHEET_ROW_UNITS, 1.8 + (r.code ? 1.6 : 0) + wraps(r.name, NAME_CHARS) * 2.15 + wraps(sub, SUB_CHARS) * 2)

export type SheetBlock =
  | { table: 'fabric'; rows: FabricRow[]; continued: boolean; total: boolean }
  | { table: 'packing'; rows: PackingRow[]; continued: boolean; total: boolean }
export type SheetPage = { blocks: SheetBlock[]; summary: boolean }

/** Fabric rows, then packing rows, page by page; a table that runs over repeats its heading as "continued" and its total sits under its
 *  last row (never alone on a page). The band with the two totals follows the last table, on a page of its own only when it must. */
export function planSheetPages(sheet: CostingSheet): SheetPage[] {
  const pages: SheetPage[] = [{ blocks: [], summary: false }]
  let used = 0
  const cap = () => (pages.length === 1 ? SHEET_FIRST_UNITS : SHEET_NEXT_UNITS)
  const turn = () => { pages.push({ blocks: [], summary: false }); used = 0 }
  const place = <T extends Row>(rows: T[], units: (r: T) => number, block: (rows: T[], continued: boolean, total: boolean) => SheetBlock) => {
    let i = 0
    while (i < rows.length) {
      const room = cap() - used - SHEET_HEAD_UNITS - SHEET_GAP_UNITS
      let take = 0, sum = 0
      while (i + take < rows.length && sum + units(rows[i + take]) <= room) { sum += units(rows[i + take]); take++ }
      let total = i + take >= rows.length
      if (total && sum + SHEET_TOTAL_UNITS > room) { total = false; if (take > 1) { take--; sum -= units(rows[i + take]) } else take = 0 }
      if (take === 0) {
        if (used > 0) { turn(); continue }
        take = 1; sum = units(rows[i]); total = i + 1 >= rows.length // a page of its own cannot hold it either: print it anyway
      }
      pages[pages.length - 1].blocks.push(block(rows.slice(i, i + take), i > 0, total))
      used += SHEET_HEAD_UNITS + sum + (total ? SHEET_TOTAL_UNITS : 0) + SHEET_GAP_UNITS
      i += take
      if (i < rows.length) turn()
    }
  }
  place(sheet.fabric, r => sheetRowUnits(r, fabricLine(r)), (rows, continued, total) => ({ table: 'fabric', rows, continued, total }))
  place(sheet.packing, r => sheetRowUnits(r, r.area?.name ?? ''), (rows, continued, total) => ({ table: 'packing', rows, continued, total }))
  if (used + SHEET_BAND_UNITS > cap()) turn()
  pages[pages.length - 1].summary = true
  return pages
}

// ── The client's choices: they left the quotation with the prices (5 Dec 2026) and follow the two tables ────────────
/** The choices pages of the sheet: only products that HAVE a choice, and no price words (the two tables above carry the prices). */
export function sheetChoicePages(areas: readonly QuoteArea[], lines: readonly QuoteLine[]): { cols: ChoiceColumn[]; pages: ChoiceRow[][] } {
  const plain = lines.filter(l => choiceCounts(l.choices).total > 0).map(l => ({ ...l, costingView: undefined }))
  const rows = choiceRowsOf(areas, plain), cols = choiceColumns(plain)
  return { cols, pages: rows.length ? planChoicePages(rows, cols) : [] }
}

/** The quotation has a second PDF: prices per piece, or choices to confirm. */
export const hasSheet = (lines: readonly QuoteLine[]): boolean => hasCostingSheet(lines) || lines.some(l => choiceCounts(l.choices).total > 0)
/** What the second PDF is called, on its button and in its file name. */
export const sheetName = (lines: readonly QuoteLine[]): string => (hasCostingSheet(lines) ? 'fabric and packing' : 'client choices')
