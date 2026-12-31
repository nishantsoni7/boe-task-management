// RECORDS WAITING ON THE VIEWER, as cards of the Modules For you column.
//
// Payment requests to verify (owner, 2026-10-31), the four items an
// administrator can add from Control Center: a payment sent back, a PI waiting
// for approval, an Order change request and a PI waiting for Operations, and a
// PI Operations flagged (2026-11-11, my_flagged_pis). Each is
// a short read of an existing table under the reader's own RLS
// (src/hooks/queries/useForYouWork.ts), so a card can never name a record the
// reader may not open, and each button opens the record's existing page, where
// the decision is made. Nothing here decides anything.
//
// Pure, so the test runner can execute it.

import type { FinishWork } from '@/lib/orders/finishApprovalsApi'
import { onlyToReceive } from '@/lib/orders/finishApprovals'
import { formatOrderOperationalNumber } from '@/lib/orders/orderProductCodes'
import { formatINR } from '@/lib/currency'
import { isTrackedPaymentMode } from '@/lib/finance/cashJourney'
import { customerDisplayName, paymentModeLabel } from '@/lib/finance/paymentEntry'
import type { Waiting } from '@/lib/incentive/waiting'
import { itemKeys } from '@/lib/modules/forYouSnooze'
import type { ForYouItemKey } from '@/lib/modules/forYouCatalogue'
import { displayOrderNumber } from '@/lib/orderNumbering'
import { draftDetailHref } from '@/lib/orders/draftsView'
import { flaggedBrief, flaggedHref, flaggedLabel, reasonLine, type FlaggedPi } from '@/lib/orders/flaggedPis'
import { OPERATIONS_REVIEW_ANCHOR } from '@/lib/orders/operationsHandoff'
import { UNSENT_DRAFT_NEXT, draftAgeSeconds, draftClient, isDraftOverdue, type UnsentDraftRow } from '@/lib/orders/unsentDrafts'
import type { Waiting as RepairWaiting } from '@/lib/repairs/repairs'
import { dueText, REVIEW_DAYS, type DueRate } from '@/lib/pricing/rateReview'
import { timeAgo } from '@/lib/ui'

/** Rates to review (Price Brain v2, phase 4): ONE card for every rate due, naming the first three. Clear all hides it until the list changes. */
export function ratesDueCard(due: readonly DueRate[]): WorkCard[] {
  if (!due.length) return []
  const names = due.slice(0, 3).map(dueText).join(', ') + (due.length > 3 ? `, and ${due.length - 3} more` : '')
  return [{
    key: itemKeys.work('rates-due', due.map(d => `${d.kind}/${d.name}`).join('|'), String(due.length)),
    label: `Rates to review · ${due.length}`,
    brief: names,
    detail: `Steel every ${REVIEW_DAYS.metal} days, chair rates such as cane and cushion every ${REVIEW_DAYS.part}, wood every ${REVIEW_DAYS.wood}. "Still right" keeps a rate as it is.`,
    action: 'Review rates',
    href: '/pricing/woods',
    hideKeys: due.map(d => `${d.kind}/${d.name}`),
  }]
}

/** The reader's finish approvals: one card per Order that waits for them as Sales, and one for all of Operations' checks. */
export function finishCards(w: Pick<FinishWork, 'sales' | 'ops' | 'ready'>): WorkCard[] {
  const no = (n: string | null) => formatOrderOperationalNumber(n) ?? ''
  const waiting = w.ops.filter(i => i.state !== 'ops_problem' && !onlyToReceive(i, i.qty))
  return [
    ...w.sales.map(o => ({
      key: itemKeys.work('order-finishes', o.submission_id, `${o.since}:${o.n}`),
      label: `Order ${no(o.number)}: ${o.changes ? 'the client wants a change' : o.asks ? 'the client asks you something' : o.late ? 'the client has not answered in time' : 'an approval needs you'}`,
      brief: `${o.n} ${o.n === 1 ? 'approval waits' : 'approvals wait'} for you${o.client ? `, ${o.client}` : ''}`,
      detail: 'Open the Approvals tab: "Waiting for you" says what to answer.', action: 'Open approvals', href: `/orders/${o.order_id}?view=approvals`,
    })),
    ...(waiting.length || w.ready.length ? [{
      key: itemKeys.work('order-finishes', 'operations', `${waiting.length}:${w.ready.length}:${waiting.map(i => i.updated_at).sort().at(-1) ?? ''}`),
      label: waiting.length ? `${waiting.length} ${waiting.length === 1 ? 'approval' : 'approvals'} for Operations to check` : `${w.ready.length} ${w.ready.length === 1 ? 'order has' : 'orders have'} everything approved`,
      brief: waiting.length ? `Oldest: Order ${no(waiting[0].display_number)}` : 'Accept the final list',
      detail: 'Sales and the client wait for your answer.', action: 'Open approvals', href: '/orders/finishes',
    }] : []),
  ]
}

/** Repairs (repair_waiting): one card for each approval and question, and ONE for everything still to plan or check. */
export function repairCards(rows: readonly RepairWaiting[]): WorkCard[] {
  const own = rows.filter(r => r.why === 'approve' || r.why === 'asked')
  const handle = rows.filter(r => r.why === 'plan' || r.why === 'check')
  return [
    ...own.map(r => ({
      key: itemKeys.work('repair', r.id, `${r.why}:${r.version}:${r.since}`),
      label: r.why === 'approve' ? `Repair to approve${r.cost ? ` · ${formatINR(r.cost)}` : ''}` : `${r.who} asks you`,
      brief: r.label,
      detail: r.note ?? '',
      action: 'Open the repair',
      href: `/repairs/${r.id}`,
      urgent: r.why === 'approve',
    })),
    ...(handle.length ? [{
      key: itemKeys.work('repair', 'handle', handle.map(r => `${r.id}:${r.version}`).sort().join('|')),
      label: `${handle.length} ${handle.length === 1 ? 'repair' : 'repairs'} to plan or check`,
      brief: `Oldest: ${handle[0].label}`,
      detail: 'Not planned yet, or the finish date has come.',
      action: 'Open repairs',
      href: '/repairs?tab=mine',
    }] : []),
  ]
}

/** One round the reader sits on (my_hiring_interviews). */
export type MyRoundRow = { id: string; round: string; scheduled_at: string; status: string; candidate_name: string; submitted: boolean }

const ROUND_LABEL: Record<string, string> = {
  phone_round: 'Phone round', first_meeting: 'First meeting', trade_test: 'Trade test', design_task: 'Design task', owner_round: 'Owner round',
}
const IST_WHEN = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

/** Hiring interviews (piece 4b): booked rounds in the next two days (urgent within the hour), then scorecards owed. */
export function hiringInterviewCards(rows: MyRoundRow[], nowMs: number): WorkCard[] {
  const at = (r: MyRoundRow) => new Date(r.scheduled_at).getTime()
  const coming = rows
    .filter(r => r.status === 'booked' && at(r) >= nowMs && at(r) - nowMs <= 48 * 3_600_000)
    .sort((a, b) => at(a) - at(b))
    .map(r => ({
      key: itemKeys.work('hiring-interview', r.id, r.scheduled_at),
      label: `Interview: ${r.candidate_name}`,
      brief: `${ROUND_LABEL[r.round] ?? 'Interview'}, ${IST_WHEN(r.scheduled_at)}`,
      detail: 'Open it for their details, resume and what the opening needs.',
      action: 'Open',
      href: `/my-interviews/${r.id}`,
      urgent: at(r) - nowMs <= 3_600_000,
    }))
  const owed = rows
    .filter(r => !r.submitted && (r.status === 'done' || r.status === 'booked') && at(r) < nowMs)
    .sort((a, b) => at(a) - at(b))
    .map(r => ({
      key: itemKeys.work('hiring-scorecard', r.id, r.id),
      label: `Scorecard: ${r.candidate_name}`,
      brief: `${ROUND_LABEL[r.round] ?? 'Interview'}, ${IST_WHEN(r.scheduled_at)}`,
      detail: 'Fill your card the same day. You see the others once yours is in.',
      action: 'Fill card',
      href: `/my-interviews/${r.id}`,
      urgent: nowMs - at(r) > 24 * 3_600_000,
    }))
  return [...coming, ...owed]
}

/** The Dispatch plan was shared or changed since this person last opened it: one card, gone once they open it. */
export function dispatchPlanCard(due: { version: number; changedAt: string | null } | null): WorkCard[] {
  if (!due) return []
  return [{
    key: itemKeys.work('dispatch-plan', String(due.version), String(due.version)),
    label: 'Dispatch plan changed',
    brief: due.changedAt ? `Shared ${timeAgo(due.changedAt)}` : 'Shared',
    detail: 'Open the plan to see which orders to pack, in order. The factory sheet is in its menu.',
    action: 'Open the plan',
    href: '/orders/dispatch-plan',
  }]
}

/** The open month has ended and is not closed (piece 2): one card until it is. */
export function closeMonthCard(month: string | null): WorkCard[] {
  if (!month) return []
  const name = new Date(`${month}-01T00:00:00Z`).toLocaleString('en-IN', { month: 'long', timeZone: 'UTC' })
  return [{
    key: itemKeys.work('dispatch-close', month, month),
    label: `Close ${name}`,
    brief: `${name} has ended`,
    detail: 'On Track, carry unfinished orders into the next month with a reason, or send them back to Not planned.',
    action: 'Open Track',
    href: '/orders/dispatch-plan',
  }]
}

/** The newest pending sheet is more than 7 days old (piece 2): one card until a newer one is uploaded. */
export function sheetOldCard(uploadedAt: string | null): WorkCard[] {
  if (!uploadedAt) return []
  return [{
    key: itemKeys.work('dispatch-sheet', uploadedAt, uploadedAt),
    label: 'Upload the pending sheet',
    brief: `Last one ${timeAgo(uploadedAt)}`,
    detail: 'Upload this week’s “Pending project” Excel so the plan and Track show what is packed.',
    action: 'Upload sheet',
    href: '/orders/dispatch-plan',
  }]
}

/** How many cards of one kind the column lists before "N more". */
export const FOR_YOU_CARDS_SHOWN = 5

/** How many rows one read fetches. The count comes back with them. */
export const FOR_YOU_READ_LIMIT = 20

export type WorkItemKey = Extract<ForYouItemKey,
  'payment_request' | 'payment_sent_back' | 'pi_waiting_approval' | 'order_change_request' | 'pi_waiting_operations' | 'pi_flagged_by_operations'
  | 'pi_draft_unsent' | 'dispatch_plan_changed' | 'dispatch_plan_close_month' | 'dispatch_plan_sheet_old' | 'pricing_rates_due' | 'incentive_details_needed' | 'incentive_help_asked' | 'incentive_approvals_waiting' | 'incentive_offer' | 'hiring_interviews' | 'order_finishes' | 'repairs'>

export type WorkCard = {
  /** Clear all's key: the record and its version. */
  key: string
  label: string
  brief: string
  detail: string
  action: string
  href: string
  /** Drawn in the urgent style: something is stuck until this person acts. */
  urgent?: boolean
  /** The card offers "Hide for 30 days": the things it names, one key each. */
  hideKeys?: string[]
}

type Person = { full_name: string | null } | null

export type PaymentRequestRow = {
  id: string
  client_name: string | null
  amount: number | string
  payment_mode: string | null
  created_at: string
  updated_at: string | null
  submitted_by: string | null
  submitted_by_user: Person
}

export type SentBackRow = {
  id: string
  human_payment_id: string | null
  request_number: string
  client_name: string | null
  amount: number | string
  clarification_requested_at: string | null
  updated_at: string
}

export type PiApprovalRow = {
  id: string
  client_name: string | null
  bill_to_name: string | null
  draft_reference: string | null
  submitted_at: string | null
  created_at: string
  submitted_by_user: Person
}

export type ChangeRequestRow = {
  id: string
  order_id: string
  order_number_snapshot: string
  request_type: 'edit' | 'cancel'
  created_at: string
  order: { client_name: string | null } | null
  requested_by_user: Person
}

export type OperationsRow = {
  id: string
  order_id: string
  version_number: number
  approved_at: string | null
  created_at: string
  order: { client_name: string | null; display_number: string | null; status: string | null } | null
}

const money = (amount: number | string, client: string | null) =>
  `${formatINR(Number(amount))} · ${customerDisplayName(client)}`

const orderBrief = (number: string | null | undefined, client: string | null | undefined) => {
  const label = displayOrderNumber(number)
  return [label ? `Order ${label}` : 'Order', client].filter(Boolean).join(' · ')
}

/** How many pending payments the verify read looks at: it is filtered by who may act on each, so it reads wider than the cards shown. */
export const FOR_YOU_PAYMENT_SCAN_LIMIT = 100

export type VerifyContext = {
  userId: string
  decidesOwnPayments: boolean
  /** A company cash custodian: a cash-route payment that reached the company came to one. */
  viewerIsCustodian: boolean
  /** Ids of the cash-route payments still on their way, or null while that list is not known. */
  inTransit: ReadonlySet<string> | null
}

/**
 * Whether a pending payment gets a verify card for this viewer (owner,
 * 2026-11-11): only a payment they can act on. A bank (HDFC) payment has no
 * cash chain, so every verifier is told. A cash-route payment is told only once
 * its cash has reached the company, and only to whoever recorded it or is a
 * custodian; while it is still on its way, who it is pending from is the news
 * (forYouPending.ts). Not knowing yet whether it is on its way means not shown.
 * A display rule: Finance still lets any verifier open and decide any payment.
 */
export function verifyCardApplies(
  r: Pick<PaymentRequestRow, 'id' | 'payment_mode' | 'submitted_by'>,
  ctx: VerifyContext,
): boolean {
  const own = r.submitted_by === ctx.userId
  if (own && !ctx.decidesOwnPayments) return false
  if (!isTrackedPaymentMode(r.payment_mode)) return true
  if (!ctx.inTransit || ctx.inTransit.has(r.id)) return false
  return own || ctx.viewerIsCustodian
}

export function paymentRequestCard(r: PaymentRequestRow): WorkCard {
  const by = r.submitted_by_user?.full_name
  return {
    key: itemKeys.work('payment-request', r.id, r.updated_at),
    label: `Payment request · ${timeAgo(r.created_at)}`,
    brief: money(r.amount, r.client_name),
    detail: [by ? `Sent by ${by}` : null, r.payment_mode ? paymentModeLabel(r.payment_mode) : null]
      .filter(Boolean).join(' · '),
    action: 'Review',
    href: `/finance?tab=pending&request=${r.id}`,
  }
}

export function sentBackCard(r: SentBackRow): WorkCard {
  return {
    key: itemKeys.work('payment-sent-back', r.id, r.updated_at),
    label: `Sent back to you · ${timeAgo(r.clarification_requested_at ?? r.updated_at)}`,
    brief: money(r.amount, r.client_name),
    detail: `${r.human_payment_id ?? r.request_number} · Finance has a question`,
    action: 'Open',
    href: `/finance?tab=clarification&request=${r.id}`,
  }
}

export function piApprovalCard(r: PiApprovalRow): WorkCard {
  const by = r.submitted_by_user?.full_name
  return {
    key: itemKeys.work('pi-approval', r.id, r.submitted_at),
    label: `PI waiting for approval · ${timeAgo(r.submitted_at ?? r.created_at)}`,
    brief: r.client_name || r.bill_to_name || 'Unnamed client',
    detail: [r.draft_reference, by ? `Submitted by ${by}` : null].filter(Boolean).join(' · '),
    action: 'Review',
    href: draftDetailHref(r.id),
  }
}

/** A PI draft the reader made and has not submitted (owner, 2026-12-08). Red from the third day, like a PI returned to Sales. */
export function piDraftCard(r: UnsentDraftRow, now = Date.now()): WorkCard {
  return {
    key: itemKeys.work('pi-draft', r.id, null),
    label: `PI draft to finish · ${timeAgo(r.created_at)}`,
    brief: draftClient(r),
    detail: [r.draft_reference, UNSENT_DRAFT_NEXT].filter(Boolean).join(' · '),
    action: 'Open PI draft',
    href: draftDetailHref(r.id),
    urgent: isDraftOverdue(draftAgeSeconds(r, now)),
  }
}

export function changeRequestCard(r: ChangeRequestRow): WorkCard {
  const by = r.requested_by_user?.full_name
  return {
    key: itemKeys.work('order-change', r.id, null),
    label: `${r.request_type === 'cancel' ? 'Cancellation request' : 'Order change'} · ${timeAgo(r.created_at)}`,
    brief: orderBrief(r.order_number_snapshot, r.order?.client_name),
    detail: by ? `Requested by ${by}` : 'Waiting for review',
    action: 'Review',
    href: `/orders/${r.order_id}`,
  }
}

export function operationsCard(r: OperationsRow): WorkCard {
  return {
    key: itemKeys.work('pi-operations', r.id, null),
    label: `PI waiting for Operations · ${timeAgo(r.approved_at ?? r.created_at)}`,
    brief: orderBrief(r.order?.display_number, r.order?.client_name),
    detail: `PI V${r.version_number} needs your review`,
    action: 'Review',
    href: `/orders/${r.order_id}#${OPERATIONS_REVIEW_ANCHOR}`,
  }
}

/** A PI Operations flagged that this reader must answer: the Order is On Hold until they do, so it is drawn urgent. */
export function flaggedCard(r: FlaggedPi): WorkCard {
  // Review chain (20270718000000): the card is the approver's own work when Sales replied, or the salesperson's
  // when the approver sent it to them; its words say which.
  const replied = r.holder === 'coordinator' && r.reply !== null
  return {
    key: itemKeys.work('pi-flagged', r.handoffId, r.since),
    label: `${replied ? 'Sales replied on a flagged PI' : 'PI flagged by Operations'} · ${r.since ? timeAgo(r.since) : 'waiting'}`,
    brief: flaggedBrief(r),
    detail: replied
      ? `${r.replyByName ?? 'Sales'}: “${reasonLine(r.reply ?? '')}”`
      : `${flaggedLabel(r)} · “${reasonLine(r.reason)}”`,
    action: r.holder === 'sales' ? 'Reply' : r.holder === 'coordinator' ? (replied ? 'Forward' : 'Decide') : 'Respond',
    href: flaggedHref(r.orderId),
    urgent: true,
  }
}

// ── Sales Incentives (piece 3c-A) ────────────────────────────────────────────────────────────────────────────
// One card per kind, each naming the first three (like the rates card). The facts come from /api/incentives/waiting,
// which reads through the Incentives doors as the signed-in person; a card carries no money figure, only who and what.

const INCENTIVES = '/my-incentive'

const namedFirst = (names: string[], count: number) =>
  names.join(', ') + (count > names.length ? `, and ${count - names.length} more` : '')

/** The salesperson's own orders that need incentive details, or that the approver sent back. */
export function incentiveDetailsCard(w: Waiting): WorkCard[] {
  const first = w.items[0]
  if (!w.count || !first) return []
  return [{
    key: itemKeys.work('incentive-details', w.items.map(i => i.orderId).join('|'), `${w.count}/${w.returned}`),
    label: `Incentive details needed · ${w.count}`,
    brief: namedFirst(w.items.map(i => orderBrief(i.number, i.client)), w.count),
    detail: w.returned
      ? `${w.returned} sent back by the approver. Until the details are in, an order earns nothing yet.`
      : 'Until the details are in, an order counts for your target and band but earns nothing yet.',
    action: 'Add details',
    href: `${INCENTIVES}/orders/${first.orderId}/details${first.month ? `?month=${first.month}` : ''}`,
  }]
}

/** A junior says this senior helped on an order, and waits for the answer (until then the help counts for nothing). */
export function incentiveHelpCard(w: Waiting): WorkCard[] {
  if (!w.count || !w.items.length) return []
  return [{
    key: itemKeys.work('incentive-help', w.items.map(i => i.orderId).join('|'), String(w.count)),
    label: `Help to confirm · ${w.count}`,
    brief: namedFirst(w.items.map(i => `${i.who ?? 'A junior'} · ${orderBrief(i.number, i.client)}`), w.count),
    detail: `Until you answer, the help counts for nothing.${w.since ? ` Oldest asked ${timeAgo(w.since)}.` : ''}`,
    action: 'Answer',
    href: `${INCENTIVES}/help`,
  }]
}

/** The reader's own final offer, until they accept it. No figure is on the card. */
export function incentiveOfferCard(due: { id: string; version: number; locked_at: string } | null): WorkCard[] {
  if (!due) return []
  return [{
    key: itemKeys.work('incentive-offer', due.id, String(due.version)),
    label: 'Your final offer is ready',
    brief: `Sent ${timeAgo(due.locked_at)}`,
    detail: 'Read your role, salary and incentive to the end, then accept it on the page.',
    action: 'Read and accept',
    href: '/my-offer',
  }]
}

/** Notes sent for approval: the approver's queue. */
export function incentiveApprovalsCard(w: Waiting): WorkCard[] {
  if (!w.count || !w.items.length) return []
  return [{
    key: itemKeys.work('incentive-approvals', w.items.map(i => i.orderId).join('|'), String(w.count)),
    label: `Incentive notes waiting · ${w.count}`,
    brief: namedFirst(w.items.map(i => `${i.who ?? 'A salesperson'} · ${orderBrief(i.number, i.client)}`), w.count),
    detail: w.since ? `Oldest sent ${timeAgo(w.since)}.` : 'Waiting for your decision.',
    action: 'Review',
    href: `${INCENTIVES}/approvals`,
  }]
}

/** A cancelled Order has nothing left to accept: the door refuses it, so no card offers it. */
export const isOpenForOperations = (r: OperationsRow) => r.order?.status !== 'cancelled'
