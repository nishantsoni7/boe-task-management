// The Confirmed Order's whole chronology, from two trails.
//
// A Confirmed Order's own trail (order_activity_log) starts the day the Order is
// created. Everything before that — the draft, the submission, the payments
// attached, Finance's decisions, the exception, the PI decision — lives on the
// PI's trail (order_submission_activity), which the Order side may read since
// 20261119000000. This module merges the two into one list, newest first, so a
// reader of the Order sees the whole story without a second screen.
//
// NOTHING IS COPIED between tables. Both trails are read as they are and
// interleaved here; an event appears once, on the trail that wrote it.

import {
  PI_ACTIVITY_LABEL,
  PI_ACTIVITY_TONE,
  describeActivityEntries,
  type ActivityEntry as PiActivityEntry,
  type PersistedActivity,
  type PiActivityTone,
} from './submissionActivity'
import {
  OPERATIONS_HANDOFF_EVENT_LABEL,
  OPERATIONS_HANDOFF_EVENT_TONE,
  describeAlignmentEventReason,
  describeOperationsHandoffEvent,
} from './operationsHandoff'
import { holdCauseText } from './advanceReadiness'
import { priceChangeLines, type PiPriceChange } from './piEdit'
import { displayOrderNumber } from '@/lib/orderNumbering'

/** One row of order_activity_log, as the Order page reads it. */
export type OrderActivityRow = {
  id: string
  actor_name?: string
  event_type: string
  payload: Record<string, unknown>
  created_at: string
}

export type OrderHistoryEntry = {
  key: string
  /** 'order' for the Order's own trail, 'pi' for the source PI's. */
  source: 'order' | 'pi'
  label: string
  /** One optional sentence under the label. */
  detail: string | null
  actor: string | null
  createdAtIso: string
  tone: PiActivityTone
}

/**
 * The Order-side events this module can name, beyond the ones the page already
 * labels. Kept here so the new events introduced by 20261119000000 have their
 * words in one place.
 */
export const ORDER_EVENT_LABEL: Record<string, string> = {
  // The PI-to-operations handoff (20261229000000): recorded, assigned,
  // accepted, flagged. Their words live beside the handoff's own rules.
  ...OPERATIONS_HANDOFF_EVENT_LABEL,
  pi_revision_proposed:         'Revised PI uploaded',
  pi_revision_approved:         'Revised PI approved',
  pi_revision_prices_changed:   'Prices changed at approval',
  pi_revision_rejected:         'Revised PI rejected',
  pi_revision_withdrawn:        'Revised PI withdrawn',
  production_alignment_changed: 'Production alignment changed',
  payment_verified:             'Payment verified by Finance',
  payment_rejected:             'Payment rejected by Finance',
  order_workbook_replaced:      'PI workbook replaced',
  order_client_details_amended: 'Client details amended',
  order_schedule_terms_amended: 'Schedule or terms amended',
  // The 40% advance after alignment (20270116000000 §4d).
  order_advance_hold_opened:        'Production on hold: advance below 40%',
  order_advance_exception_approved: 'Production approved below 40% by an administrator',
  order_advance_exception_voided:   'Below-40% approval void: payment reversed',
  // Factory Focus (20270221000000): the selection and — permanently — the reason it was removed.
  factory_focus_selected:           'Selected for Factory Focus',
  factory_focus_removed:            'Removed from Factory Focus',
  // Approvals (20270421000000): Fabric, Finish and each pendency are ONE category.
  order_approval_recorded:          'Approval recorded',
  order_pendency_added:             'Pendency added',
  order_pendency_approved:          'Pendency approved',
  order_pendency_reopened:          'Pendency reopened',
  order_pendency_removed:           'Pendency removed',
  // An administrator gave the Order a different number (20270502000000).
  order_number_changed:             'Order number changed',
  // A dispatch and its papers were recorded (20270520000000).
  order_dispatch_recorded:          'Dispatch recorded',
}

export const ORDER_EVENT_TONE: Record<string, PiActivityTone> = {
  ...OPERATIONS_HANDOFF_EVENT_TONE,
  order_dispatch_recorded:      'green',
  pi_revision_proposed:         'amber',
  pi_revision_approved:         'green',
  pi_revision_prices_changed:   'amber',
  pi_revision_rejected:         'red',
  pi_revision_withdrawn:        'amber',
  production_alignment_changed: 'blue',
  payment_verified:             'green',
  payment_rejected:             'red',
  order_workbook_replaced:      'amber',
  order_advance_hold_opened:        'red',
  order_advance_exception_approved: 'amber',
  order_advance_exception_voided:   'red',
  factory_focus_selected:           'green',
  factory_focus_removed:            'amber',
  order_approval_recorded:          'green',
  order_pendency_approved:          'green',
  order_pendency_reopened:          'amber',
  order_number_changed:             'blue',
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** `2026-09-01` → `Selected September 2026`. */
function monthOf(v: unknown): string | null {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})/.exec(v) : null
  return m ? `Selected ${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : null
}

/** One sentence for the Order-side events this module labels. */
export function describeOrderEvent(row: OrderActivityRow): string | null {
  const p = row.payload ?? {}
  switch (row.event_type) {
    case 'order_dispatch_recorded': {
      const lot = typeof p.lot_no === 'number' ? `Dispatch ${p.lot_no}` : null
      const pieces = typeof p.pieces === 'number' ? `${p.pieces} ${p.pieces === 1 ? 'piece' : 'pieces'}` : null
      return [lot, pieces, text(p.vehicle_number)].filter(Boolean).join(' · ') || null
    }
    case 'pi_revision_proposed': {
      const v = typeof p.version_number === 'number' ? `PI V${p.version_number}` : null
      return [v, text(p.reason)].filter(Boolean).join(' · ') || null
    }
    case 'pi_revision_approved': {
      const v = typeof p.version_number === 'number' ? `PI V${p.version_number} is now current` : null
      const prev = typeof p.superseded_version_number === 'number'
        ? `PI V${p.superseded_version_number} superseded` : null
      return [v, prev].filter(Boolean).join(' · ') || null
    }
    case 'pi_revision_prices_changed': {
      const v = typeof p.version_number === 'number' ? `PI V${p.version_number}` : null
      return [v, ...(Array.isArray(p.price_changes) ? priceChangeLines(p.price_changes as PiPriceChange[], p.usd_rate as number | undefined) : [])].filter(Boolean).join(' · ') || null
    }
    case 'pi_revision_rejected': {
      const v = typeof p.version_number === 'number' ? `PI V${p.version_number}` : null
      return [v, text(p.reason)].filter(Boolean).join(' · ') || null
    }
    // 20271017000000: taken back before Operations accepted it; the version it replaced is in force again.
    case 'pi_revision_withdrawn': {
      const v = typeof p.version_number === 'number' ? `PI V${p.version_number} withdrawn` : null
      const back = typeof p.restored_version_number === 'number' ? `PI V${p.restored_version_number} is current again` : null
      const to = p.sent_to_sales === true ? 'sent back to Sales' : null
      const into = typeof p.merged_into_version_number === 'number' ? `its changes are in PI V${p.merged_into_version_number}` : null
      return [v, back, into, to, text(p.comment)].filter(Boolean).join(' · ') || null
    }
    case 'production_alignment_changed': {
      const from = p.from === 'aligned' ? 'Aligned' : 'Not Aligned'
      const to = p.to === 'aligned' ? 'Aligned' : 'Not Aligned'
      // WHY it moved, when a handoff moved it (20261229000000): accepted,
      // flagged, withdrawn, or reset by a newer version. Null for the manual
      // path on a legacy Order, whose words are unchanged.
      return [`${from} → ${to}`, describeAlignmentEventReason(p), text(p.note)].filter(Boolean).join(' · ')
    }
    case 'payment_verified':
    case 'payment_rejected': {
      const id = text(p.human_payment_id) ?? text(p.request_number)
      const amount = typeof p.allocated_amount === 'number' || typeof p.allocated_amount === 'string'
        ? `₹${Number(p.allocated_amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : null
      return [id, amount ? `${amount} allocated to this Order` : null, text(p.admin_note)]
        .filter(Boolean).join(' · ') || null
    }
    case 'order_workbook_replaced':
      return text(p.reason)
    case 'order_approval_recorded': {
      const kind = p.kind === 'fabric' ? 'Fabric' : p.kind === 'finish' ? 'Finish' : null
      const status = p.status === 'fully_approved' ? 'Fully Approved'
        : p.status === 'partially_approved' ? 'Partially Approved'
          : p.status === 'not_approved' ? 'Not Approved' : null
      return [kind, status].filter(Boolean).join(' → ') || null
    }
    case 'order_pendency_added':
    case 'order_pendency_approved':
    case 'order_pendency_reopened':
    case 'order_pendency_removed':
      return text(p.label)
    case 'order_number_changed': {
      const from = text(p.from), to = text(p.to)
      if (!from || !to) return null
      return [`${displayOrderNumber(from)} → ${displayOrderNumber(to)}`,
        p.old_number_is_next === true ? `${displayOrderNumber(from)} goes to the next Order` : null]
        .filter(Boolean).join(' · ')
    }
    case 'factory_focus_selected':
      return [monthOf(p.selected_month), text(p.note)].filter(Boolean).join(' · ') || null
    case 'factory_focus_removed':
      // THE REASON IS THE RECORD: it is kept here for good, whatever the dashboard's 30-day notice shows.
      return [monthOf(p.selected_month), text(p.reason)].filter(Boolean).join(' · ') || null
    case 'order_advance_hold_opened': {
      const why = holdCauseText(p.cause, p.previous_order_value, p.order_value)
      const figures = p.value_known === false
        ? 'no Order value on record'
        : typeof p.percent === 'number' || typeof p.percent === 'string'
          ? `${Number(p.percent).toLocaleString('en-IN', { maximumFractionDigits: 2 })}% verified` : null
      const short = typeof p.shortfall === 'number' || typeof p.shortfall === 'string'
        ? `₹${Number(p.shortfall).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} short` : null
      return [why, figures, short].filter(Boolean).join(' · ')
    }
    case 'order_advance_exception_approved':
      return text(p.reason)
    case 'order_advance_exception_voided': {
      const money = (v: unknown) => typeof v === 'number' || typeof v === 'string'
        ? `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null
      const now = money(p.verified), then = money(p.verified_at_grant)
      return [p.source === 'pi' ? "the PI's own below-40% approval" : null,
        now && then ? `verified payment fell to ${now}, below the ${then} it was approved against` : null,
        'a new approval is needed'].filter(Boolean).join(' · ')
    }
    default:
      return describeOperationsHandoffEvent(row.event_type, p)
  }
}

/**
 * The merged chronology, newest first.
 *
 * The Order's own rows are handed in already labelled by the page (it owns the
 * words for its older events); PI rows are labelled by submissionActivity.ts,
 * which drops any action it cannot name. Ties on the timestamp are broken by
 * the key so two events written in one transaction cannot swap between renders.
 */
/**
 * THE PARSE WRITER'S OWN "WORKBOOK REPLACED" ROWS, WRITTEN INSIDE A REVISION.
 *
 * Since 20270116000000 an approved revision — a new workbook or an edit made
 * in the app — is applied by approve_order_pi_revision() through the unchanged
 * parse writer, which records "PI workbook replaced" on the Order and the PI
 * with the reason it was handed: "PI V<n> approved: …". The revision's own
 * entries already say it ("Revised PI approved", and "Order amended" with the
 * old and new values), and for an edit no workbook was replaced at all. So
 * those two rows are left out; a workbook genuinely replaced on a draft or
 * under review keeps its row.
 */
export const REVISION_REASON = /^PI V\d+ approved: /
function isRevisionReplay(reason: unknown): boolean {
  return typeof reason === 'string' && REVISION_REASON.test(reason)
}

export function mergeOrderHistory(input: {
  orderRows: readonly OrderActivityRow[]
  /** The page's own label for an Order event, or null to use ORDER_EVENT_LABEL. */
  orderLabel: (eventType: string) => string | null
  orderDetail: (row: OrderActivityRow) => string | null
  piRows: readonly PersistedActivity[]
  namesById: ReadonlyMap<string, string>
  formatWhen: (iso: string | null) => string
}): OrderHistoryEntry[] {
  const order: OrderHistoryEntry[] = input.orderRows
    .filter(row => !(row.event_type === 'order_workbook_replaced' && isRevisionReplay(row.payload?.reason)))
    .map(row => ({
    key: `order:${row.id}`,
    source: 'order',
    label: input.orderLabel(row.event_type) ?? ORDER_EVENT_LABEL[row.event_type] ?? row.event_type,
    detail: input.orderDetail(row) ?? describeOrderEvent(row),
    actor: row.actor_name ?? null,
    createdAtIso: row.created_at,
    tone: ORDER_EVENT_TONE[row.event_type] ?? 'neutral',
  }))

  // describeActivityEntries formats the time; the ISO instant is needed for the
  // merge, so it is looked back up by id.
  const isoById = new Map(input.piRows.map(r => [r.id, r.created_at]))
  const piRows = input.piRows.filter(r => !(r.action === 'workbook_replaced_by_admin' && isRevisionReplay(r.note)))
  const pi: OrderHistoryEntry[] = describeActivityEntries(piRows, input.namesById, input.formatWhen)
    .map((entry: PiActivityEntry) => ({
      key: `pi:${entry.key}`,
      source: 'pi',
      label: entry.label,
      detail: [entry.figures, entry.note].filter((s): s is string => !!s).join(' · ') || null,
      actor: entry.actor,
      createdAtIso: isoById.get(entry.key) ?? '',
      tone: entry.tone,
    }))

  return [...order, ...pi].sort((a, b) => {
    if (a.createdAtIso !== b.createdAtIso) return a.createdAtIso < b.createdAtIso ? 1 : -1
    return a.key < b.key ? 1 : -1
  })
}

/** Re-exported so the page can label a PI event without importing two modules. */
export { PI_ACTIVITY_LABEL, PI_ACTIVITY_TONE }
