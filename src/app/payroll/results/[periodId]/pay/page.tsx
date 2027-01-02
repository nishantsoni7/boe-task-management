'use client'

// Pay and close: record the month's payments together, then lock it.
//
// Access: /payroll is admin-only (PayrollGuard), and the three routes used here
// refuse a non-admin regardless. This records payments; it does not send money.
// The one place a month is locked from: Payroll Runs and the month's own page
// both lead here.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import { useQueryClient } from '@tanstack/react-query'
import type { UserProfile } from '@/lib/types'
import { AttendancePayrollLayout } from '@/components/layout/AttendancePayrollLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { Notice, StateBlock, ui } from '@/components/attendancePayroll/ui'
import { heldDaysLockNote } from '@/components/dayClose/heldDaysLockNote'
import { runLockFlow } from '@/lib/attendance/lockWarning'
import { formatGeneratedAt, periodLabel } from '@/lib/payroll/months'
import type { NextMonth } from '@/lib/payroll/payAndClose'
import { PaymentsList, type NewPayment, type PaymentRow } from './PaymentsList'

type Month = {
  period: { payroll_month: number; payroll_year: number; status: 'draft' | 'generated' | 'locked'; locked_at: string | null }
  next_month: NextMonth
  results: PaymentRow[]
}

export default function PayAndClosePage() {
  const { periodId } = useParams<{ periodId: string }>()
  const [profile,  setProfile]  = useState<UserProfile | null>(null)
  const [token,    setToken]    = useState('')
  const [month,    setMonth]    = useState<Month | null>(null)
  const [error,    setError]    = useState('')
  const [okMsg,    setOkMsg]    = useState('')
  const [busy,     setBusy]     = useState<'recording' | 'closing' | null>(null)
  const [problems, setProblems] = useState<Record<string, string>>({})

  const router      = useRouter()
  const supabase    = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()

  const load = useCallback(async (t: string) => {
    const res  = await fetch(`/api/payroll/results?period_id=${encodeURIComponent(periodId)}`, {
      headers: { authorization: `Bearer ${t}` }, cache: 'no-store',
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error ?? 'The payments could not be loaded.')
    setMonth(json as Month)
  }, [periodId])

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }
      setToken(session.access_token)
      const prof = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id))
      if (!prof) { router.push('/coming-soon'); return }
      setProfile(prof as UserProfile)
      await load(session.access_token).catch(fail)
    }
    void init()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodId])

  const record = async (payment_date: string, payments: NewPayment[]) => {
    setBusy('recording'); setError(''); setOkMsg(''); setProblems({})
    try {
      const res  = await fetch('/api/payroll/payments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ payroll_period_id: periodId, payment_date, payments }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setError(json.error ?? 'The payments could not be saved. Please try again.'); return }
      const missed = json.problems as { employee_id: string; message: string }[]
      if (json.recorded > 0) setOkMsg(`${json.recorded} payment${json.recorded === 1 ? '' : 's'} recorded.`)
      if (missed.length > 0) {
        setProblems(Object.fromEntries(missed.map(p => [p.employee_id, p.message])))
        setError(`${missed.length} payment${missed.length === 1 ? ' was' : 's were'} not recorded. See the list.`)
      }
      await load(token)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const label = month ? periodLabel(month.period.payroll_month, month.period.payroll_year) : ''

  const close = async () => {
    if (!month || busy) return
    setBusy('closing'); setError(''); setOkMsg('')
    try {
      // Open attendance items need a stated acknowledgement the server checks and
      // records (src/lib/payroll/lockPeriod.ts). Day Close held days are named, never blocking.
      const heldNote = await heldDaysLockNote(month.period.payroll_year, month.period.payroll_month)
      const outcome = await runLockFlow(token, periodId,
        `Close ${label}?\n\nThis locks the month: payments, salary and employee reviews can no longer change. ` +
        'An admin can unlock it later with a stated reason.' + heldNote)
      if (outcome.status === 'error') setError(outcome.error ?? 'The month could not be closed.')
      if (outcome.status === 'locked') { setOkMsg(`${label} is closed.`); await load(token) }
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  if (!profile) return <LoadingScreen />

  const locked      = month?.period.status === 'locked'
  const balanceLeft = month?.results.some(r => r.amount_paid != null && Math.abs(r.salary_payable - r.amount_paid) >= 0.005)

  return (
    <AttendancePayrollLayout
      profile={profile}
      title={label ? `Pay and close, ${label}` : 'Pay and close'}
      subtitle="Record what was paid, then close the month."
      onSignOut={async () => { await supabase.auth.signOut(); router.replace('/login') }}
    >
      <div className={ui.stack}>
        <div><Link href={`/payroll/results/${periodId}`} className={`boe-btn boe-btn-ghost ${ui.btnSm}`}>← {label || 'Payroll'}</Link></div>

        {error && (
          <Notice
            kind="error"
            action={month ? undefined : (
              <button type="button" className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => { setError(''); load(token).catch(fail) }}>Try again</button>
            )}
          >
            {error}
          </Notice>
        )}
        {okMsg && <Notice kind="success">{okMsg}</Notice>}
        {locked && (
          <Notice kind="info">
            {label} is closed{month.period.locked_at ? ` since ${formatGeneratedAt(month.period.locked_at)}` : ''}. Unlock it from Payroll Runs to change a payment.
          </Notice>
        )}
        {balanceLeft && month?.next_month.generated && (
          <Notice kind="warning">
            {month.next_month.label} is already generated. It picks up these balances only if you generate it again.
          </Notice>
        )}

        {!month ? (
          !error && <StateBlock kind="loading" title="Loading payments" />
        ) : month.results.length === 0 ? (
          <StateBlock kind="empty" title="No payslips yet">Generate this month’s payroll first.</StateBlock>
        ) : (
          <PaymentsList
            periodId={periodId}
            rows={month.results}
            nextMonth={month.next_month}
            locked={locked ?? false}
            busy={busy}
            problems={problems}
            onRecord={(date, payments) => void record(date, payments)}
            onClose={() => void close()}
          />
        )}
      </div>
    </AttendancePayrollLayout>
  )
}
