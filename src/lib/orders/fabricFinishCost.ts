// ── The Fabric & Finish cost sheet of a PI ────────────────────────────────────
//
// ONE PURE MODULE decides every figure the sheet shows, on the PI Draft page,
// on the Confirmed Order and in Edit PI, so they cannot disagree. The database
// (20270431000000) stores only the inputs per product line: what the workbook
// sheet said and what a person typed. Totals are never stored.
//
// THE RULES (owner, 2026-10-29)
//   per line   metres   = metres per piece × quantity
//              fabric ₹ = metres × ₹ per metre
//              packing ₹= ₹ per piece × quantity
//   quantity   always the PI line in force, so a revised quantity moves the
//              totals by itself
//   totals     the workbook's own arithmetic: ROUND(SUM, -1) — to the nearest
//              ₹10 — and "as applicable" when the sum is zero (nothing quoted
//              yet; charged on dispatch)
//   typed wins a value typed in the app beats the workbook's; the sheet's
//              value stays visible underneath
//   finish     a product with no fabric or finish choice recorded reads
//              "No Fabric and Finish approval done"; PENDING counts as none
//   approved   every kind of approval this PI tracks is settled: a value, a
//              picture or NA (owner, 2026-10-30). Headings of one kind count
//              together, so a blank "Seat Fabric" beside a filled "Fabric 1"
//              is not an open approval, but a PENDING one is
//
// Money here is in rupees with paise (numbers), the way the PI stores it; the
// only rounding is the workbook's own, on the two totals.

import { parseClientFabric } from './clientFabric'

export const FABRIC_FINISH_TITLE = 'Fabric & Finish cost'
export const AS_APPLICABLE_TEXT = 'As applicable'
export const NO_FINISH_TEXT = 'No Fabric and Finish approval done'
export const TYPED_SOURCE_LABEL = 'Typed'
/** The headings the finish sheet usually carries, offered when a PI has none yet. */
export const DEFAULT_FINISH_HEADINGS = ['Fabric Approval', 'Wood Finish Approval', 'Metal Finish', 'Marble/Rope Approval'] as const

export type FinishEntry = {
  heading: string
  value: string
  /** A reference picture of the fabric or finish, in the order-files bucket. */
  imagePath: string | null
  /** The picture's bytes, named in its key; required by the save function with a picture. */
  imageSha256?: string | null
  /** Where it comes from, as on a quotation's client choice (20271043000000); absent on the workbook's values. */
  source?: FinishSource | null
  code?: string | null
  /** The custom catalogue's name, with source 'code'. */
  supplier?: string | null
  /** The stock fabric it was picked from (stockRef), with source 'stock': the page shows its metres in stock now. */
  ref?: string | null
}

export type FinishSource = 'stock' | 'catalog' | 'client' | 'code' | 'other'
export const FINISH_SOURCES: readonly FinishSource[] = ['stock', 'catalog', 'client', 'code', 'other']
/** The fabric areas offered by "+ Fabric area" (owner, 20 Dec 2026), the same as a quotation's. */
export const FABRIC_AREA_NAMES = ['Seat', 'Back', 'Arms', 'Piping', 'Cushion'] as const

export type LineValues = {
  fabricMetresPerPiece: number | null
  fabricPricePerMetre: number | null
  packingCostPerPiece: number | null
  packingType: string | null
  finish: readonly FinishEntry[]
}

export type FabricFinishLine = {
  /** The PI line's identity: its item number, or its row id when it has none. */
  itemSequence: string
  itemId: string | null
  productName: string | null
  productCode: string | null
  quantity: number
  sortOrder: number
  /** What the workbook sheet said; null when the sheet had no row for this line. */
  sheet: LineValues | null
  /** What a person typed; null when nothing was typed. */
  typed: LineValues | null
  typedByName: string | null
  typedAt: string | null
  /** The client sends this product's fabric: what BOE still charges for it (0: nothing). Absent or null: BOE supplies it. */
  clientFabricLeft?: number | null
}

export type PiCostFigure = {
  amount: number | null
  meaning: string | null
  text: string | null
}

export type FabricFinishData = {
  submissionId: string
  status: string | null
  orderId: string | null
  orderStatus: string | null
  displayNumber: string | null
  clientName: string | null
  workbookName: string | null
  /** When the sheet was last read from a workbook (any line), or null. */
  sheetReadAt: string | null
  canEdit: boolean
  piFabricCost: PiCostFigure
  piPackingCost: PiCostFigure
  lines: readonly FabricFinishLine[]
}

// ── Parsing the read function's JSON ──────────────────────────────────────────

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)

function parseFinish(raw: unknown): FinishEntry[] {
  if (!Array.isArray(raw)) return []
  const out: FinishEntry[] = []
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue
    const o = e as Record<string, unknown>
    const heading = str(o.heading)
    const value = typeof o.value === 'string' ? o.value.trim() : ''
    const imagePath = str(o.image_path)
    if (!heading || (value === '' && !imagePath)) continue
    const source = FINISH_SOURCES.find(x => x === o.source) ?? null
    out.push({ heading, value, imagePath, imageSha256: str(o.image_sha256), source, code: str(o.code), supplier: str(o.supplier), ref: source === 'stock' ? str(o.ref) : null })
  }
  return out
}

function parseValues(raw: unknown): LineValues | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  return {
    fabricMetresPerPiece: num(o.fabric_metres_per_piece),
    fabricPricePerMetre: num(o.fabric_price_per_metre),
    packingCostPerPiece: num(o.packing_cost_per_piece),
    packingType: str(o.packing_type),
    finish: parseFinish(o.finish),
  }
}

const figure = (o: Record<string, unknown>, key: string): PiCostFigure => ({
  amount: num(o[key]),
  meaning: str(o[`${key}_meaning`]),
  text: str(o[`${key}_text`]),
})

/** The read function's JSON as the sheet uses it. Null when it found no PI. */
export function parseFabricFinishData(raw: unknown): FabricFinishData | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (o.found !== true) return null
  const sub = (o.submission ?? {}) as Record<string, unknown>
  const items = Array.isArray(o.items) ? (o.items as Record<string, unknown>[]) : []
  const rawLines = Array.isArray(o.lines) ? (o.lines as Record<string, unknown>[]) : []
  const byKey = new Map(rawLines.map(l => [String(l.item_sequence ?? ''), l]))
  const clientFabric = parseClientFabric(o.client_fabric)
  const lines: FabricFinishLine[] = items.map((it, index) => {
    const key = String(it.item_sequence ?? '')
    const l = byKey.get(key)
    return {
      itemSequence: key,
      itemId: str(it.item_id),
      productName: str(it.product_name),
      productCode: str(it.source_product_code),
      quantity: num(it.quantity) ?? 0,
      sortOrder: num(it.sort_order) ?? index,
      sheet: l ? parseValues(l.sheet) : null,
      typed: l ? parseValues(l.typed) : null,
      typedByName: l ? str(l.typed_by_name) : null,
      typedAt: l ? str(l.typed_at) : null,
      clientFabricLeft: clientFabric[key]?.left ?? null,
    }
  })
  return {
    submissionId: String(sub.id ?? ''),
    status: str(sub.status),
    orderId: str(sub.order_id),
    orderStatus: str(sub.order_status),
    displayNumber: str(sub.display_number),
    clientName: str(sub.client_name),
    workbookName: str(sub.source_workbook_name),
    sheetReadAt: str(sub.sheet_read_at),
    canEdit: o.can_edit === true,
    piFabricCost: figure(sub, 'fabric_cost'),
    piPackingCost: figure(sub, 'packing_cost'),
    lines,
  }
}

// ── What counts, per line ─────────────────────────────────────────────────────

export type ValueSource = 'typed' | 'sheet' | 'none'

export type EffectiveField<T> = { value: T; source: ValueSource }

/** The value that counts: typed when typed, else the sheet's, else nothing. */
export function effective<K extends keyof Omit<LineValues, 'finish'>>(line: FabricFinishLine, key: K): EffectiveField<LineValues[K] | null> {
  const t = line.typed?.[key]
  if (t !== null && t !== undefined) return { value: t, source: 'typed' }
  const s = line.sheet?.[key]
  if (s !== null && s !== undefined) return { value: s, source: 'sheet' }
  return { value: null, source: 'none' }
}

/** Finish choices that count: typed entries win over the sheet's by heading, in the sheet's order then the new ones. */
export function effectiveFinish(line: FabricFinishLine): { entry: FinishEntry; source: 'typed' | 'sheet' }[] {
  const typed = line.typed?.finish ?? []
  const sheet = line.sheet?.finish ?? []
  const key = (h: string) => h.replace(/\s+/g, ' ').trim().toLowerCase()
  const out: { entry: FinishEntry; source: 'typed' | 'sheet' }[] = []
  const seen = new Set<string>()
  for (const s of sheet) {
    const t = typed.find(x => key(x.heading) === key(s.heading))
    out.push(t ? { entry: t, source: 'typed' } : { entry: s, source: 'sheet' })
    seen.add(key(s.heading))
  }
  for (const t of typed) if (!seen.has(key(t.heading))) out.push({ entry: t, source: 'typed' })
  return out
}

/** A finish choice is DONE unless it is blank or the sheet's placeholder "PENDING". */
export const finishIsDone = (value: string): boolean => value.trim() !== '' && !/^pending$/i.test(value.trim())

export type LineFigures = {
  metres: number | null
  fabricAmount: number | null
  packingAmount: number | null
  /** Nothing is known for this line, from the sheet or typed. */
  blank: boolean
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function lineFigures(line: FabricFinishLine): LineFigures {
  const metresPerPiece = effective(line, 'fabricMetresPerPiece').value
  const price = effective(line, 'fabricPricePerMetre').value
  const packing = effective(line, 'packingCostPerPiece').value
  const metres = metresPerPiece === null ? null : round2(metresPerPiece * line.quantity)
  // No metres means no fabric money, whatever the price says; metres without a
  // price is a cost not yet known.
  const fabricAmount = line.clientFabricLeft ?? (metres === null ? null : metres === 0 ? 0 : price === null ? null : round2(metres * price))
  const packingAmount = packing === null ? null : round2(packing * line.quantity)
  const finish = effectiveFinish(line)
  return {
    metres,
    fabricAmount,
    packingAmount,
    blank: metresPerPiece === null && price === null && packing === null && finish.length === 0,
  }
}

// ── Approvals, per kind ───────────────────────────────────────────────────────

export type FinishFamily = 'fabric' | 'wood' | 'metal' | 'marble' | 'other'

export const FINISH_FAMILY_LABELS: Readonly<Record<FinishFamily, string>> = {
  fabric: 'Fabric approval',
  wood: 'Wood finish',
  metal: 'Metal finish',
  marble: 'Marble / rope',
  other: 'Other',
}

const FAMILY_ORDER: readonly FinishFamily[] = ['fabric', 'wood', 'metal', 'marble', 'other']

export function finishFamily(heading: string): FinishFamily {
  if (/fabric/i.test(heading)) return 'fabric'
  if (/wood/i.test(heading)) return 'wood'
  if (/metal/i.test(heading)) return 'metal'
  if (/marble|rope|stone/i.test(heading)) return 'marble'
  if (/\b(seat|back|arms?|piping|cushions?)\b/i.test(heading)) return 'fabric'  // a fabric area named alone ("Seat", "Piping")
  return 'other'
}

export const finishHeadingKey = (h: string): string => h.replace(/\s+/g, ' ').trim().toLowerCase()

/** Every heading this PI uses, in first-seen order; the usual four when it has none. */
export function finishHeadings(lines: readonly FabricFinishLine[]): string[] {
  const seen: string[] = []
  for (const l of lines) {
    for (const f of [...(l.sheet?.finish ?? []), ...(l.typed?.finish ?? [])]) {
      if (!seen.some(s => finishHeadingKey(s) === finishHeadingKey(f.heading))) seen.push(f.heading.replace(/\s+/g, ' ').trim())
    }
  }
  return seen.length > 0 ? seen : [...DEFAULT_FINISH_HEADINGS]
}

/** The kinds of approval this PI tracks, in reading order. */
export function finishFamilies(lines: readonly FabricFinishLine[]): FinishFamily[] {
  const used = new Set(finishHeadings(lines).map(finishFamily))
  return FAMILY_ORDER.filter(f => used.has(f))
}

/** One entry counts when it says something other than PENDING, or has a picture. */
const entrySettled = (e: FinishEntry): boolean => finishIsDone(e.value) || e.imagePath !== null

export type FamilyCell = {
  family: FinishFamily
  entries: { entry: FinishEntry; source: 'typed' | 'sheet' }[]
  settled: boolean
}

export type ApprovalState = 'approved' | 'partial' | 'none'

export type LineApproval = { state: ApprovalState; cells: FamilyCell[] }

export function lineApproval(line: FabricFinishLine, families: readonly FinishFamily[]): LineApproval {
  const finish = effectiveFinish(line)
  const cells = families.map(family => {
    const entries = finish.filter(f => finishFamily(f.entry.heading) === family)
    return { family, entries, settled: entries.length > 0 && entries.every(f => entrySettled(f.entry)) }
  })
  const settled = cells.filter(c => c.settled).length
  const state: ApprovalState = settled === 0 ? 'none' : settled === cells.length ? 'approved' : 'partial'
  return { state, cells }
}

// ── Totals, the workbook's way ────────────────────────────────────────────────

/** Excel's ROUND(x, -1): to the nearest ten, halves away from zero. */
export const roundToTen = (n: number): number => Math.sign(n) * Math.round(Math.abs(n) / 10) * 10

export type SheetTotal = {
  /** The plain sum of the lines that carry a figure. */
  sum: number
  /** The sum as the workbook prints it: to the nearest ₹10, or null for "as applicable". */
  rounded: number | null
  /** Lines that carry a figure. */
  counted: number
  /** Lines whose figure is still unknown (metres given, price missing). */
  unknown: number
}

const total = (amounts: readonly (number | null)[], unknown: number): SheetTotal => {
  const given = amounts.filter((a): a is number => a !== null)
  const sum = round2(given.reduce((a, b) => a + b, 0))
  const rounded = roundToTen(sum)
  return { sum, rounded: rounded === 0 ? null : rounded, counted: given.length, unknown }
}

export type FabricFinishTotals = {
  fabric: SheetTotal
  packing: SheetTotal
  metres: number
  linesFilled: number
  lines: number
}

export function sheetTotals(lines: readonly FabricFinishLine[]): FabricFinishTotals {
  const figs = lines.map(lineFigures)
  return {
    fabric: total(figs.map(f => f.fabricAmount), figs.filter(f => f.metres !== null && f.metres > 0 && f.fabricAmount === null).length),
    packing: total(figs.map(f => f.packingAmount), 0),
    metres: round2(figs.reduce((a, f) => a + (f.metres ?? 0), 0)),
    linesFilled: figs.filter(f => !f.blank).length,
    lines: lines.length,
  }
}

// ── Against the PI's own figures ──────────────────────────────────────────────

export type Comparison = {
  /** What the PI's line says, as money: a quoted amount, or 0 for "not applicable", "as applicable" or "included". */
  piAmount: number | null
  /** What the PI's line says, in words, where it is not an amount. */
  piWords: string | null
  sheetAmount: number | null
  state: 'matches' | 'differs' | 'unknown'
  /** sheet − PI, when both are known. */
  difference: number | null
}

/**
 * Does the sheet agree with the PI's Fabric cost / Packing cost line? The PI
 * stores an amount and its meaning (20260909000000): a numeric figure, "not
 * applicable" (a dash: nothing quoted), "included" (inside another figure) or
 * free text ("as per actual"). "Nothing quoted" on both sides is a match.
 */
export function compareWithPi(pi: PiCostFigure, sheet: SheetTotal): Comparison {
  const meaning = pi.meaning ?? 'numeric'
  const piAmount = meaning === 'numeric' ? (pi.amount ?? null) : 0
  const piWords = meaning === 'numeric' ? null
    : meaning === 'included' ? 'Included'
    : meaning === 'text' ? (pi.text ?? AS_APPLICABLE_TEXT)
    : 'Not applicable'
  const sheetAmount = sheet.rounded ?? 0
  if (sheet.unknown > 0 || piAmount === null) {
    return { piAmount, piWords, sheetAmount: sheet.rounded, state: 'unknown', difference: null }
  }
  const difference = round2(sheetAmount - piAmount)
  return { piAmount, piWords, sheetAmount: sheet.rounded, state: difference === 0 ? 'matches' : 'differs', difference }
}

/** "₹12,190" or "As applicable". */
export function totalText(sheet: SheetTotal, format: (n: number) => string): string {
  return sheet.rounded === null ? AS_APPLICABLE_TEXT : format(sheet.rounded)
}

// ── For Edit PI ───────────────────────────────────────────────────────────────

/**
 * The two PI lines as the sheet would set them, given the quantities an edit
 * proposes (keyed by item number). Null = the sheet has nothing for that cost
 * (no line carries a figure), so the PI keeps whatever it states.
 */
export function sheetCostsForEdit(
  lines: readonly FabricFinishLine[],
  quantities: ReadonlyMap<string, number>,
  /** Products whose fabric the client sends, and what BOE still charges for each: the edit's own answer, never the PI in force's. */
  clientLeft: ReadonlyMap<string, number> = new Map(),
): { fabric: number | null; packing: number | null; hasSheet: boolean; boeFabric: ReadonlyMap<string, number> } {
  const live = lines
    .filter(l => quantities.has(l.itemSequence))
    .map(l => ({ ...l, quantity: quantities.get(l.itemSequence) as number, clientFabricLeft: clientLeft.get(l.itemSequence) ?? null }))
  // What each product's fabric costs when BOE supplies it.
  const boeFabric = new Map(live.flatMap(l => { const n = lineFigures({ ...l, clientFabricLeft: null }).fabricAmount; return n === null ? [] : [[l.itemSequence, n] as const] }))
  const hasSheet = live.some(l => !lineFigures(l).blank)
  if (!hasSheet) return { fabric: null, packing: null, hasSheet: false, boeFabric }
  const t = sheetTotals(live)
  return {
    fabric: t.fabric.counted === 0 && t.fabric.unknown === 0 ? null : (t.fabric.rounded ?? 0),
    packing: t.packing.counted === 0 ? null : (t.packing.rounded ?? 0),
    hasSheet: true,
    boeFabric,
  }
}

// ── Typed input ───────────────────────────────────────────────────────────────

/** A typed figure: blank → null (nothing typed), a bad number → NaN. */
export function parseTypedFigure(text: string): number | null {
  const t = text.trim().replace(/,/g, '')
  if (t === '') return null
  if (!/^\d+(\.\d{1,3})?$/.test(t)) return Number.NaN
  return Number(t)
}

/** The payload save_typed takes for one line. Nulls clear a typed value. */
export function typedPayload(input: {
  fabricMetresPerPiece: string
  fabricPricePerMetre: string
  packingCostPerPiece: string
  packingType: string
  finish: readonly FinishEntry[]
}): { ok: true; values: Record<string, unknown> } | { ok: false; problem: string } {
  const metres = parseTypedFigure(input.fabricMetresPerPiece)
  const price = parseTypedFigure(input.fabricPricePerMetre)
  const packing = parseTypedFigure(input.packingCostPerPiece)
  if ([metres, price, packing].some(n => n !== null && Number.isNaN(n))) {
    return { ok: false, problem: 'Figures must be numbers of at least 0, with at most three decimals for metres and two for rupees.' }
  }
  if ((price !== null && price !== Math.round(price * 100) / 100) || (packing !== null && packing !== Math.round(packing * 100) / 100)) {
    return { ok: false, problem: 'Rupee figures take at most two decimals.' }
  }
  const type = input.packingType.trim()
  if (type.length > 200) return { ok: false, problem: 'Packing type may be at most 200 characters.' }
  const finish = input.finish
    .map(f => ({
      heading: f.heading.trim(), value: f.value.trim(), image_path: f.imagePath, image_sha256: f.imagePath ? (f.imageSha256 ?? null) : null,
      source: f.source ?? null, code: f.code?.trim() || null, supplier: f.source === 'code' ? f.supplier?.trim() || null : null,
      ref: f.source === 'stock' ? f.ref ?? null : null,
    }))
    .filter(f => f.heading !== '' && (f.value !== '' || f.image_path))
  if (finish.some(f => f.heading.length > 120 || f.value.length > 500 || (f.code ?? '').length > 80 || (f.supplier ?? '').length > 120)) {
    return { ok: false, problem: 'A finish heading may be at most 120 characters and its value 500; a code 80, a catalogue 120.' }
  }
  if (finish.length > 12) return { ok: false, problem: 'At most 12 finish choices per product.' }
  return {
    ok: true,
    values: {
      fabric_metres_per_piece: metres,
      fabric_price_per_metre: price,
      packing_cost_per_piece: packing,
      packing_type: type === '' ? null : type,
      finish,
    },
  }
}
