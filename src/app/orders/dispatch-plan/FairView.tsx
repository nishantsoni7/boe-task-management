// Fair share, piece 3 of the Dispatch plan (owner, 16 Dec 2026): each salesperson's
// part of a month's plan beside their part of sales in the two months before.
// The rule is model.fairShare; sales come from dispatch_plan_sales (planners only).

import { fairShare, money, monthName, monthShort, monthTotals, type Catalogue, type FairStatus, type PlanState, type Sales, type Waiting } from '@/lib/orders/dispatchPlan/model'
import s from './dispatchPlan.module.css'

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const dayOf = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${monthShort(`2000-${String(m).padStart(2, '0')}`)}` }

// ── Fair share (piece 3): each salesperson's part of the month against their part of sales ──
export function FairView({ view, cat, ms, cm, sales, onMonth, onOnly, onAdd }: {
  view: PlanState; cat: Catalogue; ms: string[]; cm: 0 | 1; sales: Sales | string | undefined
  onMonth: (i: 0 | 1) => void; onOnly: (agent: string) => void; onAdd: (id: string) => void
}) {
  const P = view.months[ms[cm]], name = monthName(ms[cm])
  const tabs = (
    <div className={s.seg} role="group" aria-label="Month" style={{ marginBottom: 12 }}>
      {[0, 1].map(i => (
        <button key={i} type="button" aria-pressed={cm === i} className={cm === i ? s.on : ''} onClick={() => onMonth(i as 0 | 1)}>{monthName(ms[i])}</button>
      ))}
    </div>
  )
  if (sales === undefined) return <section className={`${s.lane} ${s.fairLane}`} aria-label="Fair share">{tabs}<span className={s.mut}>Reading sales…</span></section>
  if (typeof sales === 'string') return <section className={`${s.lane} ${s.fairLane}`} aria-label="Fair share">{tabs}<div className={`${s.notice} ${s.bad}`}>{sales}</div></section>

  const range = `${dayOf(sales.from)} to ${dayOf(sales.to)}`
  if (!sales.people.length) return (
    <section className={`${s.lane} ${s.fairLane}`} aria-label="Fair share">{tabs}
      <span className={s.mut}>No Confirmed Order was confirmed from {range}, so there is no share to compare with.</span>
    </section>
  )
  const F = fairShare(view, cat, ms, cm, sales)
  const room = P.target - monthTotals(view, cat, ms, cm).planned
  const scale = Math.max(1, ...F.rows.map(r => Math.max(r.planned, r.fair)))
  const pc = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–')
  const noAgent = F.planned - F.rows.reduce((t, r) => t + r.planned, 0)
  const LOOK: Record<FairStatus, { t: (g: number) => string; c: string }> = {
    fair: { t: () => 'Fair', c: '#276247' },
    short: { t: g => `Short ${money(-g)}`, c: '#A12438' },
    over: { t: g => `Over ${money(g)}`, c: '#805B0D' },
    none: { t: () => 'No orders left', c: '#595D5B' },
  }
  return (
    <section className={`${s.lane} ${s.fairLane}`} aria-label={`Fair share, ${name}`}>
      {tabs}
      <p className={s.fairSay}>
        Each salesperson should get the part of {name}’s {money(P.target)} target that they had of the {money(F.total)} sold from {range}.
        {' '}<span className={s.mut}>{money(F.planned)} planned so far.</span>
      </p>
      <div className={s.fairHead} aria-hidden="true">
        <span>Salesperson</span><span className={s.n}>Sales</span><span className={s.n}>Fair share</span><span className={s.n}>Planned</span>
        <span /><span>Status</span><span />
      </div>
      <ul className={s.fairList}>
        {F.rows.map(r => {
          const g = r.planned - r.fair, look = LOOK[r.status]
          const big = r.os.reduce<Waiting | null>((b, x) => (!b || x.value > b.value ? x : b), null)
          const sub = r.status === 'over' && !r.sales ? `no sales in ${monthShort(sales.from.slice(0, 7))} and ${monthShort(sales.to.slice(0, 7))}`
            : r.status === 'over' && big && big.value > r.planned / 2 ? `${big.id} is ${money(big.value)}`
            : r.status === 'short' && r.add && r.add.value > room ? 'no room left'
            : r.status === 'fair' && Math.abs(g) >= 50000 ? `${money(Math.abs(g))} ${g > 0 ? 'above' : 'below'}` : ''
          const say = `${r.name}, ${name}: ${money(r.planned)} planned, fair share ${money(r.fair)}`
          return (
            <li key={r.agent} className={s.fairRow}>
              <span className={s.fName}>
                <button type="button" className={s.fWho} onClick={() => onOnly(r.agent)} title={`Show only orders of ${r.agent}`}>{r.name}</button>
                <span className={`${s.s13} ${s.mut}`}>{many(r.os.length, 'order')} planned</span>
              </span>
              <span className={`${s.n} ${s.fSales}`}>{money(r.sales)}<span className={`${s.s13} ${s.mut}`}>{pc(r.sales, F.total)} of all sales</span></span>
              <span className={`${s.n} ${s.fFair}`}>{money(r.fair)}</span>
              <span className={`${s.n} ${s.fPlan}`}><b>{money(r.planned)}</b><span className={`${s.s13} ${s.mut}`}>{pc(r.planned, F.planned)} of plan</span></span>
              <span className={s.fBar} role="img" aria-label={say} title={say}>
                <span style={{ width: `${(Math.min(r.planned, r.fair) / scale) * 100}%`, background: '#303536' }} />
                {g > 0 && <span style={{ left: `calc(${(r.fair / scale) * 100}% + 2px)`, width: `max(0px, calc(${(g / scale) * 100}% - 2px))`, background: '#C08A1E' }} />}
                {r.fair > 0 && <i style={{ left: `${(r.fair / scale) * 100}%` }} />}
              </span>
              <span className={s.fState} style={{ color: look.c }}>{look.t(g)}{sub && <span className={`${s.s13} ${s.mut}`}>{sub}</span>}</span>
              <span className={s.fAct}>
                {r.status === 'short' && r.add && r.add.value <= room && (
                  <button type="button" className={`${s.btn} ${s.sm}`} onClick={() => onAdd(r.add!.id)}>Add {r.add.id}<span className={s.mut}>, {money(r.add.value)}</span></button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      <div className={`${s.s13} ${s.mut}`} style={{ paddingTop: 10, display: 'grid', gap: 4 }}>
        <span>The tick is the fair share; amber is planned beyond it. Fair means within 10% of the share, or no other whole order would bring them closer. Click a name to see only their orders.</span>
        <span>Sales are Confirmed Orders’ Product Value (before GST, after discount), in the month each was confirmed.{sales.unassigned.orders > 0 ? ` ${many(sales.unassigned.orders, 'order')} with no salesperson (${money(sales.unassigned.value)}) left out.` : ''}{sales.noValue > 0 ? ` ${many(sales.noValue, 'order')} with no Product Value left out.` : ''}</span>
        {noAgent > 0 && <span>{money(noAgent)} of {name} is planned on orders that name no salesperson on the sheet.</span>}
      </div>
    </section>
  )
}
