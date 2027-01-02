'use client'

// The month's payments on one list: what each person is owed, what was paid, and
// what that leaves. Figures come from the saved payslips; nothing is calculated
// here except the difference the admin is about to record.

import { useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { ui } from '@/components/attendancePayroll/ui'
import { formatAdvanceDate } from '@/lib/payroll/advances'
import { defaultAmount, parseAmount, paymentResult, rupees, type NextMonth } from '@/lib/payroll/payAndClose'
import { istToday } from '@/lib/istDate'
import styles from './pay.module.css'

export type PaymentRow = {
  employee_id: string
  employee_name: string
  salary_payable: number
  amount_paid: number | null
  payment_date: string | null
}
export type NewPayment = { employee_id: string; amount_paid: number; expected_payable: number }

export function PaymentsList({ periodId, rows, nextMonth, locked, busy, problems, onRecord, onClose }: {
  periodId: string
  rows: PaymentRow[]
  nextMonth: NextMonth
  locked: boolean
  busy: 'recording' | 'closing' | null
  /** What went wrong with a person's payment last time, by employee. */
  problems: Record<string, string>
  onRecord: (date: string, payments: NewPayment[]) => void
  onClose: () => void
}) {
  // Everybody starts ticked at their full Salary Payable: that is the usual month.
  const [left,    setLeft]    = useState<Set<string>>(new Set())
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [date,    setDate]    = useState(() => istToday())

  const waiting  = rows.filter(r => r.amount_paid == null)
  const amountOf = (r: PaymentRow) => parseAmount(amounts[r.employee_id] ?? defaultAmount(r.salary_payable))
  const chosen   = waiting.filter(r => !left.has(r.employee_id))
  const ready    = chosen.length > 0 && date !== '' && chosen.every(r => amountOf(r) != null)
  const sum      = (list: PaymentRow[], of: (r: PaymentRow) => number) => list.reduce((s, r) => s + of(r), 0)

  const toggle = (id: string) => setLeft(prev => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!ready || busy) return
    onRecord(date, chosen.map(r => ({
      employee_id: r.employee_id, amount_paid: amountOf(r)!, expected_payable: r.salary_payable,
    })))
  }

  return (
    <form className={ui.surface} onSubmit={submit} aria-label="Payments">
      <ul className={styles.totals} aria-label="Totals">
        <li><span>Salary payable</span><strong>{rupees(sum(rows, r => r.salary_payable))}</strong></li>
        <li><span>Paid</span><strong>{rupees(sum(rows, r => r.amount_paid ?? 0))}</strong></li>
        <li><span>Not recorded</span><strong>{waiting.length} of {rows.length}</strong></li>
      </ul>

      <ul className={styles.list} aria-label="Employees">
        {rows.map(r => {
          const recorded = r.amount_paid != null
          const on       = !recorded && !locked && !left.has(r.employee_id)
          const amount   = recorded ? r.amount_paid : on ? amountOf(r) : null
          const result   = amount == null ? null : paymentResult(r.salary_payable, amount, nextMonth)
          // Green, and the word Paid, only once it is saved.
          const inFull   = result?.tone === 'good' && !recorded
          const problem  = recorded ? undefined : problems[r.employee_id]
          return (
            <li key={r.employee_id} className={styles.item}>
              <div className={styles.who}>
                {recorded || locked ? (
                  <span className={ui.strong}>{r.employee_name}</span>
                ) : (
                  <label className={styles.pick}>
                    <input type="checkbox" checked={on} disabled={busy != null} onChange={() => toggle(r.employee_id)} />
                    <span className={ui.strong}>{r.employee_name}</span>
                  </label>
                )}
                <Link href={`/payroll/results/${periodId}/${r.employee_id}`} className={`${ui.link} ${styles.slip}`} aria-label={`${recorded && !locked ? 'Change payment' : 'Payslip'}, ${r.employee_name}`}>
                  {recorded && !locked ? 'Change' : 'Payslip'}
                </Link>
              </div>
              <div className={styles.figure}><span className={styles.label}>Payable</span>{rupees(r.salary_payable)}</div>
              <div className={styles.figure}>
                <span className={styles.label}>Amount paid</span>
                {recorded ? (
                  <>{rupees(r.amount_paid!)}{r.payment_date && <span className={styles.label}>{formatAdvanceDate(r.payment_date)}</span>}</>
                ) : on ? (
                  <input
                    type="number" inputMode="decimal" min="0" step="0.01" required
                    aria-label={`Amount paid to ${r.employee_name}`}
                    aria-invalid={amount == null || undefined}
                    className={`${ui.input} ${styles.amount}`}
                    disabled={busy != null}
                    value={amounts[r.employee_id] ?? defaultAmount(r.salary_payable)}
                    onChange={e => setAmounts(a => ({ ...a, [r.employee_id]: e.target.value }))}
                  />
                ) : 'Not recorded'}
              </div>
              <div className={`${styles.result} ${result && !inFull ? styles[result.tone] : ''}`}>
                {problem
                  ? <span role="alert" className={styles.problem}>{problem}</span>
                  : inFull && amount! > 0 ? 'Full payment' : result?.text ?? (on ? 'Enter an amount' : '')}
              </div>
            </li>
          )
        })}
      </ul>

      {!locked && (
        <div className={styles.foot}>
          {waiting.length > 0 ? (
            <>
              <div className={ui.field}>
                <label htmlFor="pay-date" className={ui.label}>Payment date</label>
                <input id="pay-date" type="date" required max={istToday()} className={ui.input} disabled={busy != null} value={date} onChange={e => setDate(e.target.value)} />
              </div>
              <button type="submit" disabled={!ready || busy != null} className={`boe-btn boe-btn-primary ${ui.btn}`}>
                {busy === 'recording'
                  ? 'Recording…'
                  : `Record ${chosen.length} payment${chosen.length === 1 ? '' : 's'}${ready ? `, ${rupees(sum(chosen, r => amountOf(r)!))}` : ''}`}
              </button>
              <p className={styles.hint}>You can close the month once every payment is recorded.</p>
            </>
          ) : (
            <>
              <p className={styles.hint}>Every payment is recorded. Closing locks the month.</p>
              <button type="button" disabled={busy != null} onClick={onClose} className={`boe-btn boe-btn-primary ${ui.btn}`}>
                {busy === 'closing' ? 'Closing…' : 'Close month'}
              </button>
            </>
          )}
        </div>
      )}
    </form>
  )
}
