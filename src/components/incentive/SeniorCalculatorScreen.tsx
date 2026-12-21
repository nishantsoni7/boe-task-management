'use client'

// The owner's senior incentive calculator: a month's orders worked out line by line under the old scheme and under the
// new one, side by side. NO rule value is in this file or anywhere in the repository: the rule set arrives from the
// database (only the owner's account can read it) and is parsed by parseSeniorRules; the arithmetic is calculateSenior.
// The boxes start from the rule set and can be changed to try a different month or a different offer.

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { useOwnerTools } from '@/hooks/useOwnerTools'
import { calculateSenior, lakhToRupees, SeniorInputError, type SeniorResult, type SeniorSettings } from '@/lib/incentive/senior/calculate'
import { formToInput, initialForm, typed, withSample, type SeniorForm } from '@/lib/incentive/senior/form'
import { bandText, inr, signedInr } from '@/lib/incentive/senior/format'
import { parseSeniorRules, SENIOR_RULES_DOC_KEY, SeniorRulesError, type SeniorRules } from '@/lib/incentive/senior/rules'
import { fetchOwnerDoc, ownerKeys } from './ownerClient'
import { NotAvailable } from './NotAvailable'
import { SchemeView } from './SeniorSchemeView'
import s from './incentive.module.css'

function Box({ label, hint, unit, value, onChange, type = 'number' }: {
  label: string; hint?: string; unit?: string; value: string; onChange: (v: string) => void; type?: 'number' | 'text'
}) {
  return (
    <label className={s.calcField}>
      <b>{label}</b>
      <span className={s.unitBox}>
        <input className={s.input} type={type} inputMode={type === 'number' ? 'decimal' : undefined} step={type === 'number' ? 'any' : undefined} min={type === 'number' ? 0 : undefined}
          value={value} onChange={e => onChange(e.target.value)} />
        {unit && <span>{unit}</span>}
      </span>
      {hint && <small>{hint}</small>}
    </label>
  )
}

export default function SeniorCalculatorScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const { previewing } = useOwnerTools()
  const q = useQuery({ queryKey: ownerKeys.doc(SENIOR_RULES_DOC_KEY), queryFn: () => fetchOwnerDoc(SENIOR_RULES_DOC_KEY), enabled: !!profile && !previewing, staleTime: 5 * 60_000, retry: false })

  const parsed = useMemo((): { rules: SeniorRules } | { problem: string } | null => {
    if (!q.data) return null
    if (q.data.kind !== 'rules') return { problem: 'notrules' }
    try { return { rules: parseSeniorRules(q.data.payload) } } catch (e) { return { problem: e instanceof SeniorRulesError ? e.message : 'The rule set could not be read.' } }
  }, [q.data])

  if (loading) return <LoadingScreen />
  return (
    <IncentivesLayout profile={profile} title="Senior incentive calculator" subtitle="Private to you" onSignOut={signOut}>
      <div className={s.page}>
        {!previewing && q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>}
        {(previewing || q.error || (parsed && 'problem' in parsed && parsed.problem === 'notrules')) && <NotAvailable />}
        {!previewing && parsed && 'problem' in parsed && parsed.problem !== 'notrules' && (
          <div className={`${s.banner} ${s.bannerErr}`} role="alert">The saved rule set does not fit the calculator: {parsed.problem}. Load it again.</div>
        )}
        {!previewing && parsed && 'rules' in parsed && <Calculator rules={parsed.rules} />}
      </div>
    </IncentivesLayout>
  )
}

function Calculator({ rules }: { rules: SeniorRules }) {
  const [form, setForm] = useState<SeniorForm>(() => initialForm(rules))
  const set = <K extends keyof SeniorForm>(k: K, v: SeniorForm[K]) => setForm(f => ({ ...f, [k]: v }))
  const typeLabel = (id: string) => rules.orderTypes.find(t => t.id === id)?.label ?? id
  const year = rules.years.find(y => y.id === form.yearId) ?? rules.years[0]

  const out = useMemo((): { ok: SeniorResult } | { error: string } => {
    try { return { ok: calculateSenior(rules, formToInput(form)) } } catch (e) { return { error: e instanceof SeniorInputError ? e.message : 'These figures could not be worked out.' } }
  }, [rules, form])

  const moveOrder = (i: number, by: -1 | 1) => setForm(f => {
    const j = i + by
    if (j < 0 || j >= f.orders.length) return f
    const orders = [...f.orders]; [orders[i], orders[j]] = [orders[j], orders[i]]
    return { ...f, orders }
  })

  return (
    <>
      <div className={s.calcCols}>
        <div className={s.calcStack}>
          <section className={s.panel} aria-label="This month's orders">
            <div className={s.formSection}>
              <h2>1. This month&apos;s orders</h2>
              <p className={s.hint}>List the orders in the order their first advance payment came. The earliest orders fill the monthly target first. Values are in lakh (decimals are fine, e.g. 12.5). Tick &quot;Converted by management&quot; for an order the senior did not win himself: it earns him nothing and is left out of the target, the month total, the band and the step-up level.</p>
              <div>
                {form.orders.length === 0 && <p className={s.small}>No orders yet.</p>}
                {form.orders.map((o, i) => (
                  <div key={i} className={s.orderEdit}>
                    <span className={s.n}>{i + 1}</span>
                    <select className={s.input} aria-label={`Order type for order ${i + 1}`} value={o.typeId}
                      onChange={e => setForm(f => ({ ...f, orders: f.orders.map((x, k) => (k === i ? { ...x, typeId: e.target.value } : x)) }))}>
                      {rules.orderTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                    <span className={s.unitBox}>
                      <input className={s.input} type="number" inputMode="decimal" step="any" min={0} aria-label={`Value in lakh for order ${i + 1}`} value={o.lakh}
                        onChange={e => setForm(f => ({ ...f, orders: f.orders.map((x, k) => (k === i ? { ...x, lakh: e.target.value } : x)) }))} />
                      <span>lakh</span>
                    </span>
                    <label className={s.mgmtBox}>
                      <input type="checkbox" checked={o.converted} aria-label={`Order ${i + 1} converted by management`}
                        onChange={e => setForm(f => ({ ...f, orders: f.orders.map((x, k) => (k === i ? { ...x, converted: e.target.checked } : x)) }))} />
                      <span>Converted by management</span>
                    </label>
                    <span className={s.orderBtns}>
                      <button type="button" className={s.btn} aria-label={`Move order ${i + 1} earlier`} onClick={() => moveOrder(i, -1)}><ArrowUp size={16} /></button>
                      <button type="button" className={s.btn} aria-label={`Move order ${i + 1} later`} onClick={() => moveOrder(i, 1)}><ArrowDown size={16} /></button>
                      <button type="button" className={s.btn} aria-label={`Remove order ${i + 1}`} onClick={() => set('orders', form.orders.filter((_, k) => k !== i))}><Trash2 size={16} /></button>
                    </span>
                  </div>
                ))}
              </div>
              <div className={s.actions}>
                <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => set('orders', [...form.orders, { typeId: rules.orderTypes[0].id, lakh: '10', converted: false }])}>+ Add an order</button>
              </div>
              <div className={s.calcFields}>
                {rules.samples.length > 0 && (
                  <label className={s.calcField}>
                    <b>Load a sample month</b>
                    <select className={s.input} value="" onChange={e => e.target.value !== '' && setForm(f => withSample(rules, f, Number(e.target.value)))}>
                      <option value="">Choose one…</option>
                      {rules.samples.map((m, i) => <option key={m.label} value={i}>{m.label}</option>)}
                    </select>
                  </label>
                )}
                <div className={s.calcField}><b>&nbsp;</b><button type="button" className={s.btn} onClick={() => setForm(initialForm(rules))}>Reset everything</button></div>
              </div>
            </div>
          </section>

          <section className={s.panel} aria-label="Team reward">
            <div className={s.formSection}>
              <h2>4. Team reward <span className={s.small}>(new structure only)</span></h2>
              <label className={s.checkRow}>
                <input type="checkbox" checked={form.teamOn} onChange={e => set('teamOn', e.target.checked)} />
                <span><b>Team reward on the juniors&apos; orders</b><br /><span className={s.small}>Paid on top of the incentive, on each junior order (at most the cap on any one order), for a junior whose dispatched net orders reach the minimum that month. The juniors&apos; sales never count towards the senior&apos;s own target, band or step-up level.</span></span>
              </label>
              {form.teamOn && (
                <div className={s.calcFields}>
                  <Box label="Rate on each junior order" unit="%" value={form.teamRatePct} onChange={v => set('teamRatePct', v)} />
                  <Box label="A junior must reach at least" unit="lakh" value={form.teamMin} onChange={v => set('teamMin', v)} hint="All the junior's orders this month added up." />
                  <Box label="Junior orders above" unit="lakh" value={form.teamOrderMin} onChange={v => set('teamOrderMin', v)} hint="Only a junior order bigger than this earns the team reward. 0 means every order." />
                  <Box label="Top amount on one junior order" unit="Rs" value={form.teamCap} onChange={v => set('teamCap', v)} hint="The cap applies to each order separately. 0 means no cap." />
                </div>
              )}
              {form.teamOn && (
                <>
                  <p className={s.hint}><b>Each junior&apos;s dispatched net orders this month</b> (the value of each order, in lakh).</p>
                  {form.juniors.map((j, i) => {
                    const setJunior = (patch: Partial<SeniorForm['juniors'][number]>) => setForm(f => ({ ...f, juniors: f.juniors.map((x, k) => (k === i ? { ...x, ...patch } : x)) }))
                    const month = j.orders.reduce((sum, v) => sum + typed(v), 0)
                    return (
                      <div key={i} className={s.juniorBox}>
                        <div className={s.calcFields} style={{ gridTemplateColumns: '1fr auto' }}>
                          <input className={s.input} type="text" aria-label={`Junior ${i + 1} name`} value={j.name} onChange={e => setJunior({ name: e.target.value })} />
                          <button type="button" className={s.btn} aria-label={`Remove junior ${i + 1}`} onClick={() => set('juniors', form.juniors.filter((_, k) => k !== i))}><Trash2 size={16} /></button>
                        </div>
                        {j.orders.map((v, k) => (
                          <div key={k} className={s.calcFields} style={{ gridTemplateColumns: '1fr auto' }}>
                            <span className={s.unitBox}>
                              <input className={s.input} type="number" inputMode="decimal" step="any" min={0} aria-label={`Junior ${i + 1} order ${k + 1} in lakh`} value={v}
                                onChange={e => setJunior({ orders: j.orders.map((x, m) => (m === k ? e.target.value : x)) })} />
                              <span>lakh</span>
                            </span>
                            <button type="button" className={s.btn} aria-label={`Remove junior ${i + 1} order ${k + 1}`} onClick={() => setJunior({ orders: j.orders.filter((_, m) => m !== k) })}><Trash2 size={16} /></button>
                          </div>
                        ))}
                        <div className={s.actions}>
                          <button type="button" className={s.btn} onClick={() => setJunior({ orders: [...j.orders, '10'] })}>+ Add an order</button>
                          <span className={s.small}>Month total: {inr(lakhToRupees(month))}</span>
                        </div>
                      </div>
                    )
                  })}
                  <div className={s.actions}>
                    <button type="button" className={s.btn} onClick={() => set('juniors', [...form.juniors, { name: `Junior ${form.juniors.length + 1}`, orders: ['10'] }])}>+ Add a junior</button>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>

        <div className={s.calcStack}>
          <section className={s.panel} aria-label="The salesperson and fixed pay">
            <div className={s.formSection}>
              <h2>2. The salesperson and fixed pay</h2>
              <div className={s.calcFields}>
                <label className={s.calcField}>
                  <b>Year with BOE</b>
                  <select className={s.input} value={form.yearId} onChange={e => set('yearId', Number(e.target.value))}>
                    {rules.years.map(y => <option key={y.id} value={y.id}>{y.label}</option>)}
                  </select>
                  <small>Decides the old target and the cap on each order.</small>
                </label>
                <Box label="Old fixed pay in hand" unit="Rs" hint="Per month, today." value={form.oldFixed} onChange={v => set('oldFixed', v)} />
                <Box label="New fixed pay (before deduction)" unit="Rs" value={form.newGross} onChange={v => set('newGross', v)} />
                <Box label="Standard deduction" unit="Rs" value={form.deduction} onChange={v => set('deduction', v)} />
                <div className={s.calcField}><b>New fixed pay in hand</b><div className={s.readout}>{'ok' in out ? inr(out.ok.pay.newFixed) : '—'}</div><small>New fixed pay less the standard deduction.</small></div>
              </div>
              <div className={s.legendRow}>
                <span>Top amount on one order, {year.label}:</span>
                {year.caps.map((c, i) => (
                  <span key={i} className={'ok' in out && out.ok.old.bandIndex === i ? s.legendOn : undefined}>{rules.bands[i].label} {inr(c)} <small>({bandText(rules, i)})</small></span>
                ))}
              </div>
            </div>
          </section>

          <section className={s.panel} aria-label="New structure settings">
            <div className={s.formSection}>
              <h2>3. New structure settings</h2>
              <div className={s.calcFields}>
                <Box label="Monthly target" unit="lakh" hint="Sales before any incentive starts." value={form.newTarget} onChange={v => set('newTarget', v)} />
                <Box label="Flat rate, every client type" unit="%" value={form.flatPct} onChange={v => set('flatPct', v)} />
                <Box label="Higher (step-up) rate" unit="%" hint="Paid on every earning order of a month above the level." value={form.stepPct} onChange={v => set('stepPct', v)} />
                <Box label="Step-up starts when sales go above" unit="lakh" hint="Exactly on the figure does not count; it must be above it." value={form.stepAbove} onChange={v => set('stepAbove', v)} />
              </div>
            </div>
          </section>
        </div>
      </div>

      {'error' in out && <div className={`${s.banner} ${s.bannerWarn}`} role="alert">{out.error}</div>}
      {'ok' in out && <Results rules={rules} settings={formToInput(form).settings} r={out.ok} typeLabel={typeLabel} yearLabel={year.label} />}
    </>
  )
}

function Results({ rules, settings, r, typeLabel, yearLabel }: { rules: SeniorRules; settings: SeniorSettings; r: SeniorResult; typeLabel: (id: string) => string; yearLabel: string }) {
  const p = r.pay
  const cls = (n: number) => (n > 0 ? s.pos : n < 0 ? s.neg : undefined)
  return (
    <>
      <div className={s.resultCols}>
        <SchemeView rules={rules} settings={settings} yearLabel={yearLabel} r={r} kind="old" typeLabel={typeLabel} />
        <SchemeView rules={rules} settings={settings} yearLabel={yearLabel} r={r} kind="new" typeLabel={typeLabel} />
      </div>
      <section className={s.panel} aria-label="Old against new">
        <div className={s.formSection}>
          <h2>Old against new: what changes in hand</h2>
          <table className={s.cmpTable}>
            <thead><tr><th></th><th>Old</th><th>New</th><th>New minus old</th></tr></thead>
            <tbody>
              <tr><td>Fixed pay in hand</td><td>{inr(p.oldFixed)}</td><td>{inr(p.newFixed)}</td><td className={cls(p.fixedDiff)}>{signedInr(p.fixedDiff)}</td></tr>
              <tr><td>Incentive</td><td>{inr(p.oldIncentive)}</td><td>{inr(p.newIncentive)}</td><td className={cls(p.incentiveDiff)}>{signedInr(p.incentiveDiff)}</td></tr>
              <tr className={s.tt}><td>Total in hand</td><td>{inr(p.oldInHand)}</td><td>{inr(p.newInHand)}</td><td className={cls(p.totalDiff)}>{signedInr(p.totalDiff)}</td></tr>
            </tbody>
          </table>
          <p className={s.explain}>
            {p.totalDiff === 0
              ? 'Old and new put the same amount in hand this month.'
              : <>In hand, the new offer is <b className={cls(p.totalDiff)}>{signedInr(p.totalDiff)}</b> against the old scheme this month. Of that, <b className={cls(p.fixedDiff)}>{signedInr(p.fixedDiff)}</b> is the fixed-pay change and <b className={cls(p.incentiveDiff)}>{signedInr(p.incentiveDiff)}</b> is the change in incentive.</>}
          </p>
        </div>
      </section>
      <section className={s.panel} aria-label="How each number is worked out">
        <details className={s.formSection}>
          <summary><b>How each number is worked out (plain steps)</b></summary>
          <ol style={{ margin: '8px 0 0', paddingLeft: 20, lineHeight: 1.6, color: '#4C5352' }}>
            <li><b>Total sales</b> = all the month&apos;s orders added up, except orders ticked &quot;Converted by management&quot; (they earn nothing and are left out of the target, the total, the band and the step-up level, in the old and the new column alike). Juniors&apos; sales are never added in.</li>
            <li><b>Band</b> comes from that total ({rules.bands.map((b, i) => `${b.label}: ${bandText(rules, i)}`).join('; ')}). Exactly on a lower edge is the higher band.</li>
            <li><b>Cap</b> = the most any one order can pay, from the year and the band.</li>
            <li><b>Target</b> is filled by the earliest orders first. The order that crosses it earns only on the part above it; an order wholly inside it earns nothing.</li>
            <li><b>Incentive on an order</b> = (the part that earns) × (rate), never more than the cap, rounded to the rupee. The old rate depends on the order type; the new flat rate is the same for every type.</li>
            <li><b>Step-up</b> (new offer only): when the month&apos;s total sales are above the step-up level, every earning order is paid at the higher rate.</li>
            <li><b>Team reward</b> (new structure only) is paid on each of a junior&apos;s dispatched net orders, on top of the incentive, if the junior&apos;s orders for the month add up to the minimum; one order never pays more than the cap (0 means no cap).</li>
            <li><b>Not modelled</b>: the old scheme&apos;s quarterly bonus.</li>
          </ol>
        </details>
      </section>
    </>
  )
}
