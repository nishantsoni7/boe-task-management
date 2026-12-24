'use client'

// The owner's structure page, as drawn. It takes the page MODEL (src/lib/incentive/senior/page.ts) and lays it out:
// header and headline cards, a typical year, what changes, how it works, worked months (each one opens to show how
// every figure is reached), what we expect and growth. It decides nothing and holds no figure or name: every number
// and every word comes from the model, which works them out from the figures in use. A block the page does not have
// draws nothing.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LineResult } from '@/lib/incentive/senior/calculate'
import { inr, pct, shortMoney } from '@/lib/incentive/senior/format'
import type { PageModel, PageMonth, SectionId } from '@/lib/incentive/senior/page'
import type { Letter } from '@/lib/incentive/senior/structure'
import p from './ownerPage.module.css'
import { HeroArt, SectionArt } from './StructureArt'

const lakh = (n: number): string => String(+n.toFixed(3))
const tone = { up: p.up, same: p.same, note: p.note } as const

/** A section's line in the owner's voice, beside its drawing. Nothing when the page has no line for it. */
function Heart({ m, id }: { m: PageModel; id: SectionId }) {
  const t = m.hearts[id]
  return t ? <div className={p.heart}><p>{t}</p><SectionArt id={id} /></div> : null
}

/** Open every month before printing and put them back after, so a printed page shows all the workings. */
function usePrintOpensAll(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    let was: boolean[] = []
    const rows = () => Array.from(root.current?.querySelectorAll('details') ?? [])
    const before = () => { was = rows().map(d => d.open); rows().forEach(d => { d.open = true }) }
    const after = () => { rows().forEach((d, i) => { d.open = was[i] ?? d.open }) }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after) }
  }, [root])
}

/** The section in view, for the menu. */
export function useInView<T extends string>(ids: (T | 'top')[]): T | 'top' {
  const [on, setOn] = useState<T | 'top'>('top')
  const key = ids.join(',')
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) setOn(e.target.id.replace(/^sp-/, '') as T)
    }, { rootMargin: '-30% 0px -60% 0px' })
    key.split(',').forEach(id => { const el = document.getElementById(`sp-${id}`); if (el) io.observe(el) })
    return () => io.disconnect()
  }, [key])
  return on
}

export function StructureBody({ model: m, tools, shifted }: { model: PageModel; tools?: ReactNode; shifted?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  usePrintOpensAll(root)
  const on = useInView(m.sections.map(x => x.id))
  const numbered = m.sections.filter(x => x.id !== 'top')
  const no = (id: SectionId): number => numbered.findIndex(x => x.id === id) + 1
  const go = (id: SectionId) => document.getElementById(`sp-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    <div ref={root} className={`${p.wrap} ${shifted ? p.shift : ''}`}>
      <nav className={p.nav} aria-label="On this page">
        <div className={p.navIn}>
          {m.sections.map(x => (
            <button key={x.id} type="button" className={`${p.navLink} ${on === x.id ? p.navOn : ''}`} aria-current={on === x.id ? 'true' : undefined} onClick={() => go(x.id)}>{x.label}</button>
          ))}
          {tools && <div className={`${p.navTools} ${p.noPrint}`}>{tools}</div>}
        </div>
      </nav>

      <header id="sp-top" className={`${p.hero} ${p.sec}`} style={{ marginTop: 18 }}>
        <div className={p.heroBar} />
        <div className={p.heroBody}>
          <div className={p.heroTop}>
            <div>
              <div className={p.eyebrow}>{m.header.eyebrow}<span className={p.lock}>Private to you</span></div>
              <h1 className={p.title}>{m.header.title}</h1>
              {m.header.lead && (
                <blockquote className={p.welcome}>
                  <p>{m.header.lead}</p>
                  {m.sign && <footer>{m.sign}</footer>}
                </blockquote>
              )}
            </div>
            <HeroArt className={p.heroArt} />
          </div>
          <div className={p.stats}>
            {m.stats.map(st => (
              <div key={st.key} className={`${p.stat} ${st.key === 'fixed' ? p.statHi : ''} ${st.key === 'goal' ? p.statGoal : ''}`}>
                <div className={p.statK}>{st.label}</div>
                <div className={p.statV}>{st.value}</div>
                <p className={p.statSub}>{st.sub}</p>
                {st.pill && <span className={`${p.pill} ${p.up}`}>{st.pill}</span>}
              </div>
            ))}
          </div>
          {m.highlight && <div className={p.highlight}><b>{m.highlight.title}</b><p>{m.highlight.text}</p></div>}
          {m.typical && <Typical m={m} />}
        </div>
      </header>

      {m.terms && (
        <section id="sp-terms" className={p.sec}>
          <div className={p.sh}><span className={p.no}>{no('terms')}</span><h2>{m.terms.title}</h2></div>
          {m.terms.lede && <p className={p.lede}>{m.terms.lede}</p>}
          <div className={`${p.panel} ${p.exp}`}>
            {m.terms.rows.map(r => [<div key={`${r.k}-k`} className={p.expK}>{r.k}</div>, <div key={`${r.k}-t`}>{r.text}</div>])}
          </div>
        </section>
      )}

      {m.compare && (
        <section id="sp-changes" className={p.sec}>
          <div className={p.sh}><span className={p.no}>{no('changes')}</span><h2>What changes for you</h2></div>
          <Heart m={m} id="changes" />
          <p className={p.lede}>Your current scheme and your new one, side by side.</p>
          <div className={p.panel}>
            <table className={p.cmp}>
              <thead><tr><th><span className="sr-only">Item</span></th><th>Today</th><th>New structure</th>{m.changes.some(c => c.meaning) && <th>What it means</th>}</tr></thead>
              <tbody>
                {m.changes.map(c => (
                  <tr key={c.key}>
                    <td className={p.cmpK}>{c.label}</td>
                    <td className={p.tdToday}>{c.today}</td>
                    <td className={p.tdNew}>{c.next}</td>
                    {m.changes.some(x => x.meaning) && <td className={p.tdMean}>{c.meaning && <span className={`${p.pill} ${tone[c.meaning.tone]}`}>{c.meaning.text}</span>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section id="sp-works" className={p.sec}>
        <div className={p.sh}><span className={p.no}>{no('works')}</span><h2>How your incentive works</h2></div>
        <Heart m={m} id="works" />
        <p className={p.lede}>{m.steps.length === 4 ? 'Four simple steps' : 'A few simple steps'}, in this order, on every order of the month.</p>
        <div className={p.flow}>
          {m.steps.map((st, i) => (
            <div key={st.title} className={p.step}>
              <div className={p.stepN}>{i + 1}</div>
              <h3>{st.title}</h3>
              <p>{st.text}</p>
              {st.example && <div className={p.stepEx}>{st.example}</div>}
            </div>
          ))}
        </div>
        {/* with a column for every band the size table needs the full width, so the two tables stack */}
        <div className={`${p.two} ${m.sizes && m.sizes.heads.length > 3 ? p.colsOne : ''}`}>
          <div className={p.panel}>
            <div className={p.ph}><h3>Top amount on one order</h3><p>These top amounts are for <b>{m.yearLabel}</b> of your service with us. Your band comes from your total net sales for the month: the bigger the month, the more one order earns.</p></div>
            <table className={p.g}>
              <thead><tr><th>Band</th><th>Your month&apos;s net sales</th><th className={p.gr}>Earns up to, per order</th></tr></thead>
              <tbody>{m.caps.map(c => <tr key={c.band}><td><b>{c.band}</b></td><td>{c.range}</td><td className={p.gr}>{inr(c.cap)}</td></tr>)}</tbody>
            </table>
          </div>
          {m.sizes && (
            <div className={p.panel}>
              <div className={p.ph}><h3>What one order earns, by size</h3><p>Once your target is reached. * the top amount one order earns in that band.</p></div>
              <div className={p.xs}><table className={p.g}>
                <thead><tr><th>Order</th>{m.sizes.heads.map(h => <th key={h.top + h.sub} className={p.gr}>{h.top}<br /><small>{h.sub}</small></th>)}</tr></thead>
                <tbody>{m.sizes.rows.map(r => <tr key={r.label}><td><b>{r.label}</b></td>{r.cells.map((c, i) => <td key={i} className={p.gr}>{c}</td>)}</tr>)}</tbody>
              </table></div>
            </div>
          )}
        </div>
        <div className={p.two}>
          <div className={p.panel}>
            <div className={p.ph}><h3>Your team reward</h3><p>{m.paidWhen ? `Paid with your incentive, ${m.paidWhen}.` : "Paid with your incentive once the junior's orders are dispatched."}</p></div>
            <ol className={p.rules}>{m.teamRules.map(t => <li key={t}>{t}</li>)}</ol>
          </div>
          <div className={p.panel}>
            <div className={p.ph}><h3>Good to know</h3><p>The rules that apply to every month.</p></div>
            <ol className={p.rules}>{m.goodToKnow.map(t => <li key={t}>{t}</li>)}</ol>
          </div>
        </div>
      </section>

      {m.months.length > 0 && <Earn m={m} no={no('earn')} root={root} />}

      {m.bonus && (
        <section id="sp-bonus" className={p.sec}>
          <div className={p.sh}><span className={p.no}>{no('bonus')}</span><h2>{m.bonus.title}</h2></div>
          <Heart m={m} id="bonus" />
          {m.bonus.lede && <p className={p.lede}>{m.bonus.lede}</p>}
          <div className={`${p.stats} ${p.bonusCards}`}>
            {m.bonus.cards.map((c, i) => (
              <div key={c.label} className={`${p.stat} ${i === 0 ? p.statHi : ''}`}>
                <div className={p.statK}>{c.label}</div>
                <div className={p.statV}>{c.value}</div>
                {c.sub && <p className={p.statSub}>{c.sub}</p>}
              </div>
            ))}
          </div>
          {m.bonus.rows.length > 0 && (
            <div className={`${p.panel} ${p.exp}`}>
              {m.bonus.rows.map(r => [<div key={`${r.k}-k`} className={p.expK}>{r.k}</div>, <div key={`${r.k}-t`}>{r.text}</div>])}
            </div>
          )}
        </section>
      )}

      {m.owner && <LetterSection id="owner" no={no('owner')} l={m.owner} m={m} />}

      {m.expect && (
        <section id="sp-expect" className={p.sec}>
          <div className={p.sh}><span className={p.no}>{no('expect')}</span><h2>What we expect from you</h2></div>
          <Heart m={m} id="expect" />
          {m.expect.lede && <p className={p.lede}>{m.expect.lede}</p>}
          <div className={`${p.panel} ${p.exp}`}>
            {m.expect.rows.map(r => [<div key={`${r.k}-k`} className={p.expK}>{r.k}</div>, <div key={`${r.k}-t`}>{r.text}</div>])}
          </div>
        </section>
      )}

      {m.pods && (
        <section id="sp-pods" className={p.sec}>
          <div className={p.sh}><span className={p.no}>{no('pods')}</span><h2>Working together</h2></div>
          <Heart m={m} id="pods" />
          {m.pods.lede && <p className={p.lede}>{m.pods.lede}</p>}
          <PodMap />
          {m.pods.ladder.length > 0 && (
            <div className={p.flow}>
              {m.pods.ladder.map((st, i) => (
                <div key={st.who} className={p.step}>
                  <div className={p.stepN}>{i + 1}</div>
                  <h3>{st.who}</h3>
                  <p>{st.when}</p>
                </div>
              ))}
            </div>
          )}
          {m.pods.rows.length > 0 && (
            <div className={`${p.panel} ${p.exp} ${p.podRows}`}>
              {m.pods.rows.map(r => [<div key={`${r.k}-k`} className={p.expK}>{r.k}</div>, <div key={`${r.k}-t`}>{r.text}</div>])}
            </div>
          )}
        </section>
      )}

      {m.growth && (
        <section id="sp-growth" className={p.sec}>
          <div className={p.sh}><span className={p.no}>{no('growth')}</span><h2>Your growth with us</h2></div>
          <Heart m={m} id="growth" />
          {m.growth.lede && <p className={p.lede}>{m.growth.lede}</p>}
          {m.growth.steps.length > 0 && (
            <div className={p.ladder}>
              {m.growth.steps.map(st => (
                <div key={st.when} className={`${p.rung} ${st.now ? p.rungNow : ''}`}>
                  <div className={p.when}>{st.when}</div>
                  {st.amount && <div className={`${p.sal} ${st.now ? '' : p.tbc}`}>{st.amount}</div>}
                  {st.text && <p>{st.text}</p>}
                </div>
              ))}
            </div>
          )}
          {m.growth.commitments.length > 0 && <div className={p.commit}>{m.growth.commitments.map(c => <div key={c}>{c}</div>)}</div>}
          {m.growth.commitment && <div className={`${p.panel} ${p.commitP}`}>{m.growth.commitment}</div>}
        </section>
      )}

      {m.closing && <LetterSection id="note" no={no('note')} l={m.closing} m={m} />}

      {m.footer && <p className={p.foot}>{m.footer}</p>}

      {m.invite && (
        <section id="offer-invite" className={p.invite} aria-labelledby="offer-invite-title">
          <h2 id="offer-invite-title">{m.invite.title}</h2>
          {m.invite.paras.map(t => <p key={t}>{t}</p>)}
          {m.invite.sign && <p className={p.inviteSign}>{m.invite.sign}</p>}
        </section>
      )}
    </div>
  )
}

function Typical({ m }: { m: PageModel }) {
  const t = m.typical!
  const top = Math.max(t.today, t.next, t.withTeam, 1)
  const w = (v: number) => `${((v / top) * 100).toFixed(1)}%`
  const parts = [
    ...(m.showPay ? [{ k: 's1', v: t.split.fixed, l: 'higher fixed salary' }] : []),
    { k: 's2', v: t.split.incentive, l: 'incentive' },
    { k: 's3', v: t.split.team, l: 'team reward' },
  ]
  const positive = parts.reduce((a, x) => a + Math.max(0, x.v), 0) || 1
  const what = m.showPay ? 'in hand' : 'incentive'
  return (
    <div className={p.year}>
      <div>
        <h3 className={p.yearH}>A typical year, {what}</h3>
        {t.caption && <p className={p.yearSub}>{t.caption}</p>}
        <div className={p.ybars}>
          <div className={`${p.yb} ${p.ybA}`}><span>Today</span><span className={p.ybT}><i style={{ width: w(t.today) }} /></span><span className={p.ybN}>{inr(t.today)}</span></div>
          <div className={`${p.yb} ${p.ybB}`}><span>New structure</span><span className={p.ybT}><i style={{ width: w(t.next) }} /></span><span className={p.ybN}>{inr(t.next)}</span></div>
          <div className={`${p.yb} ${p.ybC}`}><span>New, with your team</span><span className={p.ybT}><i style={{ width: w(t.withTeam) }} /></span><span className={p.ybN}>{inr(t.withTeam)}</span></div>
        </div>
      </div>
      <div className={p.ygain}>
        <div className={p.ybig}>{t.gain >= 0 ? '+' : '−'}{inr(Math.abs(t.gain))} a year</div>
        <p className={p.ygainP}>That is <b>{t.pct}% {t.gain >= 0 ? 'more' : 'less'}</b> than today, in a typical year.</p>
        <div className={p.split}>{parts.map(x => <i key={x.k} className={p[x.k]} style={{ width: `${((Math.max(0, x.v) / positive) * 100).toFixed(1)}%` }} />)}</div>
        <div className={p.leg}>{parts.map(x => <span key={x.k}><b>{inr(x.v)}</b> {x.l}</span>)}</div>
      </div>
    </div>
  )
}

// A page with no today column: with fixed pay its month figures are in hand, otherwise incentive alone.
const oneLabel = (m: PageModel) => m.showPay ? { next: 'In hand', withTeam: 'In hand with team' } : { next: 'Your incentive', withTeam: 'With team reward' }

function Earn({ m, no, root }: { m: PageModel; no: number; root: React.RefObject<HTMLDivElement | null> }) {
  const setAll = (open: boolean) => root.current?.querySelectorAll<HTMLDetailsElement>('details[data-month]').forEach(d => { d.open = open })
  const conv = m.months.some(x => x.orders.some(o => o.converted))
  const one = !m.compare
  return (
    <section id="sp-earn" className={p.sec}>
      <div className={p.sh}><span className={p.no}>{no}</span><h2>What you can earn: {m.months.length} sample months</h2></div>
      <Heart m={m} id="earn" />
      <p className={p.lede}>
        {m.showPay
          ? <>Each sample month, in hand: fixed salary plus incentive{m.tokens.deduction !== inr(0) ? <>, with the standard {m.tokens.deduction} deduction already taken off the new column</> : null}.</>
          : <>Each month&apos;s incentive, {m.compare ? 'today against the new structure' : 'under this structure'}.</>}
        {' '}<b>Open any month to see exactly how it is worked out.</b>
      </p>
      {m.targetNote && <div className={p.highlight}><p>{m.targetNote}</p></div>}
      {m.showPay && <Glance m={m} />}
      <div className={p.legend}>
        <span><span className={p.oc}>10</span> an order, in ₹ lakh</span>
        {m.hasReduced && <span><span className={`${p.oc} ${p.ocRep}`}>10<i>R</i></span> an order that earns more in the new structure</span>}
        {conv && <span><span className={`${p.oc} ${p.ocMgmt}`}>10<i>M</i></span> converted by management</span>}
        <span><span className={`${p.oc} ${p.ocJr}`}>12</span> a junior&apos;s monthly sales</span>
      </div>
      <div className={p.btns}>
        <button type="button" className={p.btn} onClick={() => setAll(true)}>Open all workings</button>
        <button type="button" className={p.btn} onClick={() => setAll(false)}>Close all</button>
      </div>
      <div className={p.panel}>
        <div className={`${p.mhead} ${one ? p.mheadOne : ''}`} aria-hidden="true">
          <span>Month</span><span>Your orders</span><span>Your juniors</span>
          {!one && <span>Today</span>}<span>{one ? oneLabel(m).next : 'New'}</span><span>{one ? oneLabel(m).withTeam : 'New with team'}</span>{!one && <span>You gain</span>}
        </div>
        {m.months.map(x => <MonthRow key={x.index} m={m} x={x} />)}
      </div>
      {m.showPay && m.compare && <p className={p.lede} style={{ marginTop: 14 }}><small>Today&apos;s figures assume no deduction, so the real gain is slightly higher. These are illustrations on net order value; actual incentive follows real orders, their dispatch and any deductions.</small></p>}
      {m.levers.length > 0 && (
        <>
          <div className={p.sh} style={{ marginTop: 34 }}><h2 style={{ fontSize: 20 }}>{m.levers.length === 3 ? 'Three ways' : 'Ways'} to earn more</h2></div>
          <p className={p.lede}>Where your next rupee comes from.</p>
          <div className={p.levers}>
            {m.levers.map(l => (
              <div key={l.title} className={p.lever}>
                {l.tag && <span className={p.leverTag}>{l.tag}</span>}
                <h3>{l.title}</h3>
                <p>{l.text}</p>
                {l.figure && <div className={p.leverNum}>{l.figure}</div>}
                {l.note && <p><small>{l.note}</small></p>}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

/** Each sample month in one line: salary, incentive and team reward make the month in hand, and a year at that pace. */
function Glance({ m }: { m: PageModel }) {
  return (
    <div className={`${p.panel} ${p.glance}`}>
      <div className={p.ph}><h3>Your month, in hand</h3><p>Salary in every month, plus what your sales and your team add.</p></div>
      <div className={p.xs}><table className={p.g}>
        <thead><tr><th>Month</th><th className={p.gr}>Your sales</th><th className={p.gr}>Salary</th><th className={p.gr}>Incentive</th><th className={p.gr}>Team reward</th><th className={p.gr}>In hand</th><th className={p.gr}>A year at this pace</th></tr></thead>
        <tbody>
          {m.months.map(x => (
            <tr key={x.index}>
              <td><b>{x.label}</b></td>
              <td className={p.gr} data-l="Your sales">{shortMoney(x.total)}</td>
              <td className={p.gr} data-l="Salary">{inr(x.salary)}</td>
              <td className={p.gr} data-l="Incentive">{inr(x.next - x.salary)}</td>
              <td className={p.gr} data-l="Team reward">{inr(x.withTeam - x.next)}</td>
              <td className={`${p.gr} ${p.gIn}`} data-l="In hand"><b>{inr(x.withTeam)}</b></td>
              <td className={p.gr} data-l="A year at this pace">{inr(x.withTeam * 12)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  )
}

/** The two pods and the three cases, drawn: S1 + J1, S2 + J2, who steps in when. Words only, no figures. */
function PodMap() {
  const node = (who: string, sub: string) => <div className={p.podNode}><b>{who}</b><small>{sub}</small></div>
  const chip = (t: string, tone?: 'up') => <span className={`${p.chip} ${tone ? p.chipUp : ''}`}>{t}</span>
  const arrow = <span className={p.arrow} aria-hidden>&rarr;</span>
  return (
    <figure className={p.podMap} aria-label="How the two pods work together: S1 and J1 form one pod, S2 and J2 the other. Both juniors are in every client group. When a junior is away the other junior updates the client; when a senior is away their junior does; when a client wants someone senior the senior steps in, and then the other senior as a partner.">
      <div className={p.podCol}><b>Pod 1</b>{node('S1', 'Senior')}<span className={p.podLink} aria-hidden>guides</span>{node('J1', 'Junior')}</div>
      <div className={p.podMid} aria-hidden><span>Cover each other</span><span>Both in every client group</span></div>
      <div className={p.podCol}><b>Pod 2</b>{node('S2', 'Senior')}<span className={p.podLink} aria-hidden>guides</span>{node('J2', 'Junior')}</div>
      <div className={p.cases}>
        <div className={p.caseRow}><b>J1 is away</b>{chip('J1 tells J2')}{arrow}{chip('J2 updates the client')}{arrow}{chip('Urgent? J2 asks S1', 'up')}</div>
        <div className={p.caseRow}><b>S1 is away</b>{chip('J1 tells the client')}{arrow}{chip('S1 is back on this day', 'up')}</div>
        <div className={p.caseRow}><b>Client wants someone senior</b>{chip('S1 steps in for J1')}{arrow}{chip('Wants the partners? S2 steps in', 'up')}</div>
      </div>
      <figcaption>The same works the other way round for Pod 2. Stepping in is temporary: the order, the client and the incentive stay with their own pod.</figcaption>
    </figure>
  )
}

function LetterSection({ id, no, l, m }: { id: 'owner' | 'note'; no: number; l: Letter; m: PageModel }) {
  return (
    <section id={`sp-${id}`} className={p.sec}>
      <div className={p.sh}><span className={p.no}>{no}</span><h2>{l.title}</h2></div>
      <Heart m={m} id={id} />
      <div className={`${p.panel} ${p.letter}`}>
        {l.paras.map(t => <p key={t}>{t}</p>)}
        {l.sign && <p className={p.sign}>{l.sign}</p>}
      </div>
    </section>
  )
}

function MonthRow({ m, x }: { m: PageModel; x: PageMonth }) {
  const one = !m.compare
  const s = m.settings
  const rate = x.stepApplies
    ? <>The month is above {shortMoney(s.stepAbove)}, so every order earns <b>{pct(s.stepBp)}</b>.</>
    : <>Every order earns <b>{pct(s.flatBp)}</b> this month; cross {shortMoney(s.stepAbove)} and every order earns <b>{pct(s.stepBp)}</b>.</>
  const fixedNew = m.showPay ? x.r.pay.newFixed : 0
  return (
    <details className={p.mrow} data-month="">
      <summary className={`${p.msum} ${one ? p.msumOne : ''}`}>
        <span className={p.cName}><i className={p.chev} aria-hidden /><b>{x.index}&nbsp; {x.label}</b></span>
        <span className={p.cOrders} data-l="Your orders (lakh)">
          {x.orders.length === 0 ? '–' : x.orders.map((o, i) => (
            <span key={i} className={`${p.oc} ${o.reduced ? p.ocRep : ''} ${o.converted ? p.ocMgmt : ''}`}>{lakh(o.lakh)}{o.reduced && <i>R</i>}{o.converted && <i>M</i>}</span>
          ))}
        </span>
        <span className={p.cJr} data-l="Your juniors (lakh)">
          {x.juniors.length === 0 ? '–' : x.juniors.map((j, i) => <span key={i} className={`${p.oc} ${p.ocJr}`}>{lakh(j)}</span>)}
        </span>
        {!one && <span className={p.cNum} data-l="Today">{inr(x.today)}</span>}
        <span className={p.cNum} data-l={one ? oneLabel(m).next : 'New'}>{inr(x.next)}</span>
        <span className={`${p.cNum} ${p.cStrong}`} data-l={one ? oneLabel(m).withTeam : 'New with your team'}>{inr(x.withTeam)}</span>
        {!one && <span className={p.cGain} data-l="You gain"><em className={x.gain < 0 ? p.loss : undefined}>{x.gain >= 0 ? '+' : '−'}{inr(Math.abs(x.gain))}</em></span>}
      </summary>
      <div className={p.mdetail}>
        <div className={p.facts}>
          <span><i>Month total</i><b>{shortMoney(x.total)}</b></span>
          <span><i>Band</i><b>{x.bandLabel}</b></span>
          <span><i>Top amount on one order</i><b>{inr(x.cap)}</b></span>
          <span className={p.factWide}><i>Rate</i><b>{rate}</b></span>
        </div>
        <div className={`${p.cols} ${one ? p.colsOne : ''}`}>
          {!one && (
            <section className={`${p.scheme} ${p.schemeOld}`}>
              <h4>Today <small>{x.todayTeam ? "your current scheme, on the whole sales team's sales" : <>your current scheme, target {shortMoney(x.r.old.target)}</>}</small></h4>
              {x.todayTeam
                ? <TeamTodayTable t={x.todayTeam} fixed={m.showPay ? x.r.pay.oldFixed : null} fixedLabel="Fixed salary in hand" />
                : <OrderTable lines={x.r.old.lines} m={m} incentive={x.r.old.incentive} fixed={m.showPay ? x.r.pay.oldFixed : null} fixedLabel="Fixed salary in hand" grand="old" />}
            </section>
          )}
          <section className={`${p.scheme} ${p.schemeNew}`}>
            <h4>{one ? (m.showPay ? 'Your pay' : 'Your incentive') : 'New structure'} <small>target {shortMoney(s.newTarget)}, {pct(s.flatBp)} on every order</small></h4>
            <OrderTable lines={x.r.next.lines} m={m} incentive={x.r.next.incentive} fixed={m.showPay ? fixedNew : null}
              fixedLabel={m.tokens.deduction !== inr(0) ? `Fixed salary in hand (${m.tokens.newFixed} less the standard ${m.tokens.deduction})` : 'Fixed salary in hand'} grand="new" />
          </section>
        </div>
        <section className={`${p.scheme} ${p.schemeTeam}`}>
          <h4>Your team <small>{pct(s.teamRateBp)} of each junior&apos;s sales above {shortMoney(s.teamJuniorMin)} in the month{s.teamCapPerOrder > 0 ? `, up to ${inr(s.teamCapPerOrder)} on each order` : ''}</small></h4>
          <table className={p.ot}>
            <thead><tr><th>Junior</th><th>Sales this month</th><th>Above the {shortMoney(s.teamJuniorMin)} line?</th><th>{pct(s.teamRateBp)} reward</th></tr></thead>
            <tbody>
              {x.r.team.juniors.length === 0 && <tr><td colSpan={4}>No junior sales in this month.</td></tr>}
              {x.r.team.juniors.map((j, i) => (
                <tr key={i}>
                  <td data-l="Junior">Junior {i + 1}</td>
                  <td data-l="Sales">{shortMoney(j.rupees)}</td>
                  <td data-l="Above the line?">{j.ok ? 'Yes' : 'Not yet'}</td>
                  <td data-l="Reward" className={p.inc}><b>{inr(j.amount)}</b>{j.orders.some(o => o.capped && j.ok) && <small>the full {inr(s.teamCapPerOrder)} on its largest order</small>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className={p.sum}><td colSpan={3}>Team reward</td><td className={p.inc}><b>{inr(x.r.team.amount)}</b></td></tr></tfoot>
          </table>
          <p className={p.final}>{one ? 'With your team' : 'New with your team'}: <b>{inr(x.next)}</b> + team reward <b>{inr(x.r.team.amount)}</b> = <b>{inr(x.withTeam)}</b>{m.showPay ? ' in hand' : ''}.</p>
        </section>
        {!one && (
          <div className={p.gainbar}>
            <span className={p.gl}>This month you {x.gain >= 0 ? 'gain' : 'are down'} {inr(Math.abs(x.gain))}</span>
            {m.showPay && <span>{inr(x.split.fixed)}<i>higher fixed salary</i></span>}
            <span>{inr(x.split.incentive)}<i>incentive</i></span>
            <span>{inr(x.split.team)}<i>team reward</i></span>
          </div>
        )}
      </div>
    </details>
  )
}

function OrderTable({ lines, m, incentive, fixed, fixedLabel, grand }: {
  lines: LineResult[]; m: PageModel; incentive: number; fixed: number | null; fixedLabel: string; grand: 'old' | 'new'
}) {
  const typeOf = (id: string) => m.rules.orderTypes.find(t => t.id === id)
  const high = Math.max(...m.rules.orderTypes.map(t => t.oldRateBp))
  return (
    <table className={p.ot}>
      <thead><tr><th>Order</th><th>Builds your target</th><th>Earns on</th><th>Rate</th><th>Incentive</th></tr></thead>
      <tbody>
        {lines.map(l => {
          const t = typeOf(l.typeId)
          return (
            <tr key={l.index}>
              <td data-l="Order">
                <b>Order {l.index}</b>
                {(t?.oldRateBp ?? high) < high && <span className={p.tag}>{t?.label}</span>}
                {l.converted && <span className={p.tag}>converted by management</span>}
                <span className={p.ov}>{shortMoney(l.value)}</span>
              </td>
              <td data-l="Builds your target">{l.absorbed > 0 ? shortMoney(l.absorbed) : '–'}</td>
              <td data-l="Earns on">{l.eligible > 0 ? shortMoney(l.eligible) : '–'}</td>
              <td data-l="Rate">{l.eligible > 0 ? pct(l.rateBp) : '–'}</td>
              <td data-l="Incentive" className={p.inc}><b>{inr(l.paid)}</b>{l.capped && <small>the top amount for one order this month</small>}</td>
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr className={p.sum}><td colSpan={4}>Incentive from your orders</td><td className={p.inc}><b>{inr(incentive)}</b></td></tr>
        {fixed !== null && <tr><td colSpan={4}>{fixedLabel}</td><td className={p.inc}>{inr(fixed)}</td></tr>}
        {fixed !== null && <tr className={`${p.grand} ${grand === 'new' ? p.grandNew : ''}`}><td colSpan={4}>In hand</td><td className={p.inc}><b>{inr(fixed + incentive)}</b></td></tr>}
      </tfoot>
    </table>
  )
}

/** Today on a team scheme: the whole team's month, the part above the line, its rate, any shortfall taken off. */
function TeamTodayTable({ t, fixed, fixedLabel }: { t: NonNullable<PageMonth['todayTeam']>; fixed: number | null; fixedLabel: string }) {
  const signed = (n: number) => (n < 0 ? `−${inr(-n)}` : inr(n))
  return (
    <table className={`${p.ot} ${p.kv}`}>
      <tbody>
        <tr><td>Whole sales team this month</td><td className={p.inc}>{shortMoney(t.total)}</td></tr>
        <tr><td>Earns on (above the line)</td><td className={p.inc}>{t.above > 0 ? shortMoney(t.above) : '–'}</td></tr>
        <tr><td>Rate</td><td className={p.inc}>{t.rateBp > 0 ? pct(t.rateBp) : '–'}</td></tr>
        <tr><td>Incentive</td><td className={p.inc}><b>{inr(t.incentive)}</b></td></tr>
        {t.deduction > 0 && <tr><td>Taken off: {shortMoney(t.short)} short of the lower line</td><td className={p.inc}>−{inr(t.deduction)}</td></tr>}
      </tbody>
      <tfoot>
        <tr className={p.sum}><td>Incentive today</td><td className={p.inc}><b>{signed(t.net)}</b></td></tr>
        {fixed !== null && <tr><td>{fixedLabel}</td><td className={p.inc}>{inr(fixed)}</td></tr>}
        {fixed !== null && <tr className={p.grand}><td>In hand</td><td className={p.inc}><b>{inr(fixed + t.net)}</b></td></tr>}
      </tfoot>
    </table>
  )
}
