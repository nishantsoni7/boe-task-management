'use client'

// One attendance request on the phone: what is asked, then Reject and Approve. A phone alert opens straight here.
// The rules are the server's (decideRequest); the wording is requestWords, the same as the desktop panel.

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CircleCheck } from 'lucide-react'
import { reasonWords } from '@/components/attendanceRequests/RequestReviewDrawer'
import { REQUEST_STATUS_LABEL, requestedMinutes } from '@/lib/attendance/requests'
import { askWords, durationWords, isOverdue, missedWords, noticeLabel, sentWords, whenWords } from '@/lib/attendance/requestWords'
import { openFullVersion } from '@/lib/phone/fullVersion'
import type { PhoneRequest as PhoneRequestData } from '@/lib/phone/types'
import { istToday } from '@/lib/istDate'
import { goTo, PhoneLink, toneClass } from './parts'
import { phoneFetch } from './usePhoneScreen'
import styles from './phone.module.css'

const REASONS = ['Too much work today', 'Told too late', 'Others are on leave', 'Speak to me first']
type Pay = 'normal' | 'full' | 'part'

export function PhoneRequest({ data, rejecting }: { data: PhoneRequestData; rejecting: boolean }) {
  const { request: r, shift, own, workPending, month } = data
  const qc = useQueryClient()
  const [pay, setPay] = useState<Pay>('normal')
  const [choosing, setChoosing] = useState(false)
  const [minutes, setMinutes] = useState('')
  const [reason, setReason] = useState('')
  const [writing, setWriting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<'approved' | 'rejected' | null>(null)

  const name = (r.employee?.full_name ?? 'Employee').split(' ')[0]
  const today = istToday()
  // "wants to leave early, today at 2:00 pm", to go inside a sentence.
  const lower = (s: string) => s.replace(/^(Wants|Came|Left|Went|Took|Today|Tomorrow|Yesterday)/, w => w.toLowerCase())
  const asks = `${name} ${lower(askWords(r, today))}, ${lower(whenWords(r, today))}.`
  const here = `/phone/request?request=${r.id}`

  const decide = async (status: 'approved' | 'rejected') => {
    if (saving) return
    if (status === 'rejected' && !reason.trim()) return setError(`Tell ${name} why.`)
    const paid = Number(minutes)
    if (status === 'approved' && pay === 'part' && !(Number.isInteger(paid) && paid >= 1 && paid <= 720)) return setError('Enter the minutes that are paid, from 1 to 720.')
    setSaving(true)
    setError(null)
    try {
      await phoneFetch(`/api/attendance-requests/${r.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          status, note: status === 'rejected' ? reason.trim() : '',
          ...(status === 'approved' && pay !== 'normal' ? { pay_effect: pay, ...(pay === 'part' ? { pay_minutes: paid } : {}) } : {}),
        }),
      })
      setDone(status)
      // Every screen still counts it as waiting: each one asks again when it is next opened.
      void qc.invalidateQueries({ queryKey: ['phone'], refetchType: 'none' })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the decision. Try again.')
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <div className={`${styles.card} ${styles.done}`} role="status">
        <CircleCheck size={44} aria-hidden="true" className={done === 'approved' ? styles.good : styles.bad} />
        <p className={styles.ask}>{done === 'approved' ? 'Approved' : 'Rejected'}</p>
        <p>{asks} {name} gets a message in BOE One.</p>
        <PhoneLink href="/phone/attendance" className={`${styles.button} ${styles.primary}`}>Back to Attendance</PhoneLink>
      </div>
    )
  }

  const problem = error && <p role="alert" className={`${styles.inlineProblem} ${styles.bad}`}>{error}</p>

  if (rejecting && r.status === 'pending' && !own) {
    return (
      <div className={`${styles.card} ${styles.pad}`}>
        <p className={styles.ask}>Why are you rejecting {name}’s request?</p>
        <p className={styles.quiet}>{asks} {name} will see your reason.</p>
        <div className={styles.chips}>
          {REASONS.map(text => (
            <button key={text} type="button" aria-pressed={!writing && reason === text} onClick={() => { setReason(text); setWriting(false); setError(null) }}>{text}</button>
          ))}
          <button type="button" aria-pressed={writing} onClick={() => { setWriting(true); setReason(''); setError(null) }}>Write my own</button>
        </div>
        {writing && (
          <textarea className={styles.input} rows={3} maxLength={500} autoFocus aria-label="Your reason" value={reason} onChange={e => { setReason(e.target.value); setError(null) }} />
        )}
        {problem}
        <div className={styles.actions}>
          <button type="button" className={styles.button} disabled={saving} onClick={() => goTo(here)}>Back</button>
          <button type="button" className={`${styles.button} ${styles.danger}`} disabled={saving} onClick={() => void decide('rejected')}>{saving ? 'Saving…' : 'Reject request'}</button>
        </div>
      </div>
    )
  }

  const asked = shift ? requestedMinutes(r, shift) : null
  const paysMinutes = r.request_type === 'late_arrival' || r.request_type === 'early_departure'
  const why = reasonWords(r)
  const missed = missedWords(r, shift)
  const facts: [string, string | null][] = [
    ['Misses', missed],
    ['Reason', [why.main, why.more].filter(Boolean).join('. ')],
    ['Told you', sentWords(r).replace(/^Sent /, '')],
    ['This month', `${month.informed} informed, ${month.uninformed} uninformed`],
    ['Work pending', workPending],
    ['Decision note', r.status === 'pending' ? null : r.decision_note],
  ]

  return (
    <>
      <div className={`${styles.card} ${styles.pad}`}>
        <div className={styles.who}>
          <span>{r.employee?.full_name ?? 'Employee'}</span>
          <span className={`${styles.tag} ${toneClass[r.informed_before_shift ? 'good' : 'bad']}`}>{noticeLabel(r.informed_before_shift)}</span>
        </div>
        <p className={styles.ask}>{askWords(r, today)}<br />{whenWords(r, today)}</p>
        {isOverdue(r, today) && <p className={`${styles.inlineProblem} ${styles.bad}`}>This day has passed and nobody has decided it.</p>}
        <dl className={styles.facts}>
          {facts.map(([label, value]) => value && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </div>

      {r.status !== 'pending' ? (
        <div className={`${styles.card} ${styles.pad}`}>
          <p><b>{REQUEST_STATUS_LABEL[r.status]}</b>{r.decider?.full_name ? ` by ${r.decider.full_name}` : ''}</p>
          {r.status !== 'cancelled' && !own && (
            <button type="button" className={styles.textLink} onClick={() => openFullVersion(`/attendance/requests?request=${r.id}`)}>Change this in the full version</button>
          )}
        </div>
      ) : own ? (
        <p className={`${styles.card} ${styles.empty}`}>This is your own request, so another admin decides it.</p>
      ) : (
        <>
          {paysMinutes ? (
            <div className={`${styles.card} ${styles.pad}`}>
              <div className={styles.split}>
                <span><b>Salary</b><small>{pay === 'full' ? 'Nothing is deducted' : pay === 'part' ? 'Only some time is deducted' : 'Normal rule: missed time is deducted'}</small></span>
                {!choosing && <button type="button" className={styles.textLink} onClick={() => setChoosing(true)}>Change</button>}
              </div>
              {choosing && (
                <fieldset className={styles.options}>
                  <legend className={styles.hidden}>Salary for the missed time</legend>
                  {([
                    ['normal', 'Deduct as normal'],
                    ...(asked ? [['full', `Do not deduct, all ${durationWords(asked)} is paid`]] : []),
                    ['part', 'Deduct only some'],
                  ] as [Pay, string][]).map(([value, label]) => (
                    <label key={value}><input type="radio" name="phone-pay" checked={pay === value} onChange={() => { setPay(value); setError(null) }} />{label}</label>
                  ))}
                  {pay === 'part' && (
                    <label>Minutes that are paid
                      <input type="number" inputMode="numeric" min={1} max={720} className={styles.input} value={minutes} onChange={e => { setMinutes(e.target.value); setError(null) }} />
                    </label>
                  )}
                </fieldset>
              )}
            </div>
          ) : <p className={styles.note}>Approving gives permission only. Salary is decided in the payroll review.</p>}
          {problem}
          <div className={`${styles.actions} ${styles.stick}`}>
            <PhoneLink href={`${here}&decide=reject`} className={`${styles.button} ${styles.bad}`}>Reject</PhoneLink>
            <button type="button" className={`${styles.button} ${styles.approve}`} disabled={saving} onClick={() => void decide('approved')}>{saving ? 'Saving…' : 'Approve'}</button>
          </div>
        </>
      )}
    </>
  )
}
