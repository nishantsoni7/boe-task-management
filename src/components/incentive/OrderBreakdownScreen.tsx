'use client'

// One order, step by step: the result first, then the working in plain sentences. The figures are the engine's own
// working for this order (target held back, rate, cap, the senior's help), never a second calculation.

import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { istToday } from '@/lib/istDate'
import { MONTH_RE, formatPaise, formatPct, monthLabel, PROBLEM_LABEL, STATE_HINT, STATE_LABEL } from '@/lib/incentive/format'
import type { OrderState, OrderView } from '@/lib/incentive/monthView'
import { fetchMonthView, incentiveKeys } from './incentiveClient'
import s from './incentive.module.css'

const CHIP: Record<OrderState, string> = {
  details_needed: s.cWait, returned: s.cBlock, not_final: s.cWait, coming: s.cWork, ready: s.cDone,
  cancelled: s.cPend, no_incentive: s.cPend, needs_checking: s.cBlock,
}

export default function OrderBreakdownScreen({ orderId }: { orderId: string }) {
  const { profile, loading, signOut } = useIncentiveSession()
  const router = useRouter()
  const params = useSearchParams()
  const asked = params.get('month') ?? ''
  const month = MONTH_RE.test(asked) ? asked : istToday().slice(0, 7)
  const q = useQuery({ queryKey: incentiveKeys.month(month), queryFn: () => fetchMonthView(month), enabled: !!profile, staleTime: 30_000, retry: false })

  if (loading) return <LoadingScreen />
  const view = q.data
  const order = view?.kind === 'ok' ? view.orders.find(o => o.orderId === orderId) : undefined

  return (
    <IncentivesLayout profile={profile} title={order ? `Order ${order.number ?? ''}` : 'Order'} subtitle={order?.client ?? monthLabel(month)} onSignOut={signOut}>
      <div className={s.page}>
        {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Working out this order…</p></div></div>}
        {q.isError && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>We could not load this order</h2>
            <p>{q.error instanceof Error ? q.error.message : 'Please try again.'}</p>
            <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => q.refetch()}>Try again</button>
          </div></div>
        )}
        {view && view.kind !== 'ok' && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>Nothing to show for {monthLabel(month)}</h2>
            <p>Your month cannot be shown yet. Go back to My Incentive to see why.</p>
            <button className={s.lnk} type="button" onClick={() => router.push('/my-incentive')}>Back to My Incentive</button>
          </div></div>
        )}
        {view?.kind === 'ok' && !order && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>This order is not one of yours in {monthLabel(month)}</h2>
            <p>It may count in another month, or it may not be yours. Go back to your month and open it from the list.</p>
            <button className={s.lnk} type="button" onClick={() => router.push('/my-incentive')}>Back to My Incentive</button>
          </div></div>
        )}
        {order && view?.kind === 'ok' && <Body order={order} capPaise={view.capPaise} bandId={view.band.id} salesPaise={view.salesPaise}
          nextBand={view.band.next} onEdit={() => router.push(`/my-incentive/orders/${order.orderId}/details?month=${month}`)} />}
      </div>
    </IncentivesLayout>
  )
}

function Body({ order, capPaise, bandId, salesPaise, nextBand, onEdit }: {
  order: OrderView; capPaise: number; bandId: string; salesPaise: number
  nextBand: { id: string; fromPaise: number; morePaise: number; capPaise: number | null } | null
  onEdit: () => void
}) {
  const w = order.working
  const canEdit = order.state === 'details_needed' || order.state === 'returned' || order.noteStatus === 'draft'
  const hasComponents = order.productValuePaise != null && order.commissionPaise != null
  const earns = order.amountPaise != null

  return (
    <>
      <section className={`${s.panel} ${s.result}`} aria-label="Result">
        <div className={s.small} style={{ fontSize: 13 }}>{earns ? 'You earn on this order' : 'What you earn on this order'}</div>
        <div className={`${s.heroBig} ${s.num}`}>{earns ? formatPaise(order.amountPaise) : '—'}</div>
        <div><span className={`${s.chip} ${CHIP[order.state]}`}>{STATE_LABEL[order.state]}</span></div>
        <div className={s.explain}>
          {order.problem ? PROBLEM_LABEL[order.problem]
            : order.state === 'details_needed' ? 'It counts towards your band and target, but it earns nothing until you add its details and the approver approves them.'
            : order.state === 'returned' ? `The approver sent it back${order.decisionNote ? `: “${order.decisionNote}”` : ''}. Fix it and send it again. Until then it earns nothing.`
            : order.state === 'not_final' ? 'This figure is for planning. It becomes final when the approver approves the details.'
            : w?.capApplied ? <>Your share worked out at <b className={s.num}>{formatPaise(w.uncappedPaise)}</b>, but your band allows at most <b className={s.num}>{formatPaise(w.capPaise)}</b> on one order.{nextBand?.capPaise != null && <> Reaching Band {nextBand.id} raises that cap to <b className={s.num}>{formatPaise(nextBand.capPaise)}</b>.</>}</>
            : STATE_HINT[order.state]}
        </div>
      </section>

      {w && order.amountPaise != null && (
        <section className={s.panel} aria-label="How it was worked out">
          <div className={s.sectionHead}><h2>How {formatPaise(order.amountPaise)} was worked out</h2></div>
          <ol className={s.steps}>
            <li className={s.step}>
              <div className={s.stepNo}>1</div>
              <div className={s.stepBody}>
                <div className={s.stepTitle}>Order value</div>
                <div className={s.stepText}>The Product Value of the order, less the middleman’s commission and any short payment. Fabric, packing, transport and GST never count.</div>
                {hasComponents && (
                  <div className={`${s.calc} ${s.num}`}>
                    <div className={s.calcRow}><span className={s.calcK}>Product Value</span><span>{formatPaise(order.productValuePaise)}</span></div>
                    <div className={s.calcRow}><span className={s.calcK}>Middleman commission</span><span>− {formatPaise(order.commissionPaise)}</span></div>
                    {order.shortPaymentPaise > 0 && <div className={s.calcRow}><span className={s.calcK}>Short payment</span><span>− {formatPaise(order.shortPaymentPaise)}</span></div>}
                    <div className={`${s.calcRow} ${s.total}`}><span>Order value</span><span>{formatPaise(order.netValuePaise)}</span></div>
                  </div>
                )}
              </div>
              {!hasComponents && <div className={`${s.stepFig} ${s.num}`}>{formatPaise(order.netValuePaise)}</div>}
            </li>
            <li className={s.step}>
              <div className={s.stepNo}>2</div>
              <div className={s.stepBody}>
                <div className={s.stepTitle}>Your target</div>
                <div className={s.stepText}>The first part of each month’s sales earns nothing. Orders whose first advance was paid earlier are used first.{w.absorbedPaise > 0 ? ` ${formatPaise(w.absorbedPaise)} of this order was used up this way.` : ' None of this order is held back.'}</div>
              </div>
              <div className={`${s.stepFig} ${s.num}`}>{w.absorbedPaise > 0 ? `− ${formatPaise(w.absorbedPaise)}` : '₹0'}</div>
            </li>
            <li className={s.step}>
              <div className={s.stepNo}>3</div>
              <div className={s.stepBody}>
                <div className={s.stepTitle}>Rate for this client</div>
                <div className={s.stepText}>{order.clientKind ? `${order.clientKind.replace(/_/g, ' ')}${order.clientRepeat ? `, ${order.clientRepeat} client` : ''}` : 'This client'} pays <b>{formatPct(w.pctBp)}</b> of what is left: {formatPaise(w.eligiblePaise)} × {formatPct(w.pctBp)}.</div>
              </div>
              <div className={`${s.stepFig} ${s.num}`}>{formatPaise(w.uncappedPaise)}</div>
            </li>
            <li className={s.step}>
              <div className={s.stepNo}>4</div>
              <div className={s.stepBody}>
                <div className={s.stepTitle}>Most one order can earn</div>
                <div className={s.stepText}>Your sales this month are {formatPaise(salesPaise)}, which is Band {bandId}. Band {bandId} allows at most {formatPaise(capPaise)} on one order.{w.capApplied ? ' So the share is trimmed to that.' : ' This order is under it.'}</div>
              </div>
              <div className={`${s.stepFig} ${s.num}`}>{formatPaise(Math.min(w.uncappedPaise, w.capPaise))}</div>
            </li>
            {w.multiplierBp < 10000 && (
              <li className={s.step}>
                <div className={s.stepNo}>5</div>
                <div className={s.stepBody}>
                  <div className={s.stepTitle}>A senior helped</div>
                  <div className={s.stepText}>You earn {formatPct(w.multiplierBp)} of your share on an order a senior helped with. The senior’s sales get credit for it.</div>
                </div>
                <div className={`${s.stepFig} ${s.num}`}>{formatPct(w.multiplierBp)}</div>
              </li>
            )}
            <li className={s.step}>
              <div className={s.stepNo} style={{ background: '#E8F2EC', color: '#276247' }}><Check size={14} strokeWidth={2.6} aria-hidden="true" /></div>
              <div className={s.stepBody}>
                <div className={s.stepTitle}>Your incentive on this order</div>
                <div className={s.stepText}>{w.multiplierBp < 10000 ? 'Rounded to the rupee.' : 'No senior helped on this order, so nothing is reduced.'}</div>
              </div>
              <div className={`${s.stepFig} ${s.num}`} style={{ fontSize: 20 }}>{formatPaise(order.amountPaise)}</div>
            </li>
          </ol>
        </section>
      )}

      <section className={s.panel} aria-label="Details on this order">
        <div className={s.sectionHead}><h2>Details on this order</h2></div>
        <div className={s.formSection} style={{ paddingTop: 0 }}>
          <div><div className={s.small}>Client kind</div><div className={s.optionName}>{order.clientKind ? `${order.clientKind.replace(/_/g, ' ')}${order.clientRepeat ? ` · ${order.clientRepeat}` : ''}` : 'Not chosen yet'}{' '}
            {order.noteStatus && <span className={`${s.chip} ${order.noteStatus === 'approved' ? s.cDone : order.noteStatus === 'returned' ? s.cBlock : s.cWait}`}>{order.noteStatus === 'approved' ? 'Approved' : order.noteStatus === 'submitted' ? 'With the approver' : order.noteStatus === 'returned' ? 'Returned' : 'Draft'}</span>}</div></div>
          <div><div className={s.small}>Senior help</div><div className={s.optionName}>{order.helpStatus === 'confirmed' ? 'Yes, confirmed by the senior' : order.helpStatus === 'waiting' ? 'Waiting for the senior to confirm. Until they do, this counts as if nobody helped.' : order.helpStatus === 'declined' ? 'The senior said they did not help' : 'None'}</div></div>
          <div><div className={s.small}>Counts in</div><div className={s.optionName}>{monthLabel(order.salesMonth)}</div></div>
          {canEdit
            ? <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={onEdit}>{order.state === 'returned' ? 'Fix and send again' : order.noteStatus === 'draft' ? 'Continue the details' : 'Add details'}</button>
            : <div className={s.small}>{order.noteStatus === 'approved' ? 'Approved details are fixed. To change them, ask the approver to return the order.' : 'These details are with the approver. To change them, ask for the order to be returned.'}</div>}
        </div>
      </section>
    </>
  )
}
