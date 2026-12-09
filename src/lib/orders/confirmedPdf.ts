// THE CONFIRMED ORDER PDF — what it says, and where the pages break.
//
// WHAT THIS MODULE IS, AND WHAT IT IS NOT
// ---------------------------------------
// This decides the CONTENT and the LAYOUT PLAN of the confirmed PDF. It draws
// nothing: confirmedPdfRender.ts takes the model below and hands it to pdfkit.
//
// The split is not tidiness. Everything that could be WRONG about this document
// — a figure that disagrees with the PI, a product row silently dropped at a
// page break, a table header that does not repeat, a client name that came from
// the wrong place — is decided here, in a pure function, and is tested without
// a PDF library, a font, or a byte of binary output.
//
// NOT ONE FIGURE IS COMPUTED HERE.
// ---------------------------------
// Every amount comes through buildCommercialRows / persistedCommercial /
// formatInr — the same helpers the Order screen and both PI screens use, and
// the same STRINGS. There is no second formatting path and no second
// arithmetic, so the PDF cannot round differently from the screen a person
// approved on. What this module does with a figure is choose where it goes.
//
// THE DISCOUNT, AND WHY IT IS NOT RE-LABELLED
// -------------------------------------------
// Some BOE templates label that row "Design Fees" and others "Discount", for the
// same cell with the same meaning. buildCommercialRows already resolved that —
// it always says "Discount", and the parser keeps the workbook's own wording for
// audit. This prints the row it is given. Deciding again here would be a second
// answer to a question that already has one.
//
// THE RUPEE SIGN
// --------------
// Helvetica is a built-in PDF font and covers Latin-1 only, so ₹ is not
// available to it. The repository owns no licensed Unicode font asset, and
// downloading one is not this session's to do — so the existing convention
// stands: the amounts read `Rs. 1,20,000`, exactly as the showroom quotation PDF
// has since it shipped. This is a PRESENTATION LIMITATION, recorded as one. It
// changes no figure, and it is a one-line fix the day a licensed font lands in
// the repository — see toPdfText.

import { displayOrderNumber } from '@/lib/orderNumbering'
import { persistedCommercial, persistedProducts } from './draftsView'
import type { PersistedItem, PersistedProduct } from './draftsView'
import type { OrderPiRow } from './orderPiHandoff'
import {
  FABRIC_RESPONSIBILITY_LABEL,
  commercialTermsNote,
  fabricResponsibilityStatement,
} from './piTerms'
import {
  buildCommercialRows,
  formatInr,
  orDash,
  type PiAmountRow,
} from '@/lib/pi/previewView'
import { commercialBreakdownRows } from '@/app/orders/drafts/[submissionId]/piDetailView'
import { clientDeductionRows, hasDeduction } from './discountWording'
import { PRODUCT_VALUE_BEFORE_DISCOUNT_LABEL } from './orderCommercial'

// ── Text ──────────────────────────────────────────────────────────────────────

/** Said once, so the code, the tests and the release note cannot word it
 *  differently. */
export const PDF_CURRENCY_NOTE =
  'Amounts read "Rs." rather than the rupee sign: the built-in PDF fonts cover '
  + 'Latin-1 only and this repository owns no licensed Unicode font asset. A '
  + 'presentation limitation; no figure is affected.'

/**
 * Text that the built-in PDF fonts can actually render.
 *
 * WinAnsi covers Latin-1 plus a handful of typographic characters. The
 * application legitimately uses four things outside it, and each has a faithful
 * ASCII stand-in:
 *
 *   ₹  the rupee sign        → `Rs. `   (see PDF_CURRENCY_NOTE)
 *   −  U+2212 minus          → `-`      formatInr's negative sign
 *   ₨  the older rupee sign  → `Rs. `   in case a workbook carries one
 *   ×  is IN WinAnsi and is deliberately left alone.
 *
 * ANY OTHER character outside the range is replaced rather than passed through.
 * pdfkit does not refuse an unmappable glyph — it renders something else — so a
 * client's name in Devanagari would come out as mojibake in a document sent to
 * that client. A visible `?` is a defect somebody reports; silent mojibake is
 * one nobody does.
 *
 * ONE PLACE. Every string the renderer draws goes through here, so there is no
 * second escaping rule that could disagree.
 */
export function toPdfText(value: string | null | undefined): string {
  if (value === null || value === undefined) return ''
  return [...String(value)]
    .map(ch => {
      if (ch === '₹' || ch === '₨') return 'Rs. '
      if (ch === '−') return '-'
      const code = ch.codePointAt(0) ?? 0
      // Tab, newline and carriage return are handled by the caller's layout;
      // everything else below 0x20 is a control character and is dropped.
      if (code === 9 || code === 10 || code === 13) return ch
      if (code < 0x20) return ''
      if (code <= 0xff) return ch
      // The typographic characters WinAnsi does carry above U+00FF.
      if ('‘’‚“”„†‡•…‰‹›€™ŠšŽžŒœŸƒˆ˜–—'.includes(ch)) return ch
      return '?'
    })
    .join('')
}

/** An amount as the PDF prints it: the SAME formatted string the screen shows,
 *  with only the currency symbol substituted. No arithmetic happens here. */
export function pdfAmount(text: string): string {
  return toPdfText(text)
}

// ── The model ─────────────────────────────────────────────────────────────────

export type PdfField = { label: string; value: string }

export type PdfProductRow = {
  /** The worksheet row, which is what an image is keyed by. */
  row: number
  code: string
  name: string
  quantity: string
  dimensions: string
  material: string
  customization: string
  rate: string
  lineTotal: string
  /** How tall this row needs to be, in points. Decided by paginate(). */
  height: number
  /** True when a product photograph is expected for this row. */
  hasImage: boolean
}

export type PdfCommercialRow = {
  key: string
  label: string
  value: string
  emphasis: boolean
  /** A hairline is drawn above this row. */
  groupStart: boolean
  /** The record does not carry this figure — printed muted, never as zero. */
  missing: boolean
}

export type ConfirmedPdfModel = {
  /** `BOE/0001` — the confirmed number, as the document's own identity. */
  orderNumber: string
  clientName: string
  /** Who to bill, and where. */
  billTo: PdfField[]
  /** Who to ship to, and where. */
  shipTo: PdfField[]
  /** The salesperson and their contact number. Never a date, never billing. */
  meta: PdfField[]
  products: PdfProductRow[]
  commercial: PdfCommercialRow[]
  /** The verified-payment position, or null when it is not to be printed. */
  payment: PdfField[] | null
  /**
   * WHO PROVIDES THE FABRIC, in the sentence the PI states it in, or null.
   *
   * Rendered inside the commercial block, immediately under the fabric cost,
   * for the reason the screen does the same: a figure and the sentence that
   * says what it means have to be read together. On a document a client is
   * sent, a fabric charge with no statement beside it invites exactly the
   * wrong inference about who is buying the cloth.
   *
   * NULL ONLY FOR A RECORD NOBODY ANSWERED, which a confirmed Order cannot
   * be — submission refuses one. It is still typed as nullable rather than
   * defaulted, because inventing a sentence for an unanswered PI is the one
   * thing this feature exists to prevent.
   */
  fabricResponsibility: string | null
  /** What the quoted prices do and do not include. Null when unstated. */
  commercialTerms: string | null
  /** One quiet line under the totals. */
  currencyNote: string
}

// ── Labels ────────────────────────────────────────────────────────────────────

export const PDF_TITLE = 'CONFIRMED ORDER'
export const PDF_ORDER_NUMBER_LABEL = 'Order No.'
export const PDF_BILL_TO_TITLE = 'Bill to'
export const PDF_SHIP_TO_TITLE = 'Ship to'
export const PDF_PRODUCTS_TITLE = 'Products'
export const PDF_COMMERCIAL_TITLE = 'Commercial summary'
export const PDF_PAYMENT_TITLE = 'Payment'
export const PDF_TERMS_TITLE = 'Commercial terms'

/** The label the fabric statement is printed under. Said once, shared. */
export const PDF_FABRIC_LABEL = FABRIC_RESPONSIBILITY_LABEL

/** The product table's column headings — REPEATED on every page that carries
 *  product rows. A continuation page whose table has no head is a page of
 *  unlabelled numbers. */
export const PDF_PRODUCT_COLUMNS = [
  'Code', 'Image', 'Product', 'Qty', 'Dimensions', 'Material', 'Customization', 'Rate', 'Amount',
] as const

// ── Building it ───────────────────────────────────────────────────────────────

export type ConfirmedPdfInput = {
  /** The Order's confirmed display number. Never derived, never allocated. */
  orderNumber: string
  /** The approved PI row, exactly as ORDER_PI_HANDOFF_COLUMNS returns it. */
  submission: OrderPiRow
  /** Its product lines. */
  items: readonly PersistedItem[]
  /** Which worksheet rows have a product photograph to embed. */
  imageRows?: ReadonlySet<number>
  /**
   * The verified-payment position, already formatted by the database's own
   * summary. Null when it is not to be printed — see buildConfirmedPdfModel.
   */
  payment?: {
    receivedText: string
    percentText: string
    /** Money Finance has not decided. Never folded into the figure above. */
    awaitingCount: number
  } | null
  /**
   * The permanent Order Product Code (e.g. "524-BE001") for each item id, once
   * assign_order_product_codes() has run. Missing or absent for an item falls
   * back to its raw item_sequence — never a hole in the printed table.
   */
  productCodes?: ReadonlyMap<string, string>
  /** Notes on each item's customization pictures, from pictureNotesByItem(). */
  pictureNotes?: ReadonlyMap<string, readonly string[]>
}

/**
 * The notes on each item's customization pictures, as the PDF prints them
 * ("Picture 2: gold edge"). The number is the picture's place among that item's
 * customization pictures, as the gallery counts it. Pictures without a note
 * print nothing. Rows may be a stored version's, which can lack `note` entirely.
 */
export function pictureNotesByItem(
  rows: readonly { item_id?: unknown; role?: unknown; position?: unknown; note?: unknown }[],
): Map<string, string[]> {
  const byItem = new Map<string, { position: number; note: unknown }[]>()
  for (const r of rows) {
    if (r.role !== 'customization' || typeof r.item_id !== 'string') continue
    const list = byItem.get(r.item_id) ?? []
    list.push({ position: Number(r.position ?? 0), note: r.note })
    byItem.set(r.item_id, list)
  }
  const out = new Map<string, string[]>()
  for (const [item, list] of byItem) {
    const lines = list.sort((a, b) => a.position - b.position)
      .map((p, n) => typeof p.note === 'string' && p.note.trim() !== '' ? `Picture ${n + 1}: ${p.note.trim()}` : '')
      .filter(Boolean)
    if (lines.length > 0) out.set(item, lines)
  }
  return out
}

const clean = (v: string | null | undefined): string => {
  const t = (v ?? '').trim()
  return t === '' || t === '—' ? '' : t
}

export function buildConfirmedPdfModel(input: ConfirmedPdfInput): ConfirmedPdfModel {
  const sub = input.submission

  // NO CONFIRMATION DATE AND NO DUE DATE ON A CLIENT PDF (20270122000000).
  //
  // Neither is printed, from any source: not the app-entered dates (Sales'
  // internal answers) and not the dates the uploaded workbook stated. Nothing
  // here reads order_confirmation_date, due_date or a workbook date;
  // clientDocumentPrivacy.test.ts proves it on the rendered bytes with every
  // one of them populated.

  // THE SAME ROWS THE SCREEN SHOWS, minus the advance — a pre-approval condition
  // that no longer applies to an Order that already exists. The deduction is
  // printed as "Discount" when non-zero and LEFT OFF when zero or blank,
  // whatever the workbook called it. Figures untouched.
  //
  // WITH A DISCOUNT, THE GROSS IS NAMED AS THE FIGURE BEFORE IT. "Product value"
  // on every BOE screen is the amount after the discount, so the opening line —
  // the gross, followed here by a separate Discount line — reads "Product value
  // before discount". Only the caption changes: the same stored figures, the
  // discount printed once, and the Grand Total exactly as stored. With no
  // discount the line keeps its "Gross product amount" caption.
  const discounted = hasDeduction(sub.discount_amount)
  const rows = clientDeductionRows(
    commercialBreakdownRows(buildCommercialRows(persistedCommercial(sub))),
    { amount: sub.discount_amount },
  ).map(row => (discounted && row.key === 'gross' ? { ...row, label: PRODUCT_VALUE_BEFORE_DISCOUNT_LABEL } : row))

  const products = persistedProducts(input.items)

  const meta: PdfField[] = []
  // NOT the client’s phone, and no longer falling back to it. contact_number
  // is the BOE-side number at workbook G22; the client’s numbers are printed
  // in the Bill to and Ship to blocks, where a reader looks for them.
  const contact = clean(sub.contact_number)
  // THE SALESPERSON, and their number, said as what they are.
  //
  // Both used to be labelled for something else: the number as a bare
  // "Contact" that fell back to the client's own phone, and the name as "PI
  // created by". They are one fact — who at BOE is responsible for this order
  // and how a client reaches them — and the PI prints them as such.
  const author = clean(sub.source_created_by)
  if (author) meta.push({ label: 'Salesperson', value: toPdfText(author) })
  if (contact) meta.push({ label: 'Salesperson contact', value: toPdfText(contact) })
  // NO BILLING PERCENTAGE AND NO BILLING VALUE ON A CLIENT PDF (#248, owner's
  // decision 2026-09-27). billing_percentage is BOE's internal billing
  // arrangement, kept in the PI's Internal order details; neither it nor the
  // value derived from it is printed here, declared or not. The fabric
  // responsibility sentence below stays: it tells the client who supplies fabric.

  return {
    orderNumber: toPdfText(displayOrderNumber(input.orderNumber)),
    clientName: toPdfText(clean(sub.client_name) || clean(sub.bill_to_name) || 'Not provided'),
    // THE CITY IS PART OF THE BILLING BLOCK. It is a separate column rather
    // than a line inside the address, so the block states it whether or not
    // the address happens to repeat it.
    billTo: party(clean(sub.bill_to_name), clean(sub.billing_address), clean(sub.bill_to_phone),
      clean(sub.client_city)),
    shipTo: party(clean(sub.ship_to_name), clean(sub.shipping_address), clean(sub.ship_to_phone)),
    meta,
    products: products.map(p => productRow(p, input.imageRows, input.productCodes, input.pictureNotes)),
    commercial: rows.map(commercialRow),
    // The sentence, never the stored code: a PDF must not print “client”.
    fabricResponsibility: (() => {
      const statement = fabricResponsibilityStatement(sub.fabric_responsibility ?? null)
      return statement === null ? null : toPdfText(statement)
    })(),
    commercialTerms: (() => {
      const terms = commercialTermsNote(sub.commercial_terms_note ?? null)
      return terms === null ? null : toPdfText(terms)
    })(),
    payment: input.payment
      ? [
          { label: 'Verified payment', value: pdfAmount(input.payment.receivedText) },
          { label: 'Of Total before GST', value: toPdfText(input.payment.percentText) },
          ...(input.payment.awaitingCount > 0
            ? [{
                label: 'Awaiting verification',
                // NOT COUNTED ABOVE, and the line says so. A payment Finance has
                // not decided may not move a figure that reads as money in hand.
                value: `${input.payment.awaitingCount} payment${input.payment.awaitingCount === 1 ? '' : 's'} — not counted above`,
              }]
            : []),
        ]
      : null,
    currencyNote: PDF_CURRENCY_NOTE,
  }
}

function party(name: string, address: string, phone: string, city = ''): PdfField[] {
  const out: PdfField[] = []
  if (name) out.push({ label: 'Name', value: toPdfText(name) })
  if (city) out.push({ label: 'City', value: toPdfText(city) })
  if (address) out.push({ label: 'Address', value: toPdfText(address) })
  if (phone) out.push({ label: 'Phone', value: toPdfText(phone) })
  // A block with nothing in it prints its own absence rather than a run of
  // labelled holes.
  return out
}

function productRow(
  p: PersistedProduct,
  imageRows?: ReadonlySet<number>,
  productCodes?: ReadonlyMap<string, string>,
  pictureNotes?: ReadonlyMap<string, readonly string[]>,
): PdfProductRow {
  const customization = [p.customization?.trim() ? p.customization : '', ...(pictureNotes?.get(p.id) ?? [])]
    .filter(Boolean).join(' | ')
  return {
    row: p.row,
    code: toPdfText(orDash(productCodes?.get(p.id) ?? p.itemSequence)),
    name: toPdfText(orDash(p.productName)),
    quantity: p.quantity === null ? '—' : String(p.quantity),
    dimensions: toPdfText(orDash(p.dimensions)),
    material: toPdfText(orDash(p.material)),
    customization: toPdfText(orDash(customization)),
    rate: pdfAmount(formatInr(p.costPerPiece)),
    lineTotal: pdfAmount(formatInr(p.lineTotal)),
    height: 0,
    hasImage: imageRows?.has(p.row) ?? false,
  }
}

function commercialRow(row: PiAmountRow): PdfCommercialRow {
  return {
    key: row.key,
    label: toPdfText(row.label),
    value: pdfAmount(row.value),
    emphasis: row.emphasis === 'total',
    groupStart: row.groupStart === true,
    missing: row.kind === 'missing',
  }
}

// ── Pagination ────────────────────────────────────────────────────────────────
//
// EXPLICIT, AND DECIDED HERE rather than left to pdfkit's automatic flow.
//
// pdfkit will happily start a new page in the middle of a row: the product name
// lands at the foot of page 1 and its price at the head of page 2, with no table
// head above it. On a document a client is sent, that is a price attached to
// nothing.
//
// So every row's height is measured first, rows are placed only where they FIT
// WHOLE, and each page that carries product rows gets the column head again.

/** A4 at 72dpi, matching the showroom quotation PDF. */
export const PDF_PAGE_HEIGHT = 842
export const PDF_PAGE_WIDTH = 595
export const PDF_MARGIN = 36

/** Reserved at the foot of every page for the rule, the address line and the
 *  page number. Nothing is ever placed inside it. */
export const PDF_FOOTER_HEIGHT = 44

/** The product table's column head, redrawn at the top of every continuation. */
export const PDF_TABLE_HEAD_HEIGHT = 18

/** The tallest a single product row may be. A row that would exceed it is
 *  CLAMPED rather than allowed to overflow a page on its own — its text is
 *  clipped by the renderer, which is a visible truncation rather than a row
 *  that silently vanishes because it fits nowhere. */
export const PDF_MAX_ROW_HEIGHT = 220

/** The floor: a row with a thumbnail is at least this tall. */
export const PDF_IMAGE_ROW_HEIGHT = 64
export const PDF_MIN_ROW_HEIGHT = 22

export type PdfPage = {
  /** 1-based. */
  index: number
  /** The product rows placed on this page, in order. May be empty on a page
   *  that carries only the header or only the totals. */
  rows: PdfProductRow[]
  /** True when this page draws the product table's column head. */
  tableHead: boolean
}

export type PaginationInput = {
  rows: readonly PdfProductRow[]
  /** Vertical space the header block consumes on page 1. */
  firstPageTop: number
  /** Vertical space the header block consumes on a continuation page. */
  laterPageTop: number
  /** Space the commercial summary and payment block need after the last row. */
  tailHeight: number
}

/** How tall one row needs to be, before pagination. Pure, so the tests can pin
 *  it without measuring text in a PDF. */
export function measureRowHeight(row: PdfProductRow, longestText: number): number {
  // Roughly one extra line per 34 characters in the widest wrapping column, at
  // the 7.5pt the renderer uses. Deliberately generous: a row given too much
  // space looks airy, a row given too little collides with the next one.
  // The CODE column is narrow (about six characters a line), so an Order
  // Product Code such as "5-BE004" wraps onto two lines. A row sized only by
  // the other columns clipped it to "5-…" whenever there was no photo to make
  // the row tall anyway.
  const codeLines = Math.max(1, Math.ceil((row.code ?? '').length / 6))
  const lines = Math.max(1, Math.ceil(longestText / 34), codeLines)
  const textHeight = PDF_MIN_ROW_HEIGHT + (lines - 1) * 10
  const base = row.hasImage ? Math.max(textHeight, PDF_IMAGE_ROW_HEIGHT) : textHeight
  return Math.min(base, PDF_MAX_ROW_HEIGHT)
}

/** The widest wrapping column's length, which is what decides a row's height. */
export function longestWrappingText(row: PdfProductRow): number {
  return Math.max(row.name.length, row.dimensions.length, row.material.length, row.customization.length)
}

/**
 * Place every product row on a page, whole.
 *
 * GUARANTEES, each of which is asserted by a test:
 *   * every row appears exactly once, in order — none is dropped and none is
 *     duplicated at a boundary;
 *   * no row straddles a page;
 *   * every page carrying rows draws the column head;
 *   * nothing is placed inside the footer band;
 *   * the commercial summary gets its reserved space, on the last page or on a
 *     page of its own.
 */
export function paginateProductRows(input: PaginationInput): PdfPage[] {
  const usableBottom = PDF_PAGE_HEIGHT - PDF_MARGIN - PDF_FOOTER_HEIGHT

  const measured = input.rows.map(row => ({
    ...row,
    height: measureRowHeight(row, longestWrappingText(row)),
  }))

  const pages: PdfPage[] = []
  let page: PdfPage = { index: 1, rows: [], tableHead: measured.length > 0 }
  let y = input.firstPageTop + (measured.length > 0 ? PDF_TABLE_HEAD_HEIGHT : 0)

  for (const row of measured) {
    if (y + row.height > usableBottom) {
      pages.push(page)
      page = { index: pages.length + 1, rows: [], tableHead: true }
      y = input.laterPageTop + PDF_TABLE_HEAD_HEIGHT
    }
    page.rows.push(row)
    y += row.height
  }

  pages.push(page)

  // THE TOTALS GET THEIR OWN PAGE IF THEY DO NOT FIT. A commercial summary split
  // across a page break is the one block on this document that must be read as a
  // whole, and a Grand Total orphaned onto page 3 alone is worse than a short
  // page 2.
  if (y + input.tailHeight > usableBottom && measured.length > 0) {
    pages.push({ index: pages.length + 1, rows: [], tableHead: false })
  }

  return pages
}
