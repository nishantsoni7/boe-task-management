'use client'

// Settle the whole balance of one advance: for somebody leaving, or paying back early.
// It cannot be undone from the screen, so the button asks once more before it saves.

import { useState } from 'react'
import { Notice, ui } from '@/components/attendancePayroll/ui'
import { formatRupees } from '@/lib/payroll/money'
import { periodLabel } from '@/lib/payroll/months'
import { emiWarning, fromMonthIndex, type SettlementKind } from '@/lib/payroll/advances'
import type { AdvanceView, PayrollPerson } from '@/lib/payroll/advancesStore'
import styles from './advances.module.css'

export type Settlement = { kind: SettlementKind; note: string; year: number; month: number }

export function SettleForm({
  advance, person, others, nextMonth, busy, onSettle, onClose,
}: {
  advance: AdvanceView
  /** Undefined once the employee is off payroll. */
  person: PayrollPerson | undefined
  others: AdvanceView[]
  /** Month index of the next salary not generated yet. */
  nextMonth: number
  busy: boolean
  onSettle: (s: Settlement) => void
  onClose: () => void
}) {
  const fromSalary = advance.on_payroll
  const [kind, setKind] = useState<SettlementKind>(fromSalary ? 'settle_salary' : 'paid_back')
  const [note, setNote] = useState('')
  const [sure, setSure] = useState(false)

  const { year, month } = fromMonthIndex(nextMonth)
  const balance = formatRupees(advance.balance)
  const salary  = `the ${periodLabel(month, year)} salary`
  const warning = kind === 'settle_salary' && person ? emiWarning(person, [advance.balance], nextMonth, others) : null

  const options: { kind: SettlementKind; label: string; ask: string }[] = [
    ...(fromSalary ? [{ kind: 'settle_salary' as const, label: `Deduct all of it from ${salary}`, ask: `Deduct ${balance} from ${salary}?` }] : []),
    { kind: 'paid_back', label: 'Paid back to BOE outside salary', ask: `Record ${balance} as paid back outside salary?` },
    { kind: 'written_off', label: 'Write it off', ask: `Write off ${balance}? BOE will not recover it.` },
  ]

  return (
    <form
      className={styles.settle}
      aria-label={`Settle the balance of ${advance.employee_name}`}
      onSubmit={ev => {
        ev.preventDefault()
        if (sure) onSettle({ kind, note, year, month })
        else setSure(true)
      }}
    >
      <fieldset className={styles.choices} disabled={busy || sure}>
        <legend className={ui.strong}>Settle the balance of {balance}</legend>
        {options.map(o => (
          <label key={o.kind} className={styles.choice}>
            <input type="radio" name={`settle-${advance.id}`} checked={kind === o.kind} onChange={() => setKind(o.kind)} />
            {o.label}
          </label>
        ))}
        {!fromSalary && <p className={ui.sub}>They are no longer on payroll, so it cannot be deducted from a salary.</p>}
        <div className={ui.field}>
          <label htmlFor={`settle-note-${advance.id}`} className={ui.label}>Note</label>
          <input id={`settle-note-${advance.id}`} type="text" required maxLength={200} className={ui.input} value={note} onChange={e => setNote(e.target.value)} />
        </div>
      </fieldset>
      {warning && <Notice kind="warning">{warning}</Notice>}
      <div className={styles.confirm}>
        {sure && <span role="status">{options.find(o => o.kind === kind)?.ask} This cannot be undone here.</span>}
        <button type="submit" disabled={busy} className={`boe-btn boe-btn-primary ${ui.btnSm}`}>
          {busy ? 'Saving…' : sure ? 'Yes, settle it' : `Settle ${balance}`}
        </button>
        <button type="button" disabled={busy} className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => (sure ? setSure(false) : onClose())}>
          {sure ? 'Go back' : 'Close'}
        </button>
      </div>
    </form>
  )
}
