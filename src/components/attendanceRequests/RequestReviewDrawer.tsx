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
// Escape and ✕ close it; a click on the dimmed page does nothing; a
// failed save keeps it open with the remark intact; Tab cannot leave it and
// focus returns to whatever opened it.

import { useEffect, useId, useRef, useState } from 'react'
import {
  REQUEST_STATUS_LABEL,
  REASON_LABEL,
  requestedMinutes,
  type AttendanceRequestRow,
} from '@/lib/attendance/requests'
import {
  askWords, awaySpan, clock12, durationWords, isOverdue, missedWords, noticeLabel, sentWords, weekdayDate, whenWords,
} from '@/lib/attendance/requestWords'
import { initialsOf } from '@/lib/attendance/pendingApprovals'
import { istClockOf, istMinutesOfDay, istToday } from '@/lib/istDate'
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

const punchClock = (at: string | null) => (at ? clock12(istMinutesOfDay(at)) : 'missing')

/** The reason as the person gave it: their own words first, the category only when it adds something. */
export function reasonWords(r: Pick<AttendanceRequestRow, 'reason_code' | 'reason_note'>): { main: string; more: string | null } {
  if (!r.reason_note) return { main: REASON_LABEL[r.reason_code], more: null }
  return r.reason_code === 'other'
    ? { main: r.reason_note, more: null }
    : { main: REASON_LABEL[r.reason_code], more: r.reason_note }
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
  // A pending request opens ready to approve: the salary choice is on the first
  // screen, not behind a second one. Changing an earlier decision starts closed.
  const pending = row.status === 'pending'
  const [mode, setMode] = useState<'approved' | 'rejected' | null>(pending && !own ? 'approved' : null)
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
    if (choosesPay && !pay) {
      setPayError('Choose one before you approve.')
      document.getElementById('request-pay-first')?.focus()
      return
    }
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
  const name = employee?.full_name ?? 'Employee'
  const today = istToday()
  const actionLabel = mode === 'approved'
    ? (revising ? 'Change to approved' : 'Approve')
    : (revising ? 'Change to rejected' : 'Reject request')
  const reason = reasonWords(row)
  const missed = missedWords(row, shift)
  const away = shift && awaySpan(row, shift)
  const when = whenWords(row, today)
  const dated = weekdayDate(row.start_date)
  const openMode = (next: 'approved' | 'rejected' | null) => { setMode(next); setError(null); setNoteMissing(false); setPayError(null) }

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
        className={`${styles.drawer} boe-review-drawer`}
      >
        <div className={styles.drawerHead}>
          <span className={styles.avatar} aria-hidden="true">{initialsOf(employee?.full_name)}</span>
          <div className={styles.drawerWho}>
            <h2 id={titleId} className={styles.drawerTitle}>{name}</h2>
            <div className={styles.cellSub}>
              {employee?.employee_code && <>Employee {employee.employee_code}</>}
              {employee && !employee.is_active && <span className={styles.bad}> · inactive</span>}
            </div>
          </div>
          <span className={styles.badge} style={{ background: tone.bg, color: tone.fg }}>
            {pending ? (own ? 'Another admin decides' : 'Waiting for you') : REQUEST_STATUS_LABEL[row.status]}
          </span>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="Close"
            onClick={() => { if (!saving && shouldCloseFormModal('close-icon')) onClose() }}
          >✕</button>
        </div>

        <div className={styles.drawerBody}>
          {error && <div role="alert" className={styles.alert}>{error}</div>}

          {/* The one thing to read: what is asked, for when, and what it costs. */}
          <div>
            <p className={styles.ask}>{askWords(row, today)}</p>
            <p className={styles.askWhen}>{when}</p>
            <p className={styles.askCost}>
              {[when.startsWith(dated) ? null : dated, missed && <>{when.startsWith(dated) ? 'Misses' : 'misses'} <b>{missed}</b></>]
                .filter(Boolean).map((part, i) => <span key={i}>{i > 0 && ' · '}{part}</span>)}
            </p>
            {isOverdue(row, today) && <p className={`${styles.askCost} ${styles.bad}`}>This day has passed and nobody has decided it.</p>}
          </div>

          {shift && away && <ShiftBar shift={shift} away={away} />}

          <dl className={styles.facts}>
            <div>
              <dt>Reason</dt>
              <dd><b>{reason.main}</b>{reason.more && <small>{reason.more}</small>}</dd>
            </div>
            <div>
              <dt>Notice</dt>
              <dd>
                <NoticeBadge informed={row.informed_before_shift} />
                <small>{sentWords(row)}</small>
              </dd>
            </div>
            <div>
              <dt>Punches</dt>
              <dd>
                {punch
                  ? <>In {punchClock(punch.check_in_at)} · Out {punchClock(punch.check_out_at)}{punch.corrected ? ' (corrected)' : ''}</>
                  : row.start_date > today ? 'The day has not come yet' : row.start_date === today ? 'None yet today' : 'None on this day'}
              </dd>
            </div>
            {row.decided_at && (row.status === 'approved' || row.status === 'rejected') && (
              <div>
                <dt>Decision</dt>
                <dd>
                  <b>{REQUEST_STATUS_LABEL[row.status]}</b> by {row.decider?.full_name ?? 'Admin'}
                  <small>{formatIstDateTime(row.decided_at)}{row.decision_note ? ` — ${row.decision_note}` : ''}</small>
                </dd>
              </div>
            )}
          </dl>

          {mode && (
            <div>
              {choosesPay && (
                <fieldset className={styles.pay}>
                  <legend className={styles.question}>
                    {asked ? `If you approve, what about the ${durationWords(asked)}?` : 'If you approve, what about the salary?'}
                  </legend>
                  {([
                    ...(asked ? [['full', 'Do not deduct', `All ${durationWords(asked)} is paid`] as const] : []),
                    ['part', 'Deduct only some', 'Enter the minutes that are paid'] as const,
                    ['normal', 'Deduct as normal', 'Permission only, the time is not paid'] as const,
                  ]).map(([value, label, hint], i) => (
                    <div key={value} className={`${styles.option} ${pay === value ? styles.optionOn : ''}`}>
                      <label className={styles.optionLabel}>
                        <input
                          type="radio" name="request-pay" id={i === 0 ? 'request-pay-first' : undefined}
                          checked={pay === value} onChange={() => { setPay(value); setPayError(null) }}
                        />
                        <span>{label}<small>{hint}</small></span>
                      </label>
                      {value === 'part' && pay === 'part' && (
                        <label className={styles.minutes}>
                          <input
                            type="number" inputMode="numeric" min={1} max={720} value={minutes} className={styles.input} aria-label="Minutes that are paid"
                            onChange={e => { setMinutes(e.target.value); setPayError(null) }}
                          />
                          min
                        </label>
                      )}
                    </div>
                  ))}
                  {payError && <div role="alert" style={{ color: '#B42332', fontSize: 13, marginTop: 6 }}>{payError}</div>}
                </fieldset>
              )}
              <label className={noteRequired ? styles.question : styles.label} htmlFor="review-note">
                {noteRequired
                  ? (mode === 'rejected' ? 'Why are you rejecting it?' : 'Why are you changing the decision?')
                  : <>Note to {name.split(' ')[0]} <span className={styles.optional}>(optional)</span></>}
              </label>
              <textarea
                id="review-note" className={styles.input} rows={noteRequired ? 3 : 1} maxLength={500} value={note} autoFocus={noteRequired}
                aria-invalid={noteMissing || undefined}
                aria-describedby={noteMissing ? 'review-note-error' : undefined}
                onChange={e => { setNote(e.target.value); setNoteMissing(false) }} style={{ marginTop: 6, ...(noteRequired ? {} : { minHeight: 44 }) }}
              />
              {noteMissing && (
                <div id="review-note-error" role="alert" style={{ color: '#B42332', fontSize: 12.5, marginTop: 6 }}>
                  Add a reason — it is kept in the audit history.
                </div>
              )}
              <p className={styles.footnote} style={{ margin: '8px 0 0' }}>
                {mode === 'rejected'
                  ? `${name.split(' ')[0]} will see this.`
                  : choosesPay
                    ? 'Any time beyond the approved minutes is deducted. The employee is told what you decide.'
                    : 'This records permission only. Whether any missed time is paid is decided in the payroll review.'}
              </p>
            </div>
          )}

          <details className={styles.history} open={!pending || undefined}>
            <summary>History</summary>
            <RequestHistoryList requestId={row.id} getToken={getToken} />
          </details>

          {own && row.status !== 'cancelled' && (
            <div className={styles.shiftNote} style={{ color: '#805B0D' }}>
              Your own request — another admin must decide it.
            </div>
          )}
        </div>

        <div className={styles.drawerFoot}>
          {mode ? (
            <>
              {/* Pending: Reject and Approve side by side. Inside a reason, the first button goes back. */}
              <button
                type="button" className={`boe-btn boe-btn-ghost ${styles.footBtn}`} disabled={saving}
                onClick={() => openMode(pending ? (mode === 'approved' ? 'rejected' : 'approved') : null)}
              >
                {pending && mode === 'approved' ? 'Reject' : 'Back'}
              </button>
              <button
                type="button" className={`boe-btn boe-btn-primary ${styles.footBtn}`} disabled={saving}
                onClick={() => void confirm()}
              >
                {saving ? 'Saving…' : actionLabel}
              </button>
            </>
          ) : (
            <>
              {canReject && (
                <button type="button" className={`boe-btn boe-btn-ghost ${styles.footBtn}`} onClick={() => openMode('rejected')}>
                  Change to rejected
                </button>
              )}
              {canApprove && (
                <button type="button" className={`boe-btn boe-btn-primary ${styles.footBtn}`} onClick={() => openMode('approved')}>
                  Change to approved
                </button>
              )}
              {!canApprove && !canReject && (
                <button type="button" className={`boe-btn boe-btn-ghost ${styles.footBtn}`} onClick={onClose}>Close</button>
              )}
            </>
          )}
        </div>
      </div>
    </>
  )
}

/** Informed or Uninformed. A marking only (owner, 2026-12-30): it changes no pay and no score. */
export function NoticeBadge({ informed }: { informed: boolean }) {
  return <span className={`${styles.notice} ${informed ? styles.informed : styles.uninformed}`}>{noticeLabel(informed)}</span>
}

/** The shift as a bar, with the part the person is away striped. */
function ShiftBar({ shift, away }: { shift: Shift; away: { from: number; to: number } }) {
  const start = shift.scheduled_in_minutes
  const end = shift.scheduled_out_minutes
  const pct = (m: number) => `${((m - start) / (end - start)) * 100}%`
  return (
    <div>
      <div className={styles.shiftBar} role="img" aria-label={`Shift ${clock12(start)} to ${clock12(end)}, away ${clock12(away.from)} to ${clock12(away.to)}`}>
        <span style={{ left: pct(away.from), width: `${((away.to - away.from) / (end - start)) * 100}%` }} />
      </div>
      <div className={styles.shiftEnds} aria-hidden="true">
        <span>{clock12(start)}</span>
        <b>Away {clock12(away.from)} to {clock12(away.to)}</b>
        <span>{clock12(end)}</span>
      </div>
    </div>
  )
}
