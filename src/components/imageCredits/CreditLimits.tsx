'use client'

// The "Limits" view of the Picture credits page: pause, limits on/off, the team pool, the daily cap, and each
// person's monthly credits. Limits ship OFF, so everyone keeps working while real numbers build up.

import { useState } from 'react'
import { creditsLeft } from '@/lib/imageCredits/report'
import { istDay, type LedgerRow } from '@/lib/imageCredits/usage'
import s from './usage.module.css'

export type CreditSettings = { enabled: boolean; enforce: boolean; monthly_pool: number; daily_cap: number; inr_per_usd: number }
export type LimitsData = {
  rows: LedgerRow[]
  settings: CreditSettings
  allowances: { user_id: string; monthly_credits: number }[]
  names: Record<string, string>
  staff: { id: string; name: string }[]
}

/** Mounted afresh after every save (the page keys it), so the boxes always start from what is stored. */
export function CreditLimits({ data, saving, send }: { data: LimitsData; saving: boolean; send: (path: string, body: unknown) => Promise<void> }) {
  const { rows, settings, allowances, names, staff } = data
  const [form, setForm] = useState({ monthlyPool: String(settings.monthly_pool), dailyCap: String(settings.daily_cap), inrPerUsd: String(settings.inr_per_usd) })
  const [newPerson, setNewPerson] = useState({ userId: '', credits: '' })
  const [edits, setEdits] = useState<Record<string, string>>({})
  // Credits each person used this India month, which is what the limits count. Read once: render may not call the clock.
  const [month] = useState(() => istDay(new Date().toISOString()).slice(0, 7))
  const used = new Map<string, number>()
  for (const r of rows) if (r.status === 'charged' && istDay(r.created_at).startsWith(month)) used.set(r.user_id ?? '', (used.get(r.user_id ?? '') ?? 0) + r.credits)
  const teamUsed = [...used.values()].reduce((a, b) => a + b, 0)

  const name = (id: string) => names[id] ?? 'Former member'
  const listed = new Set(allowances.map(a => a.user_id))
  const withoutAllowance = staff.filter(p => !listed.has(p.id))
  const toggle = (key: 'enabled' | 'enforce') => send('/api/image-credits/settings', { [key]: !settings[key] })

  return (
    <div className={`${s.two} ${s.limits}`}>
      <section className={s.panel}>
        <div className={s.head}><h3 className={s.title}>Switches and team limits</h3></div>
        <label className={s.switch}>
          <input type="checkbox" checked={settings.enabled} disabled={saving} onChange={() => void toggle('enabled')} />
          <span><strong>Picture making</strong> is <strong>{settings.enabled ? 'ON' : 'OFF'}</strong>
            <p>{settings.enabled ? 'Untick to stop every picture button for everyone at once.' : 'Every picture button is stopped for everyone. Tick to allow pictures again.'}</p></span>
        </label>
        <label className={s.switch}>
          {/* Not tickable while nobody has credits: with limits on and an empty list, every press would be refused. */}
          <input type="checkbox" checked={settings.enforce} disabled={saving || (!settings.enforce && allowances.length === 0)} onChange={() => void toggle('enforce')} />
          <span><strong>Limits</strong> are <strong>{settings.enforce ? 'ON' : 'OFF'}</strong>
            <p>{settings.enforce
              ? 'Only people with credits can make pictures, within their monthly credits, the daily cap and the team credits. Untick to go back to only recording.'
              : 'Everyone keeps working and every picture is only recorded. Tick to turn limits on: only people with credits can then make pictures.'}
            {!settings.enforce && allowances.length === 0 && ' Locked until at least one person has credits, because limits with nobody on the list would block everyone.'}</p></span>
        </label>
        <div className={s.fields}>
          {([['monthlyPool', 'Team credits each month'], ['dailyCap', 'Daily cap per person'], ['inrPerUsd', '₹ per dollar (display only)']] as const).map(([key, label]) => (
            <label key={key}>{label}
              <input className="boe-input" inputMode="decimal" value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} />
            </label>
          ))}
          <button className="boe-btn boe-btn-primary" disabled={saving}
            onClick={() => void send('/api/image-credits/settings', { monthlyPool: Number(form.monthlyPool), dailyCap: Number(form.dailyCap), inrPerUsd: Number(form.inrPerUsd) })}>Save</button>
          <p className={s.hint} style={{ flexBasis: '100%' }}>
            The team has used {teamUsed.toLocaleString('en-IN')} credits this month. Studio Image takes 1 credit a photo; every other picture takes 2. Months and days follow India time.
          </p>
        </div>
      </section>

      <section className={s.panel}>
        <div className={s.head}><h3 className={s.title}>Credits for each person</h3><p className={s.hint}>Used only while limits are on</p></div>
        {allowances.length === 0 ? <p className={s.empty} style={{ borderTop: '1px solid var(--boe-border)' }}>Nobody has monthly credits yet. Add the first person below.</p> : (
          <div className={s.scroll} style={{ borderRadius: 0 }}>
            <table className="boe-table">
              <thead><tr>{['Person', 'Credits a month', 'Used this month', 'Left this month', ''].map((h, i) => <th key={h} className={i === 2 || i === 3 ? 'num' : undefined}>{h}</th>)}</tr></thead>
              <tbody>
                {allowances.map(a => (
                  <tr key={a.user_id}>
                    <td className={s.strong}>{name(a.user_id)}</td>
                    <td>
                      <input className="boe-input" aria-label={`Credits a month for ${name(a.user_id)}`} style={{ width: 90 }} inputMode="numeric"
                        value={edits[a.user_id] ?? String(a.monthly_credits)} onChange={e => setEdits({ ...edits, [a.user_id]: e.target.value })} />
                    </td>
                    <td className="num">{used.get(a.user_id) ?? 0}</td>
                    <td className="num">{creditsLeft(a.monthly_credits, used.get(a.user_id) ?? 0)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="boe-btn boe-btn-secondary" disabled={saving} onClick={() => void send('/api/image-credits/allowance', { userId: a.user_id, monthlyCredits: Number(edits[a.user_id] ?? a.monthly_credits) })}>Save</button>{' '}
                      <button className="boe-btn boe-btn-text" disabled={saving} onClick={() => void send('/api/image-credits/allowance', { userId: a.user_id, monthlyCredits: null })}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className={s.fields}>
          <label>Add a person
            <select className="boe-input" value={newPerson.userId} onChange={e => setNewPerson({ ...newPerson, userId: e.target.value })}>
              <option value="">Choose…</option>
              {withoutAllowance.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Credits a month
            <input className="boe-input" inputMode="numeric" value={newPerson.credits} onChange={e => setNewPerson({ ...newPerson, credits: e.target.value })} />
          </label>
          <button className="boe-btn boe-btn-primary" disabled={saving || !newPerson.userId || newPerson.credits.trim() === ''}
            onClick={() => void send('/api/image-credits/allowance', { userId: newPerson.userId, monthlyCredits: Number(newPerson.credits) })}>Add</button>
        </div>
      </section>
    </div>
  )
}
