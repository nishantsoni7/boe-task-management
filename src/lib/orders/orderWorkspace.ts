// THE CONFIRMED ORDER WORKSPACE — what the screen says at a glance, as rules.
//
// WHAT THIS MODULE IS FOR. /orders/[id] is read many times a day by people who
// need four answers in a few seconds: what is wrong, how the money stands, who
// owns it, and what to press next. Each of those is a small rule over state the
// page ALREADY holds — the Order row, the finance position the shared builder
// computed, the production alignment, the document register, the PI history.
// The rules live here, with tests, so the header, the attention bar and the
// health card cannot each decide them slightly differently.
//
// NOTHING HERE IS A NEW BUSINESS RULE. Every condition below restates a
// semantic the page already carried somewhere: the overdue rule (due date
// passed on an Order that is neither dispatched nor cancelled), the amber
// "Not Aligned" production state, the amber awaiting-verification count, the
// pending change request that offers Review, the pending PI revision that
// offers a decision, and the document register's own failed/outdated states.
// This module only gathers them into one place and one order.
//
// NOTHING HERE AUTHORIZES. Which controls are DRAWN is decided by the page from
// the capabilities the database resolved; this only decides which of the
// controls it was told about is the primary one and where the rest sit.

import { SALES_RETURN_INSTRUCTION, SALES_RETURN_TITLE } from './operationsHandoff'

export type WorkspaceTone = 'neutral' | 'blue' | 'green' | 'amber' | 'red'

/** The statuses under which an Order is no longer being worked. The overdue
 *  rule has always excluded exactly these two. */
export const ORDER_CLOSED_STATUSES: readonly string[] = ['dispatched', 'cancelled']

export function isOrderClosed(status: string): boolean {
  return ORDER_CLOSED_STATUSES.includes(status)
}

/**
 * PRODUCTION BEFORE OPERATIONS ACCEPTS THE ORDER (owner, 14 Dec 2026). An Order
 * is born 'running', but production starts when Operations accepts it and the
 * ERP status turns Aligned. Until a version has ever been accepted, the
 * Production chip says "Not started"; after that it shows the status as set.
 */
export const PRODUCTION_NOT_STARTED = 'Not started'
export function productionNotStarted(status: string, productionAligned: boolean, everAccepted: boolean): boolean {
  return status === 'running' && !productionAligned && !everAccepted
}

// ── The attention bar ─────────────────────────────────────────────────────────

export type OrderAttentionItem = {
  key:
    | 'overdue'
    | 'production'
    | 'salesperson'
    | 'due_date'
    | 'lead_source'
    | 'pi_revision'
    | 'change_requests'
    | 'documents_failed'
    | 'documents_outdated'
    | 'awaiting_verification'
    | 'operations_review'
    | 'operations_unassigned'
    | 'advance_below'
    | 'advance_realign'
  label: string
  /**
   * The strip's two parts, for the items that have a reason worth saying: a
   * short title and one sentence. Absent for an item whose label already says it
   * all ("Salesperson not set"); the label is then the title.
   */
  title?: string
  detail?: string
  /**
   * The approver's "sent back to the salesperson", drawn as its own line under the detail so it
   * cannot be mistaken for part of Operations' reason: who it went to and when, then the comment.
   */
  sent?: { head: string; comment: string }
  /**
   * Red for a genuinely overdue Order, a flagged PI or a date that looks wrong;
   * blue for a changed PI waiting on a decision; every other gap is amber.
   */
  tone: 'amber' | 'red' | 'blue'
}

export type OrderAttentionInput = {
  status: string
  productionAligned: boolean
  /** orders.assigned_to — the SALESPERSON. One column, one word. */
  hasSalesperson: boolean
  hasDueDate: boolean
  hasLeadSource: boolean
  /** The page's existing overdue rule, already evaluated. */
  isOverdue: boolean
  /** Payments recorded against this Order that Finance has not yet decided. */
  awaitingVerificationCount: number
  /** Change requests this reader can see that are still pending. */
  pendingChangeRequests: number
  /** A revised PI is uploaded and awaiting a decision. */
  pendingPiRevision: boolean
  /** The document register's own states, from buildOrderDocumentsView. */
  documentsFailed: boolean
  documentsOutdated: boolean
  /**
   * The PI-to-operations handoff for the version in force (20261229000000):
   * which version, whether it is still undecided or flagged, and whether
   * nobody is assigned to decide it. Null when the version is accepted, or
   * when nothing was recorded. Optional: older callers raise nothing.
   */
  operationsReview?: {
    versionNumber: number
    status: 'awaiting' | 'clarification_needed'
    unassigned: boolean
    /**
     * Flagged: why Operations cannot accept, in words (clarificationLine).
     * Awaiting after a response: the remarks sent back to them.
     */
    reasonLine?: string | null
    /** The approver's comment when the PI was sent back to the salesperson (sentBackLine); its own line under the reason. */
    sentBack?: { head: string; comment: string } | null
    /** The PI was sent back to Sales and is still with them (salesReturnStage); the item then says so. */
    returned?: 'with_sales' | 'resubmitted' | null
    /** Sales replied to the approver's send-back and the approver has not passed it on yet (20270718000000). */
    replied?: boolean
    /** How many times Operations has flagged this version; said from the second on, so a loop is seen. */
    round?: number
    /** "Shared with Operations by X · when" (sharedLine): the awaiting item's reason line when nothing else is said. */
    sharedLine?: string | null
  } | null
  /**
   * The verified advance is below 40% of the Order's (amended) value and no
   * below-40% approval covers it (20270116000000): production cannot be
   * aligned. Already in words (advanceAttentionLabel); null when fine.
   */
  advanceBelowLabel?: string | null
  /** The same state as title + reason (advanceAttentionParts). */
  advanceBelowParts?: { title: string; detail: string } | null
  /**
   * A held Order whose verified advance is back at 40% (or covered by an
   * approval) and is waiting to be aligned again (review W3). In words; null
   * otherwise.
   */
  advanceRealignLabel?: string | null
  /** The same state as title + reason (advanceRealignParts). */
  advanceRealignParts?: { title: string; detail: string } | null
}

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? '' : 's'}`

/**
 * What needs somebody's attention on this Order, most urgent first.
 *
 * OPERATIONAL GAPS ARE SHOWN ONLY WHILE THE ORDER IS OPEN. A dispatched Order
 * with no due date is not a problem, and a cancelled one has nothing left to
 * align. Money and pending decisions are shown regardless: a payment awaiting
 * verification is real whatever the Order's status, and a request somebody is
 * waiting on an answer to does not stop mattering because the Order moved.
 *
 * PARTIAL PAYMENT IS NOT LISTED. No existing rule calls a balance a problem,
 * and a 40% verified Order in production is the ordinary case.
 */
export function orderAttentionItems(input: OrderAttentionInput): OrderAttentionItem[] {
  const items: OrderAttentionItem[] = []
  const open = !isOrderClosed(input.status)

  if (open && input.isOverdue) {
    items.push({ key: 'overdue', label: 'Due date has passed', tone: 'red' })
  }
  // A SHORT ADVANCE BLOCKS PRODUCTION, and the database refuses the alignment
  // until it is met or excepted. It is a standing condition with a clear action
  // (Finance verifies, or an administrator approves), not an emergency: amber,
  // titled and reasoned, and the words carry it.
  if (open && input.advanceBelowLabel) {
    items.push({
      key: 'advance_below', label: input.advanceBelowLabel, tone: 'amber',
      ...(input.advanceBelowParts ?? {}),
    })
  }
  // READY AGAIN, STILL HELD: nothing blocks it any more, but nobody has put it
  // back into production yet. Amber, and said, so the button beside the strip
  // is not the only clue.
  if (open && !input.advanceBelowLabel && input.advanceRealignLabel) {
    items.push({ key: 'advance_realign', label: input.advanceRealignLabel, tone: 'amber', ...(input.advanceRealignParts ?? {}) })
  }
  // ONE LINE ABOUT PRODUCTION. On an Order with an operations handoff the
  // alignment IS the handoff decision (20261229000000), so the handoff item
  // below says it in the words that name the version; "Production not
  // aligned" is kept for the legacy Order that has no handoff.
  // …and not a second time when the advance item already speaks for the
  // production state of this Order (held, or blocked below 40%; review N2).
  if (open && !input.productionAligned && !input.operationsReview
      && !input.advanceBelowLabel && !input.advanceRealignLabel) {
    items.push({ key: 'production', label: 'Production not aligned', tone: 'amber' })
  }
  if (open && !input.hasSalesperson) {
    items.push({ key: 'salesperson', label: 'Salesperson not set', tone: 'amber' })
  }
  if (open && !input.hasDueDate) {
    items.push({ key: 'due_date', label: 'Due date not set', tone: 'amber' })
  }
  // THESE THREE ARE NOW REQUIRED AT CONVERSION (20261201000000), so a new Order
  // cannot arrive missing one. They remain listed because the Orders that
  // predate that rule legitimately do, and their gaps are still real.
  if (open && !input.hasLeadSource) {
    items.push({ key: 'lead_source', label: 'Lead source not set', tone: 'amber' })
  }
  if (input.pendingPiRevision) {
    items.push({
      key: 'pi_revision', label: 'Revised PI awaiting decision', tone: 'blue',
      title: 'PI modified', detail: 'A revised PI was uploaded and is waiting for a decision.',
    })
  }
  // A PENDING REVIEW OUTLIVES DISPATCH. decide_order_operations_handoff()
  // refuses only a CANCELLED Order, and the review queue, the dashboard count
  // and reviewer reassignment all treat a dispatched Order's undecided version
  // as live work — so the strip names it until the Order is cancelled, not
  // until it is closed. ONE item says it (owner, 14 Dec 2026): what changed,
  // when and by whom is drawn under it; the ERP status is not touched by it.
  if (input.status !== 'cancelled' && input.operationsReview) {
    const r = input.operationsReview
    if (r.unassigned) {
      items.push({ key: 'operations_unassigned', label: 'No operations reviewer assigned', tone: 'amber' })
    }
    const round = r.round && r.round >= 2 ? ` · Round ${r.round}` : ''
    items.push({
      key: 'operations_review',
      label: (r.returned
        ? SALES_RETURN_TITLE[r.returned](r.versionNumber)
        : r.status === 'clarification_needed'
          ? `PI V${r.versionNumber} flagged by operations: clarification needed`
          : `PI V${r.versionNumber} awaiting operations review`) + round,
      tone: r.returned ? 'amber' : r.status === 'clarification_needed' ? 'red' : 'amber',
      title: (r.returned
        ? SALES_RETURN_TITLE[r.returned](r.versionNumber)
        : r.status === 'clarification_needed'
          ? (r.replied
            ? `PI V${r.versionNumber} flagged by operations: Sales replied, waiting for the approver`
            : `PI V${r.versionNumber} flagged by operations`)
          : `PI V${r.versionNumber} awaiting operations review`) + round,
      // With Sales, what they must do comes first; Operations' reason stays after it.
      detail: [
        r.returned ? SALES_RETURN_INSTRUCTION[r.returned] : null,
        r.status === 'clarification_needed'
          ? (r.reasonLine ?? 'Operations needs a clarification before it can accept this PI.')
          // A resubmitted version carries the answer to Operations' objection.
          : (r.reasonLine ?? r.sharedLine ?? 'Operations has not accepted this PI version yet.'),
      ].filter(Boolean).join(' '),
      ...(r.sentBack ? { sent: r.sentBack } : {}),
    })
  }
  if (input.pendingChangeRequests > 0) {
    items.push({
      key: 'change_requests',
      label: `${plural(input.pendingChangeRequests, 'change request')} awaiting review`,
      tone: 'amber',
    })
  }
  if (open && input.documentsFailed) {
    items.push({ key: 'documents_failed', label: 'Document generation failed', tone: 'amber' })
  }
  if (open && input.documentsOutdated && !input.documentsFailed) {
    items.push({ key: 'documents_outdated', label: 'Order documents are not current', tone: 'amber' })
  }
  if (input.awaitingVerificationCount > 0) {
    items.push({
      key: 'awaiting_verification',
      label: `${plural(input.awaitingVerificationCount, 'payment')} awaiting Finance verification`,
      tone: 'amber',
    })
  }
  return items
}

export function attentionHeading(count: number): string {
  return count === 1 ? '1 item needs attention' : `${count} items need attention`
}

/** What the strip is called to a screen reader: the item itself when there is one, the count otherwise. */
export function attentionAriaLabel(items: readonly OrderAttentionItem[]): string {
  return items.length === 1 ? (items[0].title ?? items[0].label) : attentionHeading(items.length)
}

// ── The Order Summary panel ───────────────────────────────────────────────────
//
// SIX FACTS, ONE PANEL. Who the Order is for, where it goes, the three dates
// that matter and what the products come to. A reader who has just learned
// WHICH Order this is (the command header) needs exactly these before anything
// else on the screen means much.
//
// NOTHING HERE READS THE DATABASE AND NOTHING HERE FORMATS. Every value arrives
// already formatted by the page's own date and money helpers, or as null. A
// null becomes the restrained `Not available` wording and is marked `missing`
// so the panel can mute it — it NEVER becomes a different date, a zero, or an
// em dash that reads as a broken field.
//
// WHO RAISED IT IS NOT HERE. It is a display removal only: orders.requested_by
// and every audit trail that names it are untouched, and the activity trail
// still says who did what.

export type OrderSummaryFieldKey =
  | 'client' | 'location' | 'confirm_date' | 'upload_date' | 'due_date' | 'product_value'

export type OrderSummaryField = {
  key: OrderSummaryFieldKey
  label: string
  /** Already formatted by the caller, or the `Not available` wording. */
  value: string
  /** True when the record genuinely has none. Drawn quietly, never as an alarm. */
  missing: boolean
  /** A name and a place need room; a date and an amount do not. */
  wide: boolean
  /** A quieter second line, or null. */
  detail: string | null
  tone: WorkspaceTone
}

export type OrderSummaryInput = {
  /** orders.client_name — the authoritative saved client name. */
  clientName: string | null
  /**
   * The saved location this page already treats as authoritative: the approved
   * PI's own `client_city`, which is what the client card labels `Location`.
   * NEVER assembled out of a billing or shipping address.
   */
  location: string | null
  /** orders.confirm_date, already formatted. */
  confirmDate: string | null
  /**
   * When the LATEST APPROVED PI was uploaded — order_pi_versions.uploaded_at of
   * the approved version, already formatted.
   *
   * IT IS NOT THE ORDER'S CREATION DATE, not the draft's, and not the
   * confirmation date. Those are three different moments and substituting one
   * for another here would be a lie told in a field somebody plans against.
   */
  uploadDate: string | null
  /** orders.due_date, already formatted. */
  dueDate: string | null
  /** The page's existing overdue rule, already evaluated. */
  isOverdue: boolean
  /**
   * orders.total_product_value, already formatted — the product subtotal
   * BEFORE any commercial adjustment. The Commercial section states the
   * adjustments and the final Order value; this states only the starting one.
   */
  totalProductValue: string | null
  /** Said beside it — PRODUCT_VALUE_BEFORE_DISCOUNT_DETAIL when it is the pre-discount figure. */
  totalProductValueDetail?: string | null
}

/** What a field says when the record genuinely has no value for it. */
export const SUMMARY_NOT_AVAILABLE = 'Not available'

export const SUMMARY_FIELD_LABEL: Record<OrderSummaryFieldKey, string> = {
  client:        'Client name',
  location:      'Location',
  confirm_date:  'Confirm date',
  upload_date:   'Upload date',
  due_date:      'Due date',
  product_value: 'Total product value',
}

/** The two fields that hold prose and get the extra width for it. */
const WIDE_FIELDS: readonly OrderSummaryFieldKey[] = ['client', 'location']

function field(
  key: OrderSummaryFieldKey,
  value: string | null,
  extra: { detail?: string | null; tone?: WorkspaceTone } = {},
): OrderSummaryField {
  const present = value !== null && value.trim() !== ''
  return {
    key,
    label: SUMMARY_FIELD_LABEL[key],
    value: present ? value.trim() : SUMMARY_NOT_AVAILABLE,
    missing: !present,
    wide: WIDE_FIELDS.includes(key),
    detail: present ? (extra.detail ?? null) : null,
    tone: present ? (extra.tone ?? 'neutral') : 'neutral',
  }
}

/**
 * The six fields, always all six and always in this order.
 *
 * A MISSING FIELD IS STILL DRAWN. Hiding it would leave a reader unable to tell
 * "this Order has no due date" from "this screen does not show due dates", and
 * the first of those is something somebody can go and fix.
 */
/** Beside an Order's product value that is still the figure BEFORE its PI's discount. */
export const PRODUCT_VALUE_BEFORE_DISCOUNT_DETAIL = 'Before discount'

/**
 * THE ORDER'S "TOTAL PRODUCT VALUE", ON THE SAME MEANING AS THE PI'S.
 *
 * On the PI Draft and in the Create Confirmed Order dialog, Product value is the
 * products AFTER the discount (subtotal_after_discount). orders.total_product_value
 * is the PI's GROSS by construction — approve_order_submission copies
 * gross_product_amount into it, a revised PI compares against the gross, and an
 * amendment edits it as a gross — so printing it as-is under the same caption
 * put ₹5,00,000 on the Order beside ₹4,75,000 on its PI.
 *
 * NOTHING IS COMPUTED AND NOTHING STORED CHANGES:
 *   - the Order still carries its PI's gross and the PI states a subtotal: the
 *     PI's own stored subtotal is the Order's product value;
 *   - the Order's figure was amended away from its PI's gross while the PI has a
 *     discount: the Order's own figure, said to be before the discount;
 *   - no discount, no PI, or a PI figure missing: the Order's own figure, as it was.
 */
export function orderProductValue(input: {
  /** orders.total_product_value. */
  stored: number | null
  /** The approved PI's stored figures, or null when there is no PI read. */
  pi: { gross: number | null; discount: number | null; subtotal: number | null } | null
}): { amount: number | null; detail: string | null } {
  const { stored, pi } = input
  const discounted = !!pi && pi.discount !== null && Number.isFinite(pi.discount) && pi.discount !== 0
  if (!discounted || stored === null) return { amount: stored, detail: null }
  if (pi!.gross !== null && stored === pi!.gross && pi!.subtotal !== null) return { amount: pi!.subtotal, detail: null }
  return { amount: stored, detail: PRODUCT_VALUE_BEFORE_DISCOUNT_DETAIL }
}

export function orderSummaryFields(input: OrderSummaryInput): OrderSummaryField[] {
  return [
    field('client', input.clientName),
    field('location', input.location),
    field('confirm_date', input.confirmDate),
    field('upload_date', input.uploadDate),
    // The one field that carries a warning: a due date that has passed on an
    // Order still being worked. The rule itself is the page's, unchanged.
    field('due_date', input.dueDate, {
      detail: input.isOverdue ? 'Overdue' : null,
      tone: input.isOverdue ? 'red' : 'neutral',
    }),
    field('product_value', input.totalProductValue, { detail: input.totalProductValueDetail ?? null, tone: 'neutral' }),
  ]
}

// ── Record information ────────────────────────────────────────────────────────
//
// WHO IS CARRYING THIS ORDER, AND WHERE IT STANDS IN PRODUCTION.
//
// These three were in the identity band before the summary panel replaced it.
// They are NOT in the panel: that answers who the Order is for, where it goes,
// when it happens and what the products come to, and a reader asking those six
// questions is not at that moment asking who the salesperson is. But they are
// three real operational facts, the attention strip still raises a gap in each,
// and a reader who is told "Salesperson not set" must be able to see the field
// that is not set. So they keep a quiet block lower down, in Record
// information, which is where the page has always put a fact worth having but
// not worth leading with.
//
// EVERY VALUE, LABEL AND TONE IS THE ONE THE BAND USED. Same columns, same
// wording, same gap rules — this is a move, not a redesign, and nothing here
// resolves anything the page did not already resolve.

export type OrderRecordFactKey = 'salesperson' | 'lead_source' | 'production'

export type OrderRecordFact = {
  key: OrderRecordFactKey
  label: string
  value: string
  /** A quieter second line — the production alignment's own, or null. */
  detail: string | null
  tone: WorkspaceTone
}

export type OrderRecordFactsInput = {
  status: string
  /** orders.assigned_to's name, or null. */
  salespersonName: string | null
  /** Already labelled by leadSourceLabel, or null. */
  leadSource: string | null
  productionAligned: boolean
  productionLabel: string
  /** "Aligned by X · date", or null. */
  productionLine: string | null
}

export const SUMMARY_NOT_SET = 'Not set'
export const SUMMARY_UNASSIGNED = 'Not assigned'

/**
 * The three, always all three and always in this order.
 *
 * A gap on an OPEN Order is amber; the same gap on a dispatched or cancelled
 * one is neutral, because nothing is waiting on it any more. That rule is the
 * band's, unchanged.
 */
export function orderRecordFacts(input: OrderRecordFactsInput): OrderRecordFact[] {
  const gapTone: WorkspaceTone = isOrderClosed(input.status) ? 'neutral' : 'amber'

  return [
    input.salespersonName
      ? { key: 'salesperson', label: 'Salesperson', value: input.salespersonName, detail: null, tone: 'neutral' }
      : { key: 'salesperson', label: 'Salesperson', value: SUMMARY_UNASSIGNED, detail: null, tone: gapTone },
    input.leadSource
      ? { key: 'lead_source', label: 'Lead source', value: input.leadSource, detail: null, tone: 'neutral' }
      : { key: 'lead_source', label: 'Lead source', value: SUMMARY_NOT_SET, detail: null, tone: gapTone },
    {
      key: 'production', label: 'Production',
      value: input.productionLabel,
      detail: input.productionLine,
      tone: input.productionAligned ? 'green' : gapTone,
    },
  ]
}


// ── The top summary, as three groups ──────────────────────────────────────────
//
// THREE QUESTIONS, IN THE ORDER A READER ASKS THEM. Who the client is and what
// the order is worth; who owns the sale and whether production has been
// aligned; and the dates. The band used to answer the first and third together
// in one flat row of six, with the second stranded in its own block below the
// payment section — so a reader told "Production not aligned" had to scroll
// past the money to find the field that said so.
//
// IT COMPOSES, IT DOES NOT RESOLVE. Every value here is already decided:
// orderSummaryFields built the six, orderRecordFacts built the three, and both
// keep their own wording, their own `Not available` / `Not set` conventions and
// their own gap tones. This only says which group each one belongs to. The one
// field that is new to the panel is the client's contact number, and that
// arrives resolved by the same builder the PI card uses.
//
// AN UNALIGNED ORDER SHOWS NO ALIGNMENT METADATA. `line` is
// describeProductionAlignment's, which is null unless the Order is aligned AND
// carries a timestamp — so there is never an empty "aligned by" or "aligned on"
// row to read past.

export type OrderSummaryGroupKey = 'client' | 'sales' | 'dates'

export const SUMMARY_GROUP_TITLE: Record<OrderSummaryGroupKey, string> = {
  client: 'Client and value',
  sales:  'Sales and production',
  dates:  'Important dates',
}

/** The client's own number. The PI card's word for it, so one thing keeps one
 *  name across the two screens that print it. */
export const ORDER_CONTACT_LABEL = 'Contact'

/**
 * THE CLIENT'S OWN ROW LABEL.
 *
 * The name used to be the group's oversized primary text, captioned by nothing.
 * It is a label/value row like the three beside it now, and a row needs a label.
 * `Client`, not the field builder's `Client name`: every row in this group is
 * about the client, and the extra word only lengthens the column.
 */
export const ORDER_CLIENT_LABEL = 'Client'

/** The link that opens the client's billing and shipping details. */
export const ORDER_ADDRESSES_LINK = 'Shipping and billing details'

/** The production alignment's own row label, above the badge that states it. */
export const ORDER_PRODUCTION_LABEL = 'Production'

/** A label/value pair as the groups draw them — the shape both builders above
 *  already produce, narrowed to what a row needs. */
export type OrderFactRow = {
  key: string
  label: string
  value: string
  /** True when the record genuinely has none. Drawn quietly, never as an alarm. */
  missing: boolean
  detail: string | null
  tone: WorkspaceTone
  /**
   * A row whose value carries slightly more weight than the rows around it.
   *
   * THE ONE ROW THAT USES IT is the total product value, which lost its tinted
   * panel so the group could be a plain column of label/value rows. It is a
   * half-step in weight, not a second heading: the panel already has three
   * headings and a fourth voice inside a group would undo the hierarchy the
   * headings establish.
   */
  emphasis?: boolean
}

export type OrderSummaryView = {
  client: {
    /** Client, contact, location — always all three. */
    rows: OrderFactRow[]
  }
  sales: {
    production: {
      label: string
      tone: WorkspaceTone
      aligned: boolean
      /** One short current-state line, or null when the page has none. */
      line: string | null
    }
    /** The lead source, then the salesperson. Production leads them as a badge. */
    rows: OrderFactRow[]
  }
  /** Confirm date, upload date, due date — always all three, in that order. */
  dates: OrderFactRow[]
}

const asRow = (f: OrderSummaryField): OrderFactRow => ({
  key: f.key, label: f.label, value: f.value, missing: f.missing, detail: f.detail, tone: f.tone,
})

/** A record fact as a row. These carry their own absent wording (`Not set`,
 *  `Not assigned`) and are never `missing` in the panel's sense. */
const factRow = (f: OrderRecordFact): OrderFactRow => ({
  key: f.key, label: f.label, value: f.value, missing: false, detail: f.detail, tone: f.tone,
})

/**
 * The three groups, from the two builders' own output.
 *
 * A field this cannot find is not invented: the summary builder always emits
 * all six and the facts builder always emits all three, so every lookup below
 * is total. The fallbacks exist so a caller that hands over a short list gets a
 * quiet gap rather than a crash.
 */
export function orderSummaryView(input: {
  /** orderSummaryFields' six, unchanged. */
  fields: readonly OrderSummaryField[]
  /** orderRecordFacts' three, unchanged. */
  facts: readonly OrderRecordFact[]
  /** The client's own number as the PI card prints it, or null. */
  clientContact: string | null
  productionAligned: boolean
  /** Retained for callers; the summary line is drawn whenever one is given. */
  productionHeld?: boolean
}): OrderSummaryView {
  const byKey = (key: OrderSummaryFieldKey): OrderSummaryField | null =>
    input.fields.find(f => f.key === key) ?? null
  const factByKey = (key: OrderRecordFactKey): OrderRecordFact | null =>
    input.facts.find(f => f.key === key) ?? null

  const client = byKey('client')
  const location = byKey('location')
  const production = factByKey('production')

  const contact = (input.clientContact ?? '').trim()

  return {
    client: {
      rows: [
        // THE NAME IS A ROW NOW, not the group's oversized primary text. It
        // keeps its own value, its own `missing` answer and its own wrapping;
        // only its label and its weight changed.
        client
          ? { ...asRow(client), label: ORDER_CLIENT_LABEL }
          : {
              key: 'client', label: ORDER_CLIENT_LABEL, value: SUMMARY_NOT_AVAILABLE,
              missing: true, detail: null, tone: 'neutral' as WorkspaceTone,
            },
        {
          key: 'contact',
          label: ORDER_CONTACT_LABEL,
          value: contact === '' ? SUMMARY_NOT_AVAILABLE : contact,
          missing: contact === '',
          detail: null,
          tone: 'neutral',
        },
        location ? asRow(location) : {
          key: 'location', label: SUMMARY_FIELD_LABEL.location, value: SUMMARY_NOT_AVAILABLE,
          missing: true, detail: null, tone: 'neutral' as WorkspaceTone,
        },
        // THE TOTAL PRODUCT VALUE IS NOT HERE (owner, 2026-10-21). The group's
        // last line is now a link to the shipping and billing details dialog
        // (ORDER_ADDRESSES_LINK, drawn by the panel). The value is still in the
        // Commercial breakdown and on the Orders list; only this row went.
      ],
    },
    sales: {
      production: {
        label: production?.value ?? SUMMARY_NOT_AVAILABLE,
        tone: production?.tone ?? 'neutral',
        aligned: input.productionAligned,
        // ONE SHORT CURRENT-STATE LINE ("Awaiting production alignment.", "On
        // hold: ...", or who aligned it). The page hands over the handoff's
        // summary, not its history; the history is in Activity and PI history.
        line: production?.detail ?? null,
      },
      rows: [
        factByKey('lead_source'),
        factByKey('salesperson'),
      ].filter((f): f is OrderRecordFact => f !== null).map(factRow),
    },
    dates: (['confirm_date', 'upload_date', 'due_date'] as OrderSummaryFieldKey[])
      .map(byKey)
      .filter((f): f is OrderSummaryField => f !== null)
      .map(asRow),
  }
}
// ── The header actions ────────────────────────────────────────────────────────

export type OrderHeaderActionKey =
  | 'align'
  | 'unalign'
  | 'amend'
  | 'request_change'
  | 'request_cancel'
  | 'review_change_request'
  | 'withdraw_acceptance'
  | 'cleanup'
  | 'change_number'
  | 'delete_order'

export type OrderActionLayout = {
  /** The one filled button, or null when nothing on this Order is the obvious next move. */
  primary: OrderHeaderActionKey | null
  /** Labelled, quiet buttons beside it. */
  secondary: OrderHeaderActionKey[]
  /** Behind the "more" control: rare, admin-only or destructive paths. */
  overflow: OrderHeaderActionKey[]
}

export type OrderActionInput = {
  /** What the production control offers this reader, if anything. */
  alignAction: 'align' | 'unalign' | null
  canAmend: boolean
  canRequest: boolean
  /** This reader may review, and at least one request is pending. */
  canReviewChangeRequests: boolean
  canCleanUp: boolean
  /** An administrator, not previewing: may give this Order a different number (20270502000000). */
  canChangeOrderNumber?: boolean
  /** An administrator, not previewing: may permanently delete this Order (20270317000000). */
  canDeleteOrder?: boolean
  /**
   * The assigned operations reviewer may withdraw the acceptance of the PI
   * version in force. Optional: an Order with no handoff has nothing to withdraw.
   */
  canWithdrawAcceptance?: boolean
}

/**
 * ONE PRIMARY ACTION. Aligning an unaligned Order for production is the move
 * this screen exists to prompt, so it is primary whenever it is offered.
 * Otherwise a pending change request the reader may decide is the next thing.
 * Otherwise nothing is filled: every remaining control is an ordinary edit.
 *
 * Removing an alignment, withdrawing an operations acceptance, requesting a
 * cancellation and the testing-phase cleanup route are rare, and none of them may compete with the everyday
 * controls, so they sit behind the overflow. Nothing is dropped.
 */
export function arrangeOrderActions(input: OrderActionInput): OrderActionLayout {
  const primary: OrderHeaderActionKey | null =
    input.alignAction === 'align' ? 'align'
    : input.canReviewChangeRequests ? 'review_change_request'
    : null

  const secondary: OrderHeaderActionKey[] = []
  if (input.canAmend) secondary.push('amend')
  if (input.canRequest) secondary.push('request_change')
  if (input.canReviewChangeRequests && primary !== 'review_change_request') secondary.push('review_change_request')

  const overflow: OrderHeaderActionKey[] = []
  if (input.alignAction === 'unalign') overflow.push('unalign')
  if (input.canWithdrawAcceptance) overflow.push('withdraw_acceptance')
  if (input.canRequest) overflow.push('request_cancel')
  if (input.canCleanUp) overflow.push('cleanup')
  if (input.canChangeOrderNumber) overflow.push('change_number')
  // Last, and only ever in the overflow: the one action that cannot be undone.
  if (input.canDeleteOrder) overflow.push('delete_order')

  return { primary, secondary, overflow }
}

// ── The activity trail ────────────────────────────────────────────────────────

/** How many events the trail shows before it asks to be expanded. */
export const ACTIVITY_PREVIEW_COUNT = 5

/**
 * How many of `total` events are on screen. A trail of five or fewer is shown
 * whole and offers no control; a longer one shows the latest five until it is
 * expanded. Nothing is ever dropped — `hidden` is what the control promises.
 */
export function activityWindow(total: number, expanded: boolean): { shown: number; hidden: number } {
  if (expanded || total <= ACTIVITY_PREVIEW_COUNT) return { shown: total, hidden: 0 }
  return { shown: ACTIVITY_PREVIEW_COUNT, hidden: total - ACTIVITY_PREVIEW_COUNT }
}

export function activityToggleLabel(total: number, expanded: boolean): string {
  return expanded
    ? `Show latest ${ACTIVITY_PREVIEW_COUNT}`
    : `View all ${total} events`
}

// ── The quiet metadata line ───────────────────────────────────────────────────

/**
 * 'today' or 'yesterday' when the instant falls on that calendar day in the
 * viewer's own timezone; null otherwise, so the caller prints the date.
 */
export function relativeDayLabel(iso: string | null | undefined, now: Date = new Date()): 'today' | 'yesterday' | null {
  if (!iso) return null
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return null
  const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((dayOf(now) - dayOf(then)) / 86_400_000)
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  return null
}
