// Central presentation resolver for the shared Notifications experience.
//
// One place decides, per notification, everything that varies by module:
//   * the heading shown on the first row line (task actor, or module label),
//   * the coloured status badge,
//   * the deep-link URL to the exact source record, and
//   * the "View …" action label.
//
// This keeps the shared bell, list and page rendering module-agnostic: the page
// renders one row layout and never branches on Finance/Orders type checks.
//
// Contract by module:
//   * Task Management  — all task activity is stored under the single enum type
//     `task_acknowledged`; meaning lives in the title, so the badge/actor are
//     parsed from the title and the deep link uses `task_id`.
//   * Finance / Orders — dedicated stable enum types (`finance_*` / `order_*`)
//     drive the badge and destination; the exact record is found via
//     `entity_id`. Finance uses its pages' `?request=` / `?payment=` deep-link
//     contract; an Order Request has its own detail route, so the id is a path
//     segment there rather than a query parameter.

import type { Notification } from '@/lib/types'
import { colors } from '@/lib/tokens'
import { ISSUE_PARAM } from '@/lib/objections'
import { ORDER_UPDATE_NOTIFICATION_TYPES } from '@/lib/orders/orderUpdateNotifications'
import { OPERATIONS_REVIEW_ANCHOR } from '@/lib/orders/operationsHandoff'

/** The four Confirmed Order update types, as a set, for the href branch below. */
const ORDER_UPDATE_TYPE_SET: ReadonlySet<string> = new Set(ORDER_UPDATE_NOTIFICATION_TYPES)
const OPERATIONS_REVIEW_TYPE_SET: ReadonlySet<string> = new Set([
  'order_operations_review_requested',
  'order_operations_review_decided',
])
/** Design Files / Client PO submissions: entity_id is the Order, opened at its Documents card. */
const DOCUMENT_REVIEW_TYPE_SET: ReadonlySet<string> = new Set([
  'order_document_review_requested',
  'order_document_review_decided',
])
/** Written by the database (20270321000001); entity_id is the Order, opened itself. */
const ORDER_RECORD_TYPE_SET: ReadonlySet<string> = new Set([
  'order_change_requested',
  'order_change_decided',
  'order_update_approval',
])

export type NotificationCategory = 'task' | 'finance' | 'order' | 'asset' | 'other'

export type NotificationMeta = {
  category: NotificationCategory
  /** First-line heading: the task actor's name, or the module label. */
  heading: string
  /** Whether `heading` is a person (task actor) vs. a module label — styling. */
  headingIsActor: boolean
  badge: { label: string; color: string; bg: string }
  /** Deep link to the exact record, or null when there is nothing to open. */
  href: string | null
  /** Action-button / accessibility label, module-aware. */
  actionLabel: string
}

// ── Task Management: parse actor + badge from the title ──────────────────────
const TASK_PATTERNS: Array<{ re: RegExp; label: string; color: string; bg: string }> = [
  // ── Creator approval (20260833000000) — FIRST, and first for two reasons ──
  //
  // ORDER. This list is scanned in order and the first match wins, so
  // `approved and completed task` has to be tested before the generic
  // `completed task` below. It was not, so that row matched mid-sentence and
  // `parseTaskActor` handed back everything in front of the match — the actor
  // came out as "Dhruv approved and" rather than "Dhruv".
  //
  // PRESENCE. `submitted task for approval` and `returned task to Working`
  // matched NOTHING here at all, so both fell through to the System/Activity
  // fallback at the bottom of getNotificationMeta: an anonymous log line with
  // the actor's name discarded. Both are events somebody must act on — the
  // creator has a task to approve, the assignee has work returned to them —
  // and they were the two least system-like rows in the feed, labelled
  // "System".
  //
  // This changes what the row SAYS, not who receives it or whether it exists.
  { re: /submitted task for approval/i,  label: 'Awaiting your approval', color: colors.amber, bg: colors.amberTint },
  { re: /approved and completed task/i,  label: 'Approved & completed',   color: colors.green, bg: colors.greenTint },
  { re: /returned task to working/i,     label: 'Returned for changes',   color: colors.amber, bg: colors.amberTint },

  // Day Close (2026-11-18): an assignee moved a task's due date at Close my day, with the reason.
  { re: /moved the due date/i,    label: 'Date moved',       color: colors.amber, bg: colors.amberTint },
  { re: /added a comment/i,       label: 'Added comment',    color: colors.blue,  bg: colors.blueTint  },
  { re: /new comment on task/i,   label: 'New comment',      color: colors.blue,  bg: colors.blueTint  },
  { re: /acknowledged task/i,     label: 'Acknowledged',     color: colors.green, bg: colors.greenTint },
  { re: /task acknowledged/i,     label: 'Acknowledged',     color: colors.green, bg: colors.greenTint },
  { re: /completed task/i,        label: 'Completed',        color: colors.green, bg: colors.greenTint },
  { re: /task completed/i,        label: 'Completed',        color: colors.green, bg: colors.greenTint },
  { re: /cancelled task/i,        label: 'Cancelled',        color: colors.red,   bg: colors.redTint   },
  { re: /task cancelled/i,        label: 'Cancelled',        color: colors.red,   bg: colors.redTint   },
  { re: /cancellation reversed/i, label: 'Cancellation reversed', color: colors.blue, bg: colors.blueTint },
  { re: /reversed cancellation/i, label: 'Cancellation reversed', color: colors.blue, bg: colors.blueTint },
  { re: /moved task to blocked/i, label: 'Moved to Blocked', color: colors.red,   bg: colors.redTint   },
  { re: /moved task to waiting/i, label: 'Moved to Waiting', color: colors.amber, bg: colors.amberTint },
  { re: /moved task to \w+/i,     label: 'Status changed',   color: colors.blue,  bg: colors.blueTint  },
]

// ── Finance / Orders: badge keyed off the stable enum type ───────────────────
const TYPE_BADGES: Record<string, { label: string; color: string; bg: string }> = {
  // Finance
  finance_submitted:         { label: 'Needs review',    color: colors.amber, bg: colors.amberTint },
  finance_resubmitted:       { label: 'Resubmitted',     color: colors.blue,  bg: colors.blueTint  },
  finance_clarification:     { label: 'Clarification',   color: colors.blue,  bg: colors.blueTint  },
  // The event KEYS are history and are never renamed; only the badge a person
  // reads changes, so both routes to this one action say the same word.
  finance_approved_suspense: { label: 'Verified',        color: colors.green, bg: colors.greenTint },
  finance_approved_linked:   { label: 'Verified',        color: colors.green, bg: colors.greenTint },
  finance_rejected:          { label: 'Rejected',        color: colors.red,   bg: colors.redTint   },
  finance_linked:            { label: 'Linked',          color: colors.green, bg: colors.greenTint },
  finance_status_corrected:  { label: 'Status updated',  color: colors.amber, bg: colors.amberTint },
  // Cash handover (20270410000000): amber/red where somebody must act, blue/green where it reports.
  finance_handover_requested: { label: 'Accept cash',     color: colors.amber, bg: colors.amberTint },
  finance_handover_reminder:  { label: 'Still waiting',   color: colors.red,   bg: colors.redTint   },
  finance_handover_disputed:  { label: 'Not received',    color: colors.red,   bg: colors.redTint   },
  finance_handover_accepted:  { label: 'Accepted',        color: colors.green, bg: colors.greenTint },
  finance_handover_cancelled: { label: 'Cancelled',       color: colors.blue,  bg: colors.blueTint  },
  // Orders
  order_submitted:           { label: 'Needs review',    color: colors.amber, bg: colors.amberTint },
  order_assigned:            { label: 'Assigned',        color: colors.blue,  bg: colors.blueTint  },
  order_clarification:       { label: 'Clarification',   color: colors.blue,  bg: colors.blueTint  },
  order_resubmitted:         { label: 'Resubmitted',     color: colors.blue,  bg: colors.blueTint  },
  order_rejected:            { label: 'Rejected',        color: colors.red,   bg: colors.redTint   },
  order_converted:           { label: 'Converted',       color: colors.green, bg: colors.greenTint },
  // Confirmed Order updates (20261202000000). Blue for the three that report a
  // move somebody made; amber for payment, which is the one a reader may have
  // to reconcile against a bank statement before the Order can proceed.
  order_update_status:       { label: 'Status changed',  color: colors.blue,  bg: colors.blueTint  },
  order_update_amended:      { label: 'Order amended',   color: colors.blue,  bg: colors.blueTint  },
  order_update_production:   { label: 'Production',      color: colors.blue,  bg: colors.blueTint  },
  order_update_payment:      { label: 'Payment',         color: colors.amber, bg: colors.amberTint },
  // The PI-to-operations handoff (20261229000000). Amber for the request,
  // because the reviewer must decide it; blue for the decision, which reports
  // what operations said and asks nothing further of the approver here.
  order_operations_review_requested: { label: 'Operations review', color: colors.amber, bg: colors.amberTint },
  order_operations_review_decided:   { label: 'Operations decided', color: colors.blue, bg: colors.blueTint },
  // PI submissions — the reduced-payment exception. Amber for the request,
  // because somebody must decide it before an Order number can exist; green and
  // red for the two outcomes, which are what the salesperson is waiting on.
  pi_exception_requested:    { label: 'Needs approval',  color: colors.amber, bg: colors.amberTint },
  pi_exception_approved:     { label: 'Approved',        color: colors.green, bg: colors.greenTint },
  pi_exception_rejected:     { label: 'Rejected',        color: colors.red,   bg: colors.redTint   },
  // A revised PI on a Confirmed Order (20261119000000). Amber for the proposal,
  // because an administrator must decide it before it changes anything.
  pi_revision_proposed:      { label: 'Needs approval',  color: colors.amber, bg: colors.amberTint },
  pi_revision_approved:      { label: 'Approved',        color: colors.green, bg: colors.greenTint },
  pi_revision_rejected:      { label: 'Rejected',        color: colors.red,   bg: colors.redTint   },
  // Design Files / Client PO submissions (20270112000000): amber while somebody
  // must decide; blue for the decision, which reports what was decided.
  order_document_review_requested: { label: 'Documents to review', color: colors.amber, bg: colors.amberTint },
  order_document_review_decided:   { label: 'Documents decided',   color: colors.blue,  bg: colors.blueTint  },
  // 20270321000001: amber where somebody must act, blue where it reports.
  pi_review_requested:     { label: 'Needs approval',  color: colors.amber, bg: colors.amberTint },
  pi_review_decided:       { label: 'PI decided',      color: colors.blue,  bg: colors.blueTint  },
  pi_correction_requested: { label: 'Correction asked', color: colors.amber, bg: colors.amberTint },
  pi_correction_resolved:  { label: 'Corrected',       color: colors.green, bg: colors.greenTint },
  pi_correction_rejected:  { label: 'Not corrected',   color: colors.red,   bg: colors.redTint   },
  order_change_requested:  { label: 'Change requested', color: colors.amber, bg: colors.amberTint },
  order_change_decided:    { label: 'Change decided',  color: colors.blue,  bg: colors.blueTint  },
  repair_notice:           { label: 'Repair',          color: colors.blue,  bg: colors.blueTint  },
  dispatch_plan_shared:    { label: 'Dispatch plan',   color: colors.blue,  bg: colors.blueTint  },
  order_update_approval:   { label: 'Fabric & Finish', color: colors.blue,  bg: colors.blueTint  },
  // Assets & Access
  asset_request_submitted:      { label: 'Needs review',   color: colors.amber, bg: colors.amberTint },
  asset_edit_request_submitted: { label: 'Needs review',   color: colors.amber, bg: colors.amberTint },
  asset_request_approved:       { label: 'Approved',       color: colors.green, bg: colors.greenTint },
  asset_edit_request_approved:  { label: 'Approved',       color: colors.green, bg: colors.greenTint },
  asset_request_rejected:       { label: 'Rejected',       color: colors.red,   bg: colors.redTint   },
  asset_edit_request_rejected:  { label: 'Rejected',       color: colors.red,   bg: colors.redTint   },
  asset_assigned:               { label: 'Assigned',       color: colors.blue,  bg: colors.blueTint  },
  asset_transferred:            { label: 'Transferred',    color: colors.blue,  bg: colors.blueTint  },
  asset_transfer_acknowledged:  { label: 'Accepted',       color: colors.green, bg: colors.greenTint },
  asset_returned:               { label: 'Returned',       color: colors.green, bg: colors.greenTint },
  asset_lost:                   { label: 'Lost',           color: colors.red,   bg: colors.redTint   },
  asset_recovered:              { label: 'Recovered',      color: colors.green, bg: colors.greenTint },
  asset_repair_sent:            { label: 'Sent for repair', color: colors.amber, bg: colors.amberTint },
  asset_repair_returned:        { label: 'Back from repair', color: colors.green, bg: colors.greenTint },
  asset_warranty_expiring:      { label: 'Warranty expiring', color: colors.amber, bg: colors.amberTint },
  asset_edited:                 { label: 'Updated',        color: colors.blue,  bg: colors.blueTint  },
  asset_warranty_updated:       { label: 'Warranty',       color: colors.blue,  bg: colors.blueTint  },
  asset_service_added:          { label: 'Service logged', color: colors.blue,  bg: colors.blueTint  },
  asset_document_uploaded:      { label: 'Document',       color: colors.blue,  bg: colors.blueTint  },
  asset_retired:                { label: 'Retired',        color: colors.amber, bg: colors.amberTint },
  asset_disposed:               { label: 'Disposed',       color: colors.red,   bg: colors.redTint   },
  asset_restored:               { label: 'Restored',       color: colors.green, bg: colors.greenTint },
  access_granted:               { label: 'Access granted', color: colors.green, bg: colors.greenTint },
  access_updated:               { label: 'Access updated', color: colors.blue,  bg: colors.blueTint  },
  access_revoked:               { label: 'Access revoked', color: colors.red,   bg: colors.redTint   },
  access_restored:              { label: 'Access restored', color: colors.green, bg: colors.greenTint },
  // Employee-raised issues. Amber like every other "needs review" event, and
  // labelled as the thing it is — these used to fall through to the neutral
  // "Activity" badge, which read as a log entry rather than as a person
  // disputing their own attendance or pay.
  attendance_issue_raised:      { label: 'Issue raised',   color: colors.amber, bg: colors.amberTint },
  payroll_issue_raised:         { label: 'Issue raised',   color: colors.amber, bg: colors.amberTint },
  // The admin's decision, sent back to the employee who raised it. Blue rather
  // than green or red because one type carries both outcomes — which one it was
  // is stated in the title, and a green chip over the word "rejected" would be
  // worse than a neutral one.
  attendance_issue_reviewed:    { label: 'Issue reviewed', color: colors.blue,  bg: colors.blueTint  },
  payroll_issue_reviewed:       { label: 'Issue reviewed', color: colors.blue,  bg: colors.blueTint  },
  // Attendance requests. Amber = waiting for a decision; blue for the outcome,
  // which (approved or rejected) is stated in the title.
  attendance_request_submitted: { label: 'Request',         color: colors.amber, bg: colors.amberTint },
  attendance_request_decided:   { label: 'Request decided', color: colors.blue,  bg: colors.blueTint  },
  attendance_machine_stopped:   { label: 'Machine',         color: colors.red,   bg: colors.redTint   },
  day_close_hold:               { label: 'Day Close',       color: colors.red,   bg: colors.redTint   },
  // Sales. Red = a lead is slipping; amber = waiting on the person; blue = news about a lead.
  sales_lead_allotted:          { label: 'New lead',        color: colors.blue,  bg: colors.blueTint  },
  sales_followups_due:          { label: 'Follow-ups',      color: colors.amber, bg: colors.amberTint },
  sales_first_call_missed:      { label: 'First call',      color: colors.red,   bg: colors.redTint   },
  sales_lead_enquired_again:    { label: 'Came back',       color: colors.blue,  bg: colors.blueTint  },
  sales_lead_reminder:          { label: 'Reminder',        color: colors.amber, bg: colors.amberTint },
  sales_lead_waiting:           { label: 'To allot',        color: colors.amber, bg: colors.amberTint },
  // Inventory bookings. Amber = waiting for an approver; blue = the decision, whose outcome is in the title.
  inventory_booking_requested:  { label: 'Needs a decision', color: colors.amber, bg: colors.amberTint },
  inventory_booking_decided:    { label: 'Booking update',   color: colors.blue,  bg: colors.blueTint  },
  // Incentives. Amber = waiting for the person; blue = news; red = sent back.
  incentive_help_requested:     { label: 'Needs your answer', color: colors.amber, bg: colors.amberTint },
  incentive_help_answered:      { label: 'Help answered',     color: colors.blue,  bg: colors.blueTint  },
  incentive_note_returned:      { label: 'Returned',          color: colors.red,   bg: colors.redTint   },
  incentive_note_approved:      { label: 'Approved',          color: colors.green, bg: colors.greenTint },
  incentive_offer_ready:        { label: 'Needs your answer', color: colors.amber, bg: colors.amberTint },
  incentive_offer_accepted:     { label: 'Accepted',          color: colors.green, bg: colors.greenTint },
}

const NEUTRAL_BADGE = { label: 'Activity', color: colors.muted, bg: colors.float }

// Finance destinations follow where the record actually lives:
//   * /finance/received covers approved rows (status approved_linked /
//     approved_unlinked), so approval/link events point there (`?payment=`).
//     That route is now a resolver: it reads the payment's linkage and forwards
//     to Linked or Non-Linked Payments, so this stays one stable href even
//     though a payment moves between the two pages over its life.
//   * /finance loads every other status (pending, needs_clarification,
//     rejected, suspense), so all remaining events point there (`?request=`).
// Both reuse each page's existing deep-link handling.
const FINANCE_RECEIVED_EVENTS = new Set([
  'finance_approved_suspense',
  'finance_approved_linked',
  'finance_linked',
])

// Task title → actor: text before the matched verb, minus filler words.
function parseTaskActor(title: string, matchIndex: number): string | null {
  const before = title.slice(0, matchIndex).trim()
  return before.length > 0 && !/^(task|new|a)$/i.test(before) ? before : null
}

export function getNotificationMeta(n: Notification): NotificationMeta {
  const type = n.type ?? ''

  // ── Employee-raised attendance and payroll issues ──────────────────────────
  // Each lands where an admin would actually deal with it, not on a list of
  // complaints.
  //
  // ATTENDANCE goes to the correction log, beside the tool that fixes the day
  // and beside the queue the issue is already listed in. That is the review
  // location, so it stays a plain link.
  //
  // PAYROLL cannot be a plain link. The screen an admin needs is the disputed
  // payslip — /payroll/results/[periodId]/[employeeId], where the figures, the
  // employee's stated reason and Resolve/Reject are one page — and that needs
  // two ids, while `entity_id` is a single uuid column holding the OBJECTION.
  // `/payroll` alone was the wrong answer: it is the list of periods, and an
  // admin landing there still has to find the month, then the employee, then
  // the issue.
  //
  // So the objection id is carried as a deep-link parameter and /payroll
  // resolves it — reading the period and employee back through the objection's
  // own foreign key, server-side, in /api/objections. Same shape as Finance's
  // `/finance/received?payment=` resolver. Deliberately NOT a second id in the
  // URL: a route built from ids a caller supplies is a route a caller can point
  // at somebody else's payslip.
  if (type === 'attendance_issue_raised' || type === 'payroll_issue_raised') {
    const isAttendance = type === 'attendance_issue_raised'
    const href = isAttendance
      ? '/attendance/correction-log'
      : (n.entity_id ? `/payroll?${ISSUE_PARAM}=${n.entity_id}` : '/payroll')
    return {
      category: 'other',
      heading: isAttendance ? 'Attendance' : 'Payroll',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href,
      actionLabel: 'Review issue',
    }
  }

  // ── The decision, sent back to the employee who raised it ──────────────────
  // The mirror of the branch above, and the same reasoning about ids: one
  // destination for both subjects, because from the employee's side there is
  // one place their reports live — /my-issues. The objection id travels in
  // `entity_id` and is resolved there against a list /api/objections has
  // already pinned to the caller's own rows, so an id that is not theirs
  // selects nothing and the link cannot become a way to read a colleague's
  // dispute.
  //
  // Order is not load-bearing: both branches test exact type equality, and
  // neither `attendance_issue_reviewed` nor `payroll_issue_reviewed` matches
  // any of the `startsWith` prefixes below (finance / order / access_ / asset)
  // or any Task title pattern. It sits here because it belongs beside the
  // branch it mirrors.
  if (type === 'attendance_issue_reviewed' || type === 'payroll_issue_reviewed') {
    const isAttendance = type === 'attendance_issue_reviewed'
    return {
      category: 'other',
      heading: isAttendance ? 'Attendance' : 'Payroll',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: n.entity_id ? `/my-issues?${ISSUE_PARAM}=${n.entity_id}` : '/my-issues',
      actionLabel: 'View issue',
    }
  }

  // ── Attendance requests ────────────────────────────────────────────────────
  // The admin lands on the queue and the employee on their own requests, each
  // with the request's id so the page can scroll to and highlight it. The id
  // grants nothing: the queue is admin-only and the employee's list is pinned
  // to their own rows by the API, whatever id the link carries.
  if (type === 'attendance_request_submitted' || type === 'attendance_request_decided') {
    const toAdmin = type === 'attendance_request_submitted'
    return {
      category: 'other',
      heading: 'Attendance',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: toAdmin
        ? (n.entity_id ? `/attendance/requests?request=${n.entity_id}` : '/attendance/requests')
        : (n.entity_id ? `/my-attendance?request=${n.entity_id}#my-requests` : '/my-attendance#my-requests'),
      actionLabel: toAdmin ? 'Review request' : 'View request',
    }
  }

  // ── Attendance machine ─────────────────────────────────────────────────────
  // Addressed to admins only, who land on the screen that says what to check.
  if (type === 'attendance_machine_stopped') {
    return {
      category: 'other',
      heading: 'Attendance',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: '/attendance/today',
      actionLabel: 'Open Today',
    }
  }

  // ── Day Close, the attendance hold ─────────────────────────────────────────
  // To the person themselves: the Today card on Task Management is where the open work is closed.
  if (type === 'day_close_hold') {
    return {
      category: 'other',
      heading: 'Day Close',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: '/dashboard',
      actionLabel: 'Open my day',
    }
  }

  // ── Sales ──────────────────────────────────────────────────────────────────
  // entity_id is the LEAD: the board opens it, and the database decides whether this person may see it. A row with no
  // lead is about a whole day: a salesperson lands on My day, a manager on the Team page.
  if (type.startsWith('sales_')) {
    const toManager = type === 'sales_first_call_missed' && /first call/.test(n.title)
    // A lead nobody holds yet is allotted in the Lead Master, on its Not allotted list.
    // An alarm about the WhatsApp connection itself (sales_whatsapp_tell_admins, 20271040000000) goes to Admins only.
    if (type === 'sales_lead_waiting' && n.title.startsWith('WhatsApp alarm')) {
      return { category: 'other', heading: 'Sales', headingIsActor: false, badge: { label: 'Alarm', color: colors.red, bg: colors.redTint },
        href: '/admin/control-center/whatsapp-connection', actionLabel: 'Open' }
    }
    if (type === 'sales_lead_waiting') {
      return { category: 'other', heading: 'Sales', headingIsActor: false, badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
        href: '/sales/lead-master?period=all&holder=none', actionLabel: 'Allot it' }
    }
    return {
      category: 'other',
      heading: 'Sales',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: n.entity_id ? `/sales/board?lead=${n.entity_id}` : toManager ? '/sales/team' : '/sales/my-day',
      actionLabel: n.entity_id ? 'Open lead' : toManager ? 'Open Team' : 'Open My day',
    }
  }

  // ── Inventory ──────────────────────────────────────────────────────────────
  // entity_id is the BOOKING. An approver lands on the queue, the salesperson on their own requests; the id
  // grants nothing (the list is scoped by the database to what the caller may see).
  if (type === 'inventory_booking_requested' || type === 'inventory_booking_decided') {
    const toApprover = type === 'inventory_booking_requested'
    return {
      category: 'other',
      heading: 'Stock & Materials',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: n.entity_id ? `/inventory/requests?request=${n.entity_id}` : '/inventory/requests',
      actionLabel: toApprover ? 'Review request' : 'View request',
    }
  }

  // ── Incentives ─────────────────────────────────────────────────────────────
  // entity_id is the ORDER. A help request opens Help requests, where the senior answers; the rest open My Incentive, whose
  // "things that need you" list and order list say where each order stands. The id grants nothing: every page reads as the
  // signed-in person.
  if (type === 'incentive_help_requested' || type === 'incentive_help_answered' || type === 'incentive_note_returned' || type === 'incentive_note_approved') {
    return {
      category: 'other',
      heading: 'My Role & Pay',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: type === 'incentive_help_requested' ? '/my-incentive/help' : '/my-incentive',
      actionLabel: type === 'incentive_help_requested' ? 'Answer' : type === 'incentive_note_returned' ? 'Fix it' : 'Open My Incentive',
    }
  }

  // A final offer (20271060000000): the person opens their own page, the owner opens the private pages. Neither link names an offer.
  if (type === 'incentive_offer_ready' || type === 'incentive_offer_accepted') {
    return {
      category: 'other',
      heading: 'My Role & Pay',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: type === 'incentive_offer_ready' ? '/my-offer' : '/my-incentive/owner',
      actionLabel: type === 'incentive_offer_ready' ? 'Read and accept' : 'Open',
    }
  }

  // A private message: entity_id is the sender, and the link opens the chat.
  if (type === 'direct_message') {
    return {
      category: 'other',
      heading: 'Messages',
      headingIsActor: false,
      badge: NEUTRAL_BADGE,
      href: n.entity_id ? `/tasks/work?view=messages&with=${n.entity_id}` : '/tasks/work?view=messages',
      actionLabel: 'Open',
    }
  }

  // ── Review Workflow ────────────────────────────────────────────────────────
  // A custom review waiting for a decision. entity_id is the SUBMISSION, and
  // the link opens it inside Custom Submissions, where the proof, the
  // employee's note and Approve / Reject are one sheet. Exact type equality,
  // so no `startsWith` prefix below can claim these.
  if (type === 'customer_review_submitted' || type === 'customer_review_reapplied') {
    return {
      category: 'other',
      heading: 'Review Workflow',
      headingIsActor: false,
      badge: type === 'customer_review_submitted'
        ? { label: 'Needs approval', color: colors.amber, bg: colors.amberTint }
        : { label: 'Reapplied',      color: colors.blue,  bg: colors.blueTint  },
      href: n.entity_id ? `/customer-reviews/custom?submission=${n.entity_id}` : '/customer-reviews/custom',
      actionLabel: 'Open review',
    }
  }

  // The employee's own review was decided or put on hold: their list is on the module landing page.
  if (type === 'customer_review_approved' || type === 'customer_review_rejected' || type === 'customer_review_on_hold') {
    return {
      category: 'other',
      heading: 'Review Workflow',
      headingIsActor: false,
      badge: type === 'customer_review_approved'
        ? { label: 'Approved', color: colors.green, bg: colors.greenTint }
        : type === 'customer_review_rejected'
          ? { label: 'Rejected', color: colors.red, bg: colors.redTint }
          : { label: 'On hold',  color: colors.blue, bg: colors.blueTint },
      href: '/customer-reviews',
      actionLabel: 'See my reviews',
    }
  }

  // To the reviewers: a held review is live now (opens it), or the daily nudge (opens the queue).
  if (type === 'customer_review_live_again' || type === 'customer_review_reminder') {
    return {
      category: 'other',
      heading: 'Review Workflow',
      headingIsActor: false,
      badge: type === 'customer_review_live_again'
        ? { label: 'Live now',       color: colors.amber, bg: colors.amberTint }
        : { label: 'Reviews to check', color: colors.amber, bg: colors.amberTint },
      href: type === 'customer_review_live_again' && n.entity_id
        ? `/customer-reviews/custom?submission=${n.entity_id}`
        : '/customer-reviews/custom',
      actionLabel: type === 'customer_review_live_again' ? 'Open review' : 'Open the queue',
    }
  }

  // ── Finance cash handover ──────────────────────────────────────────────────
  // entity_id is the HANDOVER. /handover/[id] is open to its two participants
  // whether or not they hold Finance access, so the link works for any employee.
  if (type.startsWith('finance_handover_')) {
    return {
      category: 'finance',
      heading: 'Finance',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: n.entity_id ? `/handover/${n.entity_id}` : '/finance',
      actionLabel: type === 'finance_handover_requested' || type === 'finance_handover_reminder'
        ? 'Review handover'
        : 'View handover',
    }
  }

  // ── Finance ────────────────────────────────────────────────────────────────
  if (type.startsWith('finance')) {
    const badge = TYPE_BADGES[type] ?? NEUTRAL_BADGE
    const href = n.entity_id
      ? (FINANCE_RECEIVED_EVENTS.has(type)
          ? `/finance/received?payment=${n.entity_id}`
          : `/finance?tab=all&request=${n.entity_id}`)
      : '/finance'
    return {
      category: 'finance',
      heading: 'Finance',
      headingIsActor: false,
      badge,
      href,
      actionLabel: 'View details',
    }
  }

  // ── Orders ─────────────────────────────────────────────────────────────────
  // Every Order notification carries the Order REQUEST id in entity_id and
  // deep-links to that request's own detail page (/orders/requests/[id]) —
  // except order_converted, whose subject is the Confirmed Order that was just
  // created. That one carries the ORDER id instead (set at the call site in the
  // Convert modal) and points at the Order's own detail page, because a
  // converted request is removed from the Order Requests list.
  //
  // `from=all` is the list tab the reader returns to via the detail page's Back
  // control — the "All" scope, the same one this link used to select when it
  // opened the list with a modal on top.
  // ── PI submissions ─────────────────────────────────────────────────────────
  // A reduced-payment exception belongs to ONE PI, and entity_id carries that
  // submission's id, so the link opens the PI itself — where the payment
  // position, the reason and the two decision controls all are. Tested before
  // the `order` prefix below only because these types do not carry it; they are
  // listed here so a reader finds them beside the Orders branch they belong to.
  // A REVISED PI (pi_revision_*) is the same: entity_id is the source PI's
  // submission id (/api/orders/submissions/notify), and the PI page leads on to
  // its Order. Until 2026-10-19 these fell through to "other" and were never
  // listed in any feed.
  if (type.startsWith('pi_exception') || type.startsWith('pi_revision')
      || type.startsWith('pi_review') || type.startsWith('pi_correction')) {
    // ONE TYPE, TWO OUTCOMES: pi_review_decided covers "sent back" and "rejected"
    // (order_submission_review_notify writes both under it). The salesperson must
    // see at a glance which, so the badge follows the title the trigger wrote.
    // Since 20270509000000 the titles are one line ("… was returned to you",
    // "… was closed (deal lost)"); notices written before keep their old words
    // and their old badges.
    let badge = TYPE_BADGES[type] ?? NEUTRAL_BADGE
    if (type === 'pi_review_decided') {
      const title = n.title ?? ''
      if (/was returned to you/i.test(title)) badge = { label: 'Returned to Sales', color: colors.amber, bg: colors.amberTint }
      else if (/was closed \(deal lost\)/i.test(title)) badge = { label: 'Closed: deal lost', color: colors.red, bg: colors.redTint }
      else if (/^Changes were requested/i.test(title)) badge = { label: 'Changes requested', color: colors.amber, bg: colors.amberTint }
      else if (/was rejected/i.test(title)) badge = { label: 'Rejected', color: colors.red, bg: colors.redTint }
    }
    return {
      category: 'order',
      heading: 'Orders',
      headingIsActor: false,
      badge,
      href: n.entity_id ? `/orders/drafts/${n.entity_id}` : '/orders/drafts',
      actionLabel: 'View PI',
    }
  }

  // A repair after delivery (20271098000000): entity_id is the issue.
  if (type === 'repair_notice') {
    return { category: 'order', heading: 'Repairs', headingIsActor: false, badge: TYPE_BADGES[type], href: n.entity_id ? `/repairs/${n.entity_id}` : '/repairs', actionLabel: 'Open the repair' }
  }

  // The Dispatch plan was shared or changed (20271027000000): one page, no record id.
  if (type === 'dispatch_plan_shared') {
    return { category: 'order', heading: 'Orders', headingIsActor: false, badge: TYPE_BADGES[type], href: '/orders/dispatch-plan', actionLabel: 'Open the plan' }
  }

  if (type.startsWith('order')) {
    let badge = TYPE_BADGES[type] ?? NEUTRAL_BADGE
    // The approver's "sent back to you" (send_order_handoff_to_sales, 20270619000000)
    // rides the Operations-decided type; its badge follows the title, as the PI
    // review notices' do, so it does not read as an Operations decision.
    if (type === 'order_operations_review_decided' && /sent PI V\d+ back to you/i.test(n.title ?? '')) {
      badge = { label: 'Returned to Sales', color: colors.amber, bg: colors.amberTint }
    }
    // The salesperson's reply to that send-back, addressed to the approver (20270718000000): it waits on them.
    if (type === 'order_operations_review_decided' && /replied on PI V\d+/i.test(n.title ?? '')) {
      badge = { label: 'Sales replied', color: colors.amber, bg: colors.amberTint }
    }
    // AN ORDER UPDATE'S entity_id IS THE CONFIRMED ORDER, so it opens the Order
    // itself — the same destination order_converted has always used, and the
    // page whose Activity trail explains what the sentence said. Opening it is
    // also what marks that reader's updates for this Order read, so the link
    // and the unread state cannot disagree about where "seen" happens.
    // THE OPERATIONS HANDOFF opens the Order at its Operations review card,
    // which names the exact PI version awaiting the reader and holds the two
    // decision controls. entity_id is the Order.
    // DESIGN FILES / CLIENT PO opens the Order at its Documents card, where the
    // submission and its Review change control are (queueHref).
    const href = n.entity_id
      ? (OPERATIONS_REVIEW_TYPE_SET.has(type)
          ? `/orders/${n.entity_id}#${OPERATIONS_REVIEW_ANCHOR}`
          : DOCUMENT_REVIEW_TYPE_SET.has(type)
            ? `/orders/${n.entity_id}#documents`
          : type === 'order_converted' || ORDER_UPDATE_TYPE_SET.has(type) || ORDER_RECORD_TYPE_SET.has(type)
            ? `/orders/${n.entity_id}`
            : `/orders/requests/${n.entity_id}?from=all`)
      : (DOCUMENT_REVIEW_TYPE_SET.has(type) ? '/orders/all' : '/orders/requests')
    return {
      category: 'order',
      heading: 'Orders',
      headingIsActor: false,
      badge,
      href,
      actionLabel: 'View details',
    }
  }

  // ── Access Register ────────────────────────────────────────────────────────
  // Access records have no detail route, so entity_id is stored for traceability
  // and the link goes to the register itself. Building `/assets-access/<id>`
  // from an access id would open the ASSET detail page on an id no asset has —
  // a link that resolves to "this asset does not exist". Note `access_*` does
  // not match the `asset` prefix tested below, so this branch is reached.
  if (type.startsWith('access_')) {
    return {
      category: 'asset',
      heading: 'Access',
      headingIsActor: false,
      badge: TYPE_BADGES[type] ?? NEUTRAL_BADGE,
      href: '/assets-access?view=access-register',
      actionLabel: 'View access',
    }
  }

  // ── Assets & Access ────────────────────────────────────────────────────────
  // entity_id carries the ASSET id, and every asset has its own permanent
  // detail page — so a custody, service or warranty notification opens the
  // record it is about.
  //
  // Change-request events are the deliberate exception: an APPROVED removal
  // deletes the asset, so a link to /assets-access/<id> would open a page that
  // no longer exists. Those point at the Asset Requests screen instead, where
  // the decision itself is still readable.
  if (type.startsWith('asset')) {
    const badge = TYPE_BADGES[type] ?? NEUTRAL_BADGE
    const isRequestEvent = type.includes('request')
    const href = isRequestEvent
      ? '/assets-access?view=asset-requests'
      : n.entity_id
        ? `/assets-access/${n.entity_id}`
        : '/assets-access?view=asset-inventory'
    return {
      category: 'asset',
      heading: 'Assets',
      headingIsActor: false,
      badge,
      href,
      actionLabel: isRequestEvent ? 'View request' : 'View asset',
    }
  }

  // ── Task Management ──────────────────────────────────────────────────────────
  const title = n.title ?? ''
  for (const p of TASK_PATTERNS) {
    const m = p.re.exec(title)
    if (!m) continue
    return {
      category: 'task',
      heading: parseTaskActor(title, m.index) ?? 'System',
      headingIsActor: parseTaskActor(title, m.index) != null,
      badge: { label: p.label, color: p.color, bg: p.bg },
      href: n.task_id ? `/tasks/${n.task_id}` : null,
      actionLabel: 'View Task',
    }
  }

  // ── Fallback ─────────────────────────────────────────────────────────────────
  return {
    category: n.task_id ? 'task' : 'other',
    heading: 'System',
    headingIsActor: false,
    badge: NEUTRAL_BADGE,
    href: n.task_id ? `/tasks/${n.task_id}` : null,
    actionLabel: n.task_id ? 'View Task' : 'View details',
  }
}
