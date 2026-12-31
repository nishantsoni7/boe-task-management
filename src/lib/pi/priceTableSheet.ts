// ── OLD ORDERS: A PRICE TABLE THAT IS NOT A BOE PI ─────────────────────────────
//
// Some ClickUp Excels list products and prices in another layout: the older PI (no
// Material column), export sheets in dollars or euros, a sample sheet whose tab is
// "Copy", a simple order-status sheet. Read for DISPLAY only (Draft Orders), and
// only after the PI and Quotation readers have refused every Excel of the order.
// Nothing read here ever becomes a payment plan.
//
// Rules (checked on the ClickUp backup, 16 Dec 2026): the "Master" tab, else the
// FIRST tab only (later tabs hold leftovers of other orders); every column is found
// by its heading; a line is a named row with a quantity; totals are kept as printed.
// A dollar, euro or UAE heading means the whole sheet is in that currency, unless it is
// an internal price list with a "Cost in INR" column and a euro column beside it.

import { harvestProductImages, resolveDrawingPart } from './drawingAnchors'
import {
  normalizeLabel,
  OLD_ORDER_MAX_WORKBOOK_BYTES,
  openPiArchive,
  partText,
  readSharedStrings,
  readSheet,
  resolveSheetPart,
  type PiCell,
} from './workbookReader'
import type { PiProductImage } from './types'

export type PriceTableLine = {
  /** 1-based worksheet row. */
  row: number
  code: string | null
  name: string | null
  quantity: number
  size: string | null
  material: string | null
  rate: number | null
  total: number | null
  notes: string | null
  image: PiProductImage | null
}

export type PriceTable = {
  currency: 'INR' | 'USD' | 'EUR' | 'AED'
  lines: PriceTableLine[]
  totals: { kind: 'subtotal' | 'discount' | 'fabric' | 'packing' | 'transport' | 'total' | 'gst' | 'grand'; label: string; amount: number }[]
  problems: string[]
}

const MAX_HEADER_ROW = 80
const MAX_ROWS = 2000
const MAX_COL = 25

const textOf = (c: PiCell | undefined): string | null => {
  if (!c) return null
  if (c.type === 'string' && c.text !== null) return c.text.replace(/\s+/g, ' ').trim() || null
  if (c.type === 'number' && c.number !== null) return String(c.number)
  return null
}

const numberOf = (c: PiCell | undefined): number | null => {
  if (!c) return null
  if (c.type === 'number') return c.number
  if (c.type === 'string' && c.text !== null) {
    const n = Number(c.text.replace(/[,\s₹$€]/g, ''))
    return Number.isFinite(n) && c.text.trim() !== '' ? n : null
  }
  return null
}

const COLUMNS = {
  code: /^(code|item code)$/,
  name: /^(name|product name)$/,
  quantity: /^(quantity|qty)$/,
  size: /^(dimension|measurement|overall size)/,
  material: /^(material|details|wood)$/,
  finish: /^finish$/,
  rate: /^(original price|cost per piece|unit price|price\b|cost in)/,
  total: /^(total cost|amount$|line total|sample price)/,
  notes: /^(remarks|additional specs|customization)/,
  image: /image/,
} as const

const FOOTERS: [PriceTable['totals'][number]['kind'], RegExp][] = [
  ['subtotal', /^sub ?total/],
  ['discount', /^discount/],
  ['fabric', /^(total )?fabric cost/],
  ['packing', /^(total )?packing cost/],
  ['transport', /^transportation/],
  ['total', /^total$/],
  ['gst', /^gst/],
  ['grand', /^(grand total|total billing amount)/],
]

export async function readPriceTable(bytes: Uint8Array): Promise<PriceTable | null> {
  const opened = await openPiArchive(bytes, OLD_ORDER_MAX_WORKBOOK_BYTES)
  if (!opened.ok) return null
  const { entries } = opened.archive

  const probe = resolveSheetPart(entries, '')
  if (probe.ok || probe.reason !== 'MASTER_SHEET_MISSING') return null
  const tab = probe.sheetNames.find(n => normalizeLabel(n) === 'master') ?? probe.sheetNames[0]
  const resolution = tab === undefined ? null : resolveSheetPart(entries, tab)
  if (!resolution?.ok) return null
  const xml = partText(entries, resolution.part)
  if (!xml) return null

  const byRow = new Map<number, PiCell[]>()
  for (const c of readSheet(xml, readSharedStrings(entries)).cells.values()) {
    if (c.row > MAX_ROWS || c.col > MAX_COL) continue
    ;(byRow.get(c.row) ?? byRow.set(c.row, []).get(c.row)!).push(c)
  }
  for (const list of byRow.values()) list.sort((a, b) => a.col - b.col)
  const rows = [...byRow.keys()].sort((a, b) => a - b)

  // ── The header row: the first with a name, a quantity and a price heading ──
  let headerRow: number | undefined
  const cols: Partial<Record<keyof typeof COLUMNS, number>> = {}
  let currency: PriceTable['currency'] = 'INR'
  for (const r of rows.filter(r => r <= MAX_HEADER_ROW)) {
    const found: typeof cols = {}
    const heads = (byRow.get(r) ?? []).map(c => [c.col, normalizeLabel(textOf(c) ?? '')] as const)
    for (const [col, head] of heads) {
      for (const key of Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]) {
        if (found[key] === undefined && COLUMNS[key].test(head)) found[key] = col
      }
    }
    // An export sheet has two prices; the FOB one is the final price (owner, 31 Dec 2026).
    const fob = (key: 'rate' | 'total') => heads.find(([, h]) => COLUMNS[key].test(h) && /\bfob\b/.test(h))?.[0]
    if (fob('rate') !== undefined && fob('total') !== undefined) { found.rate = fob('rate'); found.total = fob('total') }
    if (found.name === undefined || found.quantity === undefined || found.rate === undefined) continue
    headerRow = r
    Object.assign(cols, found)
    // "Cost in INR" says so itself; "Cost per piece (INR)" does not count (order 532's is printed over dollar figures).
    if (heads.some(([col, h]) => col === found.rate && /^cost in inr/.test(h))) currency = 'INR'
    else if (heads.some(([, h]) => /euro|€/.test(h))) currency = 'EUR'
    else if (heads.some(([, h]) => /usd|dollar|\$/.test(h))) currency = 'USD'
    else if (heads.some(([, h]) => /\b(uae|aed|dirham)/.test(h))) currency = 'AED'
    break
  }
  if (headerRow === undefined) return null

  // ── Lines until the totals block, then the totals as printed ──
  const lines: PriceTableLine[] = []
  const totals: PriceTable['totals'] = []
  const at = (cells: PiCell[], col: number | undefined) => (col === undefined ? undefined : cells.find(c => c.col === col))
  let inTotals = false
  for (const r of rows.filter(r => r > headerRow)) {
    const cells = byRow.get(r) ?? []
    const quantity = numberOf(at(cells, cols.quantity))
    const name = textOf(at(cells, cols.name))
    const code = textOf(at(cells, cols.code))
    if (!inTotals && quantity !== null && quantity > 0 && (name !== null || code !== null)) {
      const finish = textOf(at(cells, cols.finish))
      lines.push({
        row: r, code, name, quantity, size: textOf(at(cells, cols.size)),
        material: [textOf(at(cells, cols.material)), finish].filter(Boolean).join(', ') || null,
        rate: numberOf(at(cells, cols.rate)), total: numberOf(at(cells, cols.total)), notes: textOf(at(cells, cols.notes)), image: null,
      })
      continue
    }
    // Beside a FOB subtotal, the ex-factory one is not a total of this sheet.
    const fobRow = cells.some(c => /^sub ?total.*\bfob\b/.test(normalizeLabel(textOf(c) ?? '')))
    for (const c of cells) {
      if (c.type !== 'string') continue
      const label = textOf(c)
      if (fobRow && !/\bfob\b/i.test(label ?? '')) continue
      if (label === null) continue
      const footer = FOOTERS.find(([, re]) => re.test(normalizeLabel(label).replace(/^\([a-z]\) ?/, '')))
      if (!footer) continue
      const [kind] = footer
      const amount = numberOf(at(cells, cols.total)) ?? numberOf(cells.find(x => x.col > c.col && numberOf(x) !== null))
      if (amount === null) continue
      if (kind === 'subtotal' || kind === 'total') inTotals = true
      if (amount !== 0 && !totals.some(t => t.kind === kind)) totals.push({ kind, label: label.replace(/\s*:\s*$/, ''), amount })
      break
    }
  }
  if (!lines.some(l => l.rate !== null)) return null

  // ── Pictures: one per line, anchored in the image column ──
  if (cols.image !== undefined) {
    const drawingPart = resolveDrawingPart(entries, resolution.part)
    if (drawingPart) {
      const harvest = harvestProductImages({
        entries, drawingPart, representativeColumn: cols.image, customizationColumn: -1,
        firstRow: headerRow + 1, lastRow: lines[lines.length - 1].row,
      })
      for (const line of lines) line.image = harvest.representativeByRow.get(line.row)?.[0] ?? null
    }
  }

  // ── The sheet against its own arithmetic: reported, never repaired ──
  const problems: string[] = []
  for (const l of lines) {
    if (l.rate !== null && l.total !== null && Math.abs(l.quantity * l.rate - l.total) > 1) problems.push(`Row ${l.row}: quantity × price does not equal the line total.`)
  }
  const amountOf = (kind: PriceTable['totals'][number]['kind']) => totals.find(t => t.kind === kind)?.amount
  const subtotal = amountOf('subtotal')
  // Some sheets print the subtotal before the discount, some after it (order 248).
  const discount = Math.abs(amountOf('discount') ?? 0)
  if (subtotal !== undefined && ![0, discount].some(off => Math.abs(subtotal - (lineSum(lines) - off)) <= 1)) {
    problems.push('The printed subtotal does not equal the sum of the lines.')
  }
  // A copied template keeps another order's GST; a GST that is no rate of anything here is not shown.
  const gst = amountOf('gst')
  const base = amountOf('total') ?? subtotal
  const sound = gst === undefined || (base !== undefined && [0.05, 0.12, 0.18, 0.28].some(rate => Math.abs(base * rate - gst) <= Math.max(1, base * 0.002)))
  if (!sound) problems.push('The GST printed on this sheet does not match its total, so the GST and grand total are not shown.')
  // A grand total is shown only when it is the total plus the GST.
  const adds = (t: PriceTable['totals'][number]) => sound && (gst === undefined || base === undefined || Math.abs(base + gst - t.amount) <= 1)

  return { currency, lines, totals: totals.filter(t => (t.kind === 'gst' ? sound : t.kind === 'grand' ? adds(t) : true)), problems }
}

/** What the lines come to: each line's printed total, else quantity × price. */
export function lineSum(lines: readonly PriceTableLine[]): number {
  return lines.reduce((a, l) => a + (l.total ?? l.quantity * (l.rate ?? 0)), 0)
}
