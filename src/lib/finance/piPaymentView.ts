// ── PI payment card — the pure half ───────────────────────────────────────────
//
// Everything the payment card decides that is NOT a database question: what a
// stored payment status is CALLED, what the summary tiles read, whether the Add
// Payment control is offered, and whether a form submission is allowed to leave
// the browser.
//
// Nothing here touches Supabase, permissions or money arithmetic. The TOTALS are
// computed in the database by pi_submission_payment_summary() in numeric — a
// percentage of a grand total is an eligibility figure, and eligibility figures
// must never pass through binary floating point. This module only formats what
// the database already decided, and the tests assert exactly that: no total is
// recomputed here.

// ── Status vocabulary ─────────────────────────────────────────────────────────
//
// The database has five payment statuses and gains none in this phase.
// `pending_approval` IS "Awaiting Verification" — the product's words for the
// state the column has always described. This map is the only place the two
// vocabularies meet, so a screen can never invent a third.
//
// The two approved statuses both read simply "Verified": the difference between
// them is whether the money is attached to a Confirmed Order, which is a Finance
// concern and says nothing to somebody looking at their own PI.

import {
  PAYMENT_MODES,
  paymentModeLabel as sharedPaymentModeLabel,
  type PaymentMode,
} from './paymentEntry'
import { isTrackedPaymentMode } from './cashJourney'
import { canVerifyPayment } from '@/app/finance/paymentRouting'
import { formatInr } from '@/lib/pi/previewView'
import {
  SUBMISSION_KEY_REUSED_MESSAGE,
  SUBMISSION_OUTCOME_UNKNOWN,
  isAmbiguousFailure,
} from '@/lib/finance/submissionAttempt'
import { PAYMENT_STATUS_WORD } from '@/lib/finance/paymentWords'
import { formatActivityTimestamp } from '@/lib/ui'

// THE FOUR WORDS every screen uses (lib/finance/paymentWords.ts, 2026-10-29).
export const PI_PAYMENT_STATUS_LABEL: Record<string, string> = PAYMENT_STATUS_WORD

export type PiPaymentTone = 'amber' | 'blue' | 'red' | 'green' | 'neutral'

// Matches the existing Finance status conventions: money confirmed is green,
// money waiting is amber, a question back to the submitter is blue, a refusal is
// red.
export const PI_PAYMENT_STATUS_TONE: Record<string, PiPaymentTone> = {
  pending_approval:    'amber',
  needs_clarification: 'blue',
  rejected:            'red',
  approved_unlinked:   'green',
  approved_linked:     'green',
}

export function piPaymentStatusLabel(status: string | null | undefined): string {
  if (!status) return '—'
  // An unrecognised status says what it is rather than being relabelled as
  // something friendlier that might be untrue.
  return PI_PAYMENT_STATUS_LABEL[status] ?? status
}

export function piPaymentStatusTone(status: string | null | undefined): PiPaymentTone {
  if (!status) return 'neutral'
  return PI_PAYMENT_STATUS_TONE[status] ?? 'neutral'
}

/**
 * Whether a row still counts as money the business is waiting on. Mirrors the
 * database's unverified branch exactly (pending_approval | needs_clarification)
 * — stated here only so a list can style a row, never to compute a total.
 */
export function isAwaitingVerification(status: string | null | undefined): boolean {
  return status === 'pending_approval' || status === 'needs_clarification'
}

/** Verified money: Finance's two approved statuses. */
export function isConfirmedPayment(status: string | null | undefined): boolean {
  return status === 'approved_unlinked' || status === 'approved_linked'
}

/**
 * A payment an administrator may correct from a payments popup: still with
 * Finance (edit_payment_request) or already confirmed (Finance's own confirmed
 * edit). A rejected payment is neither; there is nothing live to correct.
 */
export function isCorrectablePayment(status: string | null | undefined): boolean {
  return isAwaitingVerification(status) || isConfirmedPayment(status)
}

// ── The summary the card shows ────────────────────────────────────────────────
//
// A direct projection of the RPC's result. Every figure arrives as a string
// (numeric crosses the wire as a string, deliberately — see the note on parsing
// below) and is kept as a string for display.

export type PiPaymentSummaryRow = {
  allocation_id: string
  allocation_status: 'active' | 'reversed' | string
  allocated_amount: string | number
  /** On an export PI (20271095000000): the bank's rate, and what the payment counts for in the PI's stored rupees. */
  usd_rate?: string | number | null
  counted_amount?: string | number | null
  payment_id: string
  request_number: string | null
  /** The Payment ID (P-AA-0021), from 20270505000000. Optional so an older summary still types. */
  human_payment_id?: string | null
  amount: string | number
  payment_date: string | null
  payment_mode: string | null
  reference: string | null
  remarks: string | null
  status: string
  is_verified: boolean
  admin_note: string | null
  entered_by: string | null
  verified_by: string | null
  created_at: string | null
  verified_at: string | null
  rejected_at: string | null
  proof_count: number
  can_view_proof: boolean
}

export type PiPaymentSummary = {
  submission_id: string
  /** order_submissions.status, so the card can read the position in context. */
  submission_status?: string | null
  grand_total: string | number | null
  /**
   * The Total before GST, and the BASE every percentage and requirement below is
   * taken of (20270227000000, advanceFormula.ts). Null when the PI states none —
   * in which case the percentages are null too and nothing is "met".
   */
  total_before_gst?: string | number | null
  advance_base?: string | number | null
  verified_amount: string | number
  unverified_amount: string | number
  /**
   * verified + awaiting verification, summed by the database (20261119000000).
   * The figure the SUBMISSION rule reads; it gates no Order. Optional so a
   * summary produced before the migration still types.
   */
  attached_amount?: string | number | null
  /** The rupees received, as the bank gave them; differs from attached_amount only on an export PI. */
  attached_rupees?: string | number | null
  usd_rate?: string | number | null
  verified_percent: string | number | null
  unverified_percent: string | number | null
  attached_percent?: string | number | null
  /** Whether attached payment reaches the requirement. Server-decided. */
  attached_meets_standard?: boolean | null
  /** How much MORE attached payment the submission rule would need. */
  needed_attached_for_submission?: string | number | null
  /** attached_met | attached_partial | no_payment — see paymentGate.ts. */
  submission_position?: string | null
  /** The verified-or-approved-exception answer the Order gate would give now. */
  order_gate_cleared?: boolean | null
  /** Whether the PI ITSELF has been approved against the current submission. */
  pi_approved?: boolean | null
  pi_approved_at?: string | null
  pi_approved_by?: string | null
  pi_approved_by_name?: string | null
  /**
   * How much MORE verified payment is needed, rounded UP to whole paise by the
   * database so the figure shown is always one that actually closes the gate.
   */
  needed_for_standard: string | number | null
  /** The exact 40% figure the gate compares against. */
  required_payment?: string | number | null
  /** Whether verified payment already satisfies the requirement. */
  meets_standard?: boolean | null
  /**
   * Where this PI stands, resolved by the database in the same order
   * approve_order_submission() resolves it. One of the six PaymentPosition
   * codes; never re-derived in the browser.
   */
  approval_position?: string | null
  pending_balance: string | number | null
  standard_percent: string | number
  /**
   * The reduced-payment exception's state: pending | approved | rejected.
   *
   * The RPC also returns the submission's route, and this type deliberately does
   * NOT carry it: the route is named after the pre-Phase-3 declared-advance
   * column, and a payment view that read a declaration would be one step from
   * showing it. The POSITION above is the answer this card needs.
   */
  exception_status?: string | null
  /**
   * Whether an APPROVED exception is still an approval of THIS PI — the same
   * total, the same workbook and the same agreed terms it was decided against.
   * False for a decision taken before Phase 3, which recorded no basis.
   */
  exception_current?: boolean | null
  exception_reason?: string | null
  exception_rejection_reason?: string | null
  /** The agreed commercial terms, as plain text. Never parsed. */
  payment_terms?: string | null
  billing_terms?: string | null
  can_view_all_finance: boolean
  payments: PiPaymentSummaryRow[]
}

/**
 * A money figure for display. Never arithmetic: the value is already correct and
 * the only job here is to render it.
 *
 * `numeric` arrives from PostgREST as a STRING precisely so it is not rounded by
 * JSON's double. Number() is applied only at the formatting boundary, where the
 * value is about to become pixels and can no longer feed a decision.
 */
export function formatMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return '—'
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/**
 * A percentage for display. NULL means "not computable" — a PI with no stored
 * grand total — and is shown as a dash rather than as 0%, which would read as
 * "nothing received".
 */
export function formatPercent(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return '—'
  return `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`
}

export type PiPaymentTile = { key: string; label: string; value: string; hint?: string }

/**
 * The six tiles, in the confirmed order. Read straight off the RPC result — no
 * total is recomputed here, which the tests assert by feeding deliberately
 * inconsistent figures and requiring them to survive unchanged.
 *
 * DECLARED ADVANCE IS NOT AMONG THEM, and cannot be: the summary type has no
 * field for it and the RPC returns none. What a client agreed to pay is not
 * money that arrived.
 */
export function piPaymentTiles(summary: PiPaymentSummary | null): PiPaymentTile[] {
  if (!summary) return []
  const standard = summary.standard_percent ?? 40
  const tiles: PiPaymentTile[] = [
    // THE GRAND TOTAL LEADS, because every other figure on the card is a part of
    // it and a reader who cannot see the whole cannot judge the parts.
    { key: 'base',       label: 'Total before GST',      value: formatMoney(summary.advance_base ?? summary.total_before_gst),
      hint: 'the base for the advance' },
    { key: 'grand',      label: 'Grand total',           value: formatMoney(summary.grand_total) },
    { key: 'verified',   label: 'Verified payment',      value: formatMoney(summary.verified_amount) },
    { key: 'unverified', label: 'Waiting for Finance', value: formatMoney(summary.unverified_amount) },
    { key: 'percent',    label: 'Verified payment %',    value: formatPercent(summary.verified_percent),
      hint: 'of Total before GST, verified only' },
    { key: 'needed',     label: 'Needed for approval',   value: formatMoney(summary.needed_for_standard),
      hint: `to reach the standard ${standard}%` },
    { key: 'balance',    label: 'Pending balance',       value: formatMoney(summary.pending_balance) },
  ]
  // THE ATTACHED PAIR, when the server reports it (20261119000000). What
  // management is shown as "appears to have been received" — verified plus
  // awaiting verification — beside the verified figures, never in place of them.
  if (summary.attached_amount !== undefined && summary.attached_amount !== null) {
    tiles.push({ key: 'attached', label: 'Total attached payment',
      value: formatMoney(summary.attached_amount), hint: 'verified + awaiting verification' })
    tiles.push({ key: 'attached_percent', label: 'Total attached %',
      value: formatPercent(summary.attached_percent), hint: 'of Total before GST, attached' })
  }
  return tiles
}

export type PiPaymentTermLine = { key: 'payment_terms'; label: string; value: string }

/**
 * The agreed commercial terms, when there are any.
 *
 * ABSENT RATHER THAN EMPTY. A PI that agreed no terms prints no rows at all,
 * because "Payment terms —" reads as a field somebody forgot rather than as a
 * question nobody was asked. Plain text, rendered exactly as it was typed: this
 * is not a schedule and nothing here parses it. Billing terms are not shown:
 * Billing percentage is the one billing instruction. The summary still carries
 * the stored value; it is simply not drawn.
 */
export function piPaymentTermLines(summary: PiPaymentSummary | null): PiPaymentTermLine[] {
  if (!summary) return []
  const lines: PiPaymentTermLine[] = []
  const payment = (summary.payment_terms ?? '').trim()
  if (payment !== '') lines.push({ key: 'payment_terms', label: 'Payment terms', value: payment })
  return lines
}

// ── One payment, as the PI screen lists it ────────────────────────────────────
//
// FORMATS AND DECIDES WHAT TO DRAW; COMPUTES NO MONEY. The allocated amount is
// the figure that counts against this PI. The payment's own amount is shown
// beside it only when the two differ — the one piece of allocation context a
// reader needs — and the two are compared as displayed strings, not subtracted.

/** A stored payment date, for display. */
export function formatPaymentDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

/** A stored moment (recorded, verified, rejected), for display: "24 Oct 2026, 5:49 PM". */
export function formatPaymentMoment(iso: string | null | undefined): string | null {
  if (!iso) return null
  if (Number.isNaN(new Date(iso).getTime())) return null
  return formatActivityTimestamp(iso)
}

const displayMoney = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined || value === '') return '—'
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? formatInr(n) : '—'
}

export type PiPaymentRowView = {
  key: string
  paymentId: string
  /**
   * What the row is called: the Payment ID (P-AA-0021), the name Finance uses
   * for a payment everywhere. The request number only when the summary came
   * from a database without 20270505000000.
   */
  humanPaymentId: string
  date: string
  mode: string
  /** PNB, Paytm or Canara, not reversed: its cash journey is shown on the row (20270413000000). */
  tracksCash: boolean
  reference: string | null
  /** Allocated to this PI. */
  amount: string
  /** The whole payment, only when it differs from the allocation. */
  paymentAmount: string | null
  /** The stored status, for the tracker (components/finance/PaymentTracker). */
  status: string
  statusLabel: string
  statusTone: PiPaymentTone
  /** A reversed allocation is history: shown, and visibly not counting. */
  reversed: boolean
  recordedBy: string | null
  /** When it was typed in (created_at), or null. */
  recordedAt: string | null
  /**
   * Who verified it and when (approved_by, approved_at), only on a verified
   * payment. Null on any other, and on a verified one whose record names nobody.
   */
  verifiedBy: string | null
  verifiedAt: string | null
  /** When Finance rejected it, only on a rejected payment. */
  rejectedAt: string | null
  /** The remarks typed when the payment was recorded, or null. */
  remarks: string | null
  note: { heading: string; text: string; rejected: boolean } | null
  canOpenProof: boolean
  /**
   * Whether Approve and Reject are DRAWN on this row: the shared Finance rule —
   * pending_approval and the approval authority — on an allocation that still
   * counts here. The database re-derives all of it when either is pressed.
   */
  canDecide: boolean
  /**
   * An HDFC payment is verified against its bank credit, in Payment Requests
   * (20270516000000), so this row offers a way there instead of Approve.
   */
  verifiedAtBank: boolean
  /**
   * A pending payment the verifier looking at it recorded themselves. It draws
   * no decision — a non-admin never decides their own payment, and the database
   * refuses it — and says why instead.
   */
  ownPending: boolean
  /**
   * The viewer may correct this payment before it is decided: still with Finance
   * and the page resolved them as someone who can (an administrator). The
   * database decides again in edit_payment_request.
   */
  canEdit: boolean
}

/** Shown on a pending row its own verifier recorded, in place of Approve / Reject. */
export const OWN_PAYMENT_DECISION_NOTE =
  'You recorded this payment, so another payment verifier must approve or reject it.'

export function describePiPaymentRow(
  row: PiPaymentSummaryRow,
  opts: { canVerify: boolean; ownPayment?: boolean; canEdit?: boolean },
): PiPaymentRowView {
  const reversed = row.allocation_status === 'reversed'
  const amount = displayMoney(row.allocated_amount)
  const whole = displayMoney(row.amount)
  const remark = (row.admin_note ?? '').trim()
  const rejected = row.status === 'rejected'
  const verified = isConfirmedPayment(row.status)
  return {
    key: row.allocation_id,
    paymentId: row.payment_id,
    humanPaymentId: (row.human_payment_id ?? '').trim() || row.request_number || '—',
    date: formatPaymentDate(row.payment_date),
    mode: paymentModeLabel(row.payment_mode),
    tracksCash: !reversed && isTrackedPaymentMode(row.payment_mode),
    reference: (row.reference ?? '').trim() || null,
    amount,
    paymentAmount: whole !== amount && whole !== '—' ? whole : null,
    status: row.status,
    statusLabel: piPaymentStatusLabel(row.status),
    statusTone: piPaymentStatusTone(row.status),
    reversed,
    recordedBy: (row.entered_by ?? '').trim() || null,
    recordedAt: formatPaymentMoment(row.created_at),
    verifiedBy: verified ? (row.verified_by ?? '').trim() || null : null,
    verifiedAt: verified ? formatPaymentMoment(row.verified_at) : null,
    rejectedAt: rejected ? formatPaymentMoment(row.rejected_at) : null,
    remarks: (row.remarks ?? '').trim() || null,
    note: remark === ''
      ? null
      : { heading: rejected ? 'Rejection reason' : 'Finance note', text: remark, rejected },
    canOpenProof: row.proof_count > 0 && row.can_view_proof,
    canDecide: !reversed && !opts.ownPayment && canVerifyPayment(row.status, opts.canVerify),
    verifiedAtBank: row.payment_mode === 'hdfc' || row.payment_mode === 'hdfc_sec',
    ownPending: !reversed && Boolean(opts.ownPayment) && canVerifyPayment(row.status, opts.canVerify),
    canEdit: !reversed && Boolean(opts.canEdit) && isCorrectablePayment(row.status),
  }
}

// ── Which rows make up each figure ────────────────────────────────────────────
//
// THE SAME TWO PREDICATES THE DATABASE SUMS WITH, stated once so a list can show
// exactly the rows behind a figure. pi_submission_payment_summary() adds an
// ACTIVE allocation to verified_amount when finance_payment_status_is_verified()
// holds — which it returns on every row as `is_verified` — and to
// unverified_amount when the status is pending_approval or needs_clarification.
// A rejected payment and a reversed allocation are in neither. A payment has at
// most one active allocation to a PI (finance_payment_allocations_unique_active_
// submission), so a row here is a payment and no payment is listed twice.
//
// These PICK rows. They never add them up: every total is the database's.

export type PiPaymentFilter = 'all' | 'confirmed' | 'awaiting'

/** An active allocation of a payment Finance verified: part of verified_amount. */
export function isConfirmedPaymentRow(row: PiPaymentSummaryRow): boolean {
  return row.allocation_status === 'active' && row.is_verified === true
}

/** An active allocation of a payment still with Finance: part of unverified_amount. */
export function isAwaitingVerificationRow(row: PiPaymentSummaryRow): boolean {
  return row.allocation_status === 'active' && isAwaitingVerification(row.status)
}

/** The rows behind one figure, in the order the database returned them. */
export function filterPiPaymentRows(
  rows: readonly PiPaymentSummaryRow[],
  filter: PiPaymentFilter,
): PiPaymentSummaryRow[] {
  if (filter === 'confirmed') return rows.filter(isConfirmedPaymentRow)
  if (filter === 'awaiting') return rows.filter(isAwaitingVerificationRow)
  return [...rows]
}

/** "1 payment", "3 payments" — a count of rows, worded the same everywhere. */
export function describePaymentCount(count: number): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0
  return `${n} ${n === 1 ? 'payment' : 'payments'}`
}

/**
 * How many rows are confirmed, how many are still with Finance, and how many of
 * those can be decided now. COUNTS OF ROWS, never sums: the money is
 * verified_amount and unverified_amount, which the database added up.
 */
export function countPiPaymentRows(
  rows: readonly PiPaymentSummaryRow[],
  /** Payments this viewer recorded, which they may not decide. */
  ownPaymentIds?: ReadonlySet<string>,
): {
  confirmed: number
  awaiting: number
  decidable: number
} {
  let confirmed = 0
  let awaiting = 0
  let decidable = 0
  for (const row of rows) {
    if (isConfirmedPaymentRow(row)) confirmed += 1
    if (!isAwaitingVerificationRow(row)) continue
    awaiting += 1
    if (row.status === 'pending_approval' && !ownPaymentIds?.has(row.payment_id)) decidable += 1
  }
  return { confirmed, awaiting, decidable }
}

// ── Who may add a payment ─────────────────────────────────────────────────────
//
// The BROWSER-SIDE half of the rule. record_pi_submission_payment() re-derives
// all of it server-side under a row lock on every call, so this decides only
// whether a control is OFFERED — never whether it is allowed.
//
// Deliberately the same three routes and no more: an admin, the PI's own people,
// or an explicit finance.allocate holder. Wider Finance access is NOT a route,
// which is why canAllocatePayment is the only Finance capability consulted.

export type PiPaymentActor = {
  userId: string | null
  isAdmin: boolean
  /** finance.allocate — the protected action, never a preset. */
  canAllocatePayment: boolean
}

export type PiPaymentTarget = {
  status: string
  submittedBy: string | null
  createdBy: string | null
  assignedTo: string | null
  /** Set once the PI has become an Order. */
  orderId: string | null
  deletionClaimed: boolean
}

export function canAddPiPayment(actor: PiPaymentActor, pi: PiPaymentTarget): boolean {
  // A PI that has become an Order is out of scope for this route: the money
  // belongs to the Order and the existing Finance path records it there.
  if (pi.orderId) return false
  if (pi.status === 'approved' || pi.status === 'rejected') return false
  if (pi.deletionClaimed) return false

  if (actor.isAdmin) return true
  if (actor.canAllocatePayment) return true

  // Ownership. Compared only when there is an actor to compare — a null userId
  // must never match a null column, which is the same three-valued trap the
  // server-side check coalesces away.
  if (!actor.userId) return false
  return pi.submittedBy === actor.userId
      || pi.createdBy === actor.userId
      || pi.assignedTo === actor.userId
}

// ── The Add Payment form ──────────────────────────────────────────────────────
//
// Three mandatory fields and three optional ones. The validation below mirrors
// the RPC's, so the form refuses locally what the database would refuse anyway —
// and the RPC still re-derives every rule, because a browser check is a
// convenience and never a boundary.

// ONE SOURCE, RE-EXPORTED UNDER ITS OLD NAME. These used to be declared here as
// well as in four other files. The list is now lib/finance/paymentEntry
// (20261013000000, four values since 20261014000000); this alias stays so PI
// callers need no edit, and so there is exactly one place a fifth mode could
// ever be added.
export const PI_PAYMENT_MODES = PAYMENT_MODES

export type PiPaymentMode = PaymentMode

/**
 * How a stored mode is written down — the SHARED formatter, not a second one.
 *
 * It used to look the value up in the OFFERED list alone, so the moment that
 * list stopped being every storable value (20261014000000 keeps the five legacy
 * ones readable but refuses them for new entries) a historical row would have
 * printed its raw column value on a PI's payment card while every Finance screen
 * printed "Bank Transfer". Two formatters, one fact, two answers.
 */
export const paymentModeLabel = sharedPaymentModeLabel

export type PiPaymentFormState = {
  amount: string
  paymentDate: string
  paymentMode: string
  reference: string
  remarks: string
}

export const EMPTY_PI_PAYMENT_FORM: PiPaymentFormState = {
  amount: '', paymentDate: '', paymentMode: '', reference: '', remarks: '',
}

export type PiPaymentFormErrors = Partial<Record<'amount' | 'paymentDate' | 'paymentMode', string>>

/**
 * Validates the three mandatory fields. Reference, remarks and proof are
 * optional by product decision and are never validated into a blocker.
 *
 * `todayIso` is injected rather than read from the clock so the rule is testable
 * and so a machine whose clock is ahead cannot silently refuse a valid entry.
 */
export function validatePiPaymentForm(
  form: PiPaymentFormState,
  todayIso: string,
): PiPaymentFormErrors {
  const errors: PiPaymentFormErrors = {}

  const raw = form.amount.trim()
  if (raw === '') {
    errors.amount = 'Enter the amount received.'
  } else {
    // Refused, never rounded — the figure that reaches the ledger has to be the
    // figure somebody typed. Matches the RPC's round(,2) rule.
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
      errors.amount = 'Enter a positive amount in rupees and paise.'
    } else if (Number(raw) <= 0) {
      errors.amount = 'The amount must be more than zero.'
    }
  }

  const date = form.paymentDate.trim()
  if (date === '') {
    errors.paymentDate = 'Enter the payment date.'
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    errors.paymentDate = 'Enter a valid date.'
  } else if (date > todayIso) {
    errors.paymentDate = 'The payment date cannot be in the future.'
  }

  if (form.paymentMode.trim() === '') {
    errors.paymentMode = 'Choose how the payment was made.'
  } else if (!PI_PAYMENT_MODES.some(m => m.value === form.paymentMode)) {
    errors.paymentMode = 'Choose one of the listed payment modes.'
  }

  return errors
}

export function isPiPaymentFormValid(form: PiPaymentFormState, todayIso: string): boolean {
  return Object.keys(validatePiPaymentForm(form, todayIso)).length === 0
}

/**
 * The payload the RPC accepts, and nothing else. Optional fields collapse to
 * null when blank so the database stores an absence rather than an empty string.
 *
 * THERE IS NO CLIENT, NO ACTOR, NO STATUS AND NO ALLOCATION HERE, deliberately:
 * every one of those is server-derived, and a payload field for any of them
 * would be a field somebody could forge.
 */
export function buildPiPaymentPayload(submissionId: string, form: PiPaymentFormState) {
  const trimmed = (v: string) => {
    const t = v.trim()
    return t === '' ? null : t
  }
  return {
    p_submission_id: submissionId,
    p_amount:        Number(form.amount.trim()),
    p_payment_date:  form.paymentDate.trim(),
    p_payment_mode:  form.paymentMode,
    p_reference:     trimmed(form.reference),
    p_remarks:       trimmed(form.remarks),
  }
}

/**
 * Double-submit protection, as a pure decision.
 *
 * A payment is not idempotent — pressing the button twice records the money
 * twice — so the guard is not decoration. Kept here rather than inline in the
 * component so it can be tested without rendering: a submission is permitted
 * only when the form is valid AND nothing is already in flight.
 */
export function canSubmitPiPayment(input: {
  form: PiPaymentFormState
  todayIso: string
  saving: boolean
  submitted: boolean
}): boolean {
  if (input.saving || input.submitted) return false
  return isPiPaymentFormValid(input.form, input.todayIso)
}

// ── Result wording ────────────────────────────────────────────────────────────
//
// A recorded payment has NOT been received-and-verified, and the success message
// must not imply that it has. The wording states what actually happened: it was
// recorded, and Finance will decide.

export const PI_PAYMENT_RECORDED_TITLE = 'Payment recorded'
export const PI_PAYMENT_RECORDED_BODY =
  'It is now awaiting verification by Finance. Nothing is confirmed as received until they verify it.'

/** Proof upload failed but the payment is real and must not be presented as lost. */
export const PI_PAYMENT_PROOF_FAILED =
  'The payment was recorded, but the proof file could not be uploaded. You can add it from Finance later.'

/**
 * Proof upload failed, the form stays open, and pressing Record again replays
 * the SAME payment (its idempotency key is kept) and retries only the proof.
 */
export const PI_PAYMENT_PROOF_RETRY =
  'The payment was recorded and is awaiting verification, but the proof file did not upload. Press Record payment again to retry the proof — the payment will not be recorded twice.'

export function piPaymentErrorMessage(raw: string | null | undefined): string {
  const message = (raw ?? '').trim()
  if (message === '') return 'Could not record the payment. Please try again.'

  // The RPC's coded refusals, turned into something a salesperson can act on.
  const CODES: [string, string][] = [
    ['PAYMENT_AMOUNT_INVALID',            'Enter a positive amount in rupees and paise.'],
    ['PAYMENT_DATE_REQUIRED',             'Enter the payment date.'],
    ['PAYMENT_DATE_FUTURE',               'The payment date cannot be in the future.'],
    ['PAYMENT_MODE_INVALID',              'Choose one of the listed payment modes.'],
    ['PI_PAYMENT_NOT_PERMITTED',          'You do not have permission to record a payment against this PI.'],
    ['ORDER_SUBMISSION_CONVERTED',        'This PI is now an Order. Record the payment against the Order instead.'],
    ['ORDER_SUBMISSION_REJECTED',         'This PI has been rejected and cannot receive a payment.'],
    ['ORDER_SUBMISSION_DELETION_CLAIMED', 'This PI is reserved for deletion and cannot receive a payment.'],
    ['ORDER_SUBMISSION_NO_CLIENT',        'This PI has no client name on file, so a payment cannot be attributed.'],
    ['ALLOCATION_EXCEEDS_PAYMENT',        'That amount is more than the payment has left to allocate.'],
    ['PAYMENT_IDEMPOTENCY_KEY_REUSED',    SUBMISSION_KEY_REUSED_MESSAGE],
  ]
  for (const [code, friendly] of CODES) {
    if (message.includes(code)) return friendly
  }
  return 'Could not record the payment. Please try again.'
}

// ── The call itself ───────────────────────────────────────────────────────────
//
// Wrapped so the SCREEN never handles a database error object. The PI screens are
// held to a rule (draftsAccess.test.ts) that a failure shows a fixed sentence and
// the database's own message never reaches the file, let alone the user — and the
// only way to keep that true is for the raw error to be consumed here, where it is
// mapped to one of the sentences above and nothing else can escape.

type PaymentRpcClient = {
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message?: string; code?: string } | null }>
}

export type RecordPiPaymentResult =
  | { ok: true; paymentRequestId: string | null }
  /** `ambiguous`: no answer was read, so the payment may exist — keep the key. */
  | { ok: false; message: string; ambiguous: boolean }

/**
 * Records the payment. With `idempotencyKey` (20261219000000) a retry of the
 * same submission returns the payment already recorded instead of a second one.
 */
export async function recordPiPayment(
  client: PaymentRpcClient,
  submissionId: string,
  form: PiPaymentFormState,
  idempotencyKey?: string,
): Promise<RecordPiPaymentResult> {
  const payload = buildPiPaymentPayload(submissionId, form)
  const { data, error } = await client.rpc('record_pi_submission_payment',
    idempotencyKey ? { ...payload, p_idempotency_key: idempotencyKey } : payload)

  if (error) {
    const ambiguous = isAmbiguousFailure(error as { code?: unknown })
    return {
      ok: false,
      ambiguous,
      message: ambiguous ? SUBMISSION_OUTCOME_UNKNOWN : piPaymentErrorMessage(error.message ?? null),
    }
  }

  const paymentRequestId =
    (data as { payment_request_id?: string } | null)?.payment_request_id ?? null
  return { ok: true, paymentRequestId }
}

/**
 * Reads the card's summary. A refusal resolves to null rather than throwing:
 * a caller who may not read payments simply has no card content, which is not a
 * page failure.
 */
export async function loadPiPaymentSummary(
  client: PaymentRpcClient,
  submissionId: string,
): Promise<PiPaymentSummary | null> {
  const { data, error } = await client.rpc(
    'pi_submission_payment_summary', { p_submission_id: submissionId })
  if (error) return null
  return (data as PiPaymentSummary | null) ?? null
}

/**
 * The summaries of many PIs in ONE call (pi_submissions_payment_summaries, 20270818000000), as a list in the order
 * the ids were given; null for a PI the caller may not view, as one failed single read was.
 *
 * Where the batch is not available (the function is not on this database yet) or fails, each PI is asked for
 * on its own exactly as before, so nothing is ever read as "no chip" because the batch could not answer.
 */
export async function loadPiPaymentSummaries(
  client: PaymentRpcClient,
  submissionIds: readonly string[],
): Promise<(PiPaymentSummary | null)[]> {
  if (submissionIds.length === 0) return []
  const { data, error } = await client.rpc('pi_submissions_payment_summaries', { p_submission_ids: [...submissionIds] })
  if (!error && Array.isArray(data)) {
    const byId = new Map<string, PiPaymentSummary | null>()
    for (const row of data as { submission_id?: unknown; summary?: unknown }[]) {
      if (typeof row?.submission_id === 'string') byId.set(row.submission_id, (row.summary as PiPaymentSummary | null) ?? null)
    }
    return submissionIds.map(id => byId.get(id) ?? null)
  }
  return Promise.all(submissionIds.map(id => loadPiPaymentSummary(client, id)))
}

/**
 * Today's date as YYYY-MM-DD in the reader's OWN time zone.
 *
 * LAUNCH AUDIT (2026-09-19). The PI payment form took "today" from
 * `toISOString()`, which is UTC: between 00:00 and 05:30 IST it was still
 * yesterday in UTC, so the date picker's maximum and the "not in the future"
 * check refused TODAY's receipts for five and a half hours every morning. The
 * server already allows the UTC date + 1 (20261014000000), so the local date is
 * always accepted there.
 */
export function localTodayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
