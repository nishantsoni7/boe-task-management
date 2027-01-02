'use client'

// Salary advances: give one, and see what has been recovered, EMI by EMI.
//
// Access: /payroll is admin-only (PayrollGuard), and /api/payroll/advances
// refuses a non-admin regardless. An EMI is an ordinary salary adjustment, so
// generating a month's salary is what deducts it; nothing here calculates pay.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import { useQueryClient } from '@tanstack/react-query'
import type { UserProfile } from '@/lib/types'
import { AttendancePayrollLayout } from '@/components/layout/AttendancePayrollLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { Badge, Notice, ui, type Tone } from '@/components/attendancePayroll/ui'
import { formatRupees } from '@/lib/payroll/money'
import { periodLabel } from '@/lib/payroll/months'
import { emiWarning, eventText, formatAdvanceDate, fromMonthIndex, nextSalaryMonth, splitEmis, type ScheduledEmi } from '@/lib/payroll/advances'
import type { AdvanceView, PayrollPerson } from '@/lib/payroll/advancesStore'
import { istDateOf, istToday } from '@/lib/istDate'
import { SettleForm, type Settlement } from './SettleForm'
import styles from './advances.module.css'

type Ledger = { advances: AdvanceView[]; latest_run: number; employees: PayrollPerson[] }
type Confirming = { advanceId: string; emi: ScheduledEmi | null }

const STATUS: Record<AdvanceView['status'], { label: string; tone: Tone }> = {
  running:   { label: 'Running',        tone: 'info' },
  closed:    { label: 'Fully recovered', tone: 'good' },
  settled:   { label: 'Settled',        tone: 'good' },
  cancelled: { label: 'Cancelled',      tone: 'neutral' },
}
const EMI_STATE: Record<ScheduledEmi['state'], { label: string; tone: Tone }> = {
  deducted:     { label: 'Deducted',     tone: 'good' },
  not_deducted: { label: 'Not deducted', tone: 'warn' },
  upcoming:     { label: 'Upcoming',     tone: 'neutral' },
}

const emiMonth = (e: ScheduledEmi) => periodLabel(e.payroll_month, e.payroll_year)

function splitText(amount: number, count: number): string {
  const emis = splitEmis(amount, count)
  if (!emis) return ''
  if (count === 1) return `${formatRupees(emis[0])} in one month`
  const last = emis[count - 1]
  return last === emis[0]
    ? `${formatRupees(emis[0])} a month for ${count} months`
    : `${formatRupees(emis[0])} a month, last EMI ${formatRupees(last)}`
}

export default function SalaryAdvancesPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [token,   setToken]   = useState('')
  const [ledger,  setLedger]  = useState<Ledger | null>(null)
  const [error,   setError]   = useState('')
  const [okMsg,   setOkMsg]   = useState('')
  const [duplicate, setDuplicate] = useState('')
  const [busy,    setBusy]    = useState(false)
  const [openId,  setOpenId]  = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  const [settlingId, setSettlingId] = useState<string | null>(null)

  const [employeeId, setEmployeeId] = useState('')
  const [amount,     setAmount]     = useState('')
  const [count,      setCount]      = useState('1')
  const [givenOn,    setGivenOn]    = useState(() => istToday())
  const [firstMonth, setFirstMonth] = useState('')
  const [reason,     setReason]     = useState('')

  const router      = useRouter()
  const supabase    = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()

  const load = useCallback(async (t: string) => {
    const res  = await fetch('/api/payroll/advances', { headers: { authorization: `Bearer ${t}` } })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error ?? 'Advances could not be loaded.')
    setLedger(json as Ledger)
  }, [])

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }
      setToken(session.access_token)
      const prof = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id))
      if (!prof) { router.push('/coming-soon'); return }
      setProfile(prof as UserProfile)
      try { await load(session.access_token) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    }
    void init()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Salary months still open for a first EMI: the next twelve not generated yet. The first is the next salary due.
  const nextMonth = nextSalaryMonth(ledger?.latest_run ?? -1, istToday())
  const monthOptions = useMemo(() => {
    if (!ledger) return []
    const from = nextMonth
    return Array.from({ length: 12 }, (_, i) => {
      const { year, month } = fromMonthIndex(from + i)
      return { value: String(from + i), label: `${periodLabel(month, year)} salary` }
    })
  }, [ledger, nextMonth])
  const chosenMonth = monthOptions.some(o => o.value === firstMonth) ? firstMonth : monthOptions[0]?.value ?? ''

  const split = splitText(Number(amount), Number(count))
  const person = ledger?.employees.find(e => e.id === employeeId)
  const warning = person && ledger
    ? emiWarning(person, splitEmis(Number(amount), Number(count)) ?? [], Number(chosenMonth), ledger.advances)
    : null

  /** Sends one change, then reloads. Returns whether it was saved. */
  const send = async (url: string, method: string, body: unknown, done: string): Promise<boolean> => {
    setBusy(true); setError(''); setOkMsg(''); setDuplicate('')
    try {
      const res  = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => ({}))
      if (json.duplicate) { setDuplicate(json.error); return false }
      if (!res.ok) { setError(json.error ?? 'The advance could not be saved. Please try again.'); return false }
      setOkMsg(done)
      await load(token)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  const save = async (allowDuplicate = false) => {
    if (busy) return
    if (!split) { setOkMsg(''); setError('Enter the amount in whole rupees, and 1 to 24 EMIs.'); return }
    const first = fromMonthIndex(Number(chosenMonth))
    const name  = person?.full_name ?? 'the employee'
    const saved = await send('/api/payroll/advances', 'POST', {
      employee_id: employeeId, amount: Number(amount), emi_count: Number(count),
      first_year: first.year, first_month: first.month, given_on: givenOn, reason,
      allow_duplicate: allowDuplicate,
    }, `Advance of ${formatRupees(Number(amount))} saved for ${name}: ${split}.`)
    if (saved) { setEmployeeId(''); setAmount(''); setCount('1'); setReason('') }
  }

  const confirmChange = async () => {
    if (!confirming || busy) return
    const { advanceId, emi } = confirming
    const ok = await send(`/api/payroll/advances/${advanceId}`, 'PATCH',
      emi ? { action: 'skip', emi_id: emi.id } : { action: 'cancel' },
      emi ? `${emiMonth(emi)} skipped. That EMI is now the last one.` : 'Advance cancelled.')
    if (ok) setConfirming(null)
  }

  const settle = async (a: AdvanceView, s: Settlement) => {
    if (busy) return
    const how = {
      settle_salary: `will be deducted from the ${periodLabel(s.month, s.year)} salary`,
      paid_back:     'recorded as paid back',
      written_off:   'written off',
    }[s.kind]
    const ok = await send(`/api/payroll/advances/${a.id}`, 'PATCH', { action: 'settle', ...s },
      `${a.employee_name}: ${formatRupees(a.balance)} ${how}.`)
    if (ok) setSettlingId(null)
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  if (!profile) return <LoadingScreen />

  const running = ledger?.advances.filter(a => a.status === 'running') ?? []
  const rows    = ledger ? [...running, ...ledger.advances.filter(a => a.status !== 'running')] : []
  const due     = running.reduce((sum, a) => sum + a.balance, 0)

  return (
    <AttendancePayrollLayout
      profile={profile}
      title="Advances"
      subtitle="Salary advances, recovered in monthly EMIs."
      onSignOut={handleSignOut}
    >
      <div className={ui.stack}>
        {error && (
          <Notice
            kind="error"
            action={ledger ? undefined : (
              <button
                type="button"
                className={`boe-btn boe-btn-ghost ${ui.btnSm}`}
                onClick={() => { setError(''); load(token).catch(e => setError(e instanceof Error ? e.message : String(e))) }}
              >
                Try again
              </button>
            )}
          >
            {error}
          </Notice>
        )}
        {okMsg && <Notice kind="success">{okMsg}</Notice>}

        <section aria-labelledby="give-heading" className={ui.surface}>
          <div className={ui.surfaceHead}><h2 id="give-heading" className={ui.surfaceTitle}>Give an advance</h2></div>
          <form className={ui.surfaceBody} onSubmit={e => { e.preventDefault(); void save() }} onChange={() => setDuplicate('')}>
            <div className={ui.fieldGrid}>
              <div className={ui.field}>
                <label htmlFor="adv-employee" className={ui.label}>Employee</label>
                <select id="adv-employee" required className={ui.input} value={employeeId} onChange={e => setEmployeeId(e.target.value)}>
                  <option value="">Choose</option>
                  {ledger?.employees.map(e => (
                    <option key={e.id} value={e.id}>{e.full_name}{e.employee_code ? ` (${e.employee_code})` : ''}</option>
                  ))}
                </select>
              </div>
              <div className={ui.field}>
                <label htmlFor="adv-amount" className={ui.label}>Amount (₹)</label>
                <input id="adv-amount" type="number" inputMode="numeric" min="1" step="1" required className={ui.input} value={amount} onChange={e => setAmount(e.target.value)} />
              </div>
              <div className={ui.field}>
                <label htmlFor="adv-count" className={ui.label}>Number of EMIs</label>
                <input id="adv-count" type="number" inputMode="numeric" min="1" max="24" step="1" required className={ui.input} value={count} onChange={e => setCount(e.target.value)} />
              </div>
              <div className={ui.field}>
                <label htmlFor="adv-given" className={ui.label}>Given on</label>
                <input id="adv-given" type="date" required className={ui.input} value={givenOn} onChange={e => setGivenOn(e.target.value)} />
              </div>
              <div className={ui.field}>
                <label htmlFor="adv-first" className={ui.label}>First EMI from</label>
                <select id="adv-first" required className={ui.input} value={chosenMonth} onChange={e => setFirstMonth(e.target.value)}>
                  {monthOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div className={ui.field}>
                <label htmlFor="adv-reason" className={ui.label}>Reason</label>
                <input id="adv-reason" type="text" required maxLength={200} className={ui.input} value={reason} onChange={e => setReason(e.target.value)} />
              </div>
            </div>
            {warning && <div className={styles.warning}><Notice kind="warning">{warning}</Notice></div>}
            {duplicate && (
              <div className={styles.warning}>
                <Notice
                  kind="warning"
                  action={<button type="button" disabled={busy} className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => void save(true)}>Save a second advance</button>}
                >
                  {duplicate}
                </Notice>
              </div>
            )}
            <div className={styles.formFoot}>
              <span className={styles.split} aria-live="polite">{split}</span>
              <button type="submit" disabled={busy || !ledger} className={`boe-btn boe-btn-primary ${ui.btn}`}>
                {busy ? 'Saving…' : 'Save advance'}
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="ledger-heading" className={ui.surface}>
          <div className={ui.surfaceHead}>
            <h2 id="ledger-heading" className={ui.surfaceTitle}>Advances</h2>
            {running.length > 0 && (
              <p className={ui.surfaceSub} style={{ margin: 0, fontVariantNumeric: 'tabular-nums' }}>
                {running.length} running · {formatRupees(due)} still to recover
              </p>
            )}
          </div>

          {!ledger ? (
            !error && <div className={ui.surfaceBody} role="status" aria-busy="true">Loading…</div>
          ) : rows.length === 0 ? (
            <div className={`${ui.surfaceBody} ${ui.muted}`} style={{ fontSize: 13 }}>No advances yet.</div>
          ) : (
            <ul className={styles.list}>
              {rows.map(a => {
                const open = openId === a.id
                const next = a.emis.find(e => e.state === 'upcoming')
                const asking = confirming?.advanceId === a.id ? confirming : null
                return (
                  <li key={a.id} className={styles.item}>
                    <button
                      type="button"
                      className={styles.summary}
                      aria-expanded={open}
                      onClick={() => { setOpenId(open ? null : a.id); setConfirming(null); setSettlingId(null) }}
                    >
                      <span className={styles.who}>
                        <span className={ui.strong}>{a.employee_name}</span>{' '}
                        {a.status === 'running' && a.has_left && <Badge tone="warn">Left, balance due</Badge>}
                        {a.status !== 'running' && <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge>}
                        <span className={ui.sub} style={{ display: 'block' }}>Given {formatAdvanceDate(a.given_on)}</span>
                      </span>
                      <span className={styles.figure}><span className={styles.figureLabel}>Given</span>{formatRupees(a.amount)}</span>
                      <span className={styles.figure}><span className={styles.figureLabel}>Recovered</span>{formatRupees(a.recovered)}</span>
                      <span className={`${styles.figure} ${ui.strong}`}><span className={styles.figureLabel}>Balance</span>{formatRupees(a.balance)}</span>
                      <span className={styles.figure}>
                        <span className={styles.figureLabel}>Next EMI</span>
                        {next ? `${periodLabel(next.payroll_month, next.payroll_year).slice(0, 3)} · ${formatRupees(next.amount)}` : '—'}
                      </span>
                      <ChevronDown size={16} aria-hidden="true" className={`${styles.chevron}${open ? ` ${styles.chevronOpen}` : ''}`} />
                    </button>

                    {open && (
                      <div className={styles.detail}>
                        <p className={styles.reason}>Reason: {a.reason}</p>
                        {a.emis.length > 0 && (
                          <div className={ui.tableWrap}>
                            <table className={ui.table}>
                              <thead>
                                <tr>
                                  <th>Salary month</th>
                                  <th className={ui.num}>EMI</th>
                                  <th className={ui.num}>Balance after</th>
                                  <th>Status</th>
                                  <th><span className={ui.srOnly}>Skip</span></th>
                                </tr>
                              </thead>
                              <tbody>
                                {a.emis.map(e => (
                                  <tr key={e.id}>
                                    <td>{emiMonth(e)}</td>
                                    <td className={ui.num}>{formatRupees(e.amount)}</td>
                                    <td className={ui.num}>{formatRupees(e.balance_after)}</td>
                                    <td><Badge tone={EMI_STATE[e.state].tone}>{EMI_STATE[e.state].label}</Badge></td>
                                    <td className={ui.num}>
                                      {(e.state === 'not_deducted' || e.id === next?.id) && (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          aria-label={`Skip ${emiMonth(e)}`}
                                          className={`boe-btn boe-btn-ghost ${ui.btnSm}`}
                                          onClick={() => { setSettlingId(null); setConfirming({ advanceId: a.id, emi: e }) }}
                                        >
                                          Skip
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {asking ? (
                          <div className={styles.confirm} role="group" aria-label="Confirm">
                            <span>
                              {asking.emi
                                ? `Skip ${emiMonth(asking.emi)}? Its ${formatRupees(asking.emi.amount)} moves to the month after the last EMI.`
                                : 'Cancel this advance? None of its EMIs will be deducted.'}
                            </span>
                            <button type="button" disabled={busy} className={`boe-btn boe-btn-primary ${ui.btnSm}`} onClick={() => void confirmChange()}>
                              {busy ? 'Saving…' : asking.emi ? 'Yes, skip' : 'Yes, cancel it'}
                            </button>
                            <button type="button" disabled={busy} className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => setConfirming(null)}>Keep as it is</button>
                          </div>
                        ) : settlingId === a.id ? (
                          <SettleForm
                            advance={a}
                            person={ledger.employees.find(e => e.id === a.employee_id)}
                            others={ledger.advances.filter(o => o.id !== a.id)}
                            nextMonth={nextMonth}
                            busy={busy}
                            onSettle={s => void settle(a, s)}
                            onClose={() => setSettlingId(null)}
                          />
                        ) : a.status === 'running' && (
                          <div className={styles.confirm}>
                            <button type="button" disabled={busy} className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => setSettlingId(a.id)}>
                              Settle the balance
                            </button>
                            {a.recovered === 0 && (
                              <button type="button" disabled={busy} className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => setConfirming({ advanceId: a.id, emi: null })}>
                                Cancel this advance
                              </button>
                            )}
                          </div>
                        )}
                        {a.history.length > 0 && (
                          <div className={styles.history}>
                            <h3 className={ui.label}>History</h3>
                            <ul>
                              {a.history.map(h => (
                                <li key={h.id}>
                                  {eventText(h)}
                                  <span className={ui.sub}> · {h.by}, {formatAdvanceDate(istDateOf(h.created_at))}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </AttendancePayrollLayout>
  )
}
