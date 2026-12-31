// ── A PI version as the client's document, in the quotation's format (owner, 14 Dec 2026) ──
//
// "PDF download should be of quotation type, exactly the quotation which we have shared to the client." So a PI version prints
// through QuotationDocument, the very pages a quotation prints, from that version's own content (read by piVersionPdfSource).
// The figures are the PI's own, as stored: the Grand Total printed is the PI's grand_total, never one worked out again
// (its discount is an amount, its GST rate and its transport are its own; a quotation's arithmetic knows none of them).
// Nothing internal reaches it: no confirmation or due date, no billing percentage, no internal details, no client phone,
// and nothing about Operations, pending or accepted. Pure: the print page (orders/[id]/client-pdf/[versionId]) reads.

import type { DocData } from '@/components/quotations/QuotationDocument'
import type { QuoteLine, Totals } from '@/lib/quotations/math'
import { splitCode } from '@/lib/quotations/documentPlan'
import type { PersistedItem } from './draftsView'
import type { PersistedOperationsHandoff } from './operationsHandoff'
import { fromStored, round2, type PiContentItem } from './piEdit'
import { parseUsdRate, rupeesBeside } from '@/lib/pi/usdMoney'
import { fabricStatement, type ClientFabric } from './clientFabric'
import { commercialTermsNote, isStandardCommercialTerms } from './piTerms'

type Row = Record<string, unknown>

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The quotation prints a code over the name only in its own shape ("551-BE0001"); any other code stays off rather than read as the name. */
function named(code: string | undefined, name: string): string {
  return code && splitCode(`${code} ${name}`).code === code ? `${code} ${name}` : name
}

/** Fabric or packing: a figure in the totals, or the PI's words for it ("Included", "As per actual") in the notes. */
function cost(s: Row, key: 'fabric_cost' | 'packing_cost', label: string): { amount: number; note: string } {
  const words = text(s[`${key}_text`])
  switch (text(s[`${key}_meaning`])) {
    case 'not_applicable': return { amount: 0, note: '' }
    case 'included': return { amount: 0, note: `${label}: ${words || 'Included'}` }
    case 'text': return { amount: 0, note: words ? `${label}: ${words}` : '' }
    default: return { amount: Math.max(0, num(s[key]) ?? 0), note: '' }
  }
}

export function piClientDocument(input: {
  submission: Row
  items: readonly PersistedItem[]
  /** The products whose fabric the client sends, on this version. */
  clientFabric?: ClientFabric
  /** Item id → its representative picture's storage key. */
  pictureByItem: ReadonlyMap<string, string>
  /** Item id → its Order Product Code ("551-BE0001"). */
  productCodes: ReadonlyMap<string, string>
  /** The Order reference stored on the version (piVersionPdfOrderNumber). */
  orderNumber: string
  versionNumber: number
  issuedAt: string
  validDays: number
}): DocData {
  const usdRate = parseUsdRate(input.submission.usd_rate)
  const own = fromStored({ submission: input.submission, items: input.items as unknown as PiContentItem[], images: [] })
  const s = own.submission
  const lineQty: Record<string, number> = {}
  const lineTotal: Record<string, number> = {}
  let pieces = 0
  const lines: QuoteLine[] = own.items.map(i => {
    const qty = num(i.quantity)
    const rate = num(i.cost_per_piece)
    lineQty[i.id] = qty ?? 0
    lineTotal[i.id] = num(i.total_amount) ?? round2((qty ?? 0) * (rate ?? 0))
    pieces += qty ?? 0
    return {
      key: i.id, area_key: null, name: named(input.productCodes.get(i.id), text(i.product_name) || 'Product'),
      size_text: text(i.dimensions), spec: text(i.customization), material: text(i.material), finish: '', category: '',
      qty_mode: 'fixed', qty, unit_price: rate, tax_rate: 18, image_path: input.pictureByItem.get(i.id) ?? null,
      is_optional: false, client_note: '', internal_note: '',
    }
  })

  const fabric = cost(s, 'fabric_cost', 'Fabric')
  const packing = cost(s, 'packing_cost', 'Packing')
  const transport = Math.max(0, num(s.transportation_amount) ?? 0)
  const subtotal = num(s.gross_product_amount) ?? round2(Object.values(lineTotal).reduce((a, b) => a + b, 0))
  const discount = Math.max(0, num(s.discount_amount) ?? 0)
  const taxable = num(s.total_before_gst) ?? round2(subtotal - discount + fabric.amount + packing.amount + transport)
  const gstTotal = num(s.gst_amount) ?? 0
  const totals: Totals = {
    lineQty, lineTotal, areaTotal: { '': subtotal }, pieces, subtotal, discount, taxable,
    gst: gstTotal > 0 && taxable > 0 ? [{ rate: round2((gstTotal / taxable) * 100), base: taxable, gst: gstTotal }] : [],
    gstTotal, grand: num(s.grand_total) ?? round2(taxable + gstTotal),
  }

  const terms = commercialTermsNote(text(s.commercial_terms_note))
  const notes = [fabric.note, packing.note, fabricStatement(text(s.fabric_responsibility), input.clientFabric, input.items.map(i => ({ seq: i.item_sequence, name: i.product_name }))),
    // BOE's standard wording is the quotation's own Terms pages already; only a PI's own terms are added.
    terms && !isStandardCommercialTerms(terms) ? terms : null].filter(Boolean).join('\n')

  const client = text(s.client_name) || text(s.bill_to_name) || 'Client'
  const billTo = text(s.bill_to_name)
  return {
    quote_no: `Order ${input.orderNumber}`, version_no: input.versionNumber, issued_at: input.issuedAt, valid_days: input.validDays,
    client_name: client, project_name: null, contact_name: null,
    company_name: billTo && billTo !== client ? billTo : null, client_gstin: text(s.bill_to_gst) || null,
    // The PI template's sizes are in inches ("Dimension in inches & Shape", masterSheetParser).
    dimension_unit: 'in', project_type: null, seats: null, lead_time_weeks: null,
    // contact_number is the salesperson's own number on the PI (workbook G22), never the client's.
    salesperson: text(s.source_created_by) || null, salesperson_phone: text(s.contact_number) || null,
    gst_mode: 'igst', discount_pct: 0, fabric_amount: fabric.amount, packing_amount: packing.amount,
    transport_amount: transport, transport_note: text(s.transportation_text) || null, notes: notes || null,
    areas: [], lines, totals,
    ...(usdRate ? { usd: { rupees: rupeesBeside(num(input.submission.grand_total), usdRate) ?? '' } } : {}),
  }
}

type PdfVersion = { id: string; versionNumber: number }

/**
 * While a newer version waits for Operations, the PDF button offers it and the version they accepted (owner, 14 Dec 2026).
 * Two ways to be waiting: a revision already in force that Operations has yet to accept (the one they last accepted is
 * behind it), or a staged revision an admin approved that Operations has yet to accept (the one in force is the accepted one).
 * Null: no choice, PDF opens the version in force.
 */
export function piPdfChoice(input: {
  current: PdfVersion
  /** The open revision, if any (MainPiCard.proposal). */
  proposal: (PdfVersion & { status: string }) | null
  handoffs: {
    live: Pick<PersistedOperationsHandoff, 'status' | 'pi_version_id'> | null
    history: readonly Pick<PersistedOperationsHandoff, 'status' | 'pi_version_id' | 'version_number'>[]
  }
}): { pending: PdfVersion; accepted: PdfVersion } | null {
  const { current, proposal, handoffs: { live, history } } = input
  if (!live || live.pi_version_id !== current.id) return null
  if (proposal?.status === 'admin_approved') {
    return live.status === 'accepted' ? { pending: { id: proposal.id, versionNumber: proposal.versionNumber }, accepted: current } : null
  }
  if (live.status === 'accepted') return null
  const accepted = history.find(h => h.status === 'accepted')
  return accepted ? { pending: current, accepted: { id: accepted.pi_version_id, versionNumber: accepted.version_number } } : null
}

export const PI_PDF_PENDING_LABEL = (n: number) => `PI V${n} · pending approval from Operations`
export const PI_PDF_ACCEPTED_LABEL = (n: number) => `PI V${n} · accepted`
