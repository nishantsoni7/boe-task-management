'use client'

// ── THE 40% ADVANCE ON THE ORDER PAGE (20270116000000) ───────────────────────
//
// Drawn only when the verified advance is below 40% of the Order's (amended)
// value. It says the percentage, the rupee shortfall, what is awaiting Finance
// and what must happen before production can be aligned — and, when an aligned
// Order fell short and was put on hold, when and why — and gives an active
// administrator the one explicit exception. The database enforces all of it
// (orders_alignment_requires_advance); this panel only says so first.

import { useState } from 'react'
import styles from '@/app/orders/[id]/orderPage.module.css'
import { ADVANCE_EXCEPTION_ACTION, advanceGateView, describeAdvanceRefusal, type AdvanceReadiness } from '@/lib/orders/advanceReadiness'

export function AdvanceGatePanel({ readiness, versionNumber, aligned, isAdmin, approverName, formatWhen, onApprove }: {
  readiness: AdvanceReadiness | null
  versionNumber: number | null
  /** The Order is aligned on the ERP: the shortfall is a warning only. */
  aligned?: boolean
  /** An active administrator, not under View As. The database re-checks. */
  isAdmin: boolean
  approverName?: string | null
  formatWhen?: (iso: string | null) => string
  /** Calls approve_order_advance_exception; returns the refusal, if any. */
  onApprove: (reason: string) => Promise<{ error?: { message?: string } | null }>
}) {
  const view = advanceGateView(readiness, { versionNumber, approverName, formatWhen, aligned })
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  if (view.kind === 'none') return null

  if (view.kind === 'excepted') {
    return (
      <section aria-label="Advance" className={styles.strip} data-tone="amber">
        <div><b>{view.headline}</b><p>{view.note}</p></div>
      </section>
    )
  }

  const approve = async () => {
    setBusy(true); setFailure(null)
    try {
      const { error } = await onApprove(reason.trim())
      if (error) { setFailure(describeAdvanceRefusal(error.message) ?? 'This could not be approved just now.'); return }
      setOpen(false); setReason('')
    } finally { setBusy(false) }
  }

  return (
    <section aria-label="Advance" role="status" id="order-advance-blocked" className={styles.strip}>
      <div>
        <b>{view.headline}</b>
        {view.hold && <p data-advance-hold>{view.hold}</p>}
        <p>{view.shortfall} {view.action}</p>
        {view.awaiting && <p>{view.awaiting}</p>}
      </div>
      {isAdmin && !open && <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setOpen(true)}>{ADVANCE_EXCEPTION_ACTION}</button>}
      {isAdmin && open && (
        <div className={styles.stripForm}>
          <label>
            Why may production go ahead below 40% for this Order value and PI version?
            <textarea className="boe-input" rows={2} maxLength={1000} value={reason} disabled={busy}
              onChange={e => setReason(e.target.value)} style={{ width: '100%', marginTop: '4px' }} />
          </label>
          {failure && <p role="alert" className={styles.problem}>{failure}</p>}
          <div>
            <button type="button" className="boe-btn boe-btn-ghost" onClick={() => { setOpen(false); setFailure(null) }} disabled={busy}>Cancel</button>
            <button type="button" className="boe-btn boe-btn-primary" onClick={() => void approve()} disabled={busy || reason.trim().length < 10}>
              {busy ? 'Approving…' : 'Approve below 40%'}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
