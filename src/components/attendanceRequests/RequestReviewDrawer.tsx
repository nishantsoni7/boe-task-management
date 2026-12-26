'use client'

// The panel an admin reviews ONE attendance request in: everything already known
// about it, its audit history, and the decision.
//
// It is the Approve / Reject dialog that used to open over the queue, moved into
// a side panel so the request can be read while it is decided (the list stays
// put behind it, and a phone gets a full-width sheet). NOTHING ABOUT THE RULES
// CHANGED:
//   • the admin who raised a request cannot decide it (the route refuses too);
//   • rejecting needs a reason, and so does changing an earlier decision;
//   • approving a late arrival or early exit also says what happens to the salary
//     (owner, 2026-12-26); other types record permission only;
//   • every change is written to the audit trail by the database trigger, which
//     this panel shows.
//
// It follows the BOE Form Modal Dismissal Rule (src/lib/ui/modalDismissal.ts):
// Escape, ✕ and Back close it; a click on the dimmed page does nothing; a
// failed save keeps it open with the remark intact; Tab cannot leave it and
// focus returns to whatever opened it.

import { useEffect, useId, useRef, useState } from 'react'
import {
  REQUEST_TYPE_LABEL,
  REQUEST_STATUS_LABEL,
  REASON_LABEL,
  requestSummary,
  submissionTiming,
  SUBMISSION_TIMING_LABEL,
  requestedMinutes,
  type AttendanceRequestRow,
} from '@/lib/attendance/requests'
import { formatMinutesOfDay, istClockOf } from '@/lib/istDate'
import { shouldCloseFormModal, resolveTrapTarget, FOCUSABLE_SELECTOR } from '@/lib/ui/modalDismissal'
import { useScrollLock } from '@/hooks/useScrollLock'
import { RequestHistoryList } from './RequestHistoryModal'
import { formatIstDateTime, statusTone } from './format'
import styles from './attendanceRequests.module.css'

export type QueueRow = AttendanceRequestRow & {
  employee?: { full_name: string | null; employee_code: string | null; is_active: boolean } | null
  decider?: { full_name: string | null } | null
}
export type Punch = { check_in_at: string | null; check_out_at: string | null; corrected: boolean }
/** What approving does to the salary. Absent = permission only, deducted as normal. */
export type RequestPay = { pay_effect: 'full' | 'part'; pay_minutes?: number }
export type Shift = { scheduled_in_minutes: number; scheduled_out_minutes: number }

export function actualPunchText(p: Punch | undefined): string {
  return p
    ? `${p.check_in_at ? istClockOf(p.check_in_at) : '—'} → ${p.check_out_at ? istClockOf(p.check_out_at) : '—'}${p.corrected ? ' (corrected)' : ''}`
    : 'No punches recorded'
}

export function RequestReviewDrawer({
  row, punch, shift, own, getToken, onClose, onDecide,
}: {
  row: QueueRow
  punch: Punch | undefined
  shift: Shift | null
  /** The signed-in admin raised this request, so somebody else must decide it. */
  own: boolean
  getToken: () => Promise<string | null>
  onClose: () => void
  /** Resolves to an error message, or null when the decision was saved. */
  onDecide: (status: 'approved' | 'rejected', note: string, pay?: RequestPay) => Promise<string | null>
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [mode, setMode] = useState<'approved' | 'rejected' | null>(null)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [noteMissing, setNoteMissing] = useState(false)
  const [pay, setPay] = useState<'full' | 'part' | 'normal' | null>(null)
  const [minutes, setMinutes] = useState('')
  const [payError, setPayError] = useState<string | null>(null)
  const inFlight = useRef(false)

  useScrollLock()

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    panelRef.current?.focus()
    return () => { previouslyFocused?.focus?.() }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!saving && shouldCloseFormModal('escape')) onClose()
        return
      }
      if (e.key !== 'Tab') return
      const root = panelRef.current
      if (!root) return
      const focusables = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter(el => el.offsetParent !== null || el === document.activeElement)
      const target = resolveTrapTarget({
        count: focusables.length,
        activeIndex: focusables.indexOf(document.activeElement as HTMLElement),
        shiftKey: e.shiftKey,
      })
      if (target === null) return
      e.preventDefault()
      if (target === 'block') { root.focus(); return }
      focusables[target === 'first' ? 0 : focusables.length - 1]?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, saving])

  const revising = row.status !== 'pending'
  const noteRequired = mode === 'rejected' || revising
  const tone = statusTone(row.status)
  const canApprove = !own && row.status !== 'cancelled' && row.status !== 'approved'
  const canReject  = !own && row.status !== 'cancelled' && row.status !== 'rejected'

  const asked = shift ? requestedMinutes(row, shift) : null
  const choosesPay = mode === 'approved' && (row.request_type === 'late_arrival' || row.request_type === 'early_departure')

  const confirm = async () => {
    if (!mode || inFlight.current) return
    if (choosesPay && !pay) { setPayError('Choose what happens to the salary.'); return }
    if (choosesPay && pay === 'part' && !(Number.isInteger(Number(minutes)) && Number(minutes) >= 1 && Number(minutes) <= 720)) {
      setPayError('Enter the minutes you approve, from 1 to 720.')
      return
    }
    if (noteRequired && !note.trim()) {
      // Say so next to the field, and put the cursor there.
      setNoteMissing(true)
      document.getElementById('review-note')?.focus()
      return
    }
    inFlight.current = true
    setSaving(true)
    setError(null)
    try {
      const message = await onDecide(mode, note.trim(), !choosesPay || !pay || pay === 'normal' ? undefined
        : pay === 'part' ? { pay_effect: 'part', pay_minutes: Number(minutes) } : { pay_effect: 'full' })
      if (message) setError(message)
      // On success the parent closes the drawer.
    } catch {
      setError('Could not reach the server. Your remark is kept — try again.')
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const employee = row.employee
  const actionLabel = mode === 'approved'
    ? (revising ? 'Change to approved' : 'Approve')
    : (revising ? 'Change to rejected' : 'Reject')

  return (
    <>
      {/* Dims the page. Deliberately no click handler: it never dismisses. */}
      <div className={styles.drawerScrim} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={styles.drawer}
      >
        <div className={styles.drawerHead}>
          <div style={{ minWidth: 0 }}>
            <h2 id={titleId} className={styles.drawerTitle}>{employee?.full_name ?? 'Employee'}</h2>
            <div className={styles.cellSub} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span>{REQUEST_TYPE_LABEL[row.request_type]}</span>
              <span className={styles.badge} style={{ background: tone.bg, color: tone.fg }}>{REQUEST_STATUS_LABEL[row.status]}</span>
            </div>
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="Close"
            onClick={() => { if (!saving && shouldCloseFormModal('close-icon')) onClose() }}
          >✕</button>
        </div>

        <div className={styles.drawerBody}>
          {error && <div role="alert" className={styles.alert}>{error}</div>}

          <dl className={styles.facts}>
            <dt>Employee</dt>
            <dd>
              {employee?.full_name ?? 'Employee'}
              {employee?.employee_code && <span style={{ color: '#686D6C' }}> · {employee.employee_code}</span>}
              {employee && !employee.is_active && <span style={{ color: '#B42332', fontWeight: 600 }}> · inactive</span>}
            </dd>
            <dt>Request</dt>
            <dd>{REQUEST_TYPE_LABEL[row.request_type]}</dd>
            <dt>When</dt>
            <dd>{requestSummary(row)}</dd>
            <dt>Reason</dt>
            <dd>{REASON_LABEL[row.reason_code]}{row.reason_note ? ` — ${row.reason_note}` : ''}</dd>
            <dt>Submitted</dt>
            <dd>
              {formatIstDateTime(row.submitted_at)}
              {' · '}
              <span style={{ color: submissionTiming(row) === 'before_shift' ? '#276247' : '#805B0D', fontWeight: 600 }}>
                {SUBMISSION_TIMING_LABEL[submissionTiming(row)]}
              </span>
            </dd>
            {shift && (
              <>
                <dt>Scheduled shift</dt>
                <dd>{formatMinutesOfDay(shift.scheduled_in_minutes)}–{formatMinutesOfDay(shift.scheduled_out_minutes)} IST</dd>
              </>
            )}
            <dt>Actual punches</dt>
            <dd>{actualPunchText(punch)}</dd>
            {row.decided_at && (row.status === 'approved' || row.status === 'rejected') && (
              <>
                <dt>Decision</dt>
                <dd>
                  {REQUEST_STATUS_LABEL[row.status]} by {row.decider?.full_name ?? 'Admin'} · {formatIstDateTime(row.decided_at)}
                  {row.decision_note ? ` — ${row.decision_note}` : ''}
                </dd>
              </>
            )}
          </dl>

          {mode ? (
            <div>
              {choosesPay && (
                <fieldset style={{ border: 0, margin: '0 0 14px', padding: 0 }}>
                  <legend className={styles.label} style={{ padding: 0 }}>Salary for this time</legend>
                  {([
                    ...(asked ? [['full', `Do not deduct the ${asked} minutes asked`] as const] : []),
                    ['part', 'Do not deduct only some minutes'] as const,
                    ['normal', 'Allow it, but deduct as normal'] as const,
                  ]).map(([value, label]) => (
                    <label key={value} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14, color: '#303536' }}>
                      <input type="radio" name="request-pay" checked={pay === value} onChange={() => { setPay(value); setPayError(null) }} />
                      {label}
                    </label>
                  ))}
                  {pay === 'part' && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: '#303536' }}>
                      <input
                        type="number" inputMode="numeric" min={1} max={720} value={minutes} className={styles.input}
                        style={{ width: 110 }} onChange={e => { setMinutes(e.target.value); setPayError(null) }}
                      />
                      minutes not deducted
                    </label>
                  )}
                  {payError && <div role="alert" style={{ color: '#B42332', fontSize: 12.5, marginTop: 6 }}>{payError}</div>}
                </fieldset>
              )}
              <label className={styles.label} htmlFor="review-note">
                {noteRequired ? 'Reason (required)' : <>Note <span className={styles.optional}>(optional)</span></>}
              </label>
              <textarea
                id="review-note" className={styles.input} rows={4} maxLength={500} value={note} autoFocus
                aria-invalid={noteMissing || undefined}
                aria-describedby={noteMissing ? 'review-note-error' : undefined}
                onChange={e => { setNote(e.target.value); setNoteMissing(false) }} style={{ marginTop: 6 }}
              />
              {noteMissing && (
                <div id="review-note-error" role="alert" style={{ color: '#B42332', fontSize: 12.5, marginTop: 6 }}>
                  Add a reason — it is kept in the audit history.
                </div>
              )}
              <p className={styles.footnote} style={{ margin: '8px 0 0' }}>
                {choosesPay
                  ? 'Any time beyond the approved minutes is deducted. The employee is told what you decide.'
                  : 'This records permission only. Whether any missed time is paid is decided in the payroll review.'}
              </p>
            </div>
          ) : (
            <section>
              <h3 className={styles.sectionTitle}>History</h3>
              <RequestHistoryList requestId={row.id} getToken={getToken} />
            </section>
          )}

          {own && row.status !== 'cancelled' && (
            <div className={styles.shiftNote} style={{ color: '#805B0D' }}>
              Your own request — another admin must decide it.
            </div>
          )}
        </div>

        <div className={styles.drawerFoot}>
          {mode ? (
            <>
              <button
                type="button" className="boe-btn boe-btn-ghost" style={{ minHeight: 44, padding: '0 18px', fontSize: 14 }}
                disabled={saving} onClick={() => { setMode(null); setError(null); setNoteMissing(false) }}
              >
                Back
              </button>
              <button
                type="button" className="boe-btn boe-btn-primary" style={{ minHeight: 44, padding: '0 20px', fontSize: 14 }}
                disabled={saving}
                onClick={() => void confirm()}
              >
                {saving ? 'Saving…' : actionLabel}
              </button>
            </>
          ) : (
            <>
              {canReject && (
                <button
                  type="button" className="boe-btn boe-btn-ghost" style={{ minHeight: 44, padding: '0 18px', fontSize: 14 }}
                  onClick={() => { setMode('rejected'); setError(null) }}
                >
                  {row.status === 'approved' ? 'Change to rejected' : 'Reject'}
                </button>
              )}
              {canApprove && (
                <button
                  type="button" className="boe-btn boe-btn-primary" style={{ minHeight: 44, padding: '0 20px', fontSize: 14 }}
                  onClick={() => { setMode('approved'); setError(null) }}
                >
                  {row.status === 'rejected' ? 'Change to approved' : 'Approve'}
                </button>
              )}
              {!canApprove && !canReject && (
                <button
                  type="button" className="boe-btn boe-btn-ghost" style={{ minHeight: 44, padding: '0 18px', fontSize: 14 }}
                  onClick={onClose}
                >
                  Close
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </>
  )
}
