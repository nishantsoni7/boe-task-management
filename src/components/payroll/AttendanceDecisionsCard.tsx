// "Attendance issues and approvals" on a payslip: what was reported this month,
// what the admin allowed, and what each day costs because of it.
//
// Shown to the admin AND to the employee whose payslip it is. No arithmetic
// here: every figure arrives finished from src/lib/attendance/issueDecisionService.ts.

import { formatRupees } from '@/lib/payroll/money'
import { statusTone } from '@/lib/objections'
import type { AttendanceDecisionLine } from '@/lib/attendance/issues'

const STATUS_LABEL = { approved: 'Considered', rejected: 'Not considered', pending: 'Waiting' } as const

function shortDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

export function AttendanceDecisionsCard({ lines }: { lines: AttendanceDecisionLine[] }) {
  return (
    <section
      aria-label="Attendance issues and approvals"
      style={{ background: '#FFFFFF', border: '1px solid #E4DED7', borderRadius: 12, padding: '14px 18px', marginTop: 16 }}
    >
      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#303536' }}>Attendance issues and approvals</h3>
      <p style={{ margin: '3px 0 6px', fontSize: 12.5, color: '#686D6C', lineHeight: 1.5 }}>
        What was reported this month and what was considered in the salary. Amounts are for that day,
        before paid leave and BOE Credits.
      </p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {lines.map(l => {
          const tone = statusTone(l.status)
          const changed = l.charge_by_machine !== l.charge_counted
          return (
            <li key={l.id} style={{
              display: 'flex', flexWrap: 'wrap', gap: '4px 14px', justifyContent: 'space-between',
              padding: '10px 0', borderTop: '1px solid #F0EBE4',
            }}>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13.5, color: '#303536' }}>{shortDay(l.date)}</strong>
                  <span style={{
                    padding: '1px 9px', borderRadius: 999, fontSize: 12, fontWeight: 600, background: tone.bg, color: tone.fg,
                  }}>
                    {STATUS_LABEL[l.status]}
                  </span>
                </div>
                <div style={{ fontSize: 13, color: '#4C5352', marginTop: 3, overflowWrap: 'anywhere' }}>{l.what}</div>
                <div style={{ fontSize: 13, color: '#303536', marginTop: 2 }}>{l.outcome}</div>
                {l.note && (
                  <div style={{ fontSize: 12.5, color: '#335A86', marginTop: 2, overflowWrap: 'anywhere' }}>Admin’s note: {l.note}</div>
                )}
              </div>
              <div style={{ fontSize: 13, color: '#4C5352', fontVariantNumeric: 'tabular-nums' }}>
                {changed ? (
                  <>
                    <span style={{ color: '#686D6C' }}>By the machine record {formatRupees(l.charge_by_machine)}</span>
                    <br />
                    <strong style={{ color: '#303536' }}>Counted {formatRupees(l.charge_counted)}</strong>
                  </>
                ) : (
                  <strong style={{ color: '#303536' }}>Deduction {formatRupees(l.charge_counted)}</strong>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
