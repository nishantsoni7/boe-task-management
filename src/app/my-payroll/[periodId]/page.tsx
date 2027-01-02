'use client'

// My Payroll — the detail of one month, as the employee whose payslip it is.
//
// Renders the SAME workspace an admin sees on
// /payroll/results/[periodId]/[employeeId]. It used to be a separate, thinner
// layout, which meant every improvement to the admin page quietly widened the
// gap between what an admin could see about a payslip and what its owner could.
//
// The difference between the two readers is `canEdit={false}` and no `onEdit`
// callback — so the correction controls are absent rather than disabled. That is
// presentation only. The real boundary is the endpoint: /api/payroll/my-result
// substitutes the caller's own id and has no employee_id parameter to tamper
// with, and every mutating payroll route keeps its own admin check.

import { useEffect, useState, useMemo, useCallback } from 'react'
import { formatRupees } from '@/lib/payroll/money'
import { useRouter, useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import { useQueryClient } from '@tanstack/react-query'
import type { UserProfile } from '@/lib/types'
import { AttendancePayrollLayout } from '@/components/layout/AttendancePayrollLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import {
  PayrollDetailWorkspace,
  fmtDayDate,
  CLASSIFICATION_LABELS,
  type DetailPayload,
  type CorrectionRow,
  type TabKey,
} from '@/app/payroll/results/[periodId]/[employeeId]/PayrollDetailView'
import {
  DeductionExplanationModal,
  type ExplanationDayContext,
} from '@/app/payroll/results/[periodId]/[employeeId]/DeductionExplanationModal'
import { PreviousMonthModal } from '@/app/payroll/results/[periodId]/[employeeId]/PreviousMonthModal'
import { periodLabel } from '@/lib/payroll/months'
import { RaiseIssueModal } from '@/components/objections/RaiseIssueModal'
import styles from '../myPayroll.module.css'
import { employeeStatusLabel, statusTone as objectionTone, type ObjectionRow } from '@/lib/objections'
import { RedeemCreditsModal } from '@/components/boeCredits/RedeemCreditsModal'
import { PayrollCreditsPanel, type PayrollCreditsPanelData } from '@/components/boeCredits/PayrollCreditsPanel'
import { CREDITS_GUIDE_PATH } from '@/lib/boeCredits/paths'
import { coveredLabel, type RedeemableDate } from '@/lib/boeCredits/attendanceRedemption'

export default function MyPayrollDetailPage() {
  const params   = useParams()
  const periodId = params.periodId as string

  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [data,    setData]    = useState<DetailPayload | null>(null)
  const [token,   setToken]   = useState('')
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [tab,     setTab]     = useState<TabKey>('deductions')
  const [explainingDate, setExplainingDate] = useState<string | null>(null)

  const [reviewing,   setReviewing]   = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)

  const [objection,  setObjection]  = useState<ObjectionRow | null>(null)
  const [issueOpen,  setIssueOpen]  = useState(false)
  const [previousMonthOpen, setPreviousMonthOpen] = useState(false)

  // BOE Credits (Phase 1C): the day being covered, the balance the confirmation
  // shows, and the one-line notice after it succeeds. The balance comes from
  // the ledger route, which pins a non-admin to their own ledger.
  const [redeemingDate,    setRedeemingDate]    = useState<string | null>(null)
  const [availableCredits, setAvailableCredits] = useState<number | null>(null)
  const [redeemNotice,     setRedeemNotice]     = useState<string | null>(null)
  // The payroll credit application (Phase 1D): one request in flight at a time.
  const [creditsBusy,      setCreditsBusy]      = useState(false)

  const router   = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()

  const load = useCallback(async (accessToken: string) => {
    const auth = { authorization: `Bearer ${accessToken}` }
    // The payslip payload already carries the employee's spendable balance in
    // its credits block (Phase 1D), so no separate ledger read is needed here.
    const [detailRes, objRes] = await Promise.all([
      fetch(`/api/payroll/my-result?period_id=${periodId}`, { headers: auth }),
      fetch('/api/objections', { headers: auth }),
    ])

    const json = await detailRes.json()
    if (!detailRes.ok) setError(json.error ?? 'Failed to load your payroll')
    else setData(json)

    if (objRes.ok) {
      const { objections } = await objRes.json()
      const mine = (objections ?? []).find(
        (o: ObjectionRow) => o.payroll_result_id && o.payroll_result_id === json?.result?.id,
      )
      setObjection(mine ?? null)
    }

    const spendable = json?.credits?.spendable_credits
    setAvailableCredits(typeof spendable === 'number' ? spendable : null)
  }, [periodId])

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }
      setToken(session.access_token)

      const { data: prof } = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id)).then(data => ({ data }))

      if (!prof) { router.push('/login'); return }
      setProfile(prof)

      await load(session.access_token)
      setLoading(false)
    }
    init()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodId])

  const result = data?.result ?? null

  const correctionsByDate = useMemo(
    () => new Map<string, CorrectionRow>((data?.corrections ?? []).map(c => [c.attendance_date, c])),
    [data?.corrections],
  )

  // The popup reads the same DeductionDay the row was rendered from, so every
  // figure inside it is the figure on the row by construction.
  const explainingContext: ExplanationDayContext | null = useMemo(() => {
    if (!explainingDate || !data) return null
    const day = data.deduction_days.find(d => d.date === explainingDate)
    if (!day) return null
    const correction = correctionsByDate.get(explainingDate)
    return {
      date: day.date,
      dateLabel: fmtDayDate(day.date),
      classification: day.classification,
      classificationLabel: CLASSIFICATION_LABELS[day.classification] ?? day.classification,
      check_in_at: day.check_in_at,
      check_out_at: day.check_out_at,
      is_corrected: day.is_corrected,
      correctionRemark: correction?.remark ?? null,
      lines: day.lines,
      total_amount: day.total_amount,
    }
  }, [explainingDate, data, correctionsByDate])

  const handleMarkReviewed = async () => {
    if (reviewing || result?.employee_reviewed_at) return
    setReviewing(true)
    setReviewError(null)
    try {
      const res = await fetch('/api/payroll/my-result/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ period_id: periodId }),
      })
      const json = await res.json()
      if (!res.ok) setReviewError(json.error ?? 'Failed to mark as reviewed')
      else setData(prev => prev
        ? { ...prev, result: { ...prev.result, employee_reviewed_at: new Date().toISOString() } }
        : prev)
    } finally {
      setReviewing(false)
    }
  }

  const redeemOffer: RedeemableDate | null = useMemo(
    () => (redeemingDate && data?.can_redeem
      ? (data.redeemable_dates ?? []).find(r => r.date === redeemingDate) ?? null
      : null),
    [redeemingDate, data],
  )

  /**
   * Cover the chosen day. The body names the period and the date and nothing
   * else — not the cost, not the kind, not the balance, not who: the route
   * takes the employee from the token and decides the rest from the engine.
   * On success the whole payslip is reloaded, so the covered row, the totals
   * and the stale banner (if recalculation did not happen) all come from the
   * server rather than from an optimistic guess.
   */
  const confirmRedeem = async (): Promise<string | null> => {
    if (!redeemOffer) return 'That day can no longer be covered. Reload and try again.'
    const res = await fetch('/api/boe-credits/redemptions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ payroll_period_id: periodId, attendance_date: redeemOffer.date }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) return json.error ?? 'Could not apply your credits.'

    const credits = typeof json.credits === 'number' ? json.credits : redeemOffer.credits
    setRedeemNotice(
      `${fmtDayDate(redeemOffer.date)} — ${coveredLabel(credits)}.`
      + (json.recalculated === false ? ' Your salary figures will update when payroll is next recalculated.' : ''),
    )
    await load(token)
    return null
  }

  /**
   * Apply, change or remove the month's credit application. The body names
   * the period and the number of credits and nothing else — the route takes
   * the employee from the token and the rate, the rupees, the balance and the
   * lock from the database. The response carries the confirmed settlement
   * block and the credits block, so the page updates from what the server
   * wrote rather than from a guess.
   */
  const applyCredits = async (credits: number): Promise<string | null> => {
    setCreditsBusy(true)
    try {
      const res = await fetch('/api/boe-credits/payroll-applications', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ payroll_period_id: periodId, credits }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) return json.error ?? 'Could not apply your credits.'
      applyCreditsResponse(json)
      return null
    } finally {
      setCreditsBusy(false)
    }
  }

  const removeCredits = async (): Promise<string | null> => {
    setCreditsBusy(true)
    try {
      const res = await fetch('/api/boe-credits/payroll-applications', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ payroll_period_id: periodId }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) return json.error ?? 'Could not remove your credits.'
      applyCreditsResponse({ ...json, application: null })
      return null
    } finally {
      setCreditsBusy(false)
    }
  }

  /** Merge the server's confirmed figures into the payload; reload if it sent none. */
  const applyCreditsResponse = (json: {
    application?: PayrollCreditsPanelData['application']
    spendable_credits?: number
    provisional_credits?: number
    settlement?: unknown
  }) => {
    if (!json.settlement) { void load(token); return }
    setData(prev => {
      if (!prev) return prev
      const settlement = { ...(json.settlement as object), adjustments_balance: prev.settlement?.adjustments_balance ?? true } as DetailPayload['settlement']
      const credits = prev.credits
        ? {
            ...prev.credits,
            application: json.application ?? null,
            spendable_credits: typeof json.spendable_credits === 'number' ? json.spendable_credits : prev.credits.spendable_credits,
            provisional_credits: typeof json.provisional_credits === 'number' ? json.provisional_credits : prev.credits.provisional_credits,
          }
        : prev.credits
      return { ...prev, settlement, credits }
    })
    if (typeof json.spendable_credits === 'number') setAvailableCredits(json.spendable_credits)
  }

  const submitIssue = async (reason: string): Promise<string | null> => {
    if (!result) return 'Payroll not loaded.'
    const res = await fetch('/api/objections', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ payroll_result_id: result.id, reason }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) return json.error ?? 'Could not submit your issue.'
    setObjection(json.objection)
    return null
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  if (loading) return <LoadingScreen />

  const reviewed = !!result?.employee_reviewed_at

  return (
    <AttendancePayrollLayout
      profile={profile}
      title="My Payroll"
      subtitle="Your salary for this month, and how it was worked out"
      onSignOut={handleSignOut}
    >
      {(error || reviewError) && (
        <div role="alert" style={{
          marginBottom: 16, padding: '10px 16px', borderRadius: 8,
          background: 'rgba(180,35,50,0.08)', color: '#B42332',
          border: '1px solid rgba(180,35,50,0.2)', fontSize: 13,
        }}>
          {error ?? reviewError}
        </div>
      )}

      {result && data && (
        <div className={styles.detail}>
        <PayrollDetailWorkspace
          result={result}
          data={data}
          tab={tab}
          onSelectTab={setTab}
          corrections={correctionsByDate}
          correctableDates={new Set()}
          canEdit={false}
          onExplain={setExplainingDate}
          // The one action this reader has on a deduction row: cover it with
          // BOE Credits. Offered only on the dates the payload listed, and the
          // route decides again before it writes.
          onRedeem={setRedeemingDate}
          onViewPreviousMonth={() => setPreviousMonthOpen(true)}
          notices={redeemNotice && (
            <div role="status" style={{
              marginBottom: 16, padding: '11px 16px', borderRadius: 8,
              background: 'rgba(39,98,71,0.09)', color: '#276247',
              border: '1px solid rgba(39,98,71,0.3)', fontSize: 13,
            }}>
              {redeemNotice}
            </div>
          )}
          creditsPanel={data.credits ? (
            <PayrollCreditsPanel
              key={data.credits.application?.id ?? 'none'}
              credits={data.credits}
              busy={creditsBusy}
              onApply={applyCredits}
              onRemove={removeCredits}
              guideHref={CREDITS_GUIDE_PATH}
            />
          ) : undefined}
          // No onEditCarryForward and no onEditPayment. Same statement as the
          // missing onEdit above: the employee has no settlement controls to
          // disable, because there is no edit path here to reach. The real
          // boundary is /api/payroll/settlement, which is admin-only, and the
          // RLS on payroll_settlements, which grants employees SELECT alone.
          issuePanel={
            <div className={styles.panel} style={{
              marginBottom: 16, padding: '12px 16px', borderRadius: 8,
              background: '#FBFAF8', border: '1px solid #ECE7E0',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              gap: 12, flexWrap: 'wrap',
            }}>
              <div style={{ fontSize: 12.5, color: '#4C5352', lineHeight: 1.55, minWidth: 220, flex: 1 }}>
                {objection
                  ? <>You reported an issue with this month&rsquo;s payroll.{objection.review_note ? ` Admin replied: ${objection.review_note}` : ''}</>
                  : <>Something look wrong? Raise it with your admin — this does not change your salary by itself.</>}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {objection ? (
                  <span style={{
                    display: 'inline-block', padding: '3px 11px', borderRadius: 12,
                    fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
                    background: objectionTone(objection.status).bg,
                    color: objectionTone(objection.status).fg,
                  }}>
                    {employeeStatusLabel(objection.status)}
                  </span>
                ) : (
                  <button
                    onClick={() => setIssueOpen(true)}
                    className={`boe-btn boe-btn-ghost ${styles.panelBtn}`}
                    style={{ padding: '5px 12px', fontSize: 12.5, whiteSpace: 'nowrap' }}
                  >
                    Raise Issue
                  </button>
                )}
                <button
                  onClick={handleMarkReviewed}
                  disabled={reviewed || reviewing}
                  className={`${reviewed ? 'boe-btn boe-btn-ghost' : 'boe-btn boe-btn-primary'} ${styles.panelBtn}`}
                  style={{ padding: '5px 12px', fontSize: 12.5, whiteSpace: 'nowrap', opacity: reviewed ? 0.7 : 1 }}
                >
                  {reviewed ? 'Reviewed' : reviewing ? 'Saving…' : 'Mark as reviewed'}
                </button>
              </div>
            </div>
          }
        />
        </div>
      )}

      {/* Read-only, and available whatever the period's lock state: a locked
          payroll still has to explain itself. */}
      {previousMonthOpen && result && data?.previous_period && (
        <PreviousMonthModal
          previous={data.previous_period}
          employeeName={result.employee_name}
          token={token}
          currentLabel={periodLabel(data.period.payroll_month, data.period.payroll_year)}
          carriedForward={data.settlement?.figures.carry_forward ?? null}
          onClose={() => setPreviousMonthOpen(false)}
        />
      )}

      {explainingContext && result && (
        <DeductionExplanationModal
          employeeName={result.employee_name}
          day={explainingContext}
          onClose={() => setExplainingDate(null)}
        />
      )}

      {redeemOffer && (
        <RedeemCreditsModal
          offer={redeemOffer}
          dateLabel={fmtDayDate(redeemOffer.date)}
          availableCredits={availableCredits}
          onClose={() => setRedeemingDate(null)}
          onConfirm={confirmRedeem}
        />
      )}

      {issueOpen && result && (
        <RaiseIssueModal
          subject={{
            title: `${data ? `${String(data.period.payroll_month).padStart(2, '0')}/${data.period.payroll_year}` : ''}`,
            summary: `Gross ${formatRupees(Number(result.gross_salary ?? 0))} · Deductions ${formatRupees(Number(result.total_deductions ?? 0))} · Salary payable ${formatRupees(Number(data?.settlement?.figures.salary_payable ?? result.net_salary ?? 0))}`,
          }}
          onClose={() => setIssueOpen(false)}
          onSubmit={submitIssue}
        />
      )}
    </AttendancePayrollLayout>
  )
}
