// A saved quotation written as a BOE PI workbook (the "Master" sheet of the PI template), so it can go through
// the same Upload PI path as every other PI (src/app/api/orders/import/process-draft) and can be downloaded.
// The PI reader (src/lib/pi/layout.ts, masterSheetParser.ts) finds each block by its own labels and proves the
// footer by its arithmetic, so this writes the template's labels at the template's places: header block rows
// 20-28, column names on row 31, products from row 32, footer rows 115-122 (moved down when there are more than
// 80 products). The round trip is pinned by piWorkbook.test.ts against the real reader.

import type { Workbook } from 'exceljs'
import { lineQty, sizeWithUnit, type DimensionUnit, type QuoteArea, type QuoteLine, type QuoteMoney } from './math'

export const PI_FIRST_PRODUCT_ROW = 32
const TEMPLATE_SLOTS = 80
const TEMPLATE_FOOTER_FIRST_ROW = 115

export type PiWorkbookInput = {
  quoteNo: string
  clientName: string
  projectName: string | null
  contactPhone: string | null
  supplyState: string | null
  createdByName: string | null
  transportNote: string | null
  money: QuoteMoney
  /** The quotation's dimensions unit. Centimetres are written after bare sizes so the PI does not read them as inches; inches stay as typed. */
  dimensionUnit?: DimensionUnit
  areas: readonly QuoteArea[]
  lines: readonly QuoteLine[]
  /** The picture for each line's image_path, and for each of its other pictures (references) that fit, as JPEG bytes. */
  pictures: ReadonlyMap<string, Uint8Array>
  today?: Date
}

export type PiLine = {
  sequence: string
  name: string
  quantity: number
  dimensions: string
  material: string
  customization: string
  costPerPiece: number
  total: number
  imagePath: string | null
  /** The line's other pictures (the client's swatch, drawing, reference; 20270721000000): customization pictures on the PI. */
  extraPaths: string[]
}

/** The PI upload limit is 10 MB (process-draft); the sheet itself and the main pictures need room too. */
export const PI_PICTURE_BUDGET_BYTES = 9 * 1024 * 1024

/**
 * Which extra pictures fit: the main pictures always go (the PI refuses a product without one); extras are added in
 * product order while the pictures stay under the budget, and the rest are left out (counted, so Confirm can say so).
 */
export function fitExtras(mainBytes: number, extras: readonly { path: string; bytes: number }[], budget = PI_PICTURE_BUDGET_BYTES):
  { keep: Set<string>; leftOut: number } {
  const keep = new Set<string>()
  let total = mainBytes
  for (const e of extras) {
    if (total + e.bytes > budget) continue
    total += e.bytes
    keep.add(e.path)
  }
  return { keep, leftOut: extras.length - keep.size }
}

// Extra pictures sit side by side in column K (the PI reader takes any picture anchored in K as a customization
// picture of that row); four fit across, more go on a second line of a taller row.
const EXTRA_PX = 72
const EXTRAS_PER_LINE = 4

export type PiFigures = {
  lines: PiLine[]
  gross: number
  discount: number
  subtotal: number
  fabric: number
  packing: number
  total: number
  /** The single GST rate when every line shares one; null when rates are mixed. */
  gstRate: number | null
  gst: number
  grandTotal: number
}

export type ConversionProblem = { code: 'NO_LINES' | 'NAME_MISSING' | 'QTY_MISSING' | 'PRICE_MISSING' | 'PICTURE_MISSING'; lines: string[] }

const r2 = (n: number) => Math.round(n * 100) / 100

// base64 works for ExcelJS in the browser and in Node alike (a Node Buffer does not exist in the browser).
function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const lineLabel = (line: QuoteLine, i: number) => line.name.trim() || `Product ${i + 1}`

/** The fabric of a product in words for its Customization: its name and code, and where it comes from when it is not ours. */
export function fabricWords(l: Pick<QuoteLine, 'choices'>): string {
  const f = l.choices?.fabric
  const what = [(f?.name ?? '').trim(), (f?.code ?? '').trim() && `(${(f?.code ?? '').trim()})`].filter(Boolean).join(' ')
  if (!f || !what) return ''
  return `Fabric: ${what}${f.source === 'client' ? ', client’s own' : f.source === 'code' ? ', client’s code, we source it' : ''}`
}
/** The finish: the code chosen on the Fabric, finish and packing page, else the old free-text finish of the line. */
export const finishWords = (l: Pick<QuoteLine, 'choices' | 'finish'>): string => {
  const t = (l.choices?.finish?.code ?? '').trim() || (l.finish ?? '').trim()
  return t ? `Finish: ${t}` : ''
}
/** Every extra picture of a product for the PI: its other pictures, and the swatch photos of its fabric and finish (they are customization pictures of that row). */
export const extraPathsOf = (l: Pick<QuoteLine, 'references' | 'choices'>): string[] =>
  [...new Set([...(l.references ?? []).map(r => r.path), ...(['fabric', 'finish'] as const).flatMap(k => (l.choices?.[k]?.photo ? [l.choices[k]!.photo as string] : []))])]

/** The side sheet Orders reads per product (src/lib/pi/fabricFinishSheets.ts: its name and headings are pinned against that reader in piWorkbook.test.ts). */
export const PI_COST_SHEET = 'Packing cost and Fabric Cost'

/** The lines that go on the PI: optional lines are offers, not orders. */
export const piLines = (lines: readonly QuoteLine[]) => lines.filter(l => !l.is_optional)

/** What stops a quotation becoming a PI: the PI reader refuses a product without a name, quantity, price or picture. */
export function conversionProblems(areas: readonly QuoteArea[], lines: readonly QuoteLine[]): ConversionProblem[] {
  const ordered = piLines(lines)
  if (ordered.length === 0) return [{ code: 'NO_LINES', lines: [] }]
  const pick = (test: (l: QuoteLine) => boolean) => ordered.flatMap((l, i) => (test(l) ? [lineLabel(l, i)] : []))
  const problems: ConversionProblem[] = [
    { code: 'NAME_MISSING', lines: pick(l => !l.name.trim()) },
    { code: 'QTY_MISSING', lines: pick(l => lineQty(l, areas) <= 0) },
    { code: 'PRICE_MISSING', lines: pick(l => !(Number(l.unit_price) > 0)) },
    { code: 'PICTURE_MISSING', lines: pick(l => !l.image_path) },
  ]
  return problems.filter(p => p.lines.length > 0)
}

const NEEDS: Record<Exclude<ConversionProblem['code'], 'NO_LINES'>, string> = {
  NAME_MISSING: 'a name', QTY_MISSING: 'a quantity above 0', PRICE_MISSING: 'a price above ₹0', PICTURE_MISSING: 'a picture (Orders needs one for every product)',
}
/** The one line that says what stops the PI: what is missing, for how many products (the quotation page and Lead Management both say it). */
export function waitsFor(problems: readonly ConversionProblem[]): string {
  if (problems.length !== 1) return `${problems.length} things to fix before this can become a PI.`
  const p = problems[0]
  return p.code === 'NO_LINES' ? 'Add at least one product that is not optional.' : `${p.lines.length} ${p.lines.length === 1 ? 'product needs' : 'products need'} ${NEEDS[p.code]} before this can become a PI.`
}

export function piFigures(input: Pick<PiWorkbookInput, 'money' | 'areas' | 'lines' | 'dimensionUnit'>): PiFigures {
  const ordered = piLines(input.lines)
  const lines: PiLine[] = ordered.map((l, i) => {
    const area = input.areas.find(a => a.key === l.area_key)
    const quantity = lineQty(l, input.areas)
    const costPerPiece = Number(l.unit_price) || 0
    return {
      sequence: `B${String(i + 1).padStart(3, '0')}`,
      name: area ? `${area.name} · ${l.name.trim()}` : l.name.trim(),
      quantity,
      dimensions: input.dimensionUnit === 'cm' ? sizeWithUnit(l.size_text, 'cm') : l.size_text.trim(),
      material: l.material.trim(),
      customization: [fabricWords(l), finishWords(l), l.spec.trim(), l.client_note.trim()].filter(Boolean).join(' · '),
      costPerPiece,
      total: r2(quantity * costPerPiece),
      imagePath: l.image_path,
      extraPaths: extraPathsOf(l),
    }
  })
  const gross = r2(lines.reduce((s, l) => s + l.total, 0))
  const pct = Math.min(100, Math.max(0, Number(input.money.discount_pct) || 0))
  const discount = Math.round((gross * pct) / 100)
  const subtotal = r2(gross - discount)
  const fabric = Math.max(0, Number(input.money.fabric_amount) || 0)
  const packing = Math.max(0, Number(input.money.packing_amount) || 0)
  const total = r2(subtotal + fabric + packing)
  // Fabric and packing are taxed at 18% (as on the quotation), so the rate is single only when every line is 18%
  // or there are no extras.
  const rates = new Set(ordered.map(l => Number(l.tax_rate)))
  if (fabric + packing > 0) rates.add(18)
  const gstRate = rates.size === 1 ? [...rates][0] : null
  let gst: number
  if (gstRate !== null) {
    gst = r2((total * gstRate) / 100)
  } else {
    // Mixed rates: each rate on its share of the discounted products, extras at 18%.
    const byRate = new Map<number, number>()
    ordered.forEach((l, i) => byRate.set(Number(l.tax_rate), (byRate.get(Number(l.tax_rate)) ?? 0) + lines[i].total))
    gst = r2([...byRate.entries()].reduce((s, [rate, sum]) => s + (sum * (1 - pct / 100) * rate) / 100, 0) + ((fabric + packing) * 18) / 100)
  }
  return { lines, gross, discount, subtotal, fabric, packing, total, gstRate, gst, grandTotal: r2(total + gst) }
}

/**
 * Fetches the code buildPiWorkbook loads on demand, so a press does not wait for it (2026-12-09, phase 3). The Make PI draft pop-up
 * calls it on opening. Never fails: if it does not arrive, buildPiWorkbook loads it as before.
 */
export function preloadPiWorkbook(): void {
  void Promise.all([import('exceljs'), import('@/lib/pi/masterSheetParser'), import('./toPiDraft')]).catch(() => {})
}

/** The quotation as a PI workbook (.xlsx bytes). Every product must already have its picture in `pictures`. */
export async function buildPiWorkbook(input: PiWorkbookInput): Promise<Uint8Array> {
  // Loaded on demand, so the builder screen does not carry ExcelJS or the PI parser until someone uses them.
  const [mod, { TEMPLATE_HEADERS }] = await Promise.all([import('exceljs'), import('@/lib/pi/masterSheetParser')])
  const ExcelJS = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod
  const wb: Workbook = new ExcelJS.Workbook()
  wb.creator = 'BOE One Quotations'
  const ws = wb.addWorksheet('Master')
  const f = piFigures(input)
  const shift = Math.max(0, f.lines.length - TEMPLATE_SLOTS)
  const set = (address: string, value: string | number | Date | null) => {
    if (value !== null && value !== '') ws.getCell(address).value = value
  }

  ws.columns = [12, 34, 10, 22, 16, 4, 20, 14, 16, 8, 40].map(width => ({ width }))
  ws.getColumn(10).hidden = true

  // Header block (labels beside their values, as the template).
  set('A18', `PI from quotation ${input.quoteNo}`)
  set('A20', 'Order no:-')
  set('F20', 'Date of Creation:'); set('G20', input.today ?? new Date())
  set('F21', 'Created By:'); set('G21', input.createdByName)
  set('A22', 'GST:')
  set('F22', 'Contact no:')
  set('A24', 'BILL TO:'); set('F24', 'SHIP TO:')
  set('A25', 'Name:'); set('B25', input.clientName.trim())
  set('F25', 'Name:'); set('G25', (input.projectName ?? '').trim() || input.clientName.trim())
  set('A26', 'Phone:'); set('B26', input.contactPhone); set('F26', 'Phone:'); set('G26', input.contactPhone)
  set('A27', 'GST:'); set('F27', 'GST:')
  set('A28', 'Billing Address:'); set('B28', input.supplyState)
  set('F28', 'Shipping Address:')
  set('G28', [input.projectName?.trim(), input.supplyState].filter(Boolean).join(', ') || null)

  for (const { cell, expected } of TEMPLATE_HEADERS) set(cell, expected)

  f.lines.forEach((l, i) => {
    const row = PI_FIRST_PRODUCT_ROW + i
    set(`A${row}`, l.sequence)
    set(`B${row}`, l.name)
    set(`C${row}`, l.quantity)
    set(`D${row}`, l.dimensions)
    set(`G${row}`, l.material)
    set(`H${row}`, l.costPerPiece)
    ws.getCell(`I${row}`).value = { formula: `C${row}*H${row}`, result: l.total }
    set(`J${row}`, l.sequence)
    set(`K${row}`, l.customization)
    const extras = l.extraPaths.flatMap(p => { const b = input.pictures.get(p); return b ? [b] : [] })
    ws.getRow(row).height = extras.length > EXTRAS_PER_LINE ? 120 : 60
    const bytes = l.imagePath ? input.pictures.get(l.imagePath) : undefined
    if (bytes) {
      const id = wb.addImage({ base64: toBase64(bytes), extension: 'jpeg' })
      ws.addImage(id, { tl: { col: 4.1, row: row - 1 + 0.1 }, ext: { width: 72, height: 72 } })
    }
    // Column K is 40 characters (about 285 px) wide: each picture starts a quarter of the column further right, so its
    // anchor stays in K, which is what makes it a customization picture of this row.
    extras.forEach((b, j) => {
      const id = wb.addImage({ base64: toBase64(b), extension: 'jpeg' })
      const across = j % EXTRAS_PER_LINE, down = Math.floor(j / EXTRAS_PER_LINE)
      ws.addImage(id, { tl: { col: 10 + 0.02 + across * 0.245, row: row - 1 + 0.05 + down * 0.5 }, ext: { width: EXTRA_PX, height: EXTRA_PX } })
    })
  })

  // Footer: labels in G, amounts in I (I115 is always the discount).
  const row = (n: number) => n + shift
  const last = PI_FIRST_PRODUCT_ROW + Math.max(f.lines.length, TEMPLATE_SLOTS) - 1
  set(`G${row(TEMPLATE_FOOTER_FIRST_ROW)}`, 'Discount'); set(`I${row(115)}`, f.discount)
  set(`G${row(116)}`, 'Sub Total')
  ws.getCell(`I${row(116)}`).value = { formula: `SUM(I${PI_FIRST_PRODUCT_ROW}:I${last})-I${row(115)}`, result: f.subtotal }
  set(`G${row(117)}`, '(A) Total Fabric Cost (As per Actual)'); set(`I${row(117)}`, f.fabric)
  set(`G${row(118)}`, '(B) Total Packing Cost (As per Actual)'); set(`I${row(118)}`, f.packing)
  set(`G${row(119)}`, '(C) Transportation(As per Actual)'); set(`I${row(119)}`, input.transportNote?.trim() || 'As per actual')
  set(`G${row(120)}`, 'Total')
  ws.getCell(`I${row(120)}`).value = { formula: `I${row(116)}+I${row(117)}+I${row(118)}`, result: f.total }
  set(`G${row(121)}`, f.gstRate !== null ? `GST @ ${f.gstRate}%` : 'GST')
  ws.getCell(`I${row(121)}`).value = f.gstRate !== null
    ? { formula: `I${row(120)}*${f.gstRate / 100}`, result: f.gst }
    : f.gst
  set(`G${row(122)}`, 'Grand Total')
  ws.getCell(`I${row(122)}`).value = { formula: `I${row(120)}+I${row(121)}`, result: f.grandTotal }

  // The per-product fabric and packing costing, in the sheet Orders already reads ("Packing cost and Fabric Cost"), so the Order's
  // Fabric and Finish card shows metres, rate and packing per piece for each product. Only when a price was typed on the costing page.
  const source = piLines(input.lines)
  if (source.some(l => l.costing?.fabric || l.costing?.packing)) {
    const cs = wb.addWorksheet(PI_COST_SHEET)
    cs.addRow(['Code', 'Product', 'Quantity', 'Fabric Per pc', 'Fabric price per meter', 'Packing cost/pc', 'Packing Type'])
    cs.getRow(1).font = { bold: true }
    cs.columns = [10, 40, 10, 14, 22, 16, 28].map(width => ({ width }))
    f.lines.forEach((l, i) => {
      const c = source[i]?.costing
      cs.addRow([l.sequence, l.name, l.quantity, c?.fabric?.metres ?? null, c?.fabric?.rate ?? null, c?.packing?.per_piece ?? null, c?.packing?.type ?? null])
    })
  }

  const out = await wb.xlsx.writeBuffer()
  return new Uint8Array(out as ArrayBuffer)
}
