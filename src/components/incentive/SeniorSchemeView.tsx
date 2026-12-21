'use client'

// One scheme (old or new) worked out order by order, as a card. Shared by the owner's calculator and the structure
// pages. NO rule value is in this file: every figure arrives in `rules`, `settings` and the result.
// `incentiveOnly` (the structure pages): the totals stop at the incentive; fixed pay and in-hand pay are never drawn.

import { Fragment } from 'react'
import { bandText, inr, oldRatesText, pct, shortMoney } from '@/lib/incentive/senior/format'
import type { LineResult, SchemeResult, SeniorResult, SeniorSettings } from '@/lib/incentive/senior/calculate'
import type { SeniorRules } from '@/lib/incentive/senior/rules'
import s from './incentive.module.css'

function lineNotes(rules: SeniorRules, yearLabel: string, scheme: SchemeResult, l: LineResult, isNew: boolean): { tag: string; cls: string; text: string }[] {
  if (l.converted) return [{ tag: 'Management', cls: '', text: 'Converted by management: this order earns nothing and is left out of the target, the month total, the band and the step-up level.' }]
  const notes: { tag: string; cls: string; text: string }[] = []
  const band = rules.bands[scheme.bandIndex].label
  if (l.absorbed > 0 && l.eligible === 0) notes.push({ tag: 'Inside target', cls: '', text: `All of this order (${inr(l.value)}) goes into filling the target, so it earns nothing.` })
  else if (l.absorbed > 0) notes.push({ tag: 'Inside target', cls: '', text: `This order crosses the target: the first ${inr(l.absorbed)} finishes filling it and earns nothing; the other ${inr(l.eligible)} earns.` })
  if (isNew && l.eligible > 0 && scheme.stepApplies) notes.push({ tag: 'Step-up', cls: s.tagUp, text: `The month's sales (${inr(scheme.total)}) are above the step-up level, so this order is paid at the higher rate, ${pct(l.rateBp)}.` })
  else if (isNew && l.eligible > 0 && l.oldRateBp !== l.rateBp) notes.push({ tag: 'Flat rate', cls: s.tagRt, text: `The old scheme pays ${pct(l.oldRateBp)} on this type; the new structure pays ${pct(l.rateBp)} on every type.` })
  if (l.capped) notes.push({ tag: 'Capped', cls: s.tagCap, text: `${inr(l.due)} would be due, but one order can pay at most ${inr(l.cap)} (${yearLabel}, band ${band}).` })
  return notes
}

export function SchemeView({ rules, settings, yearLabel, r, kind, typeLabel, incentiveOnly = false, heading }: {
  rules: SeniorRules; settings: SeniorSettings; yearLabel: string; r: SeniorResult; kind: 'old' | 'new'; typeLabel: (id: string) => string; incentiveOnly?: boolean
  heading?: { title: string; sub: string } // a structure page with nothing to compare names its one card itself
}) {
  const isNew = kind === 'new'
  const sc = isNew ? r.next : r.old
  const incentive = isNew ? r.pay.newIncentive : r.pay.oldIncentive
  const fixed = isNew ? r.pay.newFixed : r.pay.oldFixed
  const inHand = isNew ? r.pay.newInHand : r.pay.oldInHand
  return (
    <div className={`${s.schemeCard} ${isNew ? s.schemeNew : s.schemeOld}`}>
      <div className={s.schemeHead}><h3>{heading?.title ?? (isNew ? 'NEW structure' : 'OLD scheme')}</h3><p>{heading?.sub ?? (isNew ? 'What the same month would pay' : 'What the same month pays today')}</p></div>
      <div className={s.factGrid}>
        <div>
          <span>Sales counted this month</span><b>{inr(sc.total)}</b>
          {sc.convertedTotal > 0 && <><br /><small>{inr(sc.convertedTotal)} converted by management, left out</small></>}
        </div>
        <div><span>Band</span><b>Band {rules.bands[sc.bandIndex].label}</b><br /><small>{bandText(rules, sc.bandIndex)}</small></div>
        <div><span>Monthly target</span><b>{inr(sc.target)}</b><br /><small>{sc.metAt === null ? `not reached, ${inr(sc.shortfall)} short` : sc.metAt === 0 ? 'no target' : `filled by order ${sc.metAt}`}</small></div>
        <div><span>Top amount on one order</span><b>{inr(sc.cap)}</b><br /><small>{yearLabel}, band {rules.bands[sc.bandIndex].label}</small></div>
        <div className={s.factWide}>
          <span>Rate</span>
          {isNew
            ? <>{`${pct(settings.flatBp)} on every order, whatever the order type. `}
                {sc.stepApplies
                  ? <b>{`Step-up applies: sales are above ${shortMoney(settings.stepAbove)}, so ${pct(settings.stepBp)} on every earning order.`}</b>
                  : `Step-up to ${pct(settings.stepBp)} not reached: sales must go above ${shortMoney(settings.stepAbove)}.`}</>
            : <>{oldRatesText(rules)}. No step-up.</>}
        </div>
      </div>

      {sc.lines.length === 0 && <p className={s.small} style={{ padding: '12px 16px' }}>No orders yet.</p>}
      {sc.lines.map(l => {
        const notes = lineNotes(rules, yearLabel, sc, l, isNew)
        return (
          <div key={l.index} className={`${s.lineCard} ${l.paid ? '' : s.lineZero}`}>
            <div className={s.lineHead}><span>{l.index} · {typeLabel(l.typeId)}</span><b>{inr(l.paid)}</b></div>
            {l.converted
              ? <div className={s.lineGrid}><div>Order value <b>{inr(l.value)}</b></div></div>
              : (
                <div className={s.lineGrid}>
                  <div>Order value <b>{inr(l.value)}</b></div>
                  <div>Fills the target <b>{inr(l.absorbed)}</b></div>
                  <div>Earns on <b>{inr(l.eligible)}</b></div>
                  <div>Rate <b>{l.eligible > 0 ? pct(l.rateBp) : '—'}</b></div>
                  <div>Due before cap <b>{l.eligible > 0 ? inr(l.due) : '—'}</b></div>
                  <div>Cap <b>{l.eligible > 0 ? inr(l.cap) : '—'}</b></div>
                </div>
              )}
            {notes.map(n => <div key={n.tag} className={s.lineNote}><span className={`${s.tag} ${n.cls}`}>{n.tag}</span>{n.text}</div>)}
          </div>
        )
      })}

      {!isNew && <p className={s.small} style={{ padding: '8px 16px' }}>The team reward belongs to the new structure only, so it is left out here. The old scheme&apos;s quarterly bonus is not modelled.</p>}

      {isNew && r.team.on && (
        <>
          <p className={s.small} style={{ padding: '8px 16px 0' }}><b>Team reward: {pct(settings.teamRateBp)} of each junior order</b>, at most {settings.teamCapPerOrder > 0 ? inr(settings.teamCapPerOrder) : 'no cap'} on any one order (a junior&apos;s month must reach {inr(settings.teamJuniorMin)})</p>
          <table className={s.miniTable}>
            <thead><tr><th>Junior and order</th><th>Order value</th><th>Reward</th></tr></thead>
            <tbody>
              {r.team.juniors.length === 0 && <tr><td colSpan={3}>No juniors added.</td></tr>}
              {r.team.juniors.map((j, i) => (
                <Fragment key={i}>
                  <tr><td><b>{j.name || 'Junior'}</b></td><td><b>{inr(j.rupees)}</b> <small>in the month</small></td><td><b>{j.ok ? inr(j.amount) : '₹0'}</b>{!j.ok && <small> (below the minimum)</small>}</td></tr>
                  {j.orders.map((o, k) => (
                    <tr key={k}>
                      <td>Order {k + 1}</td><td>{inr(o.rupees)}</td>
                      <td>{inr(o.paid)}{o.capped && j.ok && <small> (capped: {inr(o.raw)} before the cap)</small>}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div className={s.totals}>
        {isNew && r.team.on && <div><span>Incentive from orders</span><b>{inr(sc.incentive)}</b></div>}
        {isNew && r.team.on && <div><span>Team reward on the juniors&apos; orders</span><b>{inr(r.team.amount)}</b></div>}
        <div className={incentiveOnly ? s.big : undefined}><span>Total incentive</span><b>{inr(incentive)}</b></div>
        {!incentiveOnly && (
          <>
            <div><span>Fixed pay in hand{isNew && <small>{inr(settings.newGross)} less {inr(settings.deduction)} standard deduction</small>}</span><b>{inr(fixed)}</b></div>
            <div className={s.big}><span>In hand this month</span><b>{inr(inHand)}</b></div>
          </>
        )}
      </div>
    </div>
  )
}
