'use client'

// "Raise Issue" — the one form an employee uses to report that their own
// attendance day or payroll result looks wrong.
//
// Shared by /my-attendance and /my-payroll because the two are the same act:
// name the thing, say what looks wrong, submit. The only difference is the
// read-only summary at the top, which the caller supplies.
//
// An employee reports; an admin decides. For an attendance day the report also
// says what happened, whose reason it was and how long (owner, 2026-12-26), so
// company reasons and personal ones are never mixed up. Built on PayrollModal so it inherits the BOE Form Modal Dismissal
// Rule rather than restating it.

import { useState } from 'react'
import { PayrollModal, PayrollModalActions, PayrollModalError } from '@/components/payroll/PayrollModal'
import { colors } from '@/lib/tokens'
import { REASON_MAX_LENGTH } from '@/lib/objections'
import type { IssueKind, IssueReason } from '@/lib/attendance/issues'
import { KindAndReason, MinutesField, TimesField } from './IssueFields'

/** What /api/objections takes beside the reason for an attendance day. */
export type IssueDetailsInput = Record<'issue_kind' | 'reason_code' | 'asked_minutes' | 'claimed_in' | 'claimed_out', string>

export type RaiseIssueSubject = {
  /** "20 July, Mon" or "July 2026" — what the employee is objecting to. */
  title: string
  /**
   * The figures or punches as they stand. Read-only, never editable.
   *
   * Empty when the record has not been chosen yet — the dedicated issues page
   * opens this modal with nothing selected, so there is nothing yet to quote.
   */
  summary: string
}

export function RaiseIssueModal({
  subject, attendance = false, targetPicker, targetChosen = true, onClose, onSubmit,
}: {
  subject: RaiseIssueSubject
  /** About an attendance day, so what happened and whose reason are asked too. */
  attendance?: boolean
  /**
   * Controls for choosing WHICH record this is about.
   *
   * Present only on the dedicated issues page, which is reached without a
   * record already in hand. /my-attendance and /my-payroll open this modal from
   * a row, so the target is already settled and this stays undefined — the form
   * an employee sees there is unchanged.
   */
  targetPicker?: React.ReactNode
  /** False while the picker has no selection; blocks submit without hiding it. */
  targetChosen?: boolean
  onClose: () => void
  /** Resolves to an error message, or null when the issue was filed. */
  onSubmit: (reason: string, details?: IssueDetailsInput) => Promise<string | null>
}) {
  const [reason, setReason]   = useState('')
  const [kind, setKind]       = useState<IssueKind | ''>('')
  const [why, setWhy]         = useState<IssueReason | ''>('')
  const [minutes, setMinutes] = useState('')
  const [inTime, setInTime]   = useState('')
  const [outTime, setOutTime] = useState('')
  const [saving, setSaving]   = useState(false)
  const [error,  setError]    = useState<string | null>(null)

  const trimmed = reason.trim()

  const submit = async () => {
    if (!trimmed || !targetChosen || saving) return
    // The server checks all of this again; said here so the form answers at once.
    const missing = !attendance ? null
      : !kind || !why ? 'Choose what happened and whose reason it was.'
      : (kind === 'late_arrival' || kind === 'early_departure') && !(Number(minutes) >= 1) ? 'Enter how many minutes.'
      : kind === 'missed_punch' && !inTime && !outTime ? 'Enter the actual time of the punch that is missing.'
      : null
    if (missing) { setError(missing); return }
    setSaving(true)
    setError(null)
    const message = await onSubmit(trimmed, attendance
      ? { issue_kind: kind, reason_code: why, asked_minutes: minutes, claimed_in: inTime, claimed_out: outTime }
      : undefined)
    if (message) { setError(message); setSaving(false); return }
    onClose()
  }

  return (
    <PayrollModal
      title="Raise an issue"
      subtitle={subject.title}
      onClose={onClose}
      width={460}
    >
      {error && <PayrollModalError message={error} />}

      {targetPicker}

      {/* What they are objecting to, exactly as the screen shows it. Hidden
          until a record is chosen — an empty "As recorded" box states nothing. */}
      {subject.summary && (
        <div style={{
          background: colors.raised, border: `1px solid ${colors.border}`,
          borderRadius: 8, padding: '11px 14px', flexShrink: 0,
        }}>
          <div style={{
            fontSize: 12, fontWeight: 600, color: colors.muted,
            textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4,
          }}>
            As recorded
          </div>
          <div style={{ fontSize: 13, color: '#303536', lineHeight: 1.5 }}>
            {subject.summary}
          </div>
        </div>
      )}

      {attendance && (
        <>
          <KindAndReason kind={kind} reason={why} onKind={setKind} onReason={setWhy} />
          {(kind === 'late_arrival' || kind === 'early_departure') && (
            <MinutesField label={kind === 'late_arrival' ? 'Minutes late' : 'Minutes early'} value={minutes} onChange={setMinutes} />
          )}
          {(kind === 'missed_punch' || kind === 'marked_absent') && (
            <TimesField inTime={inTime} outTime={outTime} onIn={setInTime} onOut={setOutTime} />
          )}
        </>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flexShrink: 0 }}>
        <label htmlFor="objection-reason" style={{
          fontSize: 12, fontWeight: 600, color: colors.muted,
          textTransform: 'uppercase', letterSpacing: '0.05em',
        }}>
          {attendance ? 'Explain what happened' : 'What looks wrong?'} <span style={{ color: '#B42332' }}>*</span>
        </label>
        <textarea
          id="objection-reason"
          value={reason}
          onChange={e => setReason(e.target.value)}
          maxLength={REASON_MAX_LENGTH}
          rows={4}
          autoFocus
          placeholder={attendance
            ? 'For example: the company vehicle reached the factory at 10:20.'
            : 'For example: the deduction for 12 July looks wrong.'}
          className="boe-input"
          style={{ resize: 'vertical', fontSize: 13, lineHeight: 1.5, padding: '9px 11px' }}
        />
        <div style={{ fontSize: 12, color: colors.muted }}>
          {attendance
            ? 'An admin will approve or reject this. Your salary changes only if it is approved, and you will be told.'
            : 'An admin will review this. Your salary is not changed by raising an issue.'}{' '}
          {REASON_MAX_LENGTH - reason.length} characters left.
        </div>
      </div>

      <PayrollModalActions
        onClose={onClose}
        onSave={submit}
        saving={saving}
        saveLabel="Submit issue"
        disabled={!trimmed || !targetChosen}
      />
    </PayrollModal>
  )
}
