'use client'

// The four panels of Orders > Sales performance, drawn from one
// sales_performance_read() answer (see page.tsx). Kept apart from the page so it
// can be drawn in a test.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { istMonthEnd, istMonthStartOffset } from '@/lib/istDate'
import {
  avgOrder, change, dayShare, money, monthLabel, monthOf, monthsBetween, periods, reached, review, shade, targetFor, total, trend,
  type Person, type SalesRead,
} from '@/lib/orders/salesPerformance/model'
import s from './salesPerformance.module.css'

// Validated for colour-blind separation (dataviz validator, 16 Dec 2026; the
// names and values beside every mark carry identity too). A person keeps one
// colour on the whole page; past eight, the rest are grey.
const COLOURS = ['#2F6FB0', '#D2673F', '#2A9D8F', '#E0A526', '#C2577F', '#6B5BB5', '#5E9C3A', '#A05A9E']
const GREY = '#A8A29E'
const NOT_ASSIGNED = 'Not assigned'

const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v)}%`)

function Change({ value, word }: { value: number | null; word: string }) {
  if (value === null) return null
  return <><span className={value >= 0 ? s.up : s.down}>{value >= 0 ? '▲' : '▼'} {Math.abs(value).toFixed(0)}%</span> {word}</>
}

export type BoardProps = {
  read: SalesRead; sel: string; setSel: (k: string) => void; who: string
  span: 6 | 12; setSpan: (n: 6 | 12) => void; open: string | null; setOpen: (id: string | null) => void
}

export function Board({ read, sel, setSel, who, span, setSpan, open, setOpen }: BoardProps) {
  const { today, orders } = read
  const cur = monthOf(today)
  const filter = who || undefined
  const people = who ? read.people.filter(p => p.id === who) : read.people
  const ps = useMemo(() => periods(today, read.from), [today, read.from])
  const period = ps.find(p => p.key === sel) ?? ps[0]

  // One colour per person, by their sales over the whole read, so it never changes with the period.
  const colour = useMemo(() => {
    const ranked = [...read.people].sort((a, b) => total(orders, { from: read.from, to: today }, b.id).value - total(orders, { from: read.from, to: today }, a.id).value)
    return new Map(ranked.map((p, i) => [p.id, COLOURS[i] ?? GREY]))
  }, [read.people, orders, read.from, today])
  const dot = (id: string | null) => <i className={s.dot} style={{ background: id ? colour.get(id) ?? GREY : GREY }} />

  // The line under the strip: this month's pace, money to collect, what is not counted.
  const curRange = { from: `${cur}-01`, to: today }
  const curValue = total(orders, curRange, filter).value
  const fullTarget = people.reduce((t, p) => t + (p.targets[cur] ?? 0), 0)
  const projected = curValue / dayShare(today)
  const advance = people.reduce((t, p) => t + p.advanceDue, 0)
  const advanceOrders = people.reduce((t, p) => t + p.advanceOrders, 0)
  const hasTargets = people.some(p => p.targets[cur])
  const firstSale = orders.reduce<string | null>((m, x) => (m === null || x.d < m ? x.d : m), null)
  const noValue = who ? 0 : read.noValue.filter(x => x.m >= monthOf(period.range.from) && x.m <= monthOf(period.range.to)).reduce((t, x) => t + x.n, 0)

  return (
    <>
      <section className={s.panel}>
        <div className={s.strip} role="group" aria-label="Period">
          {ps.map(p => {
            const v = total(orders, p.range, filter).value
            const c = change(v, p.compare ? total(orders, p.compare, filter).value : null)
            return (
              <button key={p.key} type="button" className={s.pt} aria-pressed={p.key === period.key} onClick={() => setSel(p.key)}>
                <span className={s.ptl}>{p.label}</span>
                <span className={s.ptv}>{money(v)}</span>
                <span className={s.ptd}>{c === null ? p.span : <Change value={c} word={p.compareWord} />}</span>
              </button>
            )
          })}
        </div>
        <div className={s.pace}>
          <span>{monthLabel(cur).slice(0, 3)} on pace for <b>{money(projected)}</b>{fullTarget > 0 ? <> · {pct((projected / fullTarget) * 100)} of the {money(fullTarget)} target</> : null}</span>
          {!hasTargets ? <span>No sales targets for {monthLabel(cur).slice(0, 3)} yet. <AppLink href="/tasks/team-today" className={s.link}>Set them in Team Today</AppLink></span> : null}
          {advance > 0 ? <span><b>{money(advance)}</b> advance to collect on {advanceOrders} order{advanceOrders === 1 ? '' : 's'}</span> : null}
          {noValue > 0 ? <span className={s.mut}>{noValue} order{noValue === 1 ? '' : 's'} with no product value not counted</span> : null}
          {!who && read.future > 0 ? <span className={s.mut}>{read.future} order{read.future === 1 ? '' : 's'} confirmed after today not counted yet</span> : null}
        </div>
      </section>

      <div className={s.row2}>
        <section className={s.panel}>
          <div className={s.ph}><h2>Monthly sales</h2>{people.some(p => Object.keys(p.targets).length) ? <span>— Target</span> : null}</div>
          <Bars read={read} who={filter} people={people} period={period.range} />
          {firstSale && firstSale > istMonthStartOffset(today, 11) ? (
            <p className={s.foot}>Sales start {Number(firstSale.slice(8, 10))} {monthLabel(monthOf(firstSale)).slice(0, 3)} {firstSale.slice(0, 4)}: older orders are in Old Orders ClickUp and not counted here yet.</p>
          ) : null}
        </section>
        <section className={s.panel}>
          <div className={s.ph}><h2>Share by salesperson</h2><span>{period.label}</span></div>
          <Pie read={read} range={period.range} who={who} colour={colour} />
        </section>
      </div>

      <section className={s.panel}>
        <div className={s.ph}><h2>Team scorecard</h2><span>{monthLabel(cur).slice(0, 3)} so far · {Number(today.slice(8, 10))} of {Number(istMonthEnd(today).slice(8, 10))} days · open a row for talking points</span></div>
        <Scorecard read={read} people={people} who={who} open={open} setOpen={setOpen} dot={dot} hasTargets={hasTargets} />
      </section>

      <section className={s.panel}>
        <div className={s.ph}>
          <h2>Month by month</h2>
          <div className={s.seg} role="group" aria-label="Months shown">
            {([6, 12] as const).map(n => <button key={n} type="button" aria-pressed={span === n} onClick={() => setSpan(n)}>{n} months</button>)}
          </div>
        </div>
        <Months read={read} people={people} who={who} span={span} dot={dot} />
        {/* Nothing is shaded until a target exists in some month, so the key would explain nothing. */}
        {people.some(p => Object.keys(p.targets).length) ? <div className={s.key}>Shade shows % of that month&apos;s target:
          <span><i className={s.sh1} />under 75%</span><span><i className={s.sh2} />75–99%</span><span><i className={s.sh3} />100–119%</span><span><i className={s.sh4} />120% and above</span>
        </div> : null}
      </section>
    </>
  )
}

function Bars({ read, who, people, period }: { read: SalesRead; who: string | undefined; people: Person[]; period: { from: string; to: string } }) {
  const ref = useRef<SVGSVGElement>(null)
  const [W, setW] = useState(700)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth || 700))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const { today, orders } = read
  const months = monthsBetween(istMonthStartOffset(today, 11), today)
  const vals = months.map(m => total(orders, { from: `${m}-01`, to: istMonthEnd(`${m}-01`) }, who).value)
  const tg = months.map(m => people.reduce((t, p) => t + (p.targets[m] ?? 0), 0))
  const H = 240, pl = 48, pr = 4, pt = 10, pb = 26
  const max = Math.max(1, ...vals, ...tg) * 1.12
  const y = (v: number) => pt + (H - pt - pb) * (1 - v / max)
  const bw = (W - pl - pr) / months.length, gap = Math.max(6, bw * 0.38)
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * mag).find(k => k >= raw) ?? raw
  const ticks: number[] = []
  for (let v = 0; v <= max; v += step) ticks.push(v)
  return (
    <div className={s.chart}>
      <svg ref={ref} className={s.bars} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sales per month against target">
        {ticks.map(v => (
          <g key={v}>
            <line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="#F1EEE9" />
            <text x={pl - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#8A8F8E">{v ? money(v).replace('₹', '') : '0'}</text>
          </g>
        ))}
        {months.map((m, j) => {
          const x = pl + j * bw + gap / 2, w = bw - gap, on = `${m}-01` <= period.to && istMonthEnd(`${m}-01`) >= period.from
          const h = y(0) - y(vals[j]), r = Math.min(3, h)
          return (
            <g key={m}>
              {h > 0 ? (
                <path d={`M${x} ${y(0)}V${y(vals[j]) + r}q0 -${r} ${r} -${r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z`} fill={on ? '#2F6FB0' : '#DDE6F0'}>
                  <title>{`${monthLabel(m)}: ${money(vals[j])}${m === monthOf(today) ? ' so far' : ''}${tg[j] ? ` · target ${money(tg[j])}` : ''}`}</title>
                </path>
              ) : null}
              {m === monthOf(today) && h > 0 ? <text x={x + w / 2} y={y(vals[j]) - 6} textAnchor="middle" fontSize="11" fill="#686D6C">so far</text> : null}
              {tg[j] > 0 ? <line x1={x - 3} x2={x + w + 3} y1={y(tg[j])} y2={y(tg[j])} stroke="#303536" strokeWidth="1.5" /> : null}
              {bw > 34 || j % 2 === 1 ? (
                <text x={x + w / 2} y={H - 8} textAnchor="middle" fontSize="11" fill={on ? '#303536' : '#8A8F8E'} fontWeight={on ? 600 : 400}>{monthLabel(m).slice(0, 3)}</text>
              ) : null}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function Pie({ read, range, who, colour }: { read: SalesRead; range: { from: string; to: string }; who: string; colour: Map<string, string> }) {
  const rows = [
    ...read.people.map(p => ({ id: p.id as string | null, name: p.name, v: total(read.orders, range, p.id).value })),
    { id: null, name: NOT_ASSIGNED, v: total(read.orders, range, null).value },
  ].filter(r => r.v > 0).sort((a, b) => b.v - a.v)
  const tot = rows.reduce((t, r) => t + r.v, 0)
  if (tot === 0) return <div className={`${s.mut} ${s.empty}`}>No sales in this period.</div>
  const R = 96, r0 = 66, c = 100
  const at = (rad: number, t: number) => `${c + rad * Math.cos(t)} ${c + rad * Math.sin(t)}`
  // Each slice starts where the ones before it end (12 o'clock first).
  const arcs = rows.map((row, i) => {
    const a = -Math.PI / 2 + (rows.slice(0, i).reduce((t, x) => t + x.v, 0) / tot) * Math.PI * 2
    const ang = (row.v / tot) * Math.PI * 2, a2 = a + ang - (rows.length === 1 ? 1e-4 : 0), lg = ang > Math.PI ? 1 : 0
    const d = `M${at(R, a)}A${R} ${R} 0 ${lg} 1 ${at(R, a2)}L${at(r0, a2)}A${r0} ${r0} 0 ${lg} 0 ${at(r0, a)}z`
    return { row, d }
  })
  const fill = (id: string | null) => (id ? colour.get(id) ?? GREY : GREY)
  return (
    <div className={s.pie}>
      <svg className={s.donut} viewBox="0 0 200 200" role="img" aria-label="Share of sales by salesperson">
        {arcs.map(({ row, d }) => (
          <path key={row.id ?? 'none'} d={d} fill={fill(row.id)} stroke="#fff" strokeWidth="2" opacity={who && row.id !== who ? 0.2 : 1}>
            <title>{`${row.name}: ${money(row.v)}`}</title>
          </path>
        ))}
        <text x="100" y="98" textAnchor="middle" fontWeight="700" fontSize="20" fill="#303536">{money(tot)}</text>
        <text x="100" y="118" textAnchor="middle" fontSize="12" fill="#686D6C">total</text>
      </svg>
      <ul className={s.legend}>
        {rows.map(row => (
          <li key={row.id ?? 'none'} style={who && row.id !== who ? { opacity: 0.4 } : undefined}>
            <i className={s.dot} style={{ background: fill(row.id) }} />
            <span className={s.el}>{row.name}</span>
            <span className={s.lv}>{money(row.v)}</span>
            <span className={s.lp}>{Math.round((row.v / tot) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Scorecard({ read, people, who, open, setOpen, dot, hasTargets }: {
  read: SalesRead; people: Person[]; who: string; open: string | null; setOpen: (id: string | null) => void
  dot: (id: string | null) => React.ReactNode; hasTargets: boolean
}) {
  const { today, orders } = read
  const cur = monthOf(today)
  const curRange = { from: `${cur}-01`, to: today }
  // With no targets set, the third column compares with the same days of last month.
  const same = periods(today, read.from)[0]
  const vsPrev = (who2?: string) => change(total(orders, curRange, who2).value, same.compare ? total(orders, same.compare, who2).value : null)
  const third = (pace: number | null, who2?: string) => hasTargets
    ? <div className={s.prog}><div className={s.track}><b className={pace !== null && pace < 70 ? s.low : undefined} style={{ width: `${Math.min(100, pace ?? 0)}%` }} /></div><span>{pct(pace)}</span></div>
    : (v => (v === null ? null : <Change value={v} word="" />))(vsPrev(who2))
  const teamAvg = avgOrder(undefined, orders, today).value
  const rows = people
    .filter(p => p.active || total(orders, curRange, p.id).orders > 0)
    .map(p => ({ p, r: review(p, orders, today, teamAvg), now: total(orders, curRange, p.id) }))
    .sort((a, b) => b.r.attention - a.r.attention || b.now.value - a.now.value)
  const shown = open ?? rows[0]?.p.id ?? null
  const teamNow = total(orders, curRange)
  const teamTarget = read.people.reduce((t, p) => t + (targetFor(p, cur, today) ?? 0), 0)
  const days = (d: string | null) => (d ? Math.round((Date.parse(today) - Date.parse(d)) / 864e5) : null)
  const toggle = (id: string) => setOpen(shown === id ? '' : id)
  return (
    <div className={s.scroll}>
      <table className={s.sc}>
        <thead>
          <tr><th>Salesperson</th><th>Sales</th><th>{hasTargets ? 'Target reached' : same.compareWord}</th><th className={s.wide}>Orders</th><th className={s.wide}>Avg order (3 mo)</th>
            <th className={s.wide}>Last order</th><th className={s.wide}>Advance due</th><th className={s.note}>Note</th></tr>
        </thead>
        <tbody>
          {rows.map(({ p, r, now }) => {
            const ex = shown === p.id, avg = avgOrder(p.id, orders, today), d = days(p.lastOrder)
            // No targets anywhere: "No target set" on every row says nothing the line above does not.
            const quiet = !hasTargets && r.note.text === 'No target set'
            const tag = quiet ? <span className={s.mut}>–</span> : <span className={`${s.tag} ${s[r.note.tone]}`}>{r.note.text}</span>
            return [
              <tr key={p.id} className={s.row} tabIndex={0} aria-expanded={ex} onClick={() => toggle(p.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(p.id) } }}>
                <td><span className={s.who}><ChevronRight size={16} className={s.chev} aria-hidden />{dot(p.id)}{p.name}{p.active ? '' : <span className={s.mut}> (left)</span>}</span><span className={s.tagS}>{tag}</span></td>
                <td><b>{money(now.value)}</b></td>
                <td>{third(r.pace, p.id) ?? <span className={s.mut}>–</span>}</td>
                <td className={s.wide}>{now.orders}</td>
                <td className={s.wide}>{avg.orders ? money(avg.value) : '–'}</td>
                <td className={`${s.wide} ${d !== null && d >= 21 ? s.down : ''}`}>{d === null ? '–' : d === 0 ? 'Today' : `${d} day${d === 1 ? '' : 's'} ago`}</td>
                <td className={s.wide}>{p.advanceDue > 0 ? money(p.advanceDue) : <span className={s.mut}>–</span>}</td>
                <td className={s.note}>{tag}</td>
              </tr>,
              ex ? (
                <tr key={`${p.id}-talk`} className={s.talk}>
                  <td colSpan={8}>
                    <p>Talk about</p>
                    {r.talk.length ? <ul>{r.talk.map(t => <li key={t}>{t}</li>)}</ul> : <span className={s.mut}>Nothing stands out this month.</span>}
                    <p className={s.pis}>PIs waiting for approval: {p.waiting} · returned to them: {p.returned} · lost this month: {p.lost}</p>
                  </td>
                </tr>
              ) : null,
            ]
          })}
          {!who ? (
            <tr className={s.tot}>
              <td>Team</td><td>{money(teamNow.value)}</td>
              <td>{third(reached(teamNow.value, teamTarget || null)) ?? <span className={s.mut}>–</span>}</td>
              <td className={s.wide}>{teamNow.orders}</td><td className={s.wide} /><td className={s.wide} />
              <td className={s.wide}>{money(read.people.reduce((t, p) => t + p.advanceDue, 0))}</td><td className={s.note} />
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

function Months({ read, people, who, span, dot }: { read: SalesRead; people: Person[]; who: string; span: number; dot: (id: string | null) => React.ReactNode }) {
  const { today, orders } = read
  const months = monthsBetween(istMonthStartOffset(today, span - 1), today)
  const range = (m: string) => ({ from: `${m}-01`, to: istMonthEnd(`${m}-01`) })
  const rows: { id: string | null; name: string; p: Person | null }[] = people
    .filter(p => months.some(m => total(orders, range(m), p.id).orders > 0 || p.targets[m]))
    .map(p => ({ id: p.id, name: p.name, p }))
  if (!who && months.some(m => total(orders, range(m), null).orders > 0)) rows.push({ id: null, name: NOT_ASSIGNED, p: null })
  return (
    <div className={s.scroll}>
      <table className={span > 6 ? `${s.mt} ${s.mt12}` : s.mt}>
        <thead><tr><th>Salesperson</th>{months.map(m => <th key={m}>{monthLabel(m)}{m === monthOf(today) ? ' (so far)' : ''}</th>)}<th>Total</th><th>Trend</th></tr></thead>
        <tbody>
          {rows.map(row => {
            let sum = 0
            const tr = trend(row.id, orders, today)
            return (
              <tr key={row.id ?? 'none'}>
                <td><span className={s.who}>{dot(row.id)}{row.name}</span></td>
                {months.map(m => {
                  const t = total(orders, range(m), row.id)
                  sum += t.value
                  const target = row.p ? targetFor(row.p, m, today) : null
                  if (t.orders === 0 && !target) return <td key={m} className={s.mut}>–</td>
                  const pc = reached(t.value, target), step = shade(pc)
                  return (
                    <td key={m} className={s.c}>
                      <span className={step ? s[`sh${step}`] : undefined} title={`${pc === null ? 'No target' : `${Math.round(pc)}% of target`} · ${t.orders} order${t.orders === 1 ? '' : 's'}`}>{money(t.value)}</span>
                    </td>
                  )
                })}
                <td className={s.sum}>{money(sum)}</td>
                <td>{tr === null ? <span className={s.mut}>–</span> : <Change value={tr} word="" />}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
