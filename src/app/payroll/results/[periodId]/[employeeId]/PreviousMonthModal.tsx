'use client'

// Last month's salary for the same employee, opened over the payslip being read,
// so "something is pending from last month" can be checked without leaving the
// page. Two readers share it: the admin (given an `employeeId`) and the employee
// looking at their own payslip (no `employeeId`).
//
// Read-only. It asks the SAME endpoint that reader's payslip page uses for that
// month, so every figure here is the one that month's own page shows; nothing is
// worked out in the browser except the one-sentence verdict (previousMonth.ts).
// The employee's endpoint takes the person from the sign-in token and has no
// employee parameter, so this cannot be pointed at anyone else's salary.

import { useEffect, useState } from 'react'
import { AppLink } from '@/components/ui/AppLink'
import { PayrollModal, PayrollModalError } from '@/components/payroll/PayrollModal'
import { periodLabel } from '@/lib/payroll/months'
import { previousMonthVerdict } from '@/lib/payroll/previousMonth'
import { PAYMENT_NOT_RECORDED_LABEL } from '@/lib/payroll/settlement'
import {
  SettlementRow,
  adjustmentLine,
  SettlementRule,
  fmt,
  fmtDayDate,
  fmtSignedAmount,
  signTone,
  type DetailPayload,
} from './PayrollDetailView'

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: DetailPayload }

const PERIOD_STATUS: Record<string, string> = { draft: 'Draft', generated: 'Generated', locked: 'Locked' }

export function PreviousMonthModal({
  previous, employeeId, employeeName, token, currentLabel, carriedForward, onClose,
}: {
  previous: { id: string; payroll_month: number; payroll_year: number }
  /** The admin's reader names the employee. Absent: the employee's own payslip. */
  employeeId?: string
  employeeName: string
  token: string
  /** The month of the payslip underneath, for the verdict sentence. */
  currentLabel: string
  /** That payslip's Previous Balance. Null when it has no settlement to read. */
  carriedForward: number | null
  onClose: () => void
}) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const label = periodLabel(previous.payroll_month, previous.payroll_year)

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const res = await fetch(
          employeeId
            ? `/api/payroll/results/detail?period_id=${previous.id}&employee_id=${employeeId}`
            : `/api/payroll/my-result?period_id=${previous.id}`,
          { headers: { authorization: `Bearer ${token}` } },
        )
        const json = await res.json()
        if (cancelled) return
        if (res.status === 404) {
          setLoaded({ status: 'error', message: `${employeeId ? employeeName : 'You'} ${employeeId ? 'has' : 'have'} no payslip in ${label}.` })
        } else if (!res.ok) {
          setLoaded({ status: 'error', message: `${label} could not be loaded. Close this and try again.` })
        } else {
          setLoaded({ status: 'ready', data: json as DetailPayload })
        }
      } catch (e) {
        console.error('[payroll/previous-month] request failed:', e)
        if (!cancelled) setLoaded({ status: 'error', message: `${label} could not be loaded. Close this and try again.` })
      }
    }
    void run()
    return () => { cancelled = true }
  }, [previous.id, employeeId, employeeName, token, label])

  const data = loaded.status === 'ready' ? loaded.data : null
  const f = data?.settlement?.figures
  const recorded = f?.payment_status === 'recorded'
  const verdict = f
    ? previousMonthVerdict({ previousLabel: label, currentLabel, closingBalance: f.closing_balance, carriedForward })
    : null

  const subtitle = [
    employeeId ? employeeName : null,
    employeeId ? data?.result.employee_code : null,
    data ? PERIOD_STATUS[data.period.status] : null,
  ].filter(Boolean).join(' · ')

  return (
    <PayrollModal
      title={`${label} salary`}
      subtitle={subtitle}
      onClose={onClose}
      width={480}
      sheet
      footer={
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          {data && (
            <AppLink
              href={employeeId ? `/payroll/results/${previous.id}/${employeeId}` : `/my-payroll/${previous.id}`}
              onClick={onClose}
              className="boe-btn boe-btn-ghost"
              style={{ padding: '8px 18px', fontSize: 13 }}
            >
              Open {label} payslip
            </AppLink>
          )}
          <button
            type="button"
            onClick={onClose}
            className="boe-btn boe-btn-primary"
            style={{ padding: '8px 18px', fontSize: 13 }}
          >
            Close
          </button>
        </div>
      }
    >
      {loaded.status === 'loading' && (
        <div role="status" style={{ padding: '18px 0', fontSize: 13, color: '#686D6C' }}>
          Loading {label}…
        </div>
      )}

      {loaded.status === 'error' && <PayrollModalError message={loaded.message} />}

      {data && verdict && (
        <div style={{
          marginBottom: 12, padding: '10px 13px', borderRadius: 8, fontSize: 12.5, lineHeight: 1.5,
          ...(verdict.tone === 'warn'
            ? { background: 'rgba(196,138,26,0.10)', border: '1px solid rgba(196,138,26,0.35)', color: '#805B0D' }
            : { background: 'rgba(39,98,71,0.09)', border: '1px solid rgba(39,98,71,0.28)', color: '#276247' }),
        }}>
          {verdict.text}
        </div>
      )}

      {data && f && (
        <>
          <SettlementRow label="Gross Salary" value={fmt(f.gross_salary)} />
          <SettlementRow
            label="Attendance Deductions"
            value={f.attendance_deductions > 0 ? `−${fmt(f.attendance_deductions)}` : fmt(0)}
            tone={f.attendance_deductions > 0 ? '#B42332' : undefined}
          />
          <SettlementRule />
          <SettlementRow label="Salary After Attendance" value={fmt(f.salary_after_attendance)} strong />

          <SettlementRow
            label="Previous Balance"
            value={fmtSignedAmount(f.carry_forward)}
            tone={signTone(f.carry_forward)}
            muted={Math.abs(f.carry_forward) < 0.005}
          />
          {data.result.adjustments.map(adj => (
            <SettlementRow
              key={adj.id}
              {...adjustmentLine(adj)}
              value={fmtSignedAmount(adj.amount ?? 0)}
              tone={signTone(adj.amount ?? 0)}
            />
          ))}
          {data.result.adjustments.length === 0 && (
            <SettlementRow label="Other Adjustments" value={fmt(0)} muted remark={`None in ${label}`} />
          )}
          {f.boe_credit_addition > 0 && (
            <SettlementRow
              label="BOE Credit Addition"
              value={fmtSignedAmount(f.boe_credit_addition)}
              tone={signTone(f.boe_credit_addition)}
            />
          )}

          <SettlementRule />
          <SettlementRow label="Salary Payable" value={fmt(f.salary_payable)} strong />
          <SettlementRow
            label="Amount Paid"
            value={recorded ? fmt(f.amount_paid ?? 0) : PAYMENT_NOT_RECORDED_LABEL}
            muted={!recorded}
            remark={data.settlement?.payment?.payment_date ? `Paid ${fmtDayDate(data.settlement.payment.payment_date)}` : null}
          />
          <SettlementRow
            label="Balance Carried Forward"
            value={recorded ? fmtSignedAmount(f.closing_balance ?? 0) : '—'}
            tone={recorded ? signTone(f.closing_balance ?? 0) : undefined}
            muted={!recorded}
          />
        </>
      )}

      {/* A month from before settlements existed: the stored totals are all there is. */}
      {data && !f && (
        <>
          <SettlementRow label="Gross Salary" value={fmt(data.result.gross_salary)} />
          <SettlementRow label="Deductions" value={fmt(data.result.total_deductions)} />
          <SettlementRule />
          <SettlementRow label="Net Payable" value={fmt(data.result.net_salary)} strong />
        </>
      )}
    </PayrollModal>
  )
}
