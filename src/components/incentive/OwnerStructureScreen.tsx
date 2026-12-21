'use client'

// One person's incentive-structure page, for the owner only. It explains the structure (target, rate, the higher rate
// above the big-month line, caps by band, the team reward) and works a few months, order by order, with the SAME engine as
// the calculator. It shows the incentive and nothing else: never fixed pay, in-hand pay, an offer or a role.
// NO rule value, and no person's name, is in this file: the page's data and the shared rules arrive from the database.

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { SeniorInputError, type SeniorSettings } from '@/lib/incentive/senior/calculate'
import { bandText, inr, oldRatesText, pct, shortMoney, signedInr } from '@/lib/incentive/senior/format'
import { parseSeniorRules, SENIOR_RULES_DOC_KEY, SeniorRulesError, type SeniorRules } from '@/lib/incentive/senior/rules'
import { parseStructureDoc, structureMonth, structureSettings, teamCapBindsAbove, type StructureDoc } from '@/lib/incentive/senior/structure'
import type { SeniorResult } from '@/lib/incentive/senior/calculate'
import { fetchOwnerDoc, ownerKeys } from './ownerClient'
import { NotAvailable } from './NotAvailable'
import { SchemeView } from './SeniorSchemeView'
import s from './incentive.module.css'

const lakhText = (n: number): string => String(+n.toFixed(5))

type Worked = { label: string; own: string; juniors: string; r: SeniorResult }

export function StructureView({ payload }: { payload: unknown }) {
  const q = useQuery({ queryKey: ownerKeys.doc(SENIOR_RULES_DOC_KEY), queryFn: () => fetchOwnerDoc(SENIOR_RULES_DOC_KEY), staleTime: 5 * 60_000, retry: false })

  const parsed = useMemo((): { rules: SeniorRules; doc: StructureDoc; months: Worked[] } | { problem: string } | null => {
    if (!q.data) return null
    if (q.data.kind !== 'rules') return { problem: 'The shared rules are not loaded.' }
    try {
      const rules = parseSeniorRules(q.data.payload)
      const doc = parseStructureDoc(payload, rules)
      const months = doc.months.map((m): Worked => ({
        label: m.label,
        own: m.orders.map(o => lakhText(o.lakh) + (o.converted ? ' (management)' : '')).join(' + ') || '—',
        juniors: m.juniors.flatMap(j => j.orders).map(lakhText).join(' + ') || '—',
        r: structureMonth(rules, doc, m),
      }))
      return { rules, doc, months }
    } catch (e) {
      return { problem: e instanceof SeniorRulesError || e instanceof SeniorInputError ? e.message : 'This page could not be read.' }
    }
  }, [q.data, payload])

  if (q.error) return <NotAvailable />
  if (q.isLoading || !parsed) return <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>
  if ('problem' in parsed) return <div className={`${s.banner} ${s.bannerErr}`} role="alert">The saved page does not fit: {parsed.problem} Load it again.</div>
  return <Structure rules={parsed.rules} doc={parsed.doc} months={parsed.months} />
}

function Structure({ rules, doc, months }: { rules: SeniorRules; doc: StructureDoc; months: Worked[] }) {
  const settings = structureSettings(rules, doc)
  const year = rules.years.find(y => y.id === doc.yearId) ?? rules.years[0]
  const typeLabel = (id: string) => rules.orderTypes.find(t => t.id === id)?.label ?? id
  const bindsAbove = teamCapBindsAbove(settings)
  return (
    <>
      <section className={s.panel} aria-label="The structure">
        <div className={s.formSection}>
          <h2>The structure</h2>
          <div className={s.structFacts}>
            <div><span>Monthly target</span><b>{inr(settings.newTarget)}</b><br /><small>Orders fill it first, oldest first; only the part above it earns.</small></div>
            <div><span>Rate</span><b>{pct(settings.flatBp)}</b><br /><small>On every earning order, whatever the client type.</small></div>
            <div><span>Higher rate, whole month</span><b>{pct(settings.stepBp)}</b><br /><small>On every earning order when the month&apos;s sales go above {shortMoney(settings.stepAbove)}.</small></div>
            <div><span>Team reward</span><b>{pct(settings.teamRateBp)}</b><br /><small>Of each junior order, for a junior whose month reaches {inr(settings.teamJuniorMin)}.</small></div>
          </div>

          <h3 className={s.small} style={{ margin: '0 0 6px' }}>Most one order can pay ({year.label})</h3>
          <table className={s.cmpTable}>
            <thead><tr><th>Band</th><th>Month&apos;s sales</th><th>Cap on one order</th></tr></thead>
            <tbody>{year.caps.map((c, i) => <tr key={i}><td>Band {rules.bands[i].label}</td><td>{bandText(rules, i)}</td><td>{inr(c)}</td></tr>)}</tbody>
          </table>

          <ol className={s.structRules}>
            <li>An order never pays more than the cap for the month&apos;s band, and the band comes from the month&apos;s total sales.</li>
            {settings.teamCapPerOrder > 0
              ? <li>The team reward is limited to {inr(settings.teamCapPerOrder)} on any single junior order{bindsAbove > 0 ? `, which only matters for a junior order above ${shortMoney(bindsAbove)}` : ''}.</li>
              : <li>The team reward has no limit on a single junior order.</li>}
            <li>An order converted by management earns the senior nothing and does not count towards the target, the month total, the band or the higher-rate level.</li>
            <li>No credits in any form: juniors&apos; sales never count towards the senior&apos;s own target, band or higher-rate level; the team reward is all they add.</li>
            {doc.compareToday && <li>Today&apos;s scheme, for comparison: {oldRatesText(rules)}, a target of {inr(year.oldTarget)} and no higher rate; the same caps apply.</li>}
          </ol>
        </div>
      </section>

      <section className={s.panel} aria-label="Worked months">
        <div className={s.formSection}>
          <h2>Worked months</h2>
          <p className={s.hint}>Sample months, worked out order by order. Open one to see every step. Incentive only; real incentive follows real orders.</p>
        </div>
        {months.map(m => <Month key={m.label} m={m} rules={rules} settings={settings} compare={doc.compareToday} yearLabel={year.label} typeLabel={typeLabel} />)}
      </section>
    </>
  )
}

function Month({ m, rules, settings, compare, yearLabel, typeLabel }: {
  m: Worked; rules: SeniorRules; settings: SeniorSettings; compare: boolean; yearLabel: string; typeLabel: (id: string) => string
}) {
  const p = m.r.pay
  const heading = compare ? undefined : { title: 'THIS STRUCTURE', sub: 'What this month pays' }
  return (
    <details className={s.monthBox}>
      <summary>
        <b>{m.label}</b>
        <span className={s.small}>Own orders (lakh): {m.own} = {inr(m.r.next.total)}</span>
        <span className={s.small}>Juniors&apos; orders (lakh): {m.juniors}</span>
        {compare && <span className={s.small}>Today {inr(p.oldIncentive)}</span>}
        <span className={s.small}>Incentive {inr(m.r.next.incentive)}</span>
        <span className={s.small}>Team reward {inr(m.r.team.amount)}</span>
        <b>Total {inr(p.newIncentive)}</b>
        {compare && <span className={p.incentiveDiff >= 0 ? s.pos : s.neg}>{signedInr(p.incentiveDiff)} against today</span>}
      </summary>
      <div className={s.monthBody}>
        <div className={compare ? s.resultCols : undefined}>
          {compare && <SchemeView rules={rules} settings={settings} yearLabel={yearLabel} r={m.r} kind="old" typeLabel={typeLabel} incentiveOnly />}
          <SchemeView rules={rules} settings={settings} yearLabel={yearLabel} r={m.r} kind="new" typeLabel={typeLabel} incentiveOnly heading={heading} />
        </div>
      </div>
    </details>
  )
}
