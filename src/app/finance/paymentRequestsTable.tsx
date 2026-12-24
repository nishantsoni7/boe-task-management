'use client'

// Split out of page.tsx (it had grown past 3,000 lines). Nothing here changed.

import React from 'react'
import { Pencil, RotateCcw, StickyNote, Trash2 } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { colors } from '@/lib/tokens'
import { canDeletePayment } from '@/lib/finance/paymentDeletion'
import { canDeleteOwnPaymentRequest } from '@/lib/finance/ownPaymentRequestDeletion'
import { customerDisplayName, paymentModeLabel } from '@/lib/finance/paymentEntry'
import { paymentAgainstDisplay, type PaymentDestination } from '@/lib/finance/paymentDestination'
import { fmtDate, fmtAmount, canManageRequest, isStaleClarification, type PaymentRequest } from './paymentRequestsModel'
import { StatusBadge, StaleBadge } from './paymentRequestsAtoms'
import { PaymentIdChip } from './components/PaymentIdChip'
import { FinancePerson } from './components/FinanceListParts'
import { BankMarkChip, PiWaitingChip } from './bankMarkUi'
import type { BankMark } from '@/lib/finance/bankMarks'
import { paymentAdminNotePreview, type PaymentAdminNote } from '@/lib/finance/paymentAdminNotes'

// ── Delete confirm modal (admin only) ────────────────────────────────────────
//
// THE SHARED MODAL NOW, not a bespoke copy. Deletion is admin-only for a
// payment of ANY status (20261011000000 §3), requires a reason and the typed
// Payment ID, and goes through the durable claim protocol at
// /api/finance/payments/delete — exactly what
// @/components/finance/DeletePaymentModal already implements, and what
// Received Payments uses too. This page used to keep its own DeleteConfirmModal
// calling the OLD 1-argument begin_finance_payment_deletion with no reason or
// confirmation; that shape no longer exists server-side, so the bespoke copy is
// retired in favour of the one shared implementation. See the render call site
// near the bottom of this file for the wiring.

// ── Payments table ────────────────────────────────────────────────────────────

export const TH_STYLE: React.CSSProperties = {
  // Notion-style header (redesign 2026-10): 36px, quiet grey, no fill. The
  // global table rule still forces sentence case on screen.
  height: '36px',
  padding: '0 10px',
  textAlign: 'left',
  fontSize: '12px',
  fontWeight: 500,
  color: '#686D6C',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  whiteSpace: 'nowrap',
  borderBottom: '1px solid #ECE7E0',
  background: '#FFFFFF',
}

// Exported for src/app/finance/paymentRequestsTable.render.test.tsx, which
// renders this table for real rather than pinning strings in this file: a
// source guard cannot prove that a column landed in the markup in the right
// place, that a removed badge is actually absent, or that a null payment mode
// came out as an em dash instead of the word "null".
export function PaymentsTable({
  rows,
  destinations,
  isAdmin,
  userId,
  cutoff,
  highlightId,
  onRowClick,
  onEdit,
  onDelete,
  againstHref = () => null,
  salesView = false,
  totals = null,
  bankMarks = null,
  piWaiting = null,
  adminNotes,
  onAdminNote,
}: {
  /**
   * The admin's private notes, by payment id — passed ONLY to an admin (with
   * onAdminNote); for everybody else both stay undefined and no note control is
   * drawn. 'loading' / 'failed' draw the icon switched off with its reason, never
   * as "no note": an icon that looked empty while the read had failed would invite
   * a second note over the first. The database refuses everybody but an admin.
   */
  adminNotes?: ReadonlyMap<string, PaymentAdminNote> | 'loading' | 'failed'
  /** Opens the small note popup for a row. */
  onAdminNote?: (r: PaymentRequest) => void
  /** Payments whose PI cannot be approved until they are decided. Only with bankMarks. */
  piWaiting?: ReadonlySet<string> | null
  /**
   * Whether each payment is in the bank, by payment id — ONLY for a holder of
   * finance.reconcile (the page passes null to everybody else, and the chip draws
   * nothing). Information for the verifier; never a decision on the payment.
   */
  bankMarks?: Map<string, BankMark> | null
  /**
   * THE SALESPERSON'S LIST (not an admin, not a payment approver, not a company-
   * wide Finance viewer): Payment ID, Client, Against, Total Before GST, Payment
   * Request Amount, Payment Date, Payment Mode, Actions. Status stays in the tabs
   * and in the request details. A senior's juniors are named under the client.
   * Every other reader keeps the review columns.
   */
  salesView?: boolean
  /**
   * Total Before GST of the PI or Order each payment is for, by payment id, read
   * for the whole page in one batch (loadPaymentTotals). `null` = not read yet;
   * an entry of `null` (or no entry once read) = unavailable.
   */
  totals?: Map<string, number | null> | null
  /**
   * The page of the single Order or PI Draft a payment is for — ONLY when this
   * reader may open it (Orders module entry AND the destination named a record
   * their own RLS returned). Otherwise null, and the cell stays plain text: a
   * visible reference is not permission to open the record.
   */
  againstHref?: (destination: PaymentDestination | null | undefined) => string | null
  rows: PaymentRequest[]
  /**
   * What each payment is FOR, by payment id — read for the whole page in ONE
   * request (loadPaymentDestinations) rather than per row.
   *
   * A MISSING ENTRY IS NOT A SUSPENSE ENTRY. It means the destinations have not
   * arrived yet, and the cells say "Reading…" rather than claiming the payment
   * is attached to nothing.
   */
  destinations: Map<string, PaymentDestination> | null
  /** Ownership rules and creator-facing copy only — not approval authority. */
  isAdmin: boolean
  // NO APPROVAL CAPABILITY IS PASSED HERE ANY MORE. This table drew one
  // approver-only thing — a "Review" chip beside the client name — and that is
  // gone. Approval authority still gates the two places it is actually
  // exercised: the row-click review router (`caps.canApprovePayment && r.status
  // === 'pending_approval'`) and the review modal it opens. A table that took
  // the capability only to tint a cell was an invitation to grow a second,
  // weaker gate beside the real one.
  userId: string
  cutoff: number
  highlightId?: string | null
  /**
   * Opens the ONE payment popup. Anywhere on the row does it (there is no
   * separate View icon): the row is a button for the keyboard too (Enter or
   * Space), and the controls inside it — the Edit/Delete icons, the Against link,
   * the Payment ID copy — act on their own and never open it.
   */
  onRowClick: (r: PaymentRequest) => void
  onEdit: (r: PaymentRequest) => void
  onDelete: (r: PaymentRequest) => void
}) {
  // Height, hairlines and hover are `.fin-table` (globals.css).
  const TD: React.CSSProperties = { padding: '6px 10px', whiteSpace: 'nowrap', verticalAlign: 'middle' }
  // Money in the salesperson's list: right aligned, tabular digits, two decimals
  // (fmtAmount is formatMoney: ₹ + en-IN grouping + exactly two decimals).
  const TD_MONEY: React.CSSProperties = { ...TD, textAlign: 'right', fontSize: '13px', fontVariantNumeric: 'tabular-nums' }

  return (
    // overflowX:auto is retained only as a narrow-mobile fallback; at desktop
    // width the compact 9-column set fits without scrolling (no forced minWidth).
    // ON A PHONE (owner, 2026-11-05, "phones: content first") each row is a
    // three-line card instead: `.fph-list` and the fph-* slot classes on the
    // cells (globals.css, PHONE PHASE 3 — FINANCE). Same markup, same clicks.
    <div className="fph-list" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <table className="fin-table" style={{ tableLayout: 'auto' }}>
        {/* ── WHY A COLGROUP, AND WHY PERCENTAGES ──────────────────────────
            Every cell in this table is `whiteSpace: nowrap`, so with nothing
            declared the browser gave each column its content width and then
            handed ALL the leftover page width to the widest one — which is
            Client. That is the large blank band between Client and Amount:
            not padding anybody chose, just the residue landing in one place.

            These are hints, not a fixed layout. `table-layout` stays `auto`,
            so a column whose content genuinely needs more than its share
            still takes it, and the three long-text cells keep their own
            ellipsis + title fallback underneath. A fixed layout would have
            clipped names on a 1280px laptop instead, which is the thing this
            change is not allowed to do. They total 100. */}
        {salesView ? (
          <colgroup>
            <col style={{ width: '9%'  }} />{/* Payment ID */}
            <col style={{ width: '17%' }} />{/* Client */}
            <col style={{ width: '20%' }} />{/* Against */}
            <col style={{ width: '12%' }} />{/* Total Before GST */}
            <col style={{ width: '12%' }} />{/* Payment Request Amount */}
            <col style={{ width: '9%'  }} />{/* Payment Date */}
            <col style={{ width: '9%'  }} />{/* Payment Mode */}
            <col style={{ width: '12%' }} />{/* Actions */}
          </colgroup>
        ) : (
        <colgroup>
          {/* REDESIGN 2026-10: the owner's order, sized to the data. */}
          <col style={{ width: '8%'  }} />{/* Payment ID   — monospace, fixed shape */}
          <col style={{ width: '10%' }} />{/* Amount */}
          <col style={{ width: '15%' }} />{/* Client       — truncates past this */}
          <col style={{ width: '8%'  }} />{/* Paid on */}
          <col style={{ width: '8%'  }} />{/* Payment mode */}
          <col style={{ width: '16%' }} />{/* Against      — the longest prose */}
          <col style={{ width: '11%' }} />{/* Added by */}
          <col style={{ width: '13%' }} />{/* Status */}
          <col style={{ width: '11%' }} />{/* Actions */}
        </colgroup>
        )}
        <thead>
          <tr>
            {salesView ? (<>
              <th style={TH_STYLE}>Payment ID</th>
              <th style={TH_STYLE}>Client</th>
              <th style={TH_STYLE}>Against</th>
              <th style={{ ...TH_STYLE, textAlign: 'right' }}>Total Before GST</th>
              <th style={{ ...TH_STYLE, textAlign: 'right' }}>Payment Request Amount</th>
              <th style={TH_STYLE}>Payment Date</th>
              <th style={TH_STYLE}>Payment Mode</th>
              <th style={{ ...TH_STYLE, textAlign: 'right' }}>Actions</th>
            </>) : (<>
            <th style={TH_STYLE}>Payment ID</th>
            <th style={{ ...TH_STYLE, textAlign: 'right' }}>Amount</th>
            <th style={TH_STYLE}>Client</th>
            <th style={TH_STYLE}>Paid on</th>
            <th style={TH_STYLE}>Payment mode</th>
            <th style={TH_STYLE}>Against</th>
            <th style={TH_STYLE}>Added by</th>
            <th style={TH_STYLE}>Status</th>
            <th style={{ ...TH_STYLE, textAlign: 'right' }}>Actions</th>
            </>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const isPending  = r.status === 'pending_approval'
            const isClarif   = r.status === 'needs_clarification'
            const isRejected = r.status === 'rejected'
            const accentColor =
              isPending  ? '#C48A1A' :
              isClarif   ? colors.brand :
              isRejected ? colors.red :
              'transparent'

            // Approved requests are view-only here for everyone, admins
            // included — they belong to Received Payments from that point on.
            const canManage   = canManageRequest(r, isAdmin, userId)
            const showReapply = canManage && !isAdmin && isRejected
            const showEdit    = canManage && !showReapply
            // DELETE IS ADMIN-ONLY, FOR ANY STATUS (20261011000000 §3a) — a
            // narrower, separate rule from canManage, which still grants
            // Edit/Reapply to the submitter of their own unapproved request.
            const showDelete  = canDeletePayment(r, { isAdmin })
            // THE SUBMITTER'S OWN, NEVER-APPROVED REQUEST (soft delete,
            // 20270226000000). Separate from showDelete, which is the admin's
            // hard delete; an admin keeps that one. The database makes the final
            // call on ownership, status and approval history.
            const showDeleteOwn = !showDelete && canDeleteOwnPaymentRequest(r, userId)
            const isHighlighted = r.id === highlightId

            // `undefined` while the page's destinations are still in flight;
            // `null` once they have arrived and this payment has none.
            const destination = destinations ? destinations.get(r.id) ?? null : undefined
            const against = paymentAgainstDisplay(destination)
            const hasDestination = !!destination && destination.kind !== 'suspense'
            const againstLink = againstHref(destination)

            const idCell = (
              <td style={TD} className="fph-l3">
                <PaymentIdChip>{r.human_payment_id}</PaymentIdChip>
              </td>
            )
            // THE CLIENT CELL HOLDS THE CLIENT NAME, AND NOTHING ELSE (no status
            // chip beside it). Truncates instead of widening the table; the full
            // name is in the title.
            const clientCell = (
              <td style={TD} className="fph-title">
                <div
                  title={customerDisplayName(r.client_name)}
                  style={{
                    // Just under the column's own share (15% — about 200px on a
                    // 1366px laptop), so the cap and the column agree.
                    maxWidth: '200px',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    fontSize: '13px', fontWeight: 600,
                    // A payment with no customer is named in the muted tone the
                    // page uses for "nothing recorded".
                    color: r.client_name ? colors.primary : colors.muted,
                  }}
                >
                  {customerDisplayName(r.client_name)}
                </div>
                {/* A senior's list holds their juniors' requests too (20271056000000): say whose. */}
                {salesView && r.submitted_by !== userId && r.submitted_by_name ? <span className="fin-sub">{r.submitted_by_name}</span> : null}
              </td>
            )
            const dateCell = (
              <td style={{ ...TD, fontSize: '12px', color: colors.secondary }} className="fph-l3">
                {fmtDate(r.payment_date)}
              </td>
            )
            // PAYMENT MODE — the value the row already carries (payment_mode is in
            // the bounded list select), through the one formatter every payment
            // surface reads. NOT derived from the destination.
            // On a phone the mode sits beside Against (line 2) in the review
            // list, leaving line 3 room for the ID, the date and Added by.
            const modeCell = (
              <td style={{ ...TD, fontSize: '12px', color: r.payment_mode ? colors.secondary : colors.muted }} className={salesView ? 'fph-l3' : 'fph-l2'}>
                {paymentModeLabel(r.payment_mode)}
              </td>
            )
            // WHAT THIS PAYMENT IS FOR — the destination, from the allocation
            // ledger and the pending intent, linked to the PI Draft or Order when
            // the reader may open it.
            const againstCell = (
              <td style={TD} className="fph-l2 fph-grow">
                <div
                  title={against}
                  style={{ maxWidth: salesView ? '270px' : '190px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '12px', color: hasDestination ? colors.secondary : colors.muted, fontStyle: hasDestination ? 'normal' : 'italic' }}
                >
                  {againstLink ? (
                    // The row's own click must not also open the payment.
                    <Link
                      href={againstLink}
                      prefetch={false}
                      className="boe-record-link"
                      onClick={e => e.stopPropagation()}
                    >
                      {against}
                    </Link>
                  ) : against}
                </div>
              </td>
            )
            // ICONS IN FIXED SLOTS (redesign 2026-10): Edit (or Reapply for a
            // salesperson's rejected request), Delete. There is no View icon: the
            // whole row opens the payment. An action the
            // reader may not take leaves its slot empty, so each icon keeps its
            // place down the column. Every icon has a tooltip and a name.
            const actionButtons = (
              <div
                className="boe-row-actions boe-row-actions--slots"
                style={{ gap: '4px', justifyContent: 'flex-end' }}
                onClick={e => e.stopPropagation()}
              >
                {/* THE ADMIN'S PRIVATE NOTE, first slot, admins only. Grey = no note, amber = it holds one
                    (the hover title carries its first words). Opens a small popup; the row does not open. */}
                {adminNotes !== undefined && onAdminNote && (() => {
                  const ready = typeof adminNotes !== 'string'
                  const adminNote = ready ? adminNotes.get(r.id) : undefined
                  return (
                    <button
                      type="button"
                      onClick={() => onAdminNote(r)}
                      disabled={!ready}
                      className={`boe-row-icon boe-row-icon--note${adminNote ? ' boe-row-icon--note-has' : ''}`}
                      aria-label={adminNote
                        ? `Admin note for ${r.human_payment_id}: ${paymentAdminNotePreview(adminNote.note)}`
                        : `Add admin note for ${r.human_payment_id}`}
                      title={!ready
                        ? (adminNotes === 'failed' ? 'Admin notes could not be read. Press refresh.' : 'Reading admin notes…')
                        : adminNote ? `Admin note: ${paymentAdminNotePreview(adminNote.note)}` : 'Add admin note'}
                    >
                      <StickyNote size={15} aria-hidden="true" />
                    </button>
                  )
                })()}
                {showEdit ? (
                  <button
                    type="button"
                    onClick={() => onEdit(r)}
                    className="boe-row-icon boe-row-icon--edit"
                    aria-label={`Edit payment request ${r.human_payment_id}`}
                    title="Edit"
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                ) : showReapply ? (
                  <button
                    type="button"
                    onClick={() => onEdit(r)}
                    className="boe-row-icon boe-row-icon--allocate"
                    aria-label={`Reapply payment request ${r.human_payment_id}`}
                    title="Reapply"
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                  </button>
                ) : <span className="boe-row-icon-slot" aria-hidden="true" />}
                {(showDelete || showDeleteOwn) ? (
                  <button
                    type="button"
                    onClick={() => onDelete(r)}
                    aria-label={`Delete payment request ${r.human_payment_id}`}
                    className="boe-row-icon boe-row-icon--delete"
                    title="Delete"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                ) : <span className="boe-row-icon-slot" aria-hidden="true" />}
              </div>
            )
            const actionCell = <td style={{ ...TD, textAlign: 'right' }} className="fph-end3">{actionButtons}</td>

            // TOTAL BEFORE GST. Until the page's one batched read settles it says
            // so; once settled, a PI/Order that cannot be resolved (mixed or
            // suspense destination, a record this reader cannot open, no stored
            // total) reads "Unavailable" — never a misleading ₹0.
            const total = totals === null ? undefined : (totals.get(r.id) ?? null)
            const totalCell = (
              <td
                className="fph-end2 fph-total"
                style={{ ...TD_MONEY, color: total === null ? colors.muted : colors.secondary, fontStyle: total === null ? 'italic' : 'normal' }}
                title={total === null
                  ? 'The total before GST of the linked PI or Order could not be resolved'
                  : destination && destination.cancelled
                    ? 'Total before GST of the PI or Order this request was linked to before it was rejected (the link is cancelled)'
                    : undefined}
              >
                {total === undefined ? '…' : total === null ? 'Unavailable' : fmtAmount(total)}
              </td>
            )

            return (
              <tr
                key={r.id}
                id={`payment-row-${r.id}`}
                onClick={() => onRowClick(r)}
                tabIndex={0}
                role="button"
                aria-label={`Open payment ${r.human_payment_id}`}
                onKeyDown={e => {
                  // Only when the row itself has the focus: Enter on a link or an icon
                  // inside it is that control's own.
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(r) }
                }}
                // Status colour now lives in the pill (and its dot), not in a
                // coloured left edge; hover and highlight are .fin-table's.
                data-accent={accentColor}
                className={isHighlighted ? 'is-highlighted' : undefined}
              >
                {salesView ? (
                  <>
                    {idCell}
                    {clientCell}
                    {againstCell}
                    {totalCell}
                    {/* ONLY the amount requested in THIS row — never cumulative. */}
                    <td style={{ ...TD_MONEY, fontWeight: 700, color: colors.primary }} className="fph-end1">{fmtAmount(r.amount)}</td>
                    {dateCell}
                    {modeCell}
                    {actionCell}
                  </>
                ) : (
                  <>
                    {idCell}
                    <td style={TD} className="fin-num fph-end1">
                      <span className="fin-amount">{fmtAmount(r.amount)}</span>
                    </td>
                    {clientCell}
                    {dateCell}
                    {modeCell}
                    {againstCell}
                    <td style={{ ...TD, fontSize: '12px', color: colors.secondary }} className="fph-l3 fph-grow">
                      <FinancePerson name={r.submitted_by_name} />
                    </td>
                    <td style={TD} className="fph-end2">
                      <StatusBadge status={r.status} destination={destination} />
                      {isStaleClarification(r, cutoff) && <StaleBadge />}
                      {bankMarks && <div><BankMarkChip mark={bankMarks.get(r.id)} /></div>}
                      {piWaiting?.has(r.id) && <div><PiWaitingChip /></div>}
                    </td>
                    {actionCell}
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
