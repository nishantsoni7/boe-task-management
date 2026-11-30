'use client'

// My pod, for a senior: each junior's month at a glance, read-only. The senior sees progress (target, counted sales,
// band, how many orders need what), never the junior's rupee incentive. Every figure comes from /api/incentives/pod,
// worked out on the server as the signed-in person; the rule table never reaches this page.

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { istToday } from '@/lib/istDate'
import { formatPaise, monthLabel, shiftMonth } from '@/lib/incentive/format'
import type { PodMemberRow, PodOverview } from '@/lib/incentive/podView'
import { UNAVAILABLE_TEXT } from './podText'
import { fetchPod, incentivePodKey } from './incentiveClient'
import s from './incentive.module.css'

export default function PodScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const router = useRouter()
  const thisMonth = useMemo(() => istToday().slice(0, 7), [])
  const [month, setMonth] = useState(thisMonth)
  const q = useQuery({ queryKey: incentivePodKey(month), queryFn: () => fetchPod(month), enabled: !!profile, staleTime: 30_000, retry: false })

  if (loading) return <LoadingScreen />

  const actions = (
    <div className={s.monthRow} role="group" aria-label="Choose month">
      <button className={s.iconBtn} type="button" aria-label="Previous month" onClick={() => setMonth(m => shiftMonth(m, -1))}><ChevronLeft size={18} /></button>
      <div className={s.monthLabel}>{monthLabel(month)}</div>
      <button className={s.iconBtn} type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(m => shiftMonth(m, 1))}><ChevronRight size={18} /></button>
    </div>
  )

  return (
    <IncentivesLayout profile={profile} title="My pod" subtitle="Your juniors, read-only" actions={actions} onSignOut={signOut}>
      <div className={s.page}>
        {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Working out your pod…</p></div></div>}
        {q.isError && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>We could not load your pod</h2>
            <p>{q.error instanceof Error ? q.error.message : 'Please try again.'}</p>
            <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => q.refetch()}>Try again</button>
          </div></div>
        )}
        {q.data && <Body view={q.data} month={month} open={href => router.push(href)} />}
      </div>
    </IncentivesLayout>
  )
}

function Body({ view, month, open }: { view: PodOverview; month: string; open: (href: string) => void }) {
  if (view.kind === 'not_live') {
    return (
      <div className={s.panel}><div className={s.stateBox}>
        <h2>Incentives are not live for {monthLabel(month)}</h2>
        <p>Until the first live month, incentives are worked out in the Google Sheets, exactly as before.</p>
      </div></div>
    )
  }
  if (view.kind === 'no_pod') {
    return (
      <div className={s.panel}><div className={s.stateBox}>
        <h2>You do not lead a pod in {monthLabel(month)}</h2>
        <p>A pod is a senior with juniors. If you should lead one, ask the administrator to set it up.</p>
      </div></div>
    )
  }
  return (
    <>
      <section className={`${s.panel} ${s.mine}`} aria-label="Your pod this month">
        <div className={s.mineCol}>
          <h2>Pod sales this month</h2>
          <div className={`${s.bigNum} ${s.num}`}>{formatPaise(view.salesPaise)}</div>
          <div className={s.explain}>What your juniors’ orders add up to, as counted for their own target and band.</div>
        </div>
        <div className={s.mineCol}>
          <h2>Credits you receive</h2>
          <div className={`${s.bigNum} ${s.num}`}>{view.creditsPaise == null ? '—' : formatPaise(view.creditsPaise)}</div>
          <div className={s.explain}>
            {view.creditsPaise == null
              ? 'Your own month cannot be worked out yet, so your credits are not shown.'
              : 'Credits count towards your own target and band, from orders you confirmed you helped on. They are not money paid to you, and you earn no percentage on them.'}
          </div>
        </div>
      </section>

      {view.pods.map(pod => (
        <section key={pod.id} className={s.panel} aria-label={pod.name}>
          <div className={s.sectionHead}>
            <h2>{pod.name}</h2>
            <span className={s.small}>{pod.members.length} {pod.members.length === 1 ? 'junior' : 'juniors'}</span>
          </div>
          {pod.members.length === 0 ? (
            <div className={s.empty}>No juniors are in this pod yet.</div>
          ) : (
            <ul className={s.cards}>
              {pod.members.map(m => <MemberCard key={m.userId} m={m} onOpen={() => open(`/my-incentive/pod/${m.userId}?month=${month}`)} />)}
            </ul>
          )}
        </section>
      ))}

      <p className={s.small}>You can see your juniors’ months read-only. Help is recorded with the time it was asked and when you confirmed it.</p>
    </>
  )
}

function MemberCard({ m, onOpen }: { m: PodMemberRow; onOpen: () => void }) {
  if (m.kind === 'unavailable') {
    return (
      <li className={s.orderCard} style={{ cursor: 'default' }}>
        <div className={s.orderBody}>
          <div className={s.orderTop}><span className={s.orderCode}>{m.name ?? 'A junior'}</span><span className={`${s.chip} ${s.cPend}`}>Not shown</span></div>
          <div className={s.orderMeta}>{UNAVAILABLE_TEXT[m.reason]}</div>
        </div>
      </li>
    )
  }
  const extras = [m.orders.needDetails ? `${m.orders.needDetails} need details` : null, m.orders.withApprover ? `${m.orders.withApprover} with approver` : null].filter(Boolean)
  return (
    <li>
      <button type="button" className={s.orderCard} onClick={onOpen} aria-label={`${m.name ?? 'A junior'}: ${m.targetMet ? 'target met' : 'target not met'}. See the month.`}>
        <div className={s.orderBody}>
          <div className={s.orderTop}>
            <span className={s.orderCode}>{m.name ?? 'A junior'} · Year {m.tenureYear}</span>
            <span className={`${s.chip} ${m.targetMet ? s.cDone : s.cWait}`}>{m.targetMet ? 'Target met' : 'Target not met'}</span>
          </div>
          <div className={`${s.orderMeta} ${s.num}`}>Target {formatPaise(m.targetUsedPaise)} of {formatPaise(m.targetPaise)}</div>
          <div className={`${s.orderMeta} ${s.num}`}>Counted sales {formatPaise(m.salesPaise)} · Band {m.bandId}</div>
          <div className={s.orderMeta}>Orders {m.orders.total}{extras.length ? ` · ${extras.join(' · ')}` : ''}</div>
          <div className={s.payHint}>See {m.name ? `${m.name.split(' ')[0]}’s` : 'their'} month ›</div>
        </div>
      </button>
    </li>
  )
}
