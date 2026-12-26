'use client'

// Where an admin decides ONE reported attendance issue (owner, 2026-12-26).
//
// It opens on what the machine recorded and what the day costs now, takes the
// decision (all of it, part of it, the real times, or a rejection with a
// reason), and shows the deduction it would leave BEFORE anything is saved. The
// figures come from the server's preview, which runs the salary engine; nothing
// is calculated here.

import { useEffect, useState } from 'react'
import { PayrollModal, PayrollModalError } from '@/components/payroll/PayrollModal'
import { colors } from '@/lib/tokens'
import { formatRupees } from '@/lib/payroll/money'
import { istClockOf } from '@/lib/istDate'
import { issueSubjectLabel, type ObjectionRow } from '@/lib/objections'
import {
  effectsFor, isIssueKind, isIssueReason, issueAskText, toHhMm,
  type DecisionEffect, type IssueKind, type IssueReason,
} from '@/lib/attendance/issues'
import { KindAndReason, MinutesField, TimesField, fieldLabel } from './IssueFields'

type DayFacts = {
  check_in_at: string | null
  check_out_at: string | null
  late_minutes: number | null
  early_minutes: number | null
  charge_now: number
  month_state: 'not_generated' | 'generated' | 'locked'
  day_off: string | null
}
type Preview = { charge_now: number; charge_after: number } | { error: string }

function effectLabel(effect: DecisionEffect, kind: IssueKind): string {
  switch (effect) {
    case 'full':     return kind === 'missed_punch' ? 'Do not deduct the missed punch' : 'Approve all of it: deduct nothing'
    case 'part':     return 'Approve only some minutes'
    case 'times':    return 'Count the day with the actual time'
    case 'full_day': return 'Pay the full day'
    case 'none':     return 'Accept, but do not change the salary'
  }
}

export function IssueDecisionModal({
  issue, employeeName, token, onClose, onDecided,
}: {
  issue: ObjectionRow
  employeeName: string
  token: string
  onClose: () => void
  onDecided: () => void
}) {
  const [day, setDay] = useState<DayFacts | null>(null)
  const [kind, setKind] = useState<IssueKind | ''>(isIssueKind(issue.issue_kind) ? issue.issue_kind : '')
  const [reason, setReason] = useState<IssueReason | ''>(isIssueReason(issue.reason_code) ? issue.reason_code : '')
  const [effect, setEffect] = useState<DecisionEffect | null>((issue.decision_effect as DecisionEffect | null) ?? null)
  const [minutes, setMinutes] = useState(String(issue.approved_minutes ?? issue.asked_minutes ?? ''))
  const [inTime, setInTime] = useState(toHhMm(issue.approved_in ?? issue.claimed_in) ?? '')
  const [outTime, setOutTime] = useState(toHhMm(issue.approved_out ?? issue.claimed_out) ?? '')
  const [note, setNote] = useState(issue.status === 'approved' ? issue.review_note ?? '' : '')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/objections/review', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ objection_id: issue.id, ...body }),
    })
    const json = await res.json().catch(() => ({}))
    return { ok: res.ok, json }
  }

  useEffect(() => {
    let live = true
    void send({ describe: true })
      .then(r => { if (!live) return; if (r.ok) setDay(r.json.day); else setError(r.json.error ?? 'The day could not be read.') })
      .catch(() => { if (live) setError('Could not reach the server. Close this and try again.') })
    return () => { live = false }
    // The modal is mounted per issue, so this runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const decision = { status: 'approved', issue_kind: kind, reason_code: reason, effect, minutes, in_time: inTime, out_time: outTime }
  const ready = !!kind && !!reason && !!effect && effectsFor(kind).includes(effect)
    && (effect !== 'part' || minutes.trim() !== '') && (effect !== 'times' || !!inTime || !!outTime)
  const previewKey = ready ? JSON.stringify(decision) : ''

  useEffect(() => {
    let live = true
    const timer = window.setTimeout(() => {
      if (!previewKey) { setPreview(null); return }
      void send({ ...JSON.parse(previewKey), preview: true })
        .then(r => { if (live) setPreview(r.ok ? r.json : { error: r.json.error ?? 'Could not work this out.' }) })
        .catch(() => { if (live) setPreview({ error: 'Could not reach the server.' }) })
    }, 350)
    return () => { live = false; window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey])

  const save = async (status: 'approved' | 'rejected') => {
    if (saving) return
    if (status === 'approved' && !ready) { setError('Choose what happened, the reason and what to approve.'); return }
    if (status === 'rejected' && !note.trim()) {
      setError('Write the reason for the rejection in the note. The employee sees it.')
      document.getElementById('issue-decision-note')?.focus()
      return
    }
    setSaving(true)
    setError(null)
    try {
      const r = await send({ ...(status === 'approved' ? decision : { status }), review_note: note.trim() })
      if (!r.ok) { setError(r.json.error ?? 'Could not save the decision.'); return }
      onDecided()
    } catch {
      setError('Could not reach the server. Nothing you typed is lost. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const ask = issueAskText(issue)
  const missed = day && kind === 'late_arrival' ? day.late_minutes : day && kind === 'early_departure' ? day.early_minutes : null

  return (
    <PayrollModal title="Decide attendance issue" subtitle={`${employeeName} · ${issueSubjectLabel(issue)}`} onClose={onClose} width={560}>
      {error && <PayrollModalError message={error} />}

      <div style={{
        background: colors.raised, border: `1px solid ${colors.border}`, borderRadius: 8,
        padding: '11px 14px', fontSize: 13.5, color: '#303536', lineHeight: 1.6, flexShrink: 0,
      }}>
        {ask && <div style={{ fontWeight: 600 }}>{ask}</div>}
        <div style={{ overflowWrap: 'anywhere' }}>{issue.reason}</div>
        <div style={{ color: colors.tertiary, marginTop: 4 }}>
          {!day ? (error ? '' : 'Reading the day…') : (
            <>
              Machine record: in {day.check_in_at ? istClockOf(day.check_in_at) : 'missing'}, out {day.check_out_at ? istClockOf(day.check_out_at) : 'missing'}
              {missed ? ` · ${missed} minutes ${kind === 'late_arrival' ? 'late' : 'early'}` : ''}
              <br />
              {day.day_off ? `This date is ${day.day_off}. Nothing is deducted.` : `Deduction now: ${formatRupees(day.charge_now)}`}
            </>
          )}
        </div>
      </div>

      {day?.month_state === 'locked' && (
        <PayrollModalError message="Salary for this month is locked. Unlock the month to change it. You can still accept without changing the salary, or reject." />
      )}

      <KindAndReason
        kind={kind} reason={reason} onReason={setReason}
        onKind={k => { setKind(k); if (effect && !effectsFor(k).includes(effect)) setEffect(null) }}
      />

      {kind && (
        <fieldset style={{ border: 0, margin: 0, padding: 0, flexShrink: 0 }}>
          <legend style={{ ...fieldLabel, padding: 0 }}>Your decision</legend>
          {effectsFor(kind).map(e => (
            <label key={e} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14, color: '#303536' }}>
              <input type="radio" name="issue-effect" checked={effect === e} onChange={() => setEffect(e)} />
              {effectLabel(e, kind)}
            </label>
          ))}
          {effect === 'part' && <MinutesField label="Minutes approved" value={minutes} onChange={setMinutes} />}
          {effect === 'times' && <TimesField inTime={inTime} outTime={outTime} onIn={setInTime} onOut={setOutTime} />}
        </fieldset>
      )}

      {ready && preview && (
        'error' in preview ? <PayrollModalError message={preview.error} /> : (
          <div role="status" style={{
            padding: '11px 14px', borderRadius: 8, flexShrink: 0, fontSize: 14, color: '#276247',
            background: 'rgba(39,98,71,0.07)', border: '1px solid rgba(39,98,71,0.25)',
          }}>
            Deduction for this day: {formatRupees(preview.charge_now)} → <strong>{formatRupees(preview.charge_after)}</strong>
            <div style={{ fontSize: 12.5, color: colors.tertiary, marginTop: 2 }}>
              Before paid leave and BOE Credits.
              {day?.month_state === 'generated' ? ' The salary is recalculated as soon as you approve.' : ' Used when this month’s salary is generated.'}
            </div>
          </div>
        )
      )}

      <label style={{ display: 'flex', flexDirection: 'column', gap: 5, flexShrink: 0 }}>
        <span style={fieldLabel}>Note to the employee (needed to reject)</span>
        <textarea
          id="issue-decision-note" className="boe-input" rows={3} maxLength={500} value={note}
          onChange={e => setNote(e.target.value)} style={{ resize: 'vertical', fontSize: 14, lineHeight: 1.5, padding: '9px 11px' }}
        />
      </label>

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap', flexShrink: 0 }}>
        <button type="button" className="boe-btn boe-btn-ghost" style={{ minHeight: 44, padding: '0 18px', fontSize: 14 }} disabled={saving} onClick={onClose}>
          Cancel
        </button>
        {issue.status === 'pending' && (
          <button type="button" className="boe-btn boe-btn-ghost" style={{ minHeight: 44, padding: '0 18px', fontSize: 14, color: '#B42332' }} disabled={saving} onClick={() => void save('rejected')}>
            Reject
          </button>
        )}
        <button type="button" className="boe-btn boe-btn-primary" style={{ minHeight: 44, padding: '0 20px', fontSize: 14 }} disabled={saving} onClick={() => void save('approved')}>
          {saving ? 'Saving…' : 'Approve'}
        </button>
      </div>
    </PayrollModal>
  )
}
