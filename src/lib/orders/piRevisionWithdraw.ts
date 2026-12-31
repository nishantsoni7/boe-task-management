// ── WITHDRAWING A REVISED PI (owner, 14 Dec 2026; 20271017000000) ───────────
//
// An approver who sent a revised PI to Operations by mistake takes it back
// before Operations accepts it: the version it replaced is in force again,
// exactly as it was, and Operations' copy of the request goes. Either the
// revised PI waits for a decision again ("Withdraw request"), or it goes back
// to Sales with a comment ("Withdraw and send to sales").
// withdraw_order_pi_revision() re-derives every rule; this only says them.

import type { PiDiff } from './piEdit'
import { ownMoney, type MoneyFormat } from '@/lib/pi/usdMoney'

export type WithdrawMode = 'withdraw' | 'to_sales'

export const WITHDRAW_REQUEST_LABEL = 'Withdraw request'
export const WITHDRAW_TO_SALES_LABEL = 'Withdraw and send to sales'
/**
 * A LATER REVISION WAITS (owner, 29 Dec 2026; 20271089000000). Edited in the
 * app on top of this one, it carries its changes: "Withdraw request" closes
 * this version as merged into it. Everything else is refused
 * (ORDER_PI_WITHDRAW_OTHER_OPEN); null = the button works.
 */
export function withdrawBlockedNote(
  mode: WithdrawMode, live: { version: number; edited: boolean }, waiting: { version: number; mergeable: boolean } | null,
): string | null {
  if (!waiting) return null
  if (!live.edited || !waiting.mergeable) return `PI V${waiting.version} is waiting for a decision. Decide it first.`
  return mode === 'to_sales' ? `PI V${waiting.version} already carries V${live.version}'s changes. Send V${waiting.version} back to Sales instead.` : null
}
export const WITHDRAW_COMMENT_LABEL = 'What should Sales change?'
export const WITHDRAW_COMMENT_MAX_LENGTH = 1000

export const withdrawDialogTitle = (mode: WithdrawMode, version: number) =>
  mode === 'withdraw' ? `Withdraw PI V${version}?` : `Withdraw PI V${version} and send it to Sales?`

export function withdrawNote(mode: WithdrawMode, version: number, previous: number, waiting: number | null = null): string {
  const back = `PI V${previous} becomes the PI in force again, exactly as it was. Operations' request for PI V${version} and its notifications are removed; the Order's activity keeps a record. The ERP and production status do not change.`
  if (waiting !== null) return `${back} PI V${waiting} still waits for your decision and carries PI V${version}'s changes too, so they go to Operations together.`
  return mode === 'withdraw'
    ? `${back} PI V${version} waits for your decision again.`
    : `${back} PI V${version} goes back to the salesperson with your comment.`
}

/**
 * WHO IS OFFERED THE TWO BUTTONS: a reader who may approve a revised PI, not
 * under View As, while the version in force is a revision (V2 or later) that
 * Operations has not accepted, on an Order that is still open.
 */
export function canWithdrawRevision(input: {
  mayApproveRevision: boolean
  viewingAs: boolean
  orderStatus: string
  liveVersionNumber: number | null
  liveHandoffStatus: string | null
}): boolean {
  return input.mayApproveRevision && !input.viewingAs
    && input.orderStatus !== 'cancelled' && input.orderStatus !== 'dispatched'
    && (input.liveVersionNumber ?? 0) > 1
    && input.liveHandoffStatus !== null && input.liveHandoffStatus !== 'accepted'
}

/** The database's refusal, in the words a person reads. */
export function describeWithdrawFailure(message: string | null | undefined): string {
  const m = message ?? ''
  const said = (code: string) => {
    const at = m.indexOf(`${code}: `)
    return at >= 0 ? m.slice(at + code.length + 2) : null
  }
  for (const code of ['ORDER_PI_WITHDRAW_ALREADY_ACCEPTED', 'ORDER_PI_WITHDRAW_OTHER_OPEN', 'ORDER_PI_WITHDRAW_DISPATCH_PLANNED',
    'ORDER_PI_WITHDRAW_ORDER_CLOSED', 'ORDER_PI_WITHDRAW_NOT_IN_FORCE', 'ORDER_PI_WITHDRAW_NO_PREVIOUS', 'ORDER_PI_WITHDRAW_NO_RECORD',
    'ORDER_PI_WITHDRAW_COMMENT_REQUIRED', 'ORDER_PI_WITHDRAW_COMMENT_TOO_LONG', 'ORDER_SUBMISSION_PROCESSING_BUSY']) {
    const text = said(code)
    if (text) return text.charAt(0).toUpperCase() + text.slice(1)
  }
  if (m.includes('permission to withdraw')) return 'Only someone who may approve a revised PI can withdraw it.'
  if (m.includes('withdraw_order_pi_revision')) return 'This needs a database update that is not live yet. Try again after it is applied.'
  return 'The revised PI could not be withdrawn just now. Nothing was changed; try again.'
}

// ── THE CHANGE LIST UNDER "PI Vn awaiting operations review" ─────────────────

/** `group` is the line the change belongs to: two lines may share a product name. */
export type RevisionChangeRow = { id: string; group: string; product: string; what: string; was: string; now: string }

/** Totals that follow from the lines; the notice states the Order value once instead. */
const FOLLOWS_FROM_LINES = new Set(['gross_product_amount', 'total_before_gst', 'gst_amount', 'grand_total'])
const piece = (money: MoneyFormat, q: number | null, rate: number | null) => `${q ?? '—'} × ${money(rate)}`

/** One row per change asked of Operations: product, what changed, what it was, what it is now. */
export function revisionChangeRows(diff: PiDiff, previous: number): RevisionChangeRow[] {
  const money = ownMoney(diff.usdRate)
  const rows: RevisionChangeRow[] = []
  for (const c of diff.changed) {
    for (const x of c.changes) {
      if (x.label === 'Line total') continue // follows from quantity and price
      const shown = (v: string, empty: string) => (v === '' ? empty : x.label === 'Price' ? money(Number(v)) : v)
      const pictures = (n: string) => (n === '0' ? 'None' : `${n} picture${n === '1' ? '' : 's'}`)
      if (x.label === 'Customization pictures') {
        rows.push({ id: `l:${c.id}:${x.label}`, group: `l:${c.id}`, product: c.name, what: x.label, was: pictures(x.before), now: pictures(x.after) })
        continue
      }
      const replacedPhoto = x.label === 'Photo' && x.before === 'Photo' && x.after === 'New photo'
      rows.push({ id: `l:${c.id}:${x.label}`, group: `l:${c.id}`, product: c.name, what: x.label, was: replacedPhoto ? 'Previous photo' : shown(x.before, '—'), now: shown(x.after, 'Removed') })
    }
  }
  for (const l of diff.added) {
    rows.push({ id: `a:${l.id}`, group: `a:${l.id}`, product: l.name, what: 'New product', was: `Not in PI V${previous}`, now: piece(money, l.quantity, l.rate) })
  }
  for (const l of diff.removed) {
    rows.push({ id: `r:${l.id}`, group: `r:${l.id}`, product: l.name, what: 'Removed', was: piece(money, l.quantity, l.rate), now: 'Removed' })
  }
  for (const f of diff.fields) {
    if (FOLLOWS_FROM_LINES.has(f.key)) continue
    rows.push({ id: `f:${f.key}`, group: 'pi', product: 'Whole PI', what: f.label, was: f.before || '—', now: f.after || 'Removed' })
  }
  return rows
}

/** The Order value before and after, and the difference ("−₹44,840"); null when either is unknown. */
export function revisionValue(before: number | null, after: number | null, usdRate?: number | null): { was: string; now: string; delta: string | null } | null {
  if (before === null || after === null) return null
  const money = ownMoney(usdRate)
  const delta = Math.round((after - before) * 100) / 100
  return { was: money(before), now: money(after), delta: delta === 0 ? null : `${delta > 0 ? '+' : '−'}${money(Math.abs(delta))}` }
}
