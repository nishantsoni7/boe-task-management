'use client'

// My Incentive: a salesperson's own month. The money is shown in three honest states (ready, coming, coming but not
// final), then the target and band in plain words, then the orders. Every figure comes from /api/incentives/month,
// which works it out on the server as the signed-in person; the rule table never reaches this page.

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { useDisplaySubject } from '@/hooks/queries/useDisplaySubject'
import { istToday } from '@/lib/istDate'
import { formatLakh, formatPaise, formatPct, monthLabel, shiftMonth, PROBLEM_LABEL, STATE_HINT, STATE_LABEL } from '@/lib/incentive/format'
import type { MonthView, MonthViewOk, OrderState, OrderView } from '@/lib/incentive/monthView'
import { fetchMonthView, incentiveKeys } from './incentiveClient'
import s from './incentive.module.css'

type Filter = 'all' | 'needs' | 'notfinal' | 'ready'

const STATE_CHIP: Record<OrderState, string> = {
  details_needed: s.cWait, returned: s.cBlock, not_final: s.cWait, coming: s.cWork, ready: s.cDone,
  cancelled: s.cPend, no_incentive: s.cPend, needs_checking: s.cBlock,
}

export function orderMatches(o: OrderView, f: Filter): boolean {
  if (f === 'needs') return o.state === 'details_needed' || o.state === 'returned'
  if (f === 'notfinal') return o.state === 'not_final'
  if (f === 'ready') return o.state === 'ready'
  return true
}

export default function MyIncentiveScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const subject = useDisplaySubject()
  const router = useRouter()
  const thisMonth = useMemo(() => istToday().slice(0, 7), [])
  const [month, setMonth] = useState(thisMonth)
  const [filter, setFilter] = useState<Filter>('all')

  const q = useQuery({ queryKey: incentiveKeys.month(month), queryFn: () => fetchMonthView(month), enabled: !!profile, staleTime: 30_000, retry: false })

  if (loading) return <LoadingScreen />

  const actions = (
    <div className={s.monthRow} role="group" aria-label="Choose month">
      <button className={s.iconBtn} type="button" aria-label="Previous month" onClick={() => setMonth(m => shiftMonth(m, -1))}><ChevronLeft size={18} /></button>
      <div className={s.monthLabel}>{monthLabel(month)}</div>
      <button className={s.iconBtn} type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(m => shiftMonth(m, 1))}><ChevronRight size={18} /></button>
    </div>
  )

  return (
    <IncentivesLayout profile={profile} title="My Incentive" subtitle={profile?.full_name ?? undefined} actions={actions} onSignOut={signOut}>
      <div className={s.page}>
        {subject.viewMode && (
          <div className={s.banner} role="note">
            <Info size={16} aria-hidden="true" style={{ flex: '0 0 auto', marginTop: 1 }} />
            <span>You are previewing another person, but this page always shows <b>your own</b> incentive, never theirs.</span>
          </div>
        )}
        {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Working out your month…</p></div></div>}
        {q.isError && (
          <div className={s.panel}>
            <div className={s.stateBox}>
              <h2>We could not load your numbers</h2>
              <p>{q.error instanceof Error ? q.error.message : 'Please check your connection and try again.'}</p>
              <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => q.refetch()}>Try again</button>
            </div>
          </div>
        )}
        {q.data && <MonthBody view={q.data} filter={filter} setFilter={setFilter} month={month} open={href => router.push(href)} />}
      </div>
    </IncentivesLayout>
  )
}

function StateBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={s.panel}>
      <div className={s.stateBox}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

function MonthBody({ view, filter, setFilter, month, open }: { view: MonthView; filter: Filter; setFilter: (f: Filter) => void; month: string; open: (href: string) => void }) {
  if (view.kind === 'not_live') {
    return (
      <StateBox title={`Incentives are not live for ${monthLabel(month)}`}>
        <p>Until the first live month, your incentive is worked out in the Google Sheets, exactly as before. Nothing on this page is paid for this month.</p>
        <button className={s.lnk} type="button" onClick={() => open('/my-incentive/how-it-works')}>See how it will work</button>
      </StateBox>
    )
  }
  if (view.kind === 'not_on_scheme') {
    return (
      <StateBox title="You are not on the incentive scheme">
        <p>Your orders are not counted for incentive. If you think this is a mistake, ask the administrator to add you, with your joining date on file.</p>
      </StateBox>
    )
  }
  if (view.kind === 'cannot_work_out') {
    return (
      <StateBox title="Your month cannot be worked out yet">
        <p>{view.message}</p>
      </StateBox>
    )
  }
  return <OkBody view={view} filter={filter} setFilter={setFilter} month={month} open={open} />
}

function OkBody({ view, filter, setFilter, month, open }: { view: MonthViewOk; filter: Filter; setFilter: (f: Filter) => void; month: string; open: (href: string) => void }) {
  const { readyPaise, comingPaise, notFinalPaise } = view.totals
  const total = readyPaise + comingPaise + notFinalPaise
  const pct = (n: number) => (total > 0 ? (n / total) * 100 : 0)
  const orders = view.orders.filter(o => orderMatches(o, filter))
  const needs = view.needsYou
  const here = (id: string, tail = '') => `/my-incentive/orders/${id}${tail}?month=${month}`

  return (
    <>
      {needs.length > 0 && (
        <section className={`${s.panel} ${s.need}`} aria-label="Things that need you">
          <h2>{needs.length === 1 ? '1 thing needs you' : `${needs.length} things need you`}</h2>
          {needs.map(n => (
            <button key={n.orderId} className={s.needRow} type="button" onClick={() => open(here(n.orderId, '/details'))}>
              <div className={s.needText}>
                <div className={s.needTitle}>{n.reason === 'returned' ? `Order ${n.number ?? ''} was returned` : `Add details to order ${n.number ?? ''}`}</div>
                <div className={s.needDesc}>{n.reason === 'returned' && n.note ? `“${n.note}”` : n.client}</div>
              </div>
              <span className={`${s.btn} ${n.reason === 'returned' ? '' : s.btnPrimary}`}>{n.reason === 'returned' ? 'Fix it' : 'Add details'}</span>
            </button>
          ))}
        </section>
      )}

      <section className={s.panel} aria-label="Your money">
        <div className={s.hero}>
          <div className={s.heroLabel}>Ready to be paid</div>
          <div className={`${s.heroBig} ${s.num}`}>{formatPaise(readyPaise)}</div>
          <div className={s.small}>Ask for it when you want it. Shipped orders with approved details.</div>
          {total > 0 && (
            <div className={s.stack} role="img" aria-label={`Of ${formatPaise(total)}: ready ${formatPaise(readyPaise)}, coming ${formatPaise(comingPaise)}, coming and not final ${formatPaise(notFinalPaise)}`}>
              <i className={s.sReady} style={{ width: `${pct(readyPaise)}%` }} />
              <i className={s.sFirm} style={{ width: `${pct(comingPaise)}%` }} />
              <i className={s.sNf} style={{ width: `${pct(notFinalPaise)}%` }} />
            </div>
          )}
          <div className={s.small}>{formatPaise(total)} in total for {monthLabel(month)} so far. “Coming” amounts can still change until the month closes.</div>
        </div>
        <div className={s.legend}><span className={s.mk} style={{ background: '#276247' }} /><div className={s.legendText}><div className={s.legendTitle}>Ready to be paid</div><div className={s.small}>Shipped, details approved</div></div><div className={`${s.legendVal} ${s.num}`}>{formatPaise(readyPaise)}</div></div>
        <div className={s.legend}><span className={s.mk} style={{ background: '#335A86' }} /><div className={s.legendText}><div className={s.legendTitle}>Coming</div><div className={s.small}>Approved, paid once the order has shipped</div></div><div className={`${s.legendVal} ${s.num}`}>{formatPaise(comingPaise)}</div></div>
        <div className={s.legend}><span className={`${s.mk} ${s.sNf}`} /><div className={s.legendText}><div className={s.legendTitle}>Coming, not final</div><div className={s.small}>Waiting for the approver</div></div><div className={`${s.legendVal} ${s.num}`}>{formatPaise(notFinalPaise)}</div></div>
      </section>

      <section className={`${s.panel} ${s.mine}`} aria-label="Your month">
        <div className={s.mineCol}>
          <h2>Your target</h2>
          <div className={`${s.bigNum} ${s.num}`}>{formatPaise(view.target.amountPaise)}</div>
          <div className={s.meter} role="img" aria-label={`${formatPaise(view.target.usedPaise)} of ${formatPaise(view.target.amountPaise)} used`}>
            <i style={{ width: `${view.target.amountPaise > 0 ? Math.min(100, (view.target.usedPaise / view.target.amountPaise) * 100) : 100}%` }} />
          </div>
          <div className={s.explain}>
            {view.target.met
              ? <>The first {formatPaise(view.target.amountPaise)} of your sales each month earns no incentive. You have passed it, so your newer orders now earn. Orders are used in the order their first advance was paid.</>
              : <>The first {formatPaise(view.target.amountPaise)} of your sales each month earns no incentive. You have used {formatPaise(view.target.usedPaise)} so far; the orders after that start to earn.</>}
          </div>
        </div>
        <div className={s.mineCol}>
          <h2>Sales this month and your band</h2>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <span className={`${s.bigNum} ${s.num}`}>{formatPaise(view.salesPaise)}</span>
            <span className={`${s.chip} ${s.cWork}`}>Band {view.band.id}</span>
          </div>
          <div className={s.explain}>
            <b>Band {view.band.id}</b> covers {formatLakh(view.band.fromPaise)}{view.band.toPaise != null ? ` to ${formatLakh(view.band.toPaise)}` : ' and above'} of monthly sales. The band sets the <b>cap</b>: the most one order can earn, here <b className={s.num}>{formatPaise(view.capPaise)}</b>. Your band can still change until the month closes.
          </div>
        </div>
        <div className={s.mineCol}>
          <h2>The next band</h2>
          {view.band.next ? (
            <div className={s.explain}>
              <b className={s.num}>{formatPaise(view.band.next.morePaise)}</b> more sales takes you to <b>Band {view.band.next.id}</b>
              {view.band.next.capPaise != null && <>, where the cap on every order rises to <b className={s.num}>{formatPaise(view.band.next.capPaise)}</b></>}.
            </div>
          ) : <div className={s.explain}>You are in the top band.</div>}
          <button className={s.lnk} type="button" onClick={() => open('/my-incentive/how-it-works')} style={{ marginTop: 'auto', textAlign: 'left' }}>See how a band is decided</button>
        </div>
      </section>

      {view.credits.length > 0 && (
        <section className={s.panel} aria-label="Credits to you">
          <div className={s.sectionHead}><h2>Credits to you</h2><span className={s.small}>Orders you helped on</span></div>
          <ul className={s.cards}>
            {view.credits.map(c => (
              <li key={c.orderId} className={s.orderCard} style={{ cursor: 'default' }}>
                <div className={s.orderBody}>
                  <div className={s.orderTop}><span className={s.orderCode}>{c.number ?? ''} · {c.salespersonName ?? ''}</span><span className={`${s.chip} ${c.noteFinal ? s.cDone : s.cWait}`}>{c.noteFinal ? 'Approved' : 'Not final'}</span></div>
                  <div className={s.orderClient}>{c.client}</div>
                  <div className={s.orderMeta}>{formatPaise(c.creditPaise)} counts towards your target and band. It is not money paid to you, and you earn no percentage on it.</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={s.panel} aria-label="Orders this month">
        <div className={s.sectionHead}>
          <h2>Orders this month</h2>
          <span className={s.small}>{view.orders.length} {view.orders.length === 1 ? 'order' : 'orders'}</span>
        </div>
        <div className={s.tabs} role="group" aria-label="Filter orders">
          {([['all', 'All'], ['needs', 'Needs you'], ['notfinal', 'Not final'], ['ready', 'Ready']] as [Filter, string][]).map(([key, label]) => (
            <button key={key} type="button" className={`${s.tab} ${filter === key ? s.tabOn : ''}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} <b className={s.num}>{view.orders.filter(o => orderMatches(o, key)).length}</b>
            </button>
          ))}
        </div>
        {view.orders.length === 0 ? (
          <div className={s.empty}>
            <p>An order appears here once Finance has confirmed its first advance. Nothing is wrong if this is empty.</p>
          </div>
        ) : orders.length === 0 ? (
          <div className={s.empty}>Nothing in this list.</div>
        ) : (
          <ul className={s.cards}>
            {orders.map(o => <OrderCard key={o.orderId} o={o} onOpen={() => open(here(o.orderId))} />)}
          </ul>
        )}
      </section>

      <p className={s.small}>
        Order value is the order’s Product Value less any middleman commission; fabric, packing, transport and GST never count. A figure marked not final is for planning and is not paid until the approver has approved the details.{' '}
        <button className={s.lnk} type="button" onClick={() => open('/my-incentive/how-it-works')}>How it works</button>
      </p>
    </>
  )
}

function OrderCard({ o, onOpen }: { o: OrderView; onOpen: () => void }) {
  const cancelled = o.state === 'cancelled'
  return (
    <li>
      <button type="button" className={`${s.orderCard} ${cancelled ? s.cancelled : ''}`} onClick={onOpen} aria-label={`Order ${o.number ?? ''}, ${STATE_LABEL[o.state]}`}>
        <div className={s.orderBody}>
          <div className={s.orderTop}>
            <span className={s.orderCode} style={cancelled ? { textDecoration: 'line-through' } : undefined}>{o.number ?? ''}</span>
            <span className={`${s.chip} ${STATE_CHIP[o.state]}`}>{STATE_LABEL[o.state]}</span>
          </div>
          <div className={s.orderClient}>{o.client}</div>
          <div className={`${s.orderMeta} ${s.num}`}>
            Order value {formatPaise(o.netValuePaise)}
            {o.clientKind ? ` · ${o.clientKind.replace(/_/g, ' ')}${o.clientRepeat ? ` · ${o.clientRepeat}` : ''}` : ''}
            {o.helpedBySenior ? ' · senior helped' : ''}
          </div>
          <div className={s.orderPay}>
            <div>
              <div className={s.payHint}>{o.problem ? PROBLEM_LABEL[o.problem] : o.state === 'returned' && o.decisionNote ? `“${o.decisionNote}”` : STATE_HINT[o.state]}</div>
              {o.working?.capApplied && o.amountPaise != null && <div className={s.payHint}>Capped from {formatPaise(o.working.uncappedPaise)}</div>}
              {o.working && o.amountPaise === 0 && o.working.absorbedPaise > 0 && <div className={s.payHint}>Used up by your target</div>}
              {o.monthDrift && <div className={s.payHint}>Counts in {o.salesMonth}, the month it was approved in</div>}
            </div>
            {o.amountPaise != null && <div className={`${s.payAmt} ${s.num}`}>{formatPaise(o.amountPaise)}</div>}
          </div>
        </div>
      </button>
    </li>
  )
}
