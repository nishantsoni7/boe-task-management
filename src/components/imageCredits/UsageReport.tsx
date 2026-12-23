'use client'

// The "Usage" view of the Picture credits page: filters, headline numbers, where to save, pies, pattern, people,
// items and every request. All sums come from the ledger rows the route sends (src/lib/imageCredits/usage.ts).

import { useMemo, useState } from 'react'
import { Avatar } from '@/components/ui/atoms'
import { formatINR } from '@/lib/currency'
import { CREDIT_TOOLS, type CreditTool } from '@/lib/imageCredits/costs'
import { daysOfBalanceLeft, rupees, type FalBalance } from '@/lib/imageCredits/report'
import { addDays, groupBy, istDay, KIND_LABEL, lockedByPerson, presses, total, type HotelPicture, type Kind, type LedgerRow, type Press, type Sum } from '@/lib/imageCredits/usage'
import { pieceOf } from '@/lib/hotelCatalog/pieces'
import { roomOf } from '@/lib/hotelCatalog/rooms'
import s from './usage.module.css'

export type UsageData = { rows: LedgerRow[]; pictures: HotelPicture[]; collections: Record<string, string>; names: Record<string, string>; balance: FalBalance }

// Fixed order, checked for colour blindness beside each other; grey is "everything else".
const SERIES = ['#2F6DA8', '#C8552F', '#2E9477', '#C68A1A', '#8B63B5', '#5B9A3C']
const GREY = '#A9A59E'
const KINDS: Kind[] = ['new', 'again', 'edit', 'unknown']
const KIND_COLOR: Record<Kind, string> = { new: SERIES[0], again: SERIES[1], edit: SERIES[2], unknown: GREY }
const PERIODS = [['today', 'Today'], ['week', '7 days'], ['month', 'This month'], ['all', 'All time'], ['dates', 'Pick dates']] as const
type Period = (typeof PERIODS)[number][0]
/** The most days the chart draws; a longer period shows its latest ones. */
const MAX_DAYS = 60

/** Shorter than TOOL_LABEL, to fit beside a pie. */
const TOOL: Record<CreditTool, string> = { studio: 'Studio Image', pi_customize: 'Edit PI', quotation_clean: 'Quotation clean up', quotation_change: 'Quotation change', hotel_catalog: 'Hotel Catalog' }

const num = (n: number) => n.toLocaleString('en-IN')
const dayLabel = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`
const timeLabel = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const pct = (part: number, whole: number) => whole <= 0 ? '–' : part > 0 && part / whole < 0.01 ? '<1%' : `${Math.round((part / whole) * 100)}%`

const Dot = ({ color }: { color: string }) => <span aria-hidden="true" className={s.dot} style={{ background: color }} />

type Slice = { label: string; value: number; color: string }

/** A ring of credits with its total in the middle; the list beside it names every slice, so colour is never the only key. */
function Pie({ title, slices }: { title: string; slices: Slice[] }) {
  const shown = slices.filter(x => x.value > 0)
  const sum = shown.reduce((a, x) => a + x.value, 0)
  const R = 58, round = 2 * Math.PI * R, gap = shown.length > 1 ? 2 : 0
  return (
    <section className={`${s.panel} ${s.piePanel}`}>
      <div className={s.head}><h3 className={s.title}>{title}</h3></div>
      {sum === 0 ? <p className={s.empty}>No pictures in these dates.</p> : (
        <div className={s.pieBody}>
          <svg className={s.pie} viewBox="0 0 148 148" role="img" aria-label={`${title}: ${shown.map(x => `${x.label} ${pct(x.value, sum)}`).join(', ')}`}>
            {shown.map((x, i) => {
              const before = shown.slice(0, i).reduce((a, y) => a + y.value, 0)
              return (
                <circle key={x.label} cx="74" cy="74" r={R} fill="none" stroke={x.color} strokeWidth="26" transform="rotate(-90 74 74)"
                  strokeDasharray={`${Math.max((x.value / sum) * round - gap, 1)} ${round}`} strokeDashoffset={-(before / sum) * round}>
                  <title>{`${x.label}: ${num(x.value)} credits, ${pct(x.value, sum)}`}</title>
                </circle>
              )
            })}
            <text x="74" y="74" textAnchor="middle" style={{ font: '700 21px var(--boe-font-heading)', fill: 'var(--boe-text)' }}>{num(sum)}</text>
            <text x="74" y="91" textAnchor="middle" style={{ font: '500 12px var(--boe-font-body)', fill: 'var(--boe-text-muted)' }}>credits</text>
          </svg>
          <ul className={s.legend}>
            {shown.map(x => (
              <li key={x.label} title={`${num(x.value)} credits`}><Dot color={x.color} /><span className={s.legendName}>{x.label}</span><span className={s.legendValue}>{pct(x.value, sum)}</span></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** A round top for the axis: 1, 2 or 5 times a power of ten per step, four steps or fewer. */
function axisTop(max: number): { top: number; step: number } {
  let step = 1
  while (max / step > 4) step *= String(step).startsWith('2') ? 2.5 : 2
  return { top: Math.max(step, Math.ceil(max / step) * step), step }
}

/** Stacked columns with an axis; pointing at (or tabbing to) a column says its numbers. */
function Columns({ columns, every }: { columns: { label: string; sum: Sum | undefined }[]; every: number }) {
  const { top, step } = axisTop(Math.max(1, ...columns.map(c => c.sum?.presses ?? 0)))
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  return (
    <div className={s.chart}>
      <div className={s.plot}>
        {ticks.map(t => (
          <div key={t} className={t === 0 ? `${s.grid} ${s.gridBase}` : s.grid} style={{ bottom: `${(t / top) * 100}%` }}><span className={s.tick}>{t}</span></div>
        ))}
        <div className={s.columns}>
          {columns.map((c, i) => {
            const kinds = KINDS.filter(k => c.sum?.[k])
            return (
              <div key={c.label} className={s.column} tabIndex={c.sum ? 0 : undefined} role={c.sum ? 'img' : undefined}
                aria-label={c.sum && `${c.label}: ${kinds.map(k => `${c.sum![k]} ${KIND_LABEL[k].toLowerCase()}`).join(', ')}`}>
                <div className={s.stack}>{kinds.map(k => <span key={k} style={{ height: `${(c.sum![k] / top) * 100}%`, background: KIND_COLOR[k] }} />)}</div>
                {c.sum && (
                  <div className={`${s.tip} ${i < columns.length * 0.15 ? s.tipLeft : i > columns.length * 0.85 ? s.tipRight : ''}`}>
                    <strong>{c.label} · {c.sum.presses} picture{c.sum.presses === 1 ? '' : 's'}</strong>
                    {kinds.map(k => <span key={k} className={s.badge} style={{ display: 'flex' }}><Dot color={KIND_COLOR[k]} />{KIND_LABEL[k]} {c.sum![k]}</span>)}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div className={s.axis} aria-hidden="true">{columns.map((c, i) => <span key={c.label}>{i % every === 0 ? c.label : ''}</span>)}</div>
    </div>
  )
}

export function UsageReport({ data, inrPerUsd }: { data: UsageData; inrPerUsd: number }) {
  const [period, setPeriod] = useState<Period>('month')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [person, setPerson] = useState<string | null>(null)
  const [shown, setShown] = useState(10)
  // Read once: render may not call the clock.
  const [today] = useState(() => istDay(new Date().toISOString()))

  const all = useMemo(() => presses(data.rows, data.pictures), [data.rows, data.pictures])
  const locks = useMemo(() => lockedByPerson(data.pictures), [data.pictures])
  // Colours follow the person (by all-time use), so a filter never repaints anyone.
  const ranked = useMemo(() => groupBy(all, p => p.user_id ?? '').map(([id]) => id), [all])

  const name = (id: string | null) => (id ? data.names[id] ?? 'Former member' : 'Former member')
  const inr = (usd: number) => formatINR(rupees(usd, inrPerUsd))
  const [start, end] = period === 'today' ? [today, today]
    : period === 'week' ? [addDays(today, -6), today]
      : period === 'month' ? [`${today.slice(0, 7)}-01`, today]
        : period === 'dates' ? [from || '0000', to || '9999'] : ['0000', '9999']
  const inDates = all.filter(p => p.day >= start && p.day <= end)
  const mine = (p: Press) => person === null || (p.user_id ?? '') === person
  const list = inDates.filter(mine)
  const sum = total(list)
  const last7 = total(all.filter(p => p.day >= addDays(today, -7) && p.day < today)).usd
  const balance = data.balance.connected ? data.balance.usd : null
  const days = balance === null ? null : daysOfBalanceLeft(balance, last7)

  const byPerson = groupBy(inDates, p => p.user_id ?? '')
  const everyone = total(inDates).credits
  const top = byPerson.filter(([id]) => ranked.indexOf(id) < SERIES.length)
  const rest = byPerson.filter(([id]) => ranked.indexOf(id) >= SERIES.length).reduce((a, [, x]) => a + x.credits, 0)
  const byTool = groupBy(list, p => p.tool)

  // Every day of the period, quiet days included, so gaps in use are seen.
  const byDay = new Map(groupBy(list, p => p.day))
  const lastDay = end < today ? end : today
  const firstUsed = [...byDay.keys()].sort()[0] ?? lastDay
  const firstDay = [start > firstUsed || period === 'week' ? start : firstUsed, addDays(lastDay, 1 - MAX_DAYS)].sort()[1]
  const chartDays: string[] = []
  for (let d = firstDay; d <= lastDay; d = addDays(d, 1)) chartDays.push(d)
  const byHour = new Map(groupBy(list, p => String(p.hour)))
  // Working hours always; earlier and later only when used.
  const hours = [...byHour.keys()].map(Number)
  const firstHour = Math.min(9, ...hours), lastHour = Math.max(20, ...hours)

  const itemLabel = (p: Press): [string, string] => {
    const [type, id, piece] = (p.subject ?? '').split(':')
    if (type === 'hotel') return [pieceOf(piece)?.label ?? roomOf(piece)?.label ?? piece, data.collections[id] ?? 'Deleted collection']
    return [TOOL[p.tool], '']
  }
  const items = groupBy(list.filter(p => p.subject), p => p.subject!)
    .filter(([, x]) => x.presses >= 3).sort((a, b) => b[1].presses - a[1].presses).slice(0, 10)
  const pressesOf = (subject: string) => list.filter(p => p.subject === subject && p.status === 'charged')

  const again = total(list.filter(p => p.kind === 'again'))
  const hotelMade = data.pictures.filter(p => person === null || p.created_by === person)
  const hotelLocked = hotelMade.filter(p => p.locked).length
  const log = [...list].reverse()

  return (
    <>
      <div className={s.toolbar}>
        <div className={s.segments} role="group" aria-label="Dates">
          {PERIODS.map(([key, label]) => <button key={key} type="button" className={s.segment} aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}
        </div>
        {period === 'dates' && (
          <div className={s.dates}>
            <input type="date" className={`boe-input ${s.date}`} aria-label="From date" value={from} max={to || today} onChange={e => setFrom(e.target.value)} />
            to
            <input type="date" className={`boe-input ${s.date}`} aria-label="To date" value={to} min={from} max={today} onChange={e => setTo(e.target.value)} />
          </div>
        )}
        <span className={s.spacer} />
        <select className={`boe-input ${s.who}`} aria-label="Person" value={person ?? 'all'} onChange={e => setPerson(e.target.value === 'all' ? null : e.target.value)}>
          <option value="all">Everyone</option>
          {ranked.map(id => <option key={id} value={id}>{name(id || null)}</option>)}
        </select>
      </div>

      <section className={`${s.panel} ${s.kpis}`} aria-label="Totals">
        <div className={s.kpi}>
          <span className={s.kpiLabel}>Spent</span>
          <span className={`${s.kpiValue} ${s.kpiMain}`}>{inr(sum.usd)}</span>
          <span className={s.kpiSub}>{num(sum.presses)} pictures · {num(sum.credits)} credits</span>
        </div>
        {(['new', 'again', 'edit'] as const).map(k => (
          <div key={k} className={s.kpi}>
            <span className={s.kpiLabel}><Dot color={KIND_COLOR[k]} />{KIND_LABEL[k]}{k === 'edit' ? 's' : ''}</span>
            <span className={s.kpiValue}>{num(sum[k])}</span>
            <span className={s.kpiSub}>{pct(sum[k], sum.presses)} of all</span>
          </div>
        ))}
        <div className={s.kpi}>
          <span className={s.kpiLabel}>Left in fal</span>
          <span className={s.kpiValue}>{!data.balance.connected ? 'Not connected' : balance === null ? 'Could not read' : inr(balance)}</span>
          <span className={s.kpiSub}>{!data.balance.connected ? 'Add a fal BILLING key as FAL_BILLING_KEY to show it here'
            : data.balance.usd === null ? data.balance.error
              : days === null ? `$${data.balance.usd.toFixed(2)}` : `Lasts about ${days} days`}</span>
        </div>
      </section>

      {sum.presses > 0 && (
        <section className={`${s.panel} ${s.save}`} aria-label="Where to save">
          <div className={s.saveTitle}><h3 className={s.title}>Where to save</h3></div>
          <div className={s.saveCell}>
            <span className={s.saveNumber}>{inr(again.usd)}</span>
            <span className={s.saveText}>spent making the same thing again from the start, {num(again.presses)} time{again.presses === 1 ? '' : 's'}</span>
          </div>
          <div className={s.saveCell}>
            <span className={s.saveNumber}>{pct(byTool[0][1].credits, sum.credits)}</span>
            <span className={s.saveText}>of the credits went on {TOOL[byTool[0][0] as CreditTool]}</span>
          </div>
          <div className={s.saveCell}>
            <span className={s.saveNumber}>{hotelLocked ? (hotelMade.length / hotelLocked).toFixed(1) : '–'}</span>
            <span className={s.saveText}>Hotel Catalog pictures made for each one locked, all time</span>
          </div>
        </section>
      )}

      <div className={s.three}>
        <Pie title="Credits by person" slices={[
          ...top.map(([id, x]) => ({ label: name(id || null), value: x.credits, color: SERIES[ranked.indexOf(id)] })),
          { label: 'Others', value: rest, color: GREY },
        ]} />
        <Pie title="Credits by tool" slices={CREDIT_TOOLS.map((t, i) => ({ label: TOOL[t], value: byTool.find(([k]) => k === t)?.[1].credits ?? 0, color: SERIES[i] })).sort((a, b) => b.value - a.value)} />
        <Pie title="New, made again or edit" slices={KINDS.map(k => ({ label: KIND_LABEL[k], value: total(list.filter(p => p.kind === k)).credits, color: KIND_COLOR[k] }))} />
      </div>

      {sum.presses > 0 && (
        <div className={s.charts}>
          <section className={s.panel}>
            <div className={s.head}>
              <h3 className={s.title}>Pictures each day</h3>
              <div className={s.keys}>{KINDS.filter(k => sum[k] > 0).map(k => <span key={k} className={s.key}><Dot color={KIND_COLOR[k]} />{KIND_LABEL[k]}</span>)}</div>
            </div>
            <Columns columns={chartDays.map(d => ({ label: dayLabel(d), sum: byDay.get(d) }))} every={Math.ceil(chartDays.length / 6)} />
          </section>
          <section className={s.panel}>
            <div className={s.head}><h3 className={s.title}>Time of day</h3></div>
            <Columns columns={Array.from({ length: lastHour - firstHour + 1 }, (_, i) => ({ label: hourLabel(firstHour + i), sum: byHour.get(String(firstHour + i)) }))} every={Math.ceil((lastHour - firstHour + 1) / 6)} />
          </section>
        </div>
      )}

      <section className={s.panel}>
        <div className={s.head}>
          <h3 className={s.title}>People</h3>
          <p className={s.hint}>Press a name to see only that person. Quotation and PI repeats are counted from 23 Dec 2026.</p>
        </div>
        {byPerson.length === 0 ? <p className={s.empty}>No pictures in these dates.</p> : (
          <div className={s.scroll}>
            <table className="boe-table">
              <thead><tr>
                <th>Person</th><th className="num">Spent</th><th className="num">Credits</th><th className="num">Share</th>
                <th>New, again, edit</th><th className="num">New</th><th className="num">Made again</th><th className="num">Edits</th>
                <th className="num" title="Hotel Catalog, all time. Lower is better.">Made per locked</th><th className="num">Last used</th>
              </tr></thead>
              <tbody>
                {byPerson.map(([id, x]) => {
                  const lock = locks.get(id)
                  return (
                    <tr key={id || 'former'} className={person === id ? 'is-selected' : undefined}>
                      <td><button type="button" className={s.person} aria-pressed={person === id} onClick={() => setPerson(person === id ? null : id)}><Avatar name={name(id || null)} />{name(id || null)}</button></td>
                      <td className={`num ${s.strong}`}>{inr(x.usd)}</td><td className="num">{num(x.credits)}</td><td className="num">{pct(x.credits, everyone)}</td>
                      <td><div className={s.mix} aria-hidden="true">{KINDS.filter(k => x[k]).map(k => <span key={k} style={{ flex: x[k], background: KIND_COLOR[k] }} />)}</div></td>
                      <td className="num">{x.new}</td><td className="num">{x.again}</td><td className="num">{x.edit}</td>
                      <td className="num">{lock?.locked ? (lock.made / lock.locked).toFixed(1) : <span className={s.quiet}>–</span>}</td>
                      <td className={`num ${s.quiet}`}>{timeLabel(all.findLast(p => (p.user_id ?? '') === id && p.status === 'charged')!.created_at)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className={items.length > 0 ? s.two : undefined}>
        {items.length > 0 && (
          <section className={s.panel}>
            <div className={s.head}><h3 className={s.title}>Items that took the most pictures</h3></div>
            <div className={s.scroll}>
              <table className="boe-table">
                <thead><tr><th>Item</th><th className="num">Pictures</th><th className="num">Made again</th><th className="num">Edits</th><th className="num">Spent</th></tr></thead>
                <tbody>
                  {items.map(([subject, x]) => {
                    const its = pressesOf(subject), [label, where] = itemLabel(its[0])
                    return (
                      <tr key={subject}>
                        <td className={s.item}>{label}<span className={s.sub}>{[where, [...new Set(its.map(p => name(p.user_id)))].join(', ')].filter(Boolean).join(' · ')}</span></td>
                        <td className={`num ${s.strong}`}>{x.presses}</td><td className="num">{x.again}</td><td className="num">{x.edit}</td><td className="num">{inr(x.usd)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <section className={s.panel}>
          <div className={s.head}><h3 className={s.title}>Every picture request</h3><p className={s.hint}>Newest first</p></div>
          {log.length === 0 ? <p className={s.empty}>No pictures in these dates.</p> : (
            <div className={s.scroll}>
              <table className="boe-table">
                <thead><tr><th>Item</th><th>Person</th><th>Type</th><th className="num">Credits</th><th className="num">When</th></tr></thead>
                <tbody>
                  {log.slice(0, shown).map(p => {
                    const [label, where] = itemLabel(p)
                    return (
                      <tr key={p.id}>
                        <td className={s.item}>{label}<span className={s.sub}>{where || (p.tool === 'studio' ? 'Image Editor' : p.tool === 'pi_customize' ? 'Orders' : p.tool === 'hotel_catalog' ? 'Item not recorded' : 'Quotations')}</span></td>
                        <td>{name(p.user_id)}</td>
                        <td><span className={s.badge}><Dot color={KIND_COLOR[p.kind]} />{KIND_LABEL[p.kind]}</span></td>
                        <td className="num">{p.status === 'refunded' ? <span className={s.quiet}>Given back</span> : p.credits}</td>
                        <td className={`num ${s.quiet}`}>{timeLabel(p.created_at)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {log.length > shown && <button type="button" className={s.more} onClick={() => setShown(shown + 50)}>Show more ({num(log.length - shown)} left)</button>}
        </section>
      </div>
    </>
  )
}
