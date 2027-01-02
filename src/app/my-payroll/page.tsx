'use client'

import { useEffect, useState, useMemo } from 'react'
import { formatRupees } from '@/lib/payroll/money'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import { useQueryClient } from '@tanstack/react-query'
import type { UserProfile } from '@/lib/types'
import { AttendancePayrollLayout } from '@/components/layout/AttendancePayrollLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { RaiseIssueModal } from '@/components/objections/RaiseIssueModal'
import { IssueHistoryModal } from '@/components/objections/IssueHistoryModal'
import { CreditsSummaryCard } from '@/components/boeCredits/CreditsSummaryCard'
import { ui } from '@/components/attendancePayroll/ui'
import type { MyAdvance } from '@/lib/payroll/advances'
import { AdvanceCard } from './AdvanceCard'
import styles from './myPayroll.module.css'
import {
  employeeStatusLabel,
  statusTone as objectionTone,
  canRaiseIssue,
  raiseActionLabel,
  groupIssueChains,
  type ObjectionRow,
} from '@/lib/objections'

// ─── Types ────────────────────────────────────────────────────────────────────

type MyResultRow = {
  id: string
  period_id: string
  payroll_month: number | null
  payroll_year: number | null
  gross_salary: number | null
  total_deductions: number | null
  salary_payable: number
  status: 'draft' | 'locked'
  employee_reviewed_at: string | null
  generated_at: string | null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function fmt(n: number | null): string {
  if (n == null) return '—'
  // Whole rupees: every payroll figure is stored whole since the whole-rupee
  // rule, and a payslip that printed paise would not match what was paid.
  return formatRupees(n)
}

function ReviewBadge({ reviewedAt }: { reviewedAt: string | null }) {
  if (reviewedAt) {
    return (
      <span style={{
        display: 'inline-block', padding: '2px 10px', borderRadius: 12,
        fontSize: 12, fontWeight: 600,
        background: 'rgba(39,98,71,0.12)', color: '#276247',
      }}>
        Reviewed
      </span>
    )
  }
  return (
    <span style={{
      display: 'inline-block', padding: '2px 10px', borderRadius: 12,
      fontSize: 12, fontWeight: 600,
      background: 'rgba(104,109,108,0.12)', color: '#595D5B',
    }}>
      Pending Review
    </span>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function MyPayrollPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [results, setResults] = useState<MyResultRow[]>([])
  const [advance, setAdvance] = useState<MyAdvance | 'unavailable' | null>(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [objections,  setObjections]  = useState<ObjectionRow[]>([])
  const [issueResult, setIssueResult] = useState<MyResultRow | null>(null)
  const [historyResultId, setHistoryResultId] = useState<string | null>(null)
  const [token, setToken] = useState('')

  const router   = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }
      setToken(session.access_token)

      const { data: prof } = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id)).then(data => ({ data }))

      if (!prof) { router.push('/login'); return }
      setProfile(prof)

      const auth = { authorization: `Bearer ${session.access_token}` }
      const [res, objRes] = await Promise.all([
        fetch('/api/payroll/my-result', { headers: auth }),
        // Own objections only — the route pins a non-admin to their own rows.
        fetch('/api/objections', { headers: auth }),
      ])

      const json = await res.json()
      if (!res.ok) setError(json.error ?? 'Failed to load payroll data')
      else { setResults(json.results ?? []); setAdvance(json.advance ?? null) }

      if (objRes.ok) {
        const { objections } = await objRes.json()
        setObjections((objections ?? []).filter((o: ObjectionRow) => o.payroll_result_id))
      }

      setLoading(false)
    }
    init()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** The newest objection per payroll result — what the row badge reflects. */
  const objectionByResult = useMemo(() => {
    const m = new Map<string, ObjectionRow>()
    for (const o of objections) {
      if (o.payroll_result_id && !m.has(o.payroll_result_id)) m.set(o.payroll_result_id, o)
    }
    return m
  }, [objections])

  /** Every attempt against each payslip, oldest first — what History shows. */
  const chainsByResult = useMemo(() => {
    const byResult = new Map<string, ObjectionRow[]>()
    for (const chain of groupIssueChains(objections).values()) {
      const resultId = chain[0].payroll_result_id
      if (resultId) byResult.set(resultId, chain)
    }
    return byResult
  }, [objections])

  const submitIssue = async (resultId: string, reason: string): Promise<string | null> => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { router.push('/login'); return 'Session expired.' }

    const res = await fetch('/api/objections', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ payroll_result_id: resultId, reason }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) return json.error ?? 'Could not submit your issue.'

    setObjections(prev => [json.objection, ...prev])
    return null
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  if (loading) return <LoadingScreen />

  /**
   * Reporting a problem, not editing one. No amount on this row is touchable
   * from here.
   *
   * Status, history and the action sit side by side: a resolved or rejected
   * issue must not take away the employee's ability to raise the matter again.
   */
  const issueControls = (r: MyResultRow) => {
    const objection = objectionByResult.get(r.id)
    return (
      <>
        {objection && (
          <>
            <span
              title={objection.review_note ?? undefined}
              style={{
                display: 'inline-block', padding: '2px 10px', borderRadius: 12,
                fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
                background: objectionTone(objection.status).bg,
                color: objectionTone(objection.status).fg,
              }}
            >
              {employeeStatusLabel(objection.status)}
            </span>
            <button
              onClick={() => setHistoryResultId(r.id)}
              className={`boe-btn boe-btn-ghost ${styles.issueBtn}`}
              style={{ padding: '3px 10px', fontSize: 12, whiteSpace: 'nowrap' }}
            >
              History
            </button>
          </>
        )}
        {canRaiseIssue(objection) && (
          <button
            onClick={() => setIssueResult(r)}
            className={`boe-btn boe-btn-ghost ${styles.issueBtn}`}
            style={{ padding: '3px 10px', fontSize: 12, whiteSpace: 'nowrap' }}
          >
            {raiseActionLabel(objection)}
          </button>
        )}
      </>
    )
  }

  const monthLabel = (r: MyResultRow) =>
    `${r.payroll_month ? MONTHS[r.payroll_month - 1] : '—'} ${r.payroll_year ?? ''}`.trim()

  return (
    <AttendancePayrollLayout
      profile={profile}
      title="My Payroll"
      subtitle="View your salary summaries"
      onSignOut={handleSignOut}
    >
      {error && (
        <div style={{
          marginBottom: 16, padding: '10px 16px', borderRadius: 8,
          background: 'rgba(180,35,50,0.08)', color: '#B42332',
          border: '1px solid rgba(180,35,50,0.2)', fontSize: 13,
        }}>
          {error}
        </div>
      )}

      {/* BOE Credits: a compact read-only item. Employees see credits, never
          rupees, and the route pins them to their own ledger. */}
      <div className={styles.credits}>
        <CreditsSummaryCard token={token} />
      </div>

      <AdvanceCard advance={advance} />

      <div className={styles.results} style={{
        background: '#fff', borderRadius: 12,
        border: '1px solid #E4DED7',
        overflow: 'hidden',
      }}>
        {results.length === 0 ? (
          <div style={{
            padding: '48px 24px', textAlign: 'center',
            color: '#686D6C', fontSize: 14,
          }}>
            No payroll results available yet. Check back after your admin generates payroll.
          </div>
        ) : (
          <>
          <div className={ui.desktopOnly} style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #E4DED7' }}>
                  {['Month', 'Gross Salary', 'Deductions', 'Salary Payable', 'Review Status', ''].map(h => (
                    <th key={h} style={{
                      padding: '11px 16px', textAlign: 'left',
                      fontSize: 12, fontWeight: 700,
                      color: '#686D6C', textTransform: 'uppercase', letterSpacing: '0.05em',
                      whiteSpace: 'nowrap',
                    }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr
                    key={r.id}
                    style={{ borderBottom: i < results.length - 1 ? '1px solid #E4DED7' : 'none' }}
                  >
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: '#303536' }}>
                        {r.payroll_month ? MONTHS[r.payroll_month - 1] : '—'}{' '}
                        {r.payroll_year ?? ''}
                      </div>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 13.5, color: '#4C5352', fontVariantNumeric: 'tabular-nums' }}>
                      {fmt(r.gross_salary)}
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 13.5, color: r.total_deductions ? '#B42332' : '#4C5352', fontVariantNumeric: 'tabular-nums' }}>
                      {fmt(r.total_deductions)}
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 13.5, fontWeight: 600, color: '#303536', fontVariantNumeric: 'tabular-nums' }}>
                      {fmt(r.salary_payable)}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <ReviewBadge reviewedAt={r.employee_reviewed_at} />
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          onClick={() => router.push(`/my-payroll/${r.period_id}`)}
                          style={{
                            fontSize: 12.5, fontWeight: 600,
                            color: '#963B27', cursor: 'pointer',
                            padding: '4px 10px', borderRadius: 6,
                            border: '1px solid rgba(51,90,134,0.3)',
                            background: 'none', whiteSpace: 'nowrap',
                          }}
                        >
                          View &amp; Review
                        </button>
                        {issueControls(r)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: one row per month — month, net payable, review status.
              The whole row opens the payslip; an issue already raised shows
              under it with its History and Raise again. */}
          <ul className={`${ui.cards} ${styles.payCards}`} aria-label="Your payroll months">
            {results.map(r => (
              <li key={r.id} className={styles.payCard}>
                <button
                  type="button"
                  className={styles.payRow}
                  onClick={() => router.push(`/my-payroll/${r.period_id}`)}
                  aria-label={`View and review ${monthLabel(r)}, salary payable ${fmt(r.salary_payable)}`}
                >
                  <span className={styles.payMonth}>
                    {monthLabel(r)}
                    <span className={styles.payGross}>
                      Gross {fmt(r.gross_salary)}{r.total_deductions ? ` · −${fmt(r.total_deductions)}` : ''}
                    </span>
                  </span>
                  <span className={styles.payNet}>
                    {fmt(r.salary_payable)}
                    <ReviewBadge reviewedAt={r.employee_reviewed_at} />
                  </span>
                  <span aria-hidden="true" className={styles.payChevron}>›</span>
                </button>
                {objectionByResult.has(r.id) && (
                  <div className={styles.payIssue}>{issueControls(r)}</div>
                )}
              </li>
            ))}
          </ul>
          </>
        )}
      </div>

      {issueResult && (
        <RaiseIssueModal
          subject={{
            title: `${issueResult.payroll_month ? MONTHS[issueResult.payroll_month - 1] : ''} ${issueResult.payroll_year ?? ''}`.trim(),
            summary: `Gross ${fmt(issueResult.gross_salary)} · Deductions ${fmt(issueResult.total_deductions)} · Salary payable ${fmt(issueResult.salary_payable)}`,
          }}
          onClose={() => setIssueResult(null)}
          onSubmit={reason => submitIssue(issueResult.id, reason)}
        />
      )}

      {historyResultId && chainsByResult.get(historyResultId) && (
        <IssueHistoryModal
          chain={chainsByResult.get(historyResultId)!}
          employeeLabel="You"
          onClose={() => setHistoryResultId(null)}
        />
      )}
    </AttendancePayrollLayout>
  )
}
