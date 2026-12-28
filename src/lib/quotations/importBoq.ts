// Phase 3, Import: a client's BOQ or a BOE PI (Excel, CSV, pasted text, or a PDF / photo read on the server) becomes
// review rows, and the rows the salesperson keeps become room types and products on the quotation. A client's BOQ
// brings no prices (owner, 2026-11-12); a PI does (owner, 2026-11-14): a price column written the way BOE's PIs write
// it ("Cost per piece", "Original price", "Unit price") is read; one headed only "Price" or "Rate" is read and shaded
// for a person to check (a client's BOQ can head its own rate that way). A PDF or photo never brings prices. Nothing here is trusted blindly: every row is shown for review first, and anything the reader was
// unsure of is marked.

import { MAX_LINE_REFS, sizeToInches, type LineRef, type QuoteArea, type QuoteLine } from './math'

/** The start of the Remarks line that says what the client wants different from the reference picture (Improve picture reads it). */
export const WANTS = 'Client wants: '

export type ImportField = 'name' | 'size' | 'qty' | 'room' | 'material' | 'price'

export type ImportRow = {
  id: string
  include: boolean
  /** Room type or area the product belongs to; '' when the file names none. */
  room: string
  /** Rooms of that type, when the file says (e.g. "BOHO ROOM (56 ROOMS)"). */
  rooms: number | null
  name: string
  size: string
  material: string
  finish: string
  spec: string
  qty: number | null
  qtyMode: 'per_unit' | 'fixed'
  /** Rupees per piece before GST, whole rupees; null when the file has no price column or the cell is empty. */
  price: number | null
  note: string
  /** A salesperson's side note from a column with no heading beside Customization ("Price given was for 30 pieces"); goes to the line's Internal note, never to the client. */
  internalNote: string
  /** Index into the pictures read from the same file (an .xlsx, or cut from a scanned page). */
  picture: number | null
  doubtful: ImportField[]
  /** Where it came from, for the review table: "Row 12", "Page 2". */
  source: string
  // A scanned file (scanReading.ts) also brings these; a spreadsheet does not.
  /** The page the row was read from. */
  page?: number
  /** Its other pictures: a swatch, a drawing, another reference. */
  extras?: RowPicture[]
  /** What the client wants different from the reference picture, one per change ("fabric: beige → green"). */
  changes?: string[]
  /** The product as the client wants it, in one sentence (only when there are changes). */
  wanted?: string
  /** A second or later option for the same product: added as an optional line. */
  optional?: boolean
  /** Seen in a room picture (a render), not listed by the client: the review says to confirm it. */
  fromPicture?: boolean
}

export type RowPicture = { picture: number; kind: 'swatch' | 'drawing' | 'reference'; note: string }

export type Cell = string | number | null | undefined
type Col = 'sno' | 'desc' | 'name' | 'size' | 'qty' | 'room' | 'material' | 'finish' | 'spec' | 'custom' | 'note' | 'picture' | 'price' | 'priceWeak'

// Header words, compared after lower-casing and dropping everything but letters and digits ("Qty (Nos.)" → "qtynos").
// A heading matches a key when it STARTS with one of its words. Order matters: the first key that matches wins.
const HEADERS: [Col, string[]][] = [
  // never bare 'no': it would take "Notes". A PI's "Code" (SB04-B012) is the line's serial: a row that has one is a product, never a room title.
  ['sno', ['srno', 'sno', 'slno', 'serial', 'itemno', 'code']],
  ['note', ['remark', 'notes', 'note', 'comment']],
  ['picture', ['image', 'photo', 'picture', 'pic', 'referenceimage', 'refimage', 'reference']],
  ['qty', ['qty', 'quantity', 'nos', 'noofunits', 'units', 'totalqty', 'count']],
  ['size', ['size', 'dimension', 'dim', 'lxwxh', 'wxdxh', 'lxbxh']],
  ['room', ['roomtype', 'room', 'area', 'location', 'space', 'zone', 'floor']],
  ['finish', ['finish', 'colour', 'color', 'polish']],
  ['material', ['material']],
  ['spec', ['specification', 'spec', 'details']],
  ['custom', ['customi']], // a PI's "Customization(s)"; not "Customer"
  ['price', ['costperpiece', 'costpiece', 'originalprice', 'unitprice', 'priceperpiece', 'cost']], // the way BOE's PI template heads its price per piece
  // Older and hand-made PIs head it plainly. A client's BOQ can too, with the client's own rate, so a price read from
  // one of these is shaded for a person to check, and a template heading in the same sheet always wins.
  ['priceWeak', ['price', 'rate', 'netrate', 'boeprice', 'pricing', 'amountperpc']],
  ['name', ['description', 'item', 'particular', 'product', 'furniture', 'name', 'article']],
]

// A second price column on a PI is an alternative offer, not the price; a dollar price is not a rupee price.
const NOT_THE_PRICE = /additional|sample|suggest|alternative|recommend|fabric|packing|production|extra|option|usd|dollar/

const norm = (v: Cell) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const text = (v: Cell) => String(v ?? '').replace(/\s+/g, ' ').trim()
let seq = 0
const rid = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`

function headerCols(row: Cell[]): Partial<Record<Col, number>> {
  const found: Partial<Record<Col, number>> = {}
  row.forEach((cell, i) => {
    const n = norm(cell)
    if (!n || n.length > 40) return
    for (const [col, words] of HEADERS) {
      if (found[col] !== undefined) continue
      if ((col === 'price' || col === 'priceWeak') && NOT_THE_PRICE.test(n)) continue
      if (words.some(w => n.startsWith(w))) { found[col] = i; return }
    }
  })
  // "Product | Description" (BOE's own quotation Excel): the product is the name, the description its size and material.
  const desc = row.findIndex(c => norm(c).startsWith('description'))
  const taken = new Set(Object.entries(found).filter(([k]) => k !== 'name').map(([, i]) => i))
  const other = row.findIndex((c, i) => i !== desc && !taken.has(i) && norm(c).length <= 40 && NAME_WORDS.some(w => norm(c).startsWith(w)))
  if (desc >= 0 && other >= 0) { found.name = other; found.desc = desc }
  return found
}

/**
 * Three headings "L | W | H" (or Length, Width, Height) side by side, in a sheet with no Size column. Numbers in them are one
 * size; some clients instead type the whole size under L and a description under H, so each cell is sorted by what it holds.
 */
function lwhColumn(head: Cell[]): number {
  const n = head.map(norm)
  return n.findIndex((c, i) => /^(l|length)$/.test(c) && /^(w|width)$/.test(n[i + 1] ?? '') && /^(h|ht|height)$/.test(n[i + 2] ?? ''))
}

function splitLwh(cells: Cell[]): { size: string; material: string; rest: string } {
  const sizes: string[] = [], words: string[] = []
  for (const c of cells) {
    const t = text(c)
    if (!t) continue
    // A measure, or a size with a shape word ("圆900*750"); anything else is a description.
    if (/^\d+(\.\d+)?\s*(mm|cm|m|ft|in|inch|inches|'|")?$/i.test(t) || (t.length <= 40 && /\d\s*["']?\s*[x×*]\s*\d/i.test(t))) sizes.push(t)
    else words.push(t)
  }
  const material = words.join('; ')
  // Material is cut at 120 characters on the way in: a longer description goes to Remarks whole.
  return { size: sizes.join(' x '), ...(material.length > 120 ? { material: '', rest: material } : { material, rest: '' }) }
}

const NAME_WORDS = HEADERS.find(([c]) => c === 'name')![1]

// One measure (4', 6'6", 18", 1'6"H, 450 mm); a piece line is "[LABEL:] measure x measure [x measure] [-] material".
const DIM = String.raw`\d+(?:\.\d+)?\s*(?:'\s*(?:\d+(?:\.\d+)?\s*")?|"|(?:mm|cm|m|ft|in|inch|inches)\b)?(?:\s*[HWDL]\b)?`
const PIECE = new RegExp(String.raw`^(?:([a-z][a-z /&-]*?)\s*:\s*)?(${DIM}(?:\s*[x×*]\s*${DIM}){1,2})\s*[-–:,]?\s*(.*)$`, 'i')

/**
 * A Description cell → Dimensions, Material and what is left for Remarks. Each line that starts with a size is a piece;
 * several pieces are labelled ("Bed 48 × 78 × 18; Back panel 138 × 42 × 3"). Other lines, or pieces too long for the
 * boxes, go to Remarks as written.
 */
export function splitDescription(v: Cell): { size: string; material: string; rest: string } {
  const lines = String(v ?? '').split(/\r?\n/).map(text).filter(Boolean)
  const pieces: { label: string; size: string; material: string }[] = []
  const rest: string[] = []
  for (const l of lines) {
    const m = PIECE.exec(l)
    if (!m) { rest.push(l); continue }
    const label = m[1] ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() : ''
    pieces.push({ label, size: sizeToInches(m[2].replace(/(['"\d])\s*[HWDL]\b/gi, '$1')) ?? text(m[2]), material: m[3] })
  }
  if (pieces.length === 1) return { size: pieces[0].size, material: pieces[0].material, rest: rest.join('\n') }
  const size = pieces.map(p => [p.label, p.size].filter(Boolean).join(' ')).join('; ')
  const material = pieces.filter(p => p.material).map(p => (p.label ? `${p.label}: ${p.material}` : p.material)).join('; ')
  // Dimensions and Material are cut at 80 and 120 characters on the way in (addToQuote): never cut a description.
  if (size.length > 80 || material.length > 120) return { size: '', material: '', rest: lines.join('\n') }
  return { size, material, rest: rest.join('\n') }
}

/** A number from "2", "2 nos", "2.5", 2; null when there is none. */
export function qtyOf(v: Cell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null
  const m = /(\d+(?:\.\d+)?)/.exec(String(v ?? '').replace(/,/g, ''))
  const n = m ? Number(m[1]) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/** "24,000", "₹ 24000", 24000.4 → 24000 (whole rupees, as the quotation keeps them); null for empty, zero, text or a figure the database refuses. */
export function priceOf(v: Cell): number | null {
  const n = qtyOf(v)
  const r = n === null ? NaN : Math.round(n)
  return Number.isFinite(r) && r > 0 && r <= 100_000_000_000 ? r : null
}

/** "BOHO ROOM (56 ROOMS)", "Corporate room x 18", "Suite – 4 keys" → 56, 18, 4. */
export function roomsOf(title: string): number | null {
  const m = /(\d+)\s*(?:rooms?|keys?|units?|nos?\.?)\b/i.exec(title) ?? /[x×]\s*(\d+)\b/i.exec(title) ?? /\((\d+)\)/.exec(title)
  const n = m ? Number(m[1]) : NaN
  return Number.isFinite(n) && n >= 1 && n <= 5000 ? n : null
}

const roomTitle = (title: string) => text(title.replace(/[-–(]?\s*(\d+)\s*(rooms?|keys?|units?|nos?\.?)\s*\)?/i, '').replace(/[x×]\s*\d+\s*$/i, '').replace(/\(\s*\d+\s*\)/, '')).replace(/[:\-–]+$/, '').trim()

const SKIP = /^(sub\s*-?\s*total|grand\s*total|total|amount|gst|igst|cgst|sgst|note|notes|terms)\b/i

/** Quantity as the file gave it, turned into per room × rooms when it divides evenly; marked when unsure. */
export function placeQty(qty: number | null, rooms: number | null, basis: 'per_room' | 'total' | 'unknown'): Pick<ImportRow, 'qty' | 'qtyMode'> & { unsure: boolean } {
  if (qty === null) return { qty: null, qtyMode: 'per_unit', unsure: true }
  if (!rooms || rooms <= 1) return { qty, qtyMode: rooms ? 'per_unit' : 'fixed', unsure: false }
  if (basis === 'per_room') return { qty, qtyMode: 'per_unit', unsure: false }
  if (qty >= rooms && qty % rooms === 0) return { qty: qty / rooms, qtyMode: 'per_unit', unsure: basis === 'unknown' }
  if (basis === 'total') return { qty, qtyMode: 'fixed', unsure: false }
  return { qty, qtyMode: 'per_unit', unsure: true }
}

export type GridResult = { rows: ImportRow[]; headerRow: number | null }

/**
 * Rows of a sheet (or pasted text) → review rows. `pictureRows` maps a 1-based sheet row to the index of a picture
 * anchored on it. Without a header row, the first text cell is the product and the first number its quantity.
 */
export function readGrid(grid: Cell[][], pictureRows: ReadonlyMap<number, number> = new Map()): GridResult {
  let headerRow: number | null = null
  let cols: Partial<Record<Col, number>> = {}
  let lwh = -1
  for (let r = 0; r < Math.min(grid.length, 40); r++) {
    const c = headerCols(grid[r] ?? [])
    const at = c.size === undefined ? lwhColumn(grid[r] ?? []) : -1
    if (c.name !== undefined && (c.qty !== undefined || c.size !== undefined || at >= 0)) { headerRow = r; cols = c; lwh = at; break }
  }

  // Columns with no heading right after Customization / Remarks hold side notes. shortcut: a heading merged across two
  // columns also leaves its second column headless, so that text lands in the Internal note (never printed); fine until a
  // BOQ is seen that does it, then pass the sheet's merges in.
  const sideCols: number[] = []
  const lastText = Math.max(cols.custom ?? -1, cols.note ?? -1)
  if (headerRow !== null && lastText >= 0) {
    const head = grid[headerRow] ?? []
    for (let c = lastText + 1; c < head.length && !text(head[c]); c++) sideCols.push(c)
  }

  const rows: ImportRow[] = []
  let room = ''
  let rooms: number | null = null
  const start = headerRow === null ? 0 : headerRow + 1
  for (let r = start; r < grid.length; r++) {
    const row = grid[r] ?? []
    const at = (c: Col) => (cols[c] === undefined ? null : row[cols[c]!])
    let name: string, qtyCell: Cell, size: string
    let fromDesc = { size: '', material: '', rest: '' }
    if (headerRow !== null) {
      fromDesc = lwh >= 0 ? splitLwh(row.slice(lwh, lwh + 3)) : splitDescription(at('desc'))
      name = text(at('name')); qtyCell = at('qty'); size = text(at('size')) || fromDesc.size
    } else {
      const cells = row.map(text)
      name = cells.find(c => c && !/^\d+(\.\d+)?$/.test(c)) ?? ''
      const nameAt = cells.indexOf(name)
      qtyCell = row.slice(nameAt + 1).find(c => qtyOf(c) !== null && /^\s*\d+(\.\d+)?\s*(nos?\.?|pcs|units?|sets?)?\s*$/i.test(String(c))) ?? null
      size = cells.find((c, i) => i !== nameAt && /\d\s*(x|×|\*)\s*\d|\d\s*(mm|cm|in|ft|'|")/i.test(c)) ?? ''
    }
    if (!name || SKIP.test(name) || /^\d+(\.\d+)?$/.test(name)) continue
    const qty = qtyOf(qtyCell)
    const roomCell = text(at('room'))

    // A title row ("BOHO ROOM (56 ROOMS)"): a name with no quantity, no size and no serial number starts a room type.
    if (qty === null && !size && !roomCell && qtyOf(at('sno')) === null) {
      room = roomTitle(name) || name
      rooms = roomsOf(name)
      continue
    }
    const thisRoom = roomCell || room
    const thisRooms = roomCell ? roomsOf(roomCell) : rooms
    const placed = placeQty(qty, thisRooms, 'unknown')
    const priceCol = cols.price ?? cols.priceWeak
    const price = priceCol === undefined ? null : priceOf(row[priceCol])
    const doubtful: ImportField[] = []
    if (placed.unsure) doubtful.push('qty')
    if (!size) doubtful.push('size')
    // The file has a price column: this product has none, or the column was only headed "Price" / "Rate".
    if (priceCol !== undefined && (price === null || cols.price === undefined)) doubtful.push('price')
    rows.push({
      id: rid(), include: true, room: roomCell ? roomTitle(roomCell) || roomCell : thisRoom, rooms: thisRooms,
      name, size, material: text(at('material')) || fromDesc.material, finish: text(at('finish')),
      spec: [fromDesc.rest, text(at('spec')), text(at('custom'))].filter(Boolean).join('\n'),
      qty: placed.qty, qtyMode: placed.qtyMode, price, note: text(at('note')),
      internalNote: sideCols.map(c => text(row[c])).filter(t => /[a-z]/i.test(t)).join('\n'),
      picture: pictureRows.get(r + 1) ?? null, doubtful, source: `Row ${r + 1}`,
    })
  }
  return { rows, headerRow: headerRow === null ? null : headerRow + 1 }
}

/** Text copied from Excel (tabs), a table (" | "), or typed lines → a grid for readGrid. */
export function gridFromText(input: string): Cell[][] {
  return input.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    .map(line => (line.includes('\t') ? line.split('\t') : line.includes('|') ? line.split('|') : line.split(/\s{2,}/)).map(c => c.trim()))
}

// ── Into the quotation ─────────────────────────────────────────────────────────

const newKey = () => `n${Math.random().toString(36).slice(2, 10)}`

/**
 * The kept rows appended to the quotation: a room type per distinct room (an existing one with the same name is
 * reused), and a product per row with the row's price (none when the file gave none). `picturePaths` maps a row's id
 * to the stored path of its picture, if any; `refPaths` to its other pictures (a scanned file). What the client wants
 * different from the reference goes into Remarks under "Client wants:", and a second option becomes an optional line.
 */
export function addToQuote(rows: readonly ImportRow[], areas: readonly QuoteArea[], picturePaths: ReadonlyMap<string, string> = new Map(),
  refPaths: ReadonlyMap<string, LineRef[]> = new Map()): { areas: QuoteArea[]; lines: QuoteLine[] } {
  const outAreas = [...areas]
  const keyFor = (room: string, rooms: number | null): string | null => {
    if (!room) return null
    const found = outAreas.find(a => a.name.trim().toLowerCase() === room.toLowerCase())
    if (found) return found.key
    const a: QuoteArea = { key: newKey(), name: room.slice(0, 80), style: '', multiplier: rooms && rooms >= 1 ? rooms : 1, unit_label: 'rooms' }
    outAreas.push(a)
    return a.key
  }
  const lines = rows.filter(r => r.include && r.name.trim()).map((r): QuoteLine => {
    const area_key = keyFor(r.room.trim(), r.rooms)
    const wants = r.wanted?.trim() || r.changes?.length ? `${WANTS}${[r.wanted?.trim(), ...(r.changes ?? [])].filter(Boolean).join('; ')}` : ''
    return {
      // Cut to the database's limits (20270614000000), so an imported line can always be saved.
      key: newKey(), area_key, name: r.name.trim().slice(0, 160), size_text: (sizeToInches(r.size) ?? r.size).slice(0, 80), spec: [r.spec.trim(), wants, r.note.trim()].filter(Boolean).join('\n').slice(0, 1600),
      material: r.material.slice(0, 120), finish: r.finish.slice(0, 120), category: '',
      qty_mode: area_key ? r.qtyMode : 'fixed', qty: Math.min(100000, Math.round((r.qty ?? 1) * 100) / 100) || 1, unit_price: r.price, tax_rate: 18,
      image_path: picturePaths.get(r.id) ?? null, is_optional: !!r.optional, client_note: '', internal_note: r.internalNote.slice(0, 1000), // the file's own note joins the Remarks text: the builder has no separate note for the client (20270714000000)
      references: (refPaths.get(r.id) ?? []).slice(0, MAX_LINE_REFS),
    }
  })
  return { areas: outAreas, lines }
}
