'use client'

// Help requests, for a senior. A junior named you as the senior who helped on an order and sent it for approval; until
// you answer, the help counts for nothing (no reduced share for them, no credit for you). Say yes, or say you did not
// help. You can change your answer until the approver approves it.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { formatPaise } from '@/lib/incentive/format'
import { answerHelpRequest, fetchHelp, incentiveHelpKey } from './incentiveClient'
import s from './incentive.module.css'

export default function HelpRequestsScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const queryClient = useQueryClient()
  const q = useQuery({ queryKey: incentiveHelpKey, queryFn: fetchHelp, enabled: !!profile, staleTime: 15_000, retry: false })
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (loading) return <LoadingScreen />
  const help = q.data

  async function answer(orderId: string, confirm: boolean) {
    setError(null); setBusyId(orderId)
    try {
      await answerHelpRequest(orderId, confirm)
      await queryClient.invalidateQueries({ queryKey: ['incentive'] })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be saved. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <IncentivesLayout profile={profile} title="Help requests" subtitle="Orders a junior says you helped on" onSignOut={signOut}>
      <div className={s.page}>
        {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Loading…</p></div></div>}
        {q.isError && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>We could not load your help requests</h2>
            <p>{q.error instanceof Error ? q.error.message : 'Please try again.'}</p>
            <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => q.refetch()}>Try again</button>
          </div></div>
        )}
        {error && <div className={`${s.banner} ${s.bannerErr}`} role="alert">{error}</div>}

        {help && !help.is_senior && (
          <div className={s.panel}><div className={s.stateBox}><h2>You are not a senior on the scheme</h2><p>Help requests go to the senior a junior names. Nothing is waiting for you here.</p></div></div>
        )}

        {help?.is_senior && (
          <>
            <section className={s.panel} aria-label="Waiting for your answer">
              <div className={s.sectionHead}><h2>Waiting for your answer</h2><span className={s.small}>{help.requests.length}</span></div>
              {help.requests.length === 0 ? (
                <div className={s.empty}>Nothing is waiting for you.</div>
              ) : (
                <ul className={s.cards}>
                  {help.requests.map(r => (
                    <li key={r.order_id} className={s.orderCard} style={{ cursor: 'default', flexDirection: 'column' }}>
                      <div className={s.orderBody}>
                        <div className={s.orderTop}><span className={s.orderCode}>{r.salesperson_name} asked for your help on order {r.order_number}</span></div>
                        <div className={s.orderClient}>{r.client_name} · {formatPaise(r.order_value_paise)}</div>
                        <div className={s.banner}>
                          <span>If you confirm, the order counts towards your target and band as a credit (it is not money paid to you, and you earn no percentage on it), and {r.salesperson_name ?? 'the junior'}’s share on it is reduced. If you say you did not help, {r.salesperson_name ?? 'the junior'} keeps their full share and you get no credit.</span>
                        </div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button className={s.btn} type="button" disabled={busyId === r.order_id} onClick={() => answer(r.order_id, false)}>I did not help</button>
                          <button className={`${s.btn} ${s.btnPrimary}`} type="button" disabled={busyId === r.order_id} onClick={() => answer(r.order_id, true)}>Yes, I helped</button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {help.answered.length > 0 && (
              <section className={s.panel} aria-label="Answered">
                <div className={s.sectionHead}><h2>Answered</h2><span className={s.small}>The last {help.answered.length}</span></div>
                <ul className={s.cards}>
                  {help.answered.map(a => (
                    <li key={a.order_id} className={s.orderCard} style={{ cursor: 'default' }}>
                      <div className={s.orderBody}>
                        <div className={s.orderTop}>
                          <span className={s.orderCode}>{a.order_number} · {a.salesperson_name}</span>
                          <span className={`${s.chip} ${a.response === 'confirmed' ? s.cDone : s.cPend}`}>{a.response === 'confirmed' ? 'You helped' : 'You did not help'}</span>
                        </div>
                        <div className={s.orderClient}>{a.client_name}</div>
                        {a.note_status !== 'approved' && (
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button className={s.btn} type="button" disabled={busyId === a.order_id} onClick={() => answer(a.order_id, a.response !== 'confirmed')}>{a.response === 'confirmed' ? 'Change to: I did not help' : 'Change to: I helped'}</button>
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </IncentivesLayout>
  )
}
