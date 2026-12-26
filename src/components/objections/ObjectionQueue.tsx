'use client'

// The admin side of "Raise Issue": what employees have reported, and the two
// things an admin can do about the report itself.
//
// Deliberately NOT a module. It is a panel dropped into the admin screens that
// already exist — attendance objections on the correction log, payroll
// objections on the period results — because an objection is only ever read
// alongside the record it disputes.
//
// A PAYROLL issue: resolving or rejecting changes the objection and nothing else.
//
// An ATTENDANCE issue (owner, 2026-12-26) opens IssueDecisionModal, where the
// approval says what is not deducted and the salary follows. The waiting ones are
// listed by whose reason it was, company first, oldest first; one waiting more
// than two days is marked.

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { colors } from '@/lib/tokens'
import { IssueHistoryModal } from '@/components/objections/IssueHistoryModal'
import { IssueDecisionModal } from '@/components/objections/IssueDecisionModal'
import { approvalText, issueAskText, issueSide } from '@/lib/attendance/issues'
import styles from './objectionQueue.module.css'
import {
  employeeStatusLabel,
  statusTone,
  groupIssueChains,
  issueChainKey,
  payrollPeriodScopeQuery,
  type ObjectionRow,
  type PayrollPeriodScope,
} from '@/lib/objections'

type Subject = 'attendance' | 'payroll'

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000

/** Waiting issues by whose reason it was, oldest first, then the decided ones. */
function groupRows(rows: Row[], subject: Subject): { title: string | null; rows: Row[] }[] {
  if (subject !== 'attendance') return [{ title: null, rows }]
  const waiting = rows.filter(r => r.status === 'pending').sort((a, b) => a.created_at.localeCompare(b.created_at))
  return [
    { title: 'Company reasons',     rows: waiting.filter(r => issueSide(r.reason_code) === 'company') },
    { title: 'Personal reasons',    rows: waiting.filter(r => issueSide(r.reason_code) === 'personal') },
    { title: 'Reason not given',    rows: waiting.filter(r => issueSide(r.reason_code) === null) },
    { title: 'Already decided',     rows: rows.filter(r => r.status !== 'pending') },
  ].filter(g => g.rows.length > 0)
}

type Row = ObjectionRow & { employee?: { full_name?: string | null; employee_code?: string | null } | null }

export function ObjectionQueue({
  subject, token, title, emptyLabel, period,
}: {
  subject: Subject
  /** Bearer token of the signed-in admin. */
  token: string
  title: string
  emptyLabel: string
  /**
   * The payroll run whose issues these are. Payroll only.
   *
   * Given, the list is exactly that run's — resolved server-side through
   * payroll_result_id → payroll_period_id, never by month text — and the panel
   * stays on screen when the run has no issues, because "August has none" and
   * "we did not ask about August" are different statements and only one of them
   * is safe to make silently.
   *
   * Omitted (the attendance correction log, which is keyed by date and not by a
   * run), the behaviour is unchanged: the whole list, hidden when empty.
   */
  period?: PayrollPeriodScope
}) {
  const [rows,    setRows]    = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId,  setBusyId]  = useState<string | null>(null)
  const [error,   setError]   = useState<string | null>(null)
  const [historyKey, setHistoryKey] = useState<string | null>(null)
  const [deciding, setDeciding] = useState<Row | null>(null)
  // Read once when the panel mounts: "more than two days" does not need a clock.
  const [openedAt] = useState(() => Date.now())
  // Phone only: the queue is one row ("Reported issues · 2 awaiting") until
  // opened, so the page it sits on starts on the first screen.
  const [phoneOpen, setPhoneOpen] = useState(false)
  const phoneFold = phoneOpen ? '' : ` ${styles.folded}`
  const panelId = `objection-queue-${subject}`

  // A period turns the request into "this run's issues"; without one the
  // endpoint answers with everything, as the attendance queue needs.
  const scopeQuery = period ? payrollPeriodScopeQuery(period) : ''

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    const url = scopeQuery ? `/api/objections?${scopeQuery}` : '/api/objections'
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error ?? 'Could not load reported issues'); setLoading(false); return }

    const all: Row[] = json.objections ?? []
    setRows(all.filter(o => (subject === 'attendance' ? o.attendance_date : o.payroll_result_id)))
    setLoading(false)
  }, [token, subject, scopeQuery])

  // Deferred to a microtask: load() sets state (loading) as its first
  // statement, before its first await, which would otherwise run
  // synchronously inside this effect's own call stack.
  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

  const review = async (id: string, status: 'approved' | 'rejected') => {
    // A rejection without a word back is a dead end for the employee, so the
    // note is asked for here rather than being optional in the UI.
    const note = status === 'rejected'
      ? window.prompt('Why is this being rejected? The employee sees this.')
      : window.prompt('Note for the employee (optional):') ?? ''
    if (status === 'rejected' && !note?.trim()) return

    setBusyId(id)
    setError(null)
    const res = await fetch('/api/objections/review', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ objection_id: id, status, review_note: note }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json.error ?? 'Could not update that issue.')
    else await load()
    setBusyId(null)
  }

  const pending = rows.filter(r => r.status === 'pending')
  const groups = useMemo(() => groupRows(rows, subject), [rows, subject])
  const overdue = (r: Row) => subject === 'attendance' && r.status === 'pending'
    && openedAt - new Date(r.created_at).getTime() > TWO_DAYS_MS

  // An employee may raise the same matter again after a decision, so a row in
  // this queue can be the second or third attempt at one record. The admin
  // deciding it needs the earlier decisions in front of them — otherwise the
  // same reason gets rejected twice for reasons nobody can see.
  const chains = useMemo(() => groupIssueChains(rows), [rows])
  const historyChain = historyKey ? chains.get(historyKey) : undefined
  const employeeOfChain = historyChain?.[0]?.employee?.full_name ?? 'Employee'

  /** Resolve / Reject while pending, and History always. Same on both layouts. */
  const actions = (r: Row) => (
    <>
      {subject === 'attendance' && r.status !== 'rejected' && (
        <button
          onClick={() => setDeciding(r)}
          className={`boe-btn ${r.status === 'pending' ? 'boe-btn-primary' : 'boe-btn-ghost'} ${styles.action}`}
          style={{ padding: '3px 12px', fontSize: 12 }}
        >
          {r.status === 'pending' ? 'Decide' : r.decision_effect ? 'Change' : 'Apply to salary'}
        </button>
      )}
      {subject === 'payroll' && r.status === 'pending' && (
        <>
          <button
            onClick={() => void review(r.id, 'approved')}
            disabled={busyId === r.id}
            className={`boe-btn boe-btn-ghost ${styles.action}`}
            style={{ padding: '3px 10px', fontSize: 12 }}
          >
            Resolve
          </button>
          <button
            onClick={() => void review(r.id, 'rejected')}
            disabled={busyId === r.id}
            className={`boe-btn boe-btn-ghost ${styles.action}`}
            style={{ padding: '3px 10px', fontSize: 12 }}
          >
            Reject
          </button>
        </>
      )}
      <button
        onClick={() => setHistoryKey(issueChainKey(r))}
        className={`boe-btn boe-btn-ghost ${styles.action}`}
        style={{ padding: '3px 10px', fontSize: 12 }}
      >
        History
      </button>
    </>
  )

  const statusBadge = (r: Row) => (
    <span style={{
      display: 'inline-block', padding: '2px 10px', borderRadius: 12,
      fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
      background: statusTone(r.status).bg, color: statusTone(r.status).fg,
    }}>
      {employeeStatusLabel(r.status, r.decision_effect)}
    </span>
  )

  /** What was asked, what was allowed, and a mark when it has waited too long. */
  const asked = (r: Row) => issueAskText(r) && <div style={{ fontWeight: 600, color: '#303536' }}>{issueAskText(r)}</div>
  const allowed = (r: Row) => approvalText(r) && <div style={{ fontSize: 12, color: '#276247', marginTop: 3 }}>{approvalText(r)}</div>
  const late = (r: Row) => overdue(r) && (
    <div style={{ fontSize: 12, fontWeight: 600, color: '#B42332', whiteSpace: 'nowrap' }}>Waiting more than 2 days</div>
  )

  if (loading) return null
  // An unscoped queue disappears when there is nothing in it. A scoped one must
  // not: an admin looking at a payroll run has to be able to tell "no issues
  // were reported for this run" apart from "the section is somewhere else".
  if (rows.length === 0 && !period) return null

  return (
    <div style={{
      border: `1px solid ${colors.border}`, borderRadius: 12,
      background: colors.base, marginBottom: 20, overflow: 'hidden',
    }}>
      <button
        type="button"
        className={styles.phoneToggle}
        aria-expanded={phoneOpen}
        aria-controls={panelId}
        onClick={() => setPhoneOpen(o => !o)}
      >
        <span className={styles.toggleTitle}>
          {title}
          <span className={styles.muted}>
            {pending.length > 0 ? ` · ${pending.length} awaiting` : rows.length > 0 ? ` · ${rows.length}` : ' · none'}
          </span>
        </span>
        <span aria-hidden="true">{phoneOpen ? '▴' : '▾'}</span>
      </button>
      <div className={styles.head} style={{
        padding: '12px 16px', borderBottom: `1px solid ${colors.border}`,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
      }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#303536' }}>{title}</div>
        {pending.length > 0 && (
          <span style={{
            padding: '2px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600,
            background: statusTone('pending').bg, color: statusTone('pending').fg,
          }}>
            {pending.length} awaiting review
          </span>
        )}
      </div>

      {error && (
        <div role="alert" style={{
          padding: '9px 16px', fontSize: 12.5, color: '#B42332',
          background: 'rgba(180,35,50,0.08)',
        }}>
          {error}
        </div>
      )}

      {rows.length === 0 ? (
        <div id={panelId} className={phoneFold} style={{ padding: '20px 16px', fontSize: 13, color: colors.muted }}>{emptyLabel}</div>
      ) : (
        <>
        <div className={styles.desktopOnly} style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
                {['Employee', subject === 'attendance' ? 'Date' : 'Period', 'Issue', 'Submitted', 'Status', ''].map((h, i) => (
                  <th key={h || `a${i}`} style={{
                    textAlign: 'left', padding: '9px 16px', fontSize: 12, fontWeight: 600,
                    color: colors.muted, textTransform: 'uppercase', letterSpacing: '0.05em',
                    whiteSpace: 'nowrap',
                  }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(g => (
              <Fragment key={g.title ?? 'all'}>
              {g.title && (
                <tr style={{ borderTop: `1px solid ${colors.border}`, background: colors.raised }}>
                  <th colSpan={6} scope="colgroup" style={{ textAlign: 'left', padding: '8px 16px', fontSize: 12.5, fontWeight: 700, color: '#303536' }}>
                    {g.title} · {g.rows.length}
                  </th>
                </tr>
              )}
              {g.rows.map(r => (
                <tr key={r.id} style={{ borderTop: `1px solid ${colors.border}` }}>
                  <td style={{ padding: '10px 16px', fontSize: 12.5, color: '#303536', whiteSpace: 'nowrap' }}>
                    {r.employee?.full_name ?? '—'}
                    {r.employee?.employee_code && (
                      <span style={{ color: colors.muted }}> · {r.employee.employee_code}</span>
                    )}
                  </td>
                  {/* The snapshot, so the row still reads sensibly after the
                      day it disputes has been corrected. */}
                  <td style={{ padding: '10px 16px', fontSize: 12.5, color: '#4C5352', whiteSpace: 'nowrap' }}>
                    {r.attendance_date ?? r.subject_snapshot.split(' · ')[0]}
                  </td>
                  <td style={{ padding: '10px 16px', fontSize: 12.5, color: '#4C5352', minWidth: 220 }}>
                    {asked(r)}
                    {r.reason}
                    <div style={{ fontSize: 12, color: colors.muted, marginTop: 2 }}>
                      As recorded: {r.subject_snapshot}
                    </div>
                    {allowed(r)}
                    {r.review_note && (
                      <div style={{ fontSize: 12, color: '#335A86', marginTop: 3 }}>
                        Reply: {r.review_note}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '10px 16px', fontSize: 12, color: colors.muted, whiteSpace: 'nowrap' }}>
                    {new Date(r.created_at).toLocaleDateString('en-IN')}
                    {late(r)}
                  </td>
                  <td style={{ padding: '10px 16px' }}>{statusBadge(r)}</td>
                  <td style={{ padding: '10px 16px', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{actions(r)}</div>
                  </td>
                </tr>
              ))}
              </Fragment>
              ))}
            </tbody>
          </table>
        </div>

        {/* Phone: one card per issue — who and when, what they said, then
            Resolve / Reject / History at full touch size. No sideways scroll. */}
        <ul id={panelId} className={`${styles.cards}${phoneFold}`} aria-label={title}>
          {groups.map(g => (
          <Fragment key={g.title ?? 'all'}>
          {g.title && <li className={styles.groupTitle}>{g.title} · {g.rows.length}</li>}
          {g.rows.map(r => (
            <li key={r.id} className={styles.card}>
              <div className={styles.cardHead}>
                <span className={styles.who}>
                  {r.employee?.full_name ?? '—'}
                  {r.employee?.employee_code && <span className={styles.muted}> · {r.employee.employee_code}</span>}
                </span>
                {statusBadge(r)}
              </div>
              <div className={styles.meta}>
                {r.attendance_date ?? r.subject_snapshot.split(' · ')[0]}
                {' · raised '}{new Date(r.created_at).toLocaleDateString('en-IN')}
              </div>
              {late(r)}
              <div className={styles.reason}>{asked(r)}{r.reason}</div>
              <div className={styles.meta}>As recorded: {r.subject_snapshot}</div>
              {allowed(r)}
              {r.review_note && <div className={styles.reply}>Reply: {r.review_note}</div>}
              <div className={styles.actions}>{actions(r)}</div>
            </li>
          ))}
          </Fragment>
          ))}
        </ul>
        </>
      )}

      {deciding && (
        <IssueDecisionModal
          issue={deciding}
          employeeName={deciding.employee?.full_name ?? 'Employee'}
          token={token}
          onClose={() => setDeciding(null)}
          onDecided={() => { setDeciding(null); void load() }}
        />
      )}

      {historyChain && (
        <IssueHistoryModal
          chain={historyChain}
          employeeLabel={employeeOfChain}
          onClose={() => setHistoryKey(null)}
        />
      )}
    </div>
  )
}
