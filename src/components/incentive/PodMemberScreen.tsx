'use client'

// One junior's month, for the senior who leads their pod: read-only, no rupee incentive. Target, counted sales, band,
// and each order with its value and where it stands. The orders are not clickable: a junior's working is theirs.

import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { istToday } from '@/lib/istDate'
import { MONTH_RE, formatLakh, formatPaise, monthLabel } from '@/lib/incentive/format'
import type { OrderState } from '@/lib/incentive/monthView'
import type { MemberMonth, MemberOrder } from '@/lib/incentive/podView'
import { MEMBER_STATE, UNAVAILABLE_TEXT } from './podText'
import { fetchMember, incentiveMemberKey } from './incentiveClient'
import s from './incentive.module.css'

const CHIP: Record<OrderState, string> = {
  details_needed: s.cWait, returned: s.cBlock, not_final: s.cWait, coming: s.cWork, ready: s.cDone,
  cancelled: s.cPend, no_incentive: s.cPend, needs_checking: s.cBlock,
}

const HELP_TEXT = { none: '', waiting: ' · waiting for a senior to confirm', confirmed: ' · senior helped', declined: ' · the senior did not help' } as const

export default function PodMemberScreen({ userId }: { userId: string }) {
  const { profile, loading, signOut } = useIncentiveSession()
  const router = useRouter()
  const params = useSearchParams()
  const asked = params.get('month') ?? ''
  const month = MONTH_RE.test(asked) ? asked : istToday().slice(0, 7)
  const q = useQuery({ queryKey: incentiveMemberKey(userId, month), queryFn: () => fetchMember(userId, month), enabled: !!profile, staleTime: 30_000, retry: false })

  if (loading) return <LoadingScreen />
  const view = q.data
  const name = view?.kind === 'ok' ? view.person.name : view?.kind === 'unavailable' ? view.name : null

  return (
    <IncentivesLayout profile={profile} title={name ?? 'Your junior'} subtitle={`${monthLabel(month)} · read-only`} onSignOut={signOut}>
      <div className={s.page}>
        {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Working out this month…</p></div></div>}
        {q.isError && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>We could not show this month</h2>
            <p>{q.error instanceof Error ? q.error.message : 'Please try again.'}</p>
            <button className={s.lnk} type="button" onClick={() => router.push('/my-incentive/pod')}>Back to My pod</button>
          </div></div>
        )}
        {view && <Body view={view} />}
      </div>
    </IncentivesLayout>
  )
}

function Body({ view }: { view: MemberMonth }) {
  if (view.kind === 'unavailable') {
    return <div className={s.panel}><div className={s.stateBox}><h2>This month cannot be shown</h2><p>{UNAVAILABLE_TEXT[view.reason]}</p></div></div>
  }
  const { target, band, orders } = view
  return (
    <>
      <section className={`${s.panel} ${s.mine}`} aria-label="Their month">
        <div className={s.mineCol}>
          <h2>Target</h2>
          <div className={`${s.bigNum} ${s.num}`}>{formatPaise(target.amountPaise)}</div>
          <div className={s.meter} role="img" aria-label={`${formatPaise(target.usedPaise)} of ${formatPaise(target.amountPaise)} used`}>
            <i style={{ width: `${target.amountPaise > 0 ? Math.min(100, (target.usedPaise / target.amountPaise) * 100) : 100}%` }} />
          </div>
          <div className={s.explain}>{target.met ? 'The target is met: newer orders now earn.' : `${formatPaise(target.usedPaise)} of the target is used so far.`}</div>
        </div>
        <div className={s.mineCol}>
          <h2>Counted sales and band</h2>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <span className={`${s.bigNum} ${s.num}`}>{formatPaise(view.salesPaise)}</span>
            <span className={`${s.chip} ${s.cWork}`}>Band {band.id}</span>
          </div>
          <div className={s.explain}>
            Band {band.id} covers {formatLakh(band.fromPaise)}{band.toPaise != null ? ` to ${formatLakh(band.toPaise)}` : ' and above'} of monthly sales.
            {band.next ? <> <b className={s.num}>{formatPaise(band.next.morePaise)}</b> more takes them to Band {band.next.id}.</> : ' They are in the top band.'}
          </div>
        </div>
      </section>

      <section className={s.panel} aria-label="Their orders">
        <div className={s.sectionHead}><h2>Orders this month</h2><span className={s.small}>{orders.length} {orders.length === 1 ? 'order' : 'orders'}</span></div>
        {orders.length === 0 ? (
          <div className={s.empty}>An order appears here once Finance has confirmed its first advance.</div>
        ) : (
          <ul className={s.cards}>
            {orders.map(o => <OrderRow key={o.orderId} o={o} />)}
          </ul>
        )}
      </section>

      <p className={s.small}>This is a read-only view for the senior of the pod. It shows progress and orders, not what a junior earns.</p>
    </>
  )
}

function OrderRow({ o }: { o: MemberOrder }) {
  return (
    <li className={s.orderCard} style={{ cursor: 'default' }}>
      <div className={s.orderBody}>
        <div className={s.orderTop}>
          <span className={s.orderCode}>{o.number ?? ''}</span>
          <span className={`${s.chip} ${CHIP[o.state]}`}>{MEMBER_STATE[o.state].label}</span>
        </div>
        <div className={s.orderClient}>{o.client}</div>
        <div className={`${s.orderMeta} ${s.num}`}>Order value {formatPaise(o.valuePaise)}{HELP_TEXT[o.helpStatus]}</div>
        <div className={s.payHint}>{MEMBER_STATE[o.state].hint}</div>
      </div>
    </li>
  )
}
