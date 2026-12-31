// ── EXPORT PI: TWO PRICES ON THE SHEET, ONLY THE FOB ONE COUNTS ────────────────
//
// Owner, 2026-12-31: an export sheet is the BOE PI with a second pair of price
// columns, "Cost per piece USD FOB" and "Total Cost USD FOB". The FOB price is
// the final price; the ex-factory pair beside it is never read, whatever its
// heading says (order 532's reads "(INR)" over dollar figures).
//
// This rewords such a sheet so the strict PI reader maps the FOB columns itself:
// every address it reports is then the sheet's own. The figures stay in dollars;
// piInRupees() (usdMoney.ts) converts them with the rate the person typed.
//
// Opt-in (parseBoePiWorkbook's `exportSheet`): a caller that does not ask still
// has the sheet refused, so dollars can never be taken for rupees.

import { normalizeLabel, numberToPlainText, type PiCell, type PiSheet } from './workbookReader'

const MAX_HEADER_ROW = 80
const FOB_NOTE = /^\s*fob includes/i

const letter = (col: number) => String.fromCharCode(65 + col)
const cellText = (c: PiCell | undefined): string | null =>
  !c ? null : c.type === 'number' && c.number !== null ? numberToPlainText(c.number) : c.text
const norm = (c: PiCell | undefined) => normalizeLabel(cellText(c) ?? '')

/** The sheet reworded for the strict reader, or null when it has no dollar FOB columns. */
export function adaptExportSheet(sheet: PiSheet): PiSheet | null {
  const byRow = new Map<number, PiCell[]>()
  for (const c of sheet.cells.values()) (byRow.get(c.row) ?? byRow.set(c.row, []).get(c.row)!).push(c)

  for (let row = 1; row <= MAX_HEADER_ROW; row++) {
    const heads = byRow.get(row) ?? []
    const only = (re: RegExp) => {
      const hits = heads.filter(c => re.test(norm(c)))
      return hits.length === 1 ? hits[0].col : null
    }
    const fobPrice = only(/^cost per piece.*\bfob\b/)
    const fobTotal = only(/^total cost.*\bfob\b/)
    const price = only(/^cost per piece(?!.*\bfob\b)/)
    const total = only(/^total cost(?!.*\bfob\b)/)
    if (fobPrice === null || fobTotal === null || price === null || total === null) continue
    if (![fobPrice, fobTotal].every(col => /\busd\b|dollar|\$/.test(norm(sheet.cells.get(`${letter(col)}${row}`))))) continue

    const cells = new Map(sheet.cells)
    const put = (col: number, r: number, value: string | number | null) => {
      const address = `${letter(col)}${r}`
      if (value === null) { cells.delete(address); return }
      cells.set(address, {
        address, row: r, col, type: typeof value === 'number' ? 'number' : 'string',
        text: typeof value === 'number' ? null : value, number: typeof value === 'number' ? value : null,
        hasFormula: false, hasCachedValue: true,
      })
    }
    // What the factory must know is in "Remarks from BOE" and "Material changes…": it becomes the customization. It takes
    // the ex-factory total's column, which leaves the hidden item sequence between it and the FOB columns.
    const notes = heads.filter(c => /^(remarks from boe|customization|material changes)/.test(norm(c))).map(c => c.col).sort((a, b) => a - b)
    for (const c of heads) if (notes.includes(c.col)) put(c.col, row, `Note ${letter(c.col)}`)
    put(price, row, 'Ex-factory price')
    put(total, row, 'Customization')
    put(fobPrice, row, 'Cost per piece (INR)')
    put(fobTotal, row, 'Total Cost (INR)')

    const footer = [...sheet.cells.values()].find(c => c.row > row && /^sub ?total(?!.*\bfob\b)/.test(norm(c)))
    const end = footer?.row ?? Math.max(...byRow.keys()) + 1
    for (let r = row + 1; r < end; r++) {
      const said = notes.map(col => cellText(sheet.cells.get(`${letter(col)}${r}`))?.trim()).filter(Boolean)
      put(total, r, said.length > 0 ? [...new Set(said)].join('\n') : null)
    }

    // The FOB block prints a discount and a sub total only. FOB already includes fabric, packing and transport to the port,
    // and an export sheet leaves GST blank; a figure written under the FOB total is still read as it is.
    if (footer) {
      const at = (r: number) => sheet.cells.get(`${letter(fobTotal)}${r}`)
      const has = (r: number) => (at(r)?.number ?? null) !== null
      const amount = (r: number) => at(r)?.number ?? 0
      const [fabric, packing, transport, before, gst, grand] = [1, 2, 3, 4, 5, 6].map(d => footer.row + d)
      put(footer.col, footer.row, 'Sub Total')
      put(footer.col, fabric, 'Total Fabric Cost')
      put(footer.col, packing, 'Total Packing Cost')
      put(footer.col, transport, 'Transportation')
      put(footer.col, before, 'Total')
      put(footer.col, gst, has(gst) ? cellText(sheet.cells.get(`${letter(footer.col)}${gst}`)) ?? 'GST' : 'GST')
      put(footer.col, grand, 'Grand Total')
      for (const r of [fabric, packing, transport]) if (!has(r)) put(fobTotal, r, 'Included')
      if (has(footer.row)) {
        const sum = Math.round((amount(footer.row) + amount(fabric) + amount(packing) + amount(transport)) * 100) / 100
        if (!has(before)) put(fobTotal, before, sum)
        if (!has(gst)) put(fobTotal, gst, 0)
        if (!has(grand)) put(fobTotal, grand, Math.round(((has(before) ? amount(before) : sum) + amount(gst)) * 100) / 100)
      }
      // The note prints on the client's PI: only its FOB lines, never the ex-factory ones.
      for (const c of sheet.cells.values()) {
        if (c.col !== 0 || Math.abs(c.row - footer.row) > 4 || c.text === null || !/ex-?factory/i.test(c.text)) continue
        put(0, c.row, c.text.split('\n').filter(l => FOB_NOTE.test(l)).join('\n') || null)
      }
    }
    return { ...sheet, cells }
  }
  return null
}
