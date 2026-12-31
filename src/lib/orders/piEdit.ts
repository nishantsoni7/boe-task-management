// ── ONE "EDIT PI" (20270115000000) ────────────────────────────────────────────
//
// The whole PI in one editor — client, bill-to/ship-to, dates, commercial
// terms, fabric, every product (name, code, description, quantity, price,
// photo), added, changed or removed — and the one comparison an Admin reads
// before authorizing it.
//
// WHO PRICES IT. Never the browser. The editor holds WHAT the person changed
// (this module's PiEditState); the server re-reads the PI in force, re-applies
// the edit with priceEdit() and buildEditProposal() below, and only that result
// is stored. A browser that sent its own totals would be ignored.
//
// WHAT CHANGES MONEY, AND WHAT DOES NOT. Renaming a product, correcting an
// address or replacing a photo keeps every stored figure exactly as the
// approved PI has it — the workbook's own arithmetic is not second-guessed.
// Only a change to a quantity, a price, a line added or removed, the discount,
// a cost or the GST rate re-prices the PI, with one visible formula:
//
//   line total          = quantity × price                   (2 decimals)
//   gross               = Σ line totals
//   sub total           = gross − discount
//   total before GST    = sub total + fabric + packing + transportation
//   GST                 = total before GST × GST % / 100      (2 decimals)
//   grand total         = total before GST + GST
//
// No React, no network: every rule is a function a test can pin.

import { parseClientFabric, type ClientFabric } from './clientFabric'
import { formatBoeItemCode, piLineNumber } from './orderProductCodes'
import { ownMoney, parseUsdRate, toDollars, toRupees } from '../pi/usdMoney'

// ── The PI as it stands (the version in force, read from its rows) ───────────

export type PiContentSubmission = Record<string, unknown>

export type PiContentItem = {
  id: string
  source_row: number
  item_sequence: string | null
  source_product_code: string | null
  product_name: string | null
  quantity: number | string | null
  dimensions: string | null
  material: string | null
  customization: string | null
  cost_per_piece: number | string | null
  total_amount: number | string | null
  sort_order: number | null
}

export type PiContentImage = {
  item_id: string
  role: 'representative' | 'customization'
  position: number
  storage_path: string
  mime_type: string | null
  sha256: string | null
  source_media_path?: string | null
  anchor_row: number | null
  /** A short note on the picture (20271005000000); null or absent when none. */
  note?: string | null
}

/** Everything a PI version contains, in the shape the rows have. */
export type PiContent = {
  submission: PiContentSubmission
  items: PiContentItem[]
  images: PiContentImage[]
  /** The products whose fabric the client sends, on the version this content is (20271090000000). */
  clientFabric?: ClientFabric
}

/** The PI columns an edit reads and may change, plus what identifies the PI.
 *  One list for the server route and the editor, so they cannot drift. */
export const PI_EDIT_SUBMISSION_COLUMNS = [
  'id', 'status', 'order_id', 'created_by', 'submitted_by', 'deletion_claim_token',
  'client_name', 'client_city', 'creation_date', 'source_created_by', 'boe_gst', 'contact_number',
  'bill_to_name', 'bill_to_phone', 'bill_to_gst', 'billing_address', 'ship_to_name', 'ship_to_phone',
  'ship_to_gst', 'shipping_address', 'order_confirmation_date', 'dispatch_commitment', 'due_date',
  'source_order_number', 'source_workbook_path', 'source_workbook_name', 'source_workbook_size_bytes',
  'source_workbook_sha256', 'template_version',
  'gross_product_amount', 'discount_amount', 'subtotal_after_discount', 'fabric_cost', 'fabric_cost_meaning',
  'fabric_cost_text', 'packing_cost', 'packing_cost_meaning', 'packing_cost_text', 'transportation_amount',
  'transportation_text', 'total_before_gst', 'gst_amount', 'grand_total', 'usd_rate', 'billing_percentage',
  'fabric_responsibility', 'commercial_terms_note', 'payment_terms', 'billing_terms',
].join(', ')

export const PI_EDIT_ITEM_COLUMNS =
  'id, source_row, item_sequence, source_product_code, product_name, quantity, dimensions, material, customization, cost_per_piece, total_amount, sort_order'
export const PI_EDIT_IMAGE_COLUMNS =
  'item_id, role, position, storage_path, mime_type, sha256, source_media_path, anchor_row, note'

// ── An export PI is edited in dollars (20271095000000) ────────────────────────
//
// PiContent and a proposal's payload are always RUPEES, as the rows are. PiEditState,
// PricedEdit and NormalizedPi are in the PI's OWN currency: dollars when it has a rate.
// fromStored() is the one way out and storedAmounts() the one way back.

const MONEY_COLUMNS = ['gross_product_amount', 'discount_amount', 'subtotal_after_discount', 'fabric_cost', 'packing_cost',
  'transportation_amount', 'total_before_gst', 'gst_amount', 'grand_total', 'cost_per_piece', 'total_amount'] as const

const converted = <T extends object>(row: T, by: (n: number) => number): T => {
  const out = { ...row } as Record<string, unknown>
  for (const key of MONEY_COLUMNS) { const n = num(out[key]); if (n !== null) out[key] = by(n) }
  return out as T
}

/** The PI's rate, or null for a rupee PI. */
export const contentUsdRate = (content: PiContent | null | undefined): number | null => parseUsdRate(content?.submission.usd_rate)

/** The PI's content in its own currency; unchanged for a rupee PI. */
export function fromStored(content: PiContent): PiContent {
  const rate = contentUsdRate(content)
  if (!rate) return content
  const usd = (n: number) => toDollars(n, rate)
  return { ...content, submission: converted(content.submission, usd), items: content.items.map(i => converted(i, usd)) }
}

/** Amounts in the PI's own currency, as the rows hold them (rupees). */
export const storedAmounts = <T extends object>(row: T, rate: number | null): T => (rate ? converted(row, n => toRupees(n, rate)) : row)

// ── The edit ──────────────────────────────────────────────────────────────────

export const PI_EDIT_HEADER_FIELDS = [
  { key: 'client_name',             label: 'Client name',            kind: 'text',     max: 200, required: true },
  { key: 'client_city',             label: 'Client city',            kind: 'text',     max: 120, required: true },
  { key: 'contact_number',          label: 'Contact number',         kind: 'text',     max: 40 },
  { key: 'bill_to_name',            label: 'Bill-to name',           kind: 'text',     max: 200 },
  { key: 'bill_to_phone',           label: 'Bill-to phone',          kind: 'text',     max: 40 },
  { key: 'bill_to_gst',             label: 'Bill-to GST',            kind: 'text',     max: 40 },
  { key: 'billing_address',         label: 'Billing address',        kind: 'textarea', max: 1000 },
  { key: 'ship_to_name',            label: 'Ship-to name',           kind: 'text',     max: 200 },
  { key: 'ship_to_phone',           label: 'Ship-to phone',          kind: 'text',     max: 40 },
  { key: 'ship_to_gst',             label: 'Ship-to GST',            kind: 'text',     max: 40 },
  { key: 'shipping_address',        label: 'Shipping address',       kind: 'textarea', max: 1000 },
  { key: 'creation_date',           label: 'Date of creation',       kind: 'date' },
  { key: 'order_confirmation_date', label: 'Order confirmation date', kind: 'date' },
  { key: 'due_date',                label: 'Due date',               kind: 'date' },
  { key: 'dispatch_commitment',     label: 'Dispatch commitment',    kind: 'text',     max: 200 },
] as const

export const PI_EDIT_TERMS_FIELDS = [
  { key: 'payment_terms',         label: 'Payment terms',          kind: 'textarea', max: 500 },
  { key: 'commercial_terms_note', label: 'Commercial terms note',  kind: 'textarea', max: 2000 },
] as const

export type PiEditHeaderKey = typeof PI_EDIT_HEADER_FIELDS[number]['key']
export type PiEditTermsKey = typeof PI_EDIT_TERMS_FIELDS[number]['key']

export type PiEditPhoto =
  | { kind: 'keep' }
  | { kind: 'remove' }
  | { kind: 'new'; storage_path: string; sha256: string; mime_type: string }

/** A customization picture of one line, as the editor holds it: already stored, or just uploaded. */
export type PiEditPicture = { storage_path: string; sha256: string; mime_type: string; position: number; note?: string | null }

/** Longest note on a picture (the column's own check). */
export const PI_EDIT_MAX_NOTE = 200

/** A note as stored: trimmed, and null when empty. */
export const cleanNote = (note: string | null | undefined): string | null => (note ?? '').trim() || null

/** Most customization pictures one product may carry. */
export const PI_EDIT_MAX_PICTURES = 8

export type PiEditItem = {
  /** Stable key for the editor. An existing line's id, or 'new-…'. */
  key: string
  /** The existing line this edits, or null for a line added here. */
  id: string | null
  removed: boolean
  source_product_code: string
  item_sequence: string
  product_name: string
  dimensions: string
  material: string
  customization: string
  /** Typed text, so "1,200" and "" survive until validated. */
  quantity: string
  cost_per_piece: string
  photo: PiEditPhoto
  /**
   * The line's customization pictures, in the order shown. Absent on an edit
   * saved before pictures could be edited: absent means "keep the stored ones".
   */
  pictures?: PiEditPicture[]
  /**
   * The client sends this product's fabric; `left` is what BOE still charges for it, as typed (blank: nothing).
   * null: BOE supplies it. Absent (an edit saved before this existed): as the PI in force says.
   */
  client_fabric?: { left: string } | null
}

export type PiEditState = {
  header: Record<PiEditHeaderKey, string>
  terms: Record<PiEditTermsKey, string> & {
    /** Not offered on the form any more (Billing percentage is the one billing instruction); carried through unchanged so a save never blanks a stored value. */
    billing_terms: string
    fabric_responsibility: '' | 'not_selected' | 'boe' | 'client'
    billing_percentage: string
  }
  commercial: {
    discount_amount: string
    fabric_cost: string
    packing_cost: string
    transportation_amount: string
    gst_percent: string
    /** Rupees per dollar of an export PI, whose every price here is then in dollars; absent on a rupee PI. */
    usd_rate?: string
    /** Typed over the Fabric & Finish sheet's figure: the typed number is the figure. */
    fabric_cost_typed?: boolean
    packing_cost_typed?: boolean
  }
  items: PiEditItem[]
}

/**
 * What Edit PI shows when a save is refused. A server fault (5xx) gets a short
 * reference after the sentence — the route's error code, or "HTTP 500" when the
 * platform answered instead of the route — so a person can read out exactly what
 * failed. A refusal a person can fix (4xx) already says so and is left as is.
 */
export function piSaveFailureText(status: number, body: { message?: unknown; error?: unknown } | null): string {
  const message = typeof body?.message === 'string' && body.message !== '' ? body.message : 'The PI could not be saved just now.'
  if (status < 500) return message
  const code = typeof body?.error === 'string' && body.error !== '' ? body.error : `HTTP ${status}`
  return `${message} (Reference: ${code})`
}

// ── Reading numbers the way people type them ─────────────────────────────────

/** "1,20,000.50" → 120000.5; "" → null; anything else → NaN. */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/[,\s₹$]/g, '').trim()
  if (s === '') return null
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN
}

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}
const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))
const amountText = (v: unknown): string => {
  const n = num(v)
  return n === null ? '' : String(n)
}

// ── Opening the editor on the version in force ───────────────────────────────

/** A line's stored customization pictures, in order, as the editor holds them. */
function storedPictures(images: readonly PiContentImage[], itemId: string): PiEditPicture[] {
  return images
    .filter(m => m.item_id === itemId && m.role === 'customization')
    .sort((a, b) => a.position - b.position)
    .map(m => ({ storage_path: m.storage_path, sha256: str(m.sha256), mime_type: str(m.mime_type), position: m.position, note: m.note ?? null }))
}

/** The pictures a line shows now: the editor's list, or (an edit saved before pictures were editable) what is stored. */
export function itemPictures(current: PiContent | null, item: PiEditItem): PiEditPicture[] {
  if (item.pictures) return item.pictures
  return item.id && current ? storedPictures(current.images, item.id) : []
}

/** What the client sends of a line's fabric on this content, as the editor holds it. */
const storedClientFabric = (current: PiContent | null, seq: string): { left: string } | null => {
  const c = current?.clientFabric?.[seq.trim()]
  return c ? { left: c.left > 0 ? String(c.left) : '' } : null
}

/** The line's answer: the editor's, or the PI in force's for an edit saved before it could be given. */
export const itemClientFabric = (current: PiContent | null, item: PiEditItem): { left: string } | null =>
  item.client_fabric !== undefined ? item.client_fabric : storedClientFabric(current, item.item_sequence)

export function initialEditState(stored: PiContent): PiEditState {
  const current = fromStored(stored)
  const usdRate = contentUsdRate(stored)
  const s = current.submission
  const header = Object.fromEntries(PI_EDIT_HEADER_FIELDS.map(f => [f.key, str(s[f.key])])) as Record<PiEditHeaderKey, string>
  const tbg = num(s.total_before_gst)
  const gst = num(s.gst_amount)
  const gstPercent = tbg && tbg > 0 && gst !== null ? round2((gst / tbg) * 100) : 18
  return {
    header,
    terms: {
      payment_terms: str(s.payment_terms),
      billing_terms: str(s.billing_terms),
      commercial_terms_note: str(s.commercial_terms_note),
      fabric_responsibility: (['not_selected', 'boe', 'client'].includes(str(s.fabric_responsibility))
        ? str(s.fabric_responsibility) : '') as PiEditState['terms']['fabric_responsibility'],
      billing_percentage: amountText(s.billing_percentage),
    },
    commercial: {
      discount_amount: amountText(s.discount_amount),
      fabric_cost: s.fabric_cost_meaning === 'numeric' || s.fabric_cost_meaning == null ? amountText(s.fabric_cost) : '',
      packing_cost: s.packing_cost_meaning === 'numeric' || s.packing_cost_meaning == null ? amountText(s.packing_cost) : '',
      transportation_amount: amountText(s.transportation_amount),
      gst_percent: String(gstPercent),
      ...(usdRate ? { usd_rate: String(usdRate) } : {}),
    },
    items: [...current.items]
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.source_row - b.source_row)
      .map(i => ({
        key: i.id,
        id: i.id,
        removed: false,
        source_product_code: str(i.source_product_code),
        item_sequence: str(i.item_sequence),
        product_name: str(i.product_name),
        dimensions: str(i.dimensions),
        material: str(i.material),
        customization: str(i.customization),
        quantity: amountText(i.quantity),
        cost_per_piece: amountText(i.cost_per_piece),
        photo: { kind: 'keep' },
        pictures: storedPictures(current.images, i.id),
        client_fabric: storedClientFabric(current, str(i.item_sequence)),
      })),
  }
}

/**
 * THE EDITOR OPENED ON A REVISED PI THAT STILL WAITS (20271088000000): the
 * waiting version's content, held as edits to the PI in force, so what is saved
 * carries its changes and every comparison is still with the PI in force.
 */
export function editStateFromProposal(
  current: PiContent, proposal: StoredProposal & { typed_costs?: TypedCosts },
): PiEditState {
  const p = proposal.payload
  const images = (p.item_images ?? []) as PiContentImage[]
  const photoOf = (all: readonly PiContentImage[], id: string) => all.find(m => m.item_id === id && m.role === 'representative')
  const inForce = new Set(current.items.map(i => i.id))
  const state = initialEditState({
    submission: { ...(p.header as object), ...(p.commercial as object), ...(proposal.terms ?? {}) },
    items: (p.items ?? []) as PiContentItem[], images, clientFabric: parseClientFabric(proposal.client_fabric),
  })
  const kept = new Set(state.items.map(i => i.key))
  const items = state.items.map((item): PiEditItem => {
    const now = photoOf(images, item.key)
    const before = photoOf(current.images, item.key)
    const photo: PiEditPhoto = now?.storage_path === before?.storage_path ? { kind: 'keep' }
      : now ? { kind: 'new', storage_path: now.storage_path, sha256: str(now.sha256), mime_type: str(now.mime_type) }
        : { kind: 'remove' }
    // A line the waiting version added is still an added line; its key is the id it keeps.
    return { ...item, id: inForce.has(item.key) ? item.key : null, photo }
  })
  const removed = initialEditState(current).items.filter(i => !kept.has(i.key)).map(i => ({ ...i, removed: true }))
  return withTypedCosts({ ...state, items: [...items, ...removed] }, proposal.typed_costs)
}

export function newEditItem(key: string): PiEditItem {
  return {
    key, id: null, removed: false,
    source_product_code: '', item_sequence: '', product_name: '', dimensions: '', material: '', customization: '',
    quantity: '1', cost_per_piece: '', photo: { kind: 'keep' }, pictures: [],
  }
}

// ── Validation ────────────────────────────────────────────────────────────────

export type PiEditProblem = { where: string; message: string }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function validateEdit(state: PiEditState): PiEditProblem[] {
  const problems: PiEditProblem[] = []
  for (const f of PI_EDIT_HEADER_FIELDS) {
    const v = state.header[f.key].trim()
    if ('required' in f && f.required && v === '') problems.push({ where: f.label, message: `${f.label} is required.` })
    if (f.kind === 'date' && v !== '' && !ISO_DATE.test(v)) problems.push({ where: f.label, message: `${f.label} must be a date.` })
    if ('max' in f && v.length > f.max) problems.push({ where: f.label, message: `${f.label} may be at most ${f.max} characters.` })
  }
  for (const f of PI_EDIT_TERMS_FIELDS) {
    if (state.terms[f.key].trim().length > f.max) {
      problems.push({ where: f.label, message: `${f.label} may be at most ${f.max} characters.` })
    }
  }
  if (state.terms.fabric_responsibility === '') {
    problems.push({ where: 'Fabric', message: 'Choose who provides the fabric.' })
  }
  const billing = parseAmount(state.terms.billing_percentage)
  if (billing !== null && (Number.isNaN(billing) || billing < 35 || billing > 100)) {
    problems.push({ where: 'Billing %', message: 'Billing % must be between 35 and 100, or left blank.' })
  }
  for (const [key, label] of [['discount_amount', 'Discount'], ['fabric_cost', 'Fabric cost'],
    ['packing_cost', 'Packing cost'], ['transportation_amount', 'Transportation']] as const) {
    const v = parseAmount(state.commercial[key])
    if (v !== null && (Number.isNaN(v) || v < 0)) problems.push({ where: label, message: `${label} must be a number of at least 0.` })
  }
  if (state.commercial.usd_rate !== undefined && parseUsdRate(state.commercial.usd_rate) === null) {
    problems.push({ where: 'Rupees per dollar', message: 'Rupees per dollar must be a number between 1 and 1,000.' })
  }
  const gst = parseAmount(state.commercial.gst_percent)
  if (gst === null || Number.isNaN(gst) || gst < 0 || gst > 28) {
    problems.push({ where: 'GST %', message: 'GST % must be a number from 0 to 28.' })
  }
  const live = state.items.filter(i => !i.removed)
  if (live.length === 0) problems.push({ where: 'Products', message: 'A PI needs at least one product.' })
  live.forEach((item, n) => {
    const at = `Product ${n + 1}`
    if (item.product_name.trim() === '') problems.push({ where: at, message: `${at}: a name is required.` })
    if (item.product_name.length > 300) problems.push({ where: at, message: `${at}: the name may be at most 300 characters.` })
    const q = parseAmount(item.quantity)
    if (q === null || Number.isNaN(q) || q <= 0) problems.push({ where: at, message: `${at}: quantity must be more than 0.` })
    const r = parseAmount(item.cost_per_piece)
    // The database's own rule (order_submission_items): a price is more than 0.
    if (r === null || Number.isNaN(r) || r <= 0) problems.push({ where: at, message: `${at}: price must be more than 0.` })
    if (item.client_fabric) {
      const left = parseAmount(str(item.client_fabric.left))
      if (left !== null && (Number.isNaN(left) || left < 0)) problems.push({ where: at, message: `${at}: the fabric cost BOE still charges must be a number, or blank for none.` })
    }
    const pictures = item.pictures ?? []
    if (pictures.length > PI_EDIT_MAX_PICTURES) {
      problems.push({ where: at, message: `${at}: at most ${PI_EDIT_MAX_PICTURES} customization pictures.` })
    }
    if (pictures.some(p => (cleanNote(p.note) ?? '').length > PI_EDIT_MAX_NOTE)) {
      problems.push({ where: at, message: `${at}: a picture note can be at most ${PI_EDIT_MAX_NOTE} characters.` })
    }
    if (new Set(pictures.map(p => p.position)).size !== pictures.length
      || pictures.some(p => !Number.isInteger(p.position) || p.position < 0 || p.position > 9999)) {
      problems.push({ where: at, message: `${at}: the customization pictures could not be read. Reload the page and try again.` })
    }
    for (const [k, label, max] of [['dimensions', 'dimensions', 500], ['material', 'material', 1000],
      ['customization', 'customization', 2000], ['source_product_code', 'code', 100]] as const) {
      if (item[k].length > max) problems.push({ where: at, message: `${at}: ${label} may be at most ${max} characters.` })
    }
  })
  return problems
}

/**
 * A typed item number that belonged to another product on this Order
 * (20270116000000). An added line may not take any number the Order has ever
 * used; a continuing line may keep its own but not move to another's. The
 * database refuses the same at approval; this says it while editing.
 */
export function retiredSequenceProblems(
  state: PiEditState,
  current: PiContent,
  everUsed: readonly string[],
): PiEditProblem[] {
  const norm = (v: string | null | undefined) => (v ?? '').trim().toUpperCase()
  const taken = new Set([...everUsed.map(norm), ...current.items.map(i => norm(i.item_sequence))].filter(Boolean))
  const own = new Map(current.items.map(i => [i.id, norm(i.item_sequence)]))
  const problems: PiEditProblem[] = []
  state.items.forEach((item, n) => {
    if (item.removed) return
    const seq = norm(item.item_sequence)
    if (!seq || !taken.has(seq)) return
    if (item.id && own.get(item.id) === seq) return
    problems.push({
      where: `Product ${n + 1}`,
      message: `Item number ${item.item_sequence.trim()} already belonged to another product on this Order. Leave it blank for the next free number.`,
    })
  })
  return problems
}

// ── Pricing ───────────────────────────────────────────────────────────────────

export type PricedLine = {
  item: PiEditItem
  quantity: number
  cost_per_piece: number
  total_amount: number
  /** Whether this line changes money: new, or quantity/price edited. */
  moneyChanged: boolean
}

export type PricedEdit = {
  lines: PricedLine[]
  moneyChanged: boolean
  commercial: {
    gross_product_amount: number
    discount_amount: number
    subtotal_after_discount: number | null
    fabric_cost: number | null
    fabric_cost_meaning: string
    fabric_cost_text: string | null
    packing_cost: number | null
    packing_cost_meaning: string
    packing_cost_text: string | null
    transportation_amount: number | null
    transportation_text: string | null
    total_before_gst: number | null
    gst_amount: number | null
    grand_total: number | null
  }
  /** The products whose fabric the client sends, as this edit leaves them. */
  client_fabric: ClientFabric
}

/**
 * The Fabric cost and Packing cost the PI's own Fabric & Finish sheet gives
 * for the quantities being edited (sheetCostsForEdit in fabricFinishCost.ts).
 * A figure here is THE figure: the sheet is the PI's costing and the two
 * lines must match it (owner, 2026-10-29). Null = the sheet has nothing for
 * that line, so the PI keeps whatever it states or the editor typed.
 */
export type SheetCosts = {
  fabric: number | null; packing: number | null
  /** Each product's fabric when BOE supplies it, by item number. */
  boeFabric?: ReadonlyMap<string, number>
}

/**
 * The quantities an edit proposes, by the line's identity on the Fabric &
 * Finish sheet: its item number, or its row id when it has none (a new line
 * with neither has no sheet data yet and is left out). Removed lines are out.
 */
export function editQuantities(state: PiEditState): Map<string, number> {
  const out = new Map<string, number>()
  for (const item of state.items) {
    if (item.removed) continue
    const key = item.item_sequence.trim() || item.id || ''
    const quantity = parseAmount(item.quantity)
    if (key !== '' && quantity !== null && !Number.isNaN(quantity) && quantity > 0) out.set(key, quantity)
  }
  return out
}

/** The products whose fabric the client sends in this edit, and what BOE still charges for each. */
export function clientFabricLeft(current: PiContent | null, state: PiEditState): Map<string, number> {
  return new Map(state.items.flatMap(item => {
    const client = item.removed ? null : itemClientFabric(current, item)
    const key = item.item_sequence.trim()
    return client && key ? [[key, parseAmount(client.left) ?? 0] as const] : []
  }))
}

/** The rate this edit is saved at. Only a PI that has a rate keeps one; a new rate re-values the same dollars. */
export const editUsdRate = (current: PiContent | null, state: PiEditState | null): number | null =>
  contentUsdRate(current) ? parseUsdRate(state?.commercial.usd_rate) ?? contentUsdRate(current) : null

/** Assumes validateEdit(state) returned nothing. */
export function priceEdit(stored: PiContent, state: PiEditState, sheetCosts: SheetCosts | null = null): PricedEdit {
  const current = fromStored(stored)
  // The Fabric & Finish sheet is in rupees, and an export PI's FOB price already includes fabric and packing.
  const sheet = contentUsdRate(stored) ? null : sheetCosts
  const s = current.submission
  const byId = new Map(current.items.map(i => [i.id, i]))
  const removedAny = state.items.some(i => i.removed && i.id !== null)
  const lines: PricedLine[] = state.items.filter(i => !i.removed).map(item => {
    const quantity = parseAmount(item.quantity) as number
    const rate = parseAmount(item.cost_per_piece) as number
    const before = item.id ? byId.get(item.id) : undefined
    const same = before !== undefined && num(before.quantity) === quantity && num(before.cost_per_piece) === rate
    const stored = before ? num(before.total_amount) : null
    return {
      item, quantity, cost_per_piece: rate,
      total_amount: same && stored !== null ? stored : round2(quantity * rate),
      moneyChanged: !same,
    }
  })

  const client_fabric: ClientFabric = Object.fromEntries([...clientFabricLeft(current, state)]
    .map(([seq, left]) => [seq, { was: sheet?.boeFabric?.get(seq) ?? null, left }]))

  const c = state.commercial
  const fromState = (v: string) => parseAmount(v)
  // A figure typed over the sheet wins (owner, 2026-12-29); blank falls back to the sheet.
  const sheetFabric = c.fabric_cost_typed && c.fabric_cost.trim() !== '' ? null : sheet?.fabric ?? null
  const sheetPacking = c.packing_cost_typed && c.packing_cost.trim() !== '' ? null : sheet?.packing ?? null
  const commercialChanged =
    fromState(c.discount_amount) !== (num(s.discount_amount) ?? null)
    || (sheetFabric !== null ? sheetFabric !== num(s.fabric_cost) || (str(s.fabric_cost_meaning) || 'numeric') !== 'numeric'
        : c.fabric_cost !== '' && fromState(c.fabric_cost) !== num(s.fabric_cost))
    || (sheetPacking !== null ? sheetPacking !== num(s.packing_cost) || (str(s.packing_cost_meaning) || 'numeric') !== 'numeric'
        : c.packing_cost !== '' && fromState(c.packing_cost) !== num(s.packing_cost))
    || (c.transportation_amount !== '' && fromState(c.transportation_amount) !== num(s.transportation_amount))
    || (() => {
      const tbg = num(s.total_before_gst); const gst = num(s.gst_amount)
      const stored = tbg && tbg > 0 && gst !== null ? round2((gst / tbg) * 100) : 18
      return fromState(c.gst_percent) !== stored
    })()
  const moneyChanged = removedAny || lines.some(l => l.moneyChanged) || commercialChanged

  // Costs: a typed number is the figure; a blank keeps what the PI stated,
  // including worded ones ("as per actual", "inclusive").
  const cost = (typed: string, amount: unknown, meaning: unknown, text: unknown) => typed.trim() === ''
    ? { amount: num(amount), meaning: str(meaning) || 'numeric', text: str(text) || null }
    : { amount: fromState(typed), meaning: 'numeric', text: null }
  // Otherwise the Fabric & Finish sheet, when it has figures, IS the fabric and
  // packing cost: the two lines follow it.
  const fabric = sheetFabric !== null
    ? { amount: sheetFabric, meaning: 'numeric', text: null }
    : cost(c.fabric_cost, s.fabric_cost, s.fabric_cost_meaning, s.fabric_cost_text)
  const packing = sheetPacking !== null
    ? { amount: sheetPacking, meaning: 'numeric', text: null }
    : cost(c.packing_cost, s.packing_cost, s.packing_cost_meaning, s.packing_cost_text)
  const transport = c.transportation_amount.trim() === ''
    ? { amount: num(s.transportation_amount), text: str(s.transportation_text) || null }
    : { amount: fromState(c.transportation_amount), text: null }

  if (!moneyChanged) {
    return {
      lines, moneyChanged, client_fabric,
      commercial: {
        gross_product_amount: num(s.gross_product_amount) ?? round2(lines.reduce((a, l) => a + l.total_amount, 0)),
        discount_amount: num(s.discount_amount) ?? 0,
        subtotal_after_discount: num(s.subtotal_after_discount),
        fabric_cost: fabric.amount, fabric_cost_meaning: fabric.meaning, fabric_cost_text: fabric.text,
        packing_cost: packing.amount, packing_cost_meaning: packing.meaning, packing_cost_text: packing.text,
        transportation_amount: transport.amount, transportation_text: transport.text,
        total_before_gst: num(s.total_before_gst), gst_amount: num(s.gst_amount), grand_total: num(s.grand_total),
      },
    }
  }

  const gross = round2(lines.reduce((a, l) => a + l.total_amount, 0))
  const discount = fromState(c.discount_amount) ?? 0
  const subtotal = round2(gross - discount)
  const tbg = round2(subtotal + (fabric.amount ?? 0) + (packing.amount ?? 0) + (transport.amount ?? 0))
  const gst = round2(tbg * (fromState(c.gst_percent) as number) / 100)
  return {
    lines, moneyChanged, client_fabric,
    commercial: {
      gross_product_amount: gross, discount_amount: discount, subtotal_after_discount: subtotal,
      fabric_cost: fabric.amount, fabric_cost_meaning: fabric.meaning, fabric_cost_text: fabric.text,
      packing_cost: packing.amount, packing_cost_meaning: packing.meaning, packing_cost_text: packing.text,
      transportation_amount: transport.amount, transportation_text: transport.text,
      total_before_gst: tbg, gst_amount: gst, grand_total: round2(tbg + gst),
    },
  }
}

/**
 * The product figures Edit PI shows under its commercial fields. "Product value"
 * is the goods AFTER the discount — the subtotal — as on the PI Draft, the
 * approval dialog and the Order page; with a discount the gross is shown too,
 * named as the figure before it. Reads priceEdit's figures and computes nothing:
 * unchanged money is the PI's stored subtotal, re-priced money is priceEdit's.
 */
export function editProductFigures(commercial: Pick<PricedEdit['commercial'], 'gross_product_amount' | 'discount_amount' | 'subtotal_after_discount'>):
  { key: 'productValue' | 'beforeDiscount'; label: string; amount: number | null }[] {
  const figures: { key: 'productValue' | 'beforeDiscount'; label: string; amount: number | null }[] = [
    { key: 'productValue', label: 'Product value', amount: commercial.subtotal_after_discount },
  ]
  if (commercial.discount_amount !== 0) {
    figures.push({ key: 'beforeDiscount', label: DIFF_FIELD_LABELS.gross_product_amount, amount: commercial.gross_product_amount })
  }
  return figures
}

// ── The proposal the server stores ────────────────────────────────────────────

export type PiEditProposal = {
  payload: Record<string, unknown>
  terms: Record<string, unknown>
  change_summary: string[]
  base_version_id: string | null
  /** Which costs were typed over the sheet, so the next edit keeps them. */
  typed_costs?: TypedCosts
  /** The products whose fabric the client sends; absent when there is none. */
  client_fabric?: ClientFabric
}

export type TypedCosts = { fabric: boolean; packing: boolean }

/** The last approved edit's typed costs, put back on a fresh editor. */
export function withTypedCosts(state: PiEditState, typed: TypedCosts | null | undefined): PiEditState {
  if (!typed?.fabric && !typed?.packing) return state
  return { ...state, commercial: { ...state.commercial, fabric_cost_typed: !!typed.fabric, packing_cost_typed: !!typed.packing } }
}

/**
 * The client sends one product's fabric (left: what BOE still charges for it), or BOE supplies it again (null).
 * The cost follows the Fabric & Finish sheet again, so a figure typed over it gives way. `withFabric`: the products
 * the sheet charges fabric for; once the client sends all of it, the PI says so.
 */
export function withClientFabric(state: PiEditState, key: string, client: { left: string } | null, withFabric: readonly string[]): PiEditState {
  const items = state.items.map(i => (i.key === key ? { ...i, client_fabric: client } : i))
  const all = items.filter(i => !i.removed && withFabric.includes(i.key))
  const everything = all.length > 0 && all.every(i => i.client_fabric && (parseAmount(i.client_fabric.left) ?? 0) === 0)
  const said = state.terms.fabric_responsibility
  return {
    ...state, items,
    terms: { ...state.terms, fabric_responsibility: everything ? 'client' : said === 'client' ? 'boe' : said },
    commercial: { ...state.commercial, fabric_cost_typed: false },
  }
}

/**
 * A new answer to "who supplies the fabric". On a confirmed Order "the client"
 * sets the fabric cost to 0 (still editable); going back restores what was there.
 */
export function withFabricResponsibility(
  state: PiEditState, value: PiEditState['terms']['fabric_responsibility'], initial: PiEditState,
  /** The products the sheet charges fabric for: each is marked too, so its own cost goes with the total. */
  withFabric: readonly string[] = [],
): PiEditState {
  const terms = { ...state.terms, fabric_responsibility: value }
  if (value === 'client') return { ...state, terms, items: state.items.map(i => (withFabric.includes(i.key) ? { ...i, client_fabric: { left: '' } } : i)), commercial: { ...state.commercial, fabric_cost: '0', fabric_cost_typed: true } }
  if (state.terms.fabric_responsibility !== 'client') return { ...state, terms }
  return { ...state, terms, items: state.items.map(i => ({ ...i, client_fabric: value === 'boe' ? null : initial.items.find(x => x.key === i.key)?.client_fabric ?? null })), commercial: {
    ...state.commercial, fabric_cost: initial.commercial.fabric_cost,
    fabric_cost_typed: initial.terms.fabric_responsibility === 'client' ? false : initial.commercial.fabric_cost_typed } }
}

const blankToNull = (v: string): string | null => (v.trim() === '' ? null : v.trim())
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * The complete proposed PI, in the shape #205's staging stores and
 * replace_order_submission_parse writes. SERVER-SIDE: `newId` mints ids for
 * added lines, `fingerprint` hashes the result.
 */
export function buildEditProposal(input: {
  current: PiContent
  state: PiEditState
  priced: PricedEdit
  baseVersionId: string | null
  newId: () => string
  fingerprint: (json: string) => string
  /**
   * Every sequence this Order's lines have ever held (order_item_sequences_ever_used,
   * 20270116000000) — including lines removed in an earlier version. Empty for
   * a PI that is not yet an Order.
   */
  retiredSequences?: readonly string[]
  /** A PI that is not yet an Order: number every line 1…n in its final order. */
  renumber?: boolean
}): PiEditProposal {
  const { current, state, priced } = input
  const usdRate = editUsdRate(current, state)
  const s = current.submission
  const byId = new Map(current.items.map(i => [i.id, i]))
  let nextRow = Math.max(0, ...current.items.map(i => i.source_row)) + 1

  // A line needs a sequence (BE0001 …) to be submittable.
  //
  // A PI that is not yet an Order (renumber) is numbered 1, 2, 3 … in the order
  // the lines stand in the editor, every time it is saved: a product removed
  // from the middle closes the gap, a product added in the middle pushes the
  // ones after it down by one. No number is ever missing or repeated. Nothing
  // outside the PI holds these numbers yet — the Order's own product codes are
  // issued from them at conversion, top to bottom.
  //
  // Once it is an Order the numbers are permanent: a line added here gets the
  // next free one after every sequence the PI uses now OR any earlier version
  // of this Order used, in order. Sequences of removed lines stay taken: a
  // number once printed for one product is never handed to another.
  const used = new Set([
    ...priced.lines.map(l => piLineNumber(l.item.item_sequence)),
    ...current.items.map(i => piLineNumber(i.item_sequence)),
    ...(input.retiredSequences ?? []).map(q => piLineNumber(q)),
  ].filter((n): n is number => n !== null))
  let nextSeq = Math.max(0, ...used)
  const sequenceFor = (typed: string, position: number): string => {
    if (input.renumber) return formatBoeItemCode(position + 1)
    if (typed.trim() !== '') return typed.trim()
    do { nextSeq += 1 } while (used.has(nextSeq))
    used.add(nextSeq)
    return formatBoeItemCode(nextSeq)
  }

  const items: Record<string, unknown>[] = []
  const images: Record<string, unknown>[] = []
  priced.lines.forEach((line, order) => {
    const before = line.item.id ? byId.get(line.item.id) : undefined
    // A line added in the editor carries its own UUID as its key, so a photo
    // uploaded for it before submission already sits under its final path.
    const id = before ? before.id : (UUID.test(line.item.key) && !byId.has(line.item.key) ? line.item.key : input.newId())
    const sourceRow = before ? before.source_row : nextRow++
    const kept = current.images.filter(m => m.item_id === id)
    const photo = line.item.photo
    const representative: Record<string, unknown> | null =
      photo.kind === 'new'
        ? { item_id: id, role: 'representative', position: 0, storage_path: photo.storage_path,
            mime_type: photo.mime_type, sha256: photo.sha256, source_media_path: null, anchor_row: sourceRow }
        : photo.kind === 'remove'
          ? null
          : (() => {
            const r = kept.find(m => m.role === 'representative')
            return r ? { ...r } : null
          })()
    if (representative) images.push(representative)
    // The line's customization pictures: the editor's list when it carries one
    // (a stored picture keeps its own row, source and anchor), else what is stored.
    const storedPictures = kept.filter(m => m.role === 'customization')
    const pictures = line.item.pictures
      ? [...line.item.pictures].sort((a, b) => a.position - b.position).map(p => {
        const stored = storedPictures.find(m => m.storage_path === p.storage_path)
        // An edit saved before notes existed has no note field: keep the stored one.
        const note = p.note === undefined ? (stored?.note ?? null) : cleanNote(p.note)
        return stored ? { ...stored, note } : {
          item_id: id, role: 'customization', position: p.position, storage_path: p.storage_path,
          mime_type: p.mime_type, sha256: p.sha256, source_media_path: null, anchor_row: sourceRow, note,
        }
      })
      : storedPictures.map(m => ({ ...m }))
    for (const m of pictures) images.push(m)
    items.push({
      id,
      source_row: sourceRow,
      item_sequence: sequenceFor(line.item.item_sequence, order),
      source_product_code: blankToNull(line.item.source_product_code),
      product_name: line.item.product_name.trim(),
      quantity: line.quantity,
      dimensions: blankToNull(line.item.dimensions),
      material: blankToNull(line.item.material),
      customization: blankToNull(line.item.customization),
      ...storedAmounts({ cost_per_piece: line.cost_per_piece, total_amount: line.total_amount }, usdRate),
      image_storage_path: representative ? representative.storage_path : null,
      image_mime_type: representative ? representative.mime_type : null,
      image_sha256: representative ? representative.sha256 : null,
      image_anchor_row: representative ? sourceRow : null,
      sort_order: order,
    })
  })

  const header: Record<string, unknown> = {
    client_name: state.header.client_name.trim(),
    creation_date: blankToNull(state.header.creation_date),
    source_created_by: s.source_created_by ?? null,
    boe_gst: s.boe_gst ?? null,
    contact_number: blankToNull(state.header.contact_number),
    bill_to_name: blankToNull(state.header.bill_to_name),
    bill_to_phone: blankToNull(state.header.bill_to_phone),
    bill_to_gst: blankToNull(state.header.bill_to_gst),
    billing_address: blankToNull(state.header.billing_address),
    ship_to_name: blankToNull(state.header.ship_to_name),
    ship_to_phone: blankToNull(state.header.ship_to_phone),
    ship_to_gst: blankToNull(state.header.ship_to_gst),
    shipping_address: blankToNull(state.header.shipping_address),
    order_confirmation_date: blankToNull(state.header.order_confirmation_date),
    dispatch_commitment: blankToNull(state.header.dispatch_commitment),
    due_date: blankToNull(state.header.due_date),
    source_order_number: s.source_order_number ?? null,
  }

  const terms = {
    fabric_responsibility: state.terms.fabric_responsibility || null,
    commercial_terms_note: blankToNull(state.terms.commercial_terms_note),
    client_city: blankToNull(state.header.client_city),
    payment_terms: blankToNull(state.terms.payment_terms),
    billing_terms: blankToNull(state.terms.billing_terms),
    billing_percentage: parseAmount(state.terms.billing_percentage),
  }

  const body = {
    header,
    commercial: { ...storedAmounts(priced.commercial, usdRate), ...(usdRate ? { usd_rate: usdRate } : {}) },
    // The ORIGINAL uploaded workbook stays the source of record: an edit makes
    // no new file, and the old file is never relabelled as the revised PI.
    source: {
      workbook_path: s.source_workbook_path ?? null,
      workbook_name: s.source_workbook_name ?? null,
      workbook_size_bytes: s.source_workbook_size_bytes ?? null,
      workbook_sha256: s.source_workbook_sha256 ?? null,
      template_version: s.template_version ?? null,
    },
    // The workbook's own diagnostics describe the file, not this edit.
    parse: { warnings: [], blocking_issues: [] },
    items,
    item_images: images,
    seed_terms: {
      fabric_responsibility: terms.fabric_responsibility,
      commercial_terms_note: terms.commercial_terms_note,
      client_city: terms.client_city,
    },
  }
  const payload = { ...body, fingerprint: input.fingerprint(JSON.stringify(body)) }

  const client_fabric = priced.client_fabric
  const summary = summarizeChanges(diffPi(normalizePi(current), normalizeProposal({ payload, terms, client_fabric })))
  const typed = { fabric: !!state.commercial.fabric_cost_typed, packing: !!state.commercial.packing_cost_typed }
  return { payload, terms, change_summary: summary, base_version_id: input.baseVersionId,
    ...(typed.fabric || typed.packing ? { typed_costs: typed } : {}),
    ...(Object.keys(client_fabric).length > 0 ? { client_fabric } : {}) }
}

// ── One shape for any version, and the comparison between two ────────────────

export type NormalizedLine = {
  id: string
  name: string
  code: string
  description: string
  dimensions: string
  material: string
  customization: string
  quantity: number | null
  rate: number | null
  total: number | null
  photo: string | null
  /** The customization pictures' files, in order. */
  pictures: string[]
  /** Their notes, in the same order ('' for none). */
  pictureNotes: string[]
  /** The client sends this product's fabric. */
  clientFabric?: ClientFabric[string]
}

/** A cost added to the products: its figure, or the words the PI has instead ("as per actual"). */
export type PiCharge = { amount: number | null; text: string }

export type NormalizedPi = {
  fields: Record<string, string>
  lines: NormalizedLine[]
  grandTotal: number | null
  /** Rupees per dollar when every amount here is in dollars; absent on a rupee PI. */
  usdRate?: number
  /** What stands between the product value and the total before GST. Shown, never compared by diffPi. */
  charges?: Record<'fabric' | 'packing' | 'transportation', PiCharge>
}

/** Every field the comparison reads, labelled once. */
export const DIFF_FIELD_LABELS: Record<string, string> = {
  ...Object.fromEntries(PI_EDIT_HEADER_FIELDS.map(f => [f.key, f.label])),
  ...Object.fromEntries(PI_EDIT_TERMS_FIELDS.map(f => [f.key, f.label])),
  fabric_responsibility: 'Fabric',
  billing_percentage: 'Billing %',
  discount_amount: 'Discount',
  // The gross. "Product value" alone means the amount after the discount.
  gross_product_amount: 'Product value before discount',
  total_before_gst: 'Total before GST',
  gst_amount: 'GST',
  grand_total: 'Grand total',
  usd_rate: 'Rupees per dollar',
}

const FABRIC_WORDS: Record<string, string> = {
  boe: 'Provided by BOE', client: 'Provided by the client', not_selected: 'Not selected yet',
}

const fieldText = (key: string, v: unknown): string => {
  if (v == null || v === '') return ''
  if (key === 'fabric_responsibility') return FABRIC_WORDS[str(v)] ?? str(v)
  const n = num(v)
  if (n !== null && typeof v !== 'string') return String(n)
  return str(v).trim()
}

const describe = (i: { dimensions?: unknown; material?: unknown; customization?: unknown }) =>
  [i.dimensions, i.material, i.customization].map(str).map(x => x.trim()).filter(Boolean).join(' · ')

export function normalizePi(stored: PiContent): NormalizedPi {
  const content = fromStored(stored)
  const usdRate = contentUsdRate(stored)
  const photo = new Map(content.images.filter(m => m.role === 'representative').map(m => [m.item_id, m.storage_path]))
  const pictures = new Map<string, string[]>()
  const pictureNotes = new Map<string, string[]>()
  for (const m of [...content.images].filter(m => m.role === 'customization').sort((a, b) => a.position - b.position)) {
    pictures.set(m.item_id, [...(pictures.get(m.item_id) ?? []), m.storage_path])
    pictureNotes.set(m.item_id, [...(pictureNotes.get(m.item_id) ?? []), cleanNote(m.note) ?? ''])
  }
  const fields: Record<string, string> = {}
  for (const key of Object.keys(DIFF_FIELD_LABELS)) fields[key] = fieldText(key, content.submission[key])
  const s = content.submission
  return {
    fields,
    grandTotal: num(s.grand_total),
    ...(usdRate ? { usdRate } : {}),
    charges: {
      fabric: { amount: num(s.fabric_cost), text: str(s.fabric_cost_text).trim() },
      packing: { amount: num(s.packing_cost), text: str(s.packing_cost_text).trim() },
      transportation: { amount: num(s.transportation_amount), text: str(s.transportation_text).trim() },
    },
    lines: [...content.items]
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map(i => ({
        id: i.id, name: str(i.product_name), code: str(i.source_product_code), description: describe(i),
        dimensions: str(i.dimensions).trim(), material: str(i.material).trim(), customization: str(i.customization).trim(),
        quantity: num(i.quantity), rate: num(i.cost_per_piece), total: num(i.total_amount), photo: photo.get(i.id) ?? null,
        pictures: pictures.get(i.id) ?? [],
        pictureNotes: pictureNotes.get(i.id) ?? [],
        ...(content.clientFabric?.[str(i.item_sequence).trim()] ? { clientFabric: content.clientFabric[str(i.item_sequence).trim()] } : {}),
      })),
  }
}

/** A stored proposal (or a staged workbook parse) read into the same shape. */
export function normalizeProposal(proposal: { payload: Record<string, unknown>; terms?: Record<string, unknown> | null; client_fabric?: unknown }): NormalizedPi {
  const p = proposal.payload
  const header = (p.header ?? {}) as Record<string, unknown>
  const commercial = (p.commercial ?? {}) as Record<string, unknown>
  const items = (p.items ?? []) as PiContentItem[]
  const images = (p.item_images ?? []) as PiContentImage[]
  return normalizePi({
    submission: { ...header, ...commercial, ...(proposal.terms ?? {}) },
    items, images, clientFabric: parseClientFabric(proposal.client_fabric),
  })
}

export type FieldChange = { key: string; label: string; before: string; after: string }
export type LineChange = {
  id: string
  name: string
  changes: { label: string; before: string; after: string }[]
  quantityDelta: number | null
  rateDelta: number | null
  totalDelta: number | null
  photoChanged: boolean
}
export type PiDiff = {
  fields: FieldChange[]
  added: NormalizedLine[]
  removed: NormalizedLine[]
  changed: LineChange[]
  grandTotalDelta: number | null
  /** As NormalizedPi.usdRate: the amounts compared are dollars. */
  usdRate?: number
}

export function diffPi(before: NormalizedPi, after: NormalizedPi): PiDiff {
  const fields: FieldChange[] = []
  for (const [key, label] of Object.entries(DIFF_FIELD_LABELS)) {
    if ((before.fields[key] ?? '') !== (after.fields[key] ?? '')) {
      fields.push({ key, label, before: before.fields[key] ?? '', after: after.fields[key] ?? '' })
    }
  }
  const beforeById = new Map(before.lines.map(l => [l.id, l]))
  const afterById = new Map(after.lines.map(l => [l.id, l]))
  const added = after.lines.filter(l => !beforeById.has(l.id))
  const removed = before.lines.filter(l => !afterById.has(l.id))
  const changed: LineChange[] = []
  for (const a of after.lines) {
    const b = beforeById.get(a.id)
    if (!b) continue
    const changes: LineChange['changes'] = []
    const cmp = (label: string, x: unknown, y: unknown) => {
      const xs = x == null ? '' : String(x); const ys = y == null ? '' : String(y)
      if (xs !== ys) changes.push({ label, before: xs, after: ys })
    }
    cmp('Name', b.name, a.name)
    cmp('Code', b.code, a.code)
    cmp('Size', b.dimensions, a.dimensions)
    cmp('Material', b.material, a.material)
    cmp('Customization', b.customization, a.customization)
    cmp('Quantity', b.quantity, a.quantity)
    cmp('Price', b.rate, a.rate)
    cmp('Line total', b.total, a.total)
    // Who sends the fabric, with the cost that goes or comes back. A new quantity moves the cost, not the answer.
    if (b.clientFabric?.left !== a.clientFabric?.left) {
      const said = (own: ClientFabric[string] | undefined, other: ClientFabric[string] | undefined) => own
        ? own.left > 0 ? `Client sends part, BOE charges ${formatRupees(own.left)}` : 'Client sends it, ₹0'
        : `BOE supplies it${other?.was != null ? `, ${formatRupees(other.was)}` : ''}`
      changes.push({ label: 'Fabric', before: said(b.clientFabric, a.clientFabric), after: said(a.clientFabric, b.clientFabric) })
    }
    if (b.pictures.join('|') !== a.pictures.join('|')) {
      changes.push({ label: 'Customization pictures', before: String(b.pictures.length), after: String(a.pictures.length) })
    } else if (JSON.stringify(b.pictureNotes) !== JSON.stringify(a.pictureNotes)) {
      const noted = (n: string[]) => `${n.filter(Boolean).length} note${n.filter(Boolean).length === 1 ? '' : 's'}`
      changes.push({ label: 'Customization picture notes', before: noted(b.pictureNotes), after: noted(a.pictureNotes) })
    }
    const photoChanged = b.photo !== a.photo
    if (photoChanged) changes.push({ label: 'Photo', before: b.photo ? 'Photo' : 'No photo', after: a.photo ? (b.photo ? 'New photo' : 'Photo') : 'No photo' })
    if (changes.length > 0) {
      const delta = (x: number | null, y: number | null) => (x === null || y === null || x === y ? null : round2(y - x))
      changed.push({
        id: a.id, name: a.name || b.name, changes, photoChanged,
        quantityDelta: delta(b.quantity, a.quantity), rateDelta: delta(b.rate, a.rate), totalDelta: delta(b.total, a.total),
      })
    }
  }
  const grandTotalDelta = before.grandTotal === null || after.grandTotal === null || before.grandTotal === after.grandTotal
    ? null : round2(after.grandTotal - before.grandTotal)
  const usdRate = after.usdRate ?? before.usdRate
  return { fields, added, removed, changed, grandTotalDelta, ...(usdRate ? { usdRate } : {}) }
}

/** Rupees the way every BOE screen writes them: ₹1,20,000 (paise only when there are any). */
export const formatRupees = (n: number): string =>
  `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`

/** The concise lines the version history shows ("2 products changed · Grand total +₹12,000"). */
export function summarizeChanges(diff: PiDiff, formatMoney: (n: number) => string = diff.usdRate ? ownMoney(diff.usdRate) : formatRupees): string[] {
  const out: string[] = []
  if (diff.fields.length > 0) {
    const names = diff.fields.map(f => f.label)
    out.push(names.length <= 3 ? `Changed ${names.join(', ')}` : `Changed ${names.slice(0, 3).join(', ')} and ${names.length - 3} more`)
  }
  if (diff.added.length > 0) out.push(`${diff.added.length} product${diff.added.length === 1 ? '' : 's'} added`)
  if (diff.removed.length > 0) out.push(`${diff.removed.length} product${diff.removed.length === 1 ? '' : 's'} removed`)
  if (diff.changed.length > 0) out.push(`${diff.changed.length} product${diff.changed.length === 1 ? '' : 's'} changed`)
  const photos = diff.changed.filter(c => c.photoChanged).length
  if (photos > 0) out.push(`${photos} photo${photos === 1 ? '' : 's'} changed`)
  if (diff.grandTotalDelta !== null) {
    out.push(`Grand total ${diff.grandTotalDelta > 0 ? '+' : '−'}${formatMoney(Math.abs(diff.grandTotalDelta))}`)
  }
  return out.length > 0 ? out : ['No changes']
}

// ── The approver's own prices on a revision that waits for a decision ────────

export type PiPriceChange = { item_id: string; name: string; from: number | null; to: number }

/** What order_pi_versions.proposal holds, as far as re-pricing reads it. */
export type StoredProposal = {
  payload: Record<string, unknown>
  terms?: Record<string, unknown> | null
  change_summary?: string[]
  client_fabric?: unknown
}

/**
 * The order_activity_log event that records them. A version's proposal is
 * permanent (order_pi_versions_kind_is_permanent), so what the approver changed
 * is kept here, beside what Sales sent.
 */
export const PI_PRICES_CHANGED_EVENT = 'pi_revision_prices_changed'
/** `usd_rate`: an export PI, whose prices and grand total here are dollars. */
export type PiPricesChanged = { version_id: string; version_number: number; price_changes: PiPriceChange[]; grand_total: number; change_summary: string[]; usd_rate?: number }

/** The prices a version was approved with, when the approver set them. An event from before its last decision (approved, withdrawn, approved again) is history. */
export function pricesSetAtApproval(version: { id: string; decided_at: string | null }, events: readonly { payload: unknown; created_at: string }[]): PiPricesChanged | null {
  if (!version.decided_at) return null
  const since = Date.parse(version.decided_at)
  const hit = events.find(e => (e.payload as PiPricesChanged | null)?.version_id === version.id && Date.parse(e.created_at) >= since)
  return hit ? hit.payload as PiPricesChanged : null
}

/**
 * A waiting revision with other product rates and nothing else changed: line
 * totals, GST (same percentage) and grand total follow, by priceEdit's own
 * arithmetic. `changes` is empty when no rate differs. The browser previews with
 * it and the server applies with it. Throws on a rate that is not more than 0 or
 * a product the revision does not have.
 */
export function repriceProposal<T extends StoredProposal>(proposal: T, rates: Record<string, number>): { proposal: T; changes: PiPriceChange[] } {
  const p = proposal.payload
  const rows = p.items as PiContentItem[]
  const content: PiContent = {
    submission: { ...(p.header as object), ...(p.commercial as object), ...(proposal.terms ?? {}) },
    items: rows, images: [],
  }
  // The rates typed are in the PI's own currency, like every price on screen; the payload stays in rupees.
  const usdRate = contentUsdRate(content)
  const own = new Map(fromStored(content).items.map(i => [i.id, num(i.cost_per_piece)]))
  const wanted = new Map(Object.entries(rates).map(([id, rate]) => [id, round2(rate)]))
  for (const [id, rate] of wanted) {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError('A price must be more than 0.')
    if (!rows.some(i => i.id === id)) throw new RangeError('A price names a product that is not in this revision.')
  }
  const changes = rows.flatMap(i => {
    const to = wanted.get(i.id)
    return to === undefined || to === own.get(i.id) ? []
      : [{ item_id: i.id, name: str(i.product_name), from: own.get(i.id) ?? null, to }]
  })
  if (changes.length === 0) return { proposal, changes }

  const state = initialEditState(content)
  for (const item of state.items) {
    const to = wanted.get(item.key)
    if (to !== undefined) item.cost_per_piece = String(to)
  }
  const priced = priceEdit(content, state)
  const byId = new Map(priced.lines.map(l => [l.item.key, l]))
  const items = rows.map(i => ({ ...i, ...storedAmounts({ cost_per_piece: byId.get(i.id)!.cost_per_piece, total_amount: byId.get(i.id)!.total_amount }, usdRate) }))
  const commercial = { ...storedAmounts(priced.commercial, usdRate), ...(usdRate ? { usd_rate: usdRate } : {}) }
  return { proposal: { ...proposal, payload: { ...p, commercial, items } }, changes }
}

/** "Outdoor Table ₹30,600 → ₹29,000", one per product. */
export const priceChangeLines = (changes: readonly PiPriceChange[], usdRate?: number | null): string[] => {
  const money = usdRate ? ownMoney(usdRate) : formatRupees
  return changes.map(c => `${c.name || 'Product'} ${c.from === null ? '—' : money(c.from)} → ${money(c.to)}`)
}

/** Whether an edit changes anything at all — an empty proposal is refused. */
export function editChangesSomething(diff: PiDiff): boolean {
  return diff.fields.length + diff.added.length + diff.removed.length + diff.changed.length > 0
}

/**
 * THE TWO DATES NO CLIENT DOCUMENT PRINTS (20270122000000). On a confirmed
 * Order, an edit that changes ONLY these is not a new PI version: the route
 * amends them through update_order_submission_schedule_terms — no Operations
 * re-acceptance, no alignment reset, no superseded documents.
 */
export const UNPRINTED_DATE_KEYS: readonly string[] = ['order_confirmation_date', 'due_date']

export function isDatesOnlyEdit(diff: PiDiff): boolean {
  return diff.fields.length > 0
    && diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0
    && diff.fields.every(f => UNPRINTED_DATE_KEYS.includes(f.key))
}
