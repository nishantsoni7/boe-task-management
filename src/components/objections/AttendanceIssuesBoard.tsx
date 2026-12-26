'use client'

// Every attendance issue employees have reported, for the admin who decides them
// (owner, 2026-12-26). One fold per month so the page does not grow with time:
// the newest month is open, the rest are one line each. It opens on what is
// waiting; decided ones are a filter away.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Notice, StateBlock, StatusFilter, ui } from '@/components/attendancePayroll/ui'
import { IssueDecisionModal } from '@/components/objections/IssueDecisionModal'
import { IssueHistoryModal } from '@/components/objections/IssueHistoryModal'
import { approvalText, issueAskText } from '@/lib/attendance/issues'
import {
  byMonth, daysWaiting, hasStatus, isSalaryGenerated, isWaiting, machineRecord, matches, resultLabel,
  salaryNotChanged, salaryText, type BoardIssue, type ReasonKey, type SalaryMonths, type StatusKey,
} from '@/lib/attendance/issueBoard'
import { groupIssueChains, issueChainKey } from '@/lib/objections'
import styles from './attendanceIssuesBoard.module.css'

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const monthName = (m: string) => utc(`${m}-01`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dayName = (d: string) =>
  `${utc(d).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })} ${utc(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`

export function AttendanceIssuesBoard({ token }: { token: string }) {
  const [issues, setIssues] = useState<BoardIssue[] | null>(null)
  const [salary, setSalary] = useState<SalaryMonths | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<StatusKey>('waiting')
  const [reason, setReason] = useState<ReasonKey>('all')
  const [search, setSearch] = useState('')
  /** Months the admin opened or closed by hand; the rest follow the default. */
  const [folds, setFolds] = useState<Record<string, boolean>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  const [deciding, setDeciding] = useState<BoardIssue | null>(null)
  const [historyKey, setHistoryKey] = useState<string | null>(null)
  const [now] = useState(() => Date.now())

  const load = useCallback(async () => {
    if (!token) return
    try {
      const res = await fetch('/api/objections?with=salary_months', { headers: { authorization: `Bearer ${token}` } })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setError(json.error ?? 'Could not load the reported issues.'); return }
      setIssues(((json.objections ?? []) as BoardIssue[]).filter(i => i.attendance_date))
      setSalary(json.salary_months ?? null)
      setError(null)
    } catch {
      setError('Could not reach the server. Check your connection and try again.')
    }
  }, [token])

  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

  const chains = useMemo(() => groupIssueChains(issues ?? []), [issues])
  const historyChain = historyKey ? chains.get(historyKey) : undefined

  const retry = error && (
    <Notice kind="error" action={<button type="button" className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => void load()}>Try again</button>}>
      {error}
    </Notice>
  )
  if (!issues) return retry || <StateBlock kind="loading">Loading the reported issues…</StateBlock>

  const matched = issues.filter(i => matches(i, search, reason))
  const months = byMonth(matched.filter(i => hasStatus(i, status)))
  const filtering = search.trim() !== '' || reason !== 'all'
  const count = (key: StatusKey) => matched.filter(i => hasStatus(i, key)).length

  // Resolved, but the salary still to be generated would deduct the day anyway.
  const notApplied = salary ? issues.filter(i => salaryNotChanged(i) && !isSalaryGenerated(salary[i.attendance_date!.slice(0, 7)])) : []

  const change = (apply: () => void) => { apply(); setFolds({}); setOpenId(null) }
  const showNotApplied = () => change(() => {
    setStatus('decided'); setReason('all'); setSearch('')
  })

  const row = (i: BoardIssue) => {
    const waiting = isWaiting(i)
    const days = daysWaiting(i.created_at, now)
    const ask = issueAskText(i)
    const open = openId === i.id
    return (
      <li key={i.id} className={styles.item}>
        <div className={styles.row}>
          <span className={styles.who}>
            {i.employee?.full_name ?? '—'}
            {i.employee?.employee_code && <span className={styles.code}>{' '}{i.employee.employee_code}</span>}
          </span>
          <span className={styles.date}>{dayName(i.attendance_date!)}</span>
          <button type="button" className={styles.said} aria-expanded={open} onClick={() => setOpenId(open ? null : i.id)}>
            <span className={styles.reason}>{i.reason}</span>
            {ask && <span className={styles.ask}>{ask}</span>}
          </button>
          <span className={styles.record}>{machineRecord(i.subject_snapshot)}</span>
          {waiting ? (
            <span className={styles.state}>
              <span className={styles.phoneWord}>Waiting </span>
              <span className={days > 2 ? styles.late : undefined}>{days === 0 ? 'Today' : `${days} day${days === 1 ? '' : 's'}`}</span>
            </span>
          ) : (
            <span className={`${styles.state} ${salaryNotChanged(i) ? styles.notApplied : i.status === 'approved' ? styles.approved : ''}`}>{resultLabel(i)}</span>
          )}
          {i.status !== 'rejected' && (
            <button type="button" className={`boe-btn boe-btn-ghost ${styles.action}${waiting ? ` ${styles.decide}` : ''}`} onClick={() => setDeciding(i)}>
              {waiting ? 'Decide' : salaryNotChanged(i) ? 'Apply to salary' : 'Change'}
            </button>
          )}
        </div>
        {open && (
          <div className={styles.more}>
            <p className={styles.fullText}>{i.reason}</p>
            {ask && <p><strong>Reported:</strong>{' '}{ask}</p>}
            {approvalText(i) && <p><strong>Decision:</strong>{' '}{approvalText(i)}</p>}
            {i.review_note && <p><strong>Your reply:</strong>{' '}{i.review_note}</p>}
            <button type="button" className={styles.link} onClick={() => setHistoryKey(issueChainKey(i))}>See the history</button>
          </div>
        )}
      </li>
    )
  }

  return (
    <div>
      <div className={styles.bar}>
        <StatusFilter<StatusKey>
          label="Filter issues by status"
          value={status}
          onChange={key => change(() => setStatus(key))}
          options={[
            { key: 'waiting', label: 'Waiting', count: count('waiting') },
            { key: 'decided', label: 'Decided', count: count('decided') },
            { key: 'all', label: 'All', count: count('all') },
          ]}
        />
        <select className={`${ui.input} ${styles.reasonFilter}`} aria-label="Filter issues by reason" value={reason}
          onChange={e => change(() => setReason(e.target.value as ReasonKey))}>
          <option value="all">All reasons</option>
          <option value="company">Company reasons</option>
          <option value="personal">Personal reasons</option>
          <option value="none">Reason not given</option>
        </select>
        <input type="search" className={`${ui.input} ${styles.search}`} aria-label="Search employee name or code"
          placeholder="Search name or code" value={search} onChange={e => change(() => setSearch(e.target.value))} />
      </div>

      {retry}

      {status === 'waiting' && !filtering && notApplied.length > 0 && (
        <div className={styles.reminder}>
          <span>
            {notApplied.length === 1 ? '1 issue you resolved has' : `${notApplied.length} issues you resolved have`} not changed the salary yet.
          </span>
          <button type="button" onClick={showNotApplied}>Show</button>
        </div>
      )}

      {months.length === 0 && (
        issues.length === 0 ? <StateBlock kind="empty" title="No issues reported">When an employee reports a day, it appears here.</StateBlock>
          : matched.length > 0 && filtering ? (
            <StateBlock kind="empty" title={status === 'waiting' ? 'Nothing waiting matches' : 'Nothing decided matches'}
              action={<button type="button" className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => change(() => setStatus('all'))}>Show all {matched.length}</button>} />
          ) : filtering ? <StateBlock kind="empty" title="Nothing matches">Try another name, or choose All reasons.</StateBlock>
            : <StateBlock kind="empty" title={status === 'waiting' ? 'Nothing is waiting' : 'Nothing decided yet'}>
                {status === 'waiting' ? 'Every reported issue has been decided.' : 'Issues you decide appear here.'}
              </StateBlock>
      )}

      {months.map(({ month, issues: list }, index) => {
        const open = folds[month] ?? (filtering || index === 0)
        const waiting = list.filter(isWaiting).length
        const urgent = waiting > 0 && !!salary && !isSalaryGenerated(salary[month])
        return (
          <section key={month} className={styles.month}>
            <h2 className={styles.monthTitle}>
              <button type="button" className={styles.monthHead} aria-expanded={open} aria-controls={`issues-${month}`}
                onClick={() => setFolds(f => ({ ...f, [month]: !open }))}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
                <span className={styles.monthName}>{monthName(month)}</span>
                <span className={waiting > 0 ? styles.waitingCount : styles.decidedCount}>
                  {[waiting > 0 && `${waiting} waiting`, list.length > waiting && `${list.length - waiting} decided`].filter(Boolean).join(' · ')}
                </span>
                {salary && <span className={`${styles.salary}${urgent ? ` ${styles.urgent}` : ''}`}>{salaryText(salary[month], waiting)}</span>}
              </button>
            </h2>
            {open && (
              <div id={`issues-${month}`}>
                <div className={styles.columns} aria-hidden="true">
                  <span>Employee</span><span>Date</span><span>What they said</span><span>Machine record</span>
                  <span>{status === 'waiting' ? 'Waiting' : status === 'decided' ? 'Result' : 'Waiting or result'}</span><span />
                </div>
                <ul className={styles.list}>{list.map(row)}</ul>
              </div>
            )}
          </section>
        )
      })}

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
        <IssueHistoryModal chain={historyChain} employeeLabel={historyChain[0]?.employee?.full_name ?? 'Employee'} onClose={() => setHistoryKey(null)} />
      )}
    </div>
  )
}
