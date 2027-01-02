'use client'

import { useState } from 'react'
import { BellRing, ChevronDown, UserRoundPen } from 'lucide-react'
import type { TeamData, TeamPersonRow, TeamRisk, WorkLead } from '@/lib/salesLeads/api'
import { URGENT, type UrgentKey, valueLabel } from '@/lib/salesLeads/board'
import { initialsOf, plural } from '@/lib/salesLeads/format'
import { matchesSize, readOf, SIZES } from '@/lib/salesLeads/score'
import { leadTitle, URGENT_ICONS, UrgentWhy } from './LeadBits'
import b from './leadBoard.module.css'
import s from './teamUrgent.module.css'

// The top of the Team page (owner, 2 Jan 2027): the leads that need somebody now, as one table read left to right: who, whether they
// are working in BOE One, how many, why, and the one thing to do. Every number opens the leads it counts.

/** Fewer updates than this in 14 days (about one each working day) and a reminder is probably not enough. */
const FEW = 12
export const fewUpdates = (p: Pick<TeamPersonRow, 'active' | 'updates'>) => !p.active || p.updates < FEW

export const updatesLabel = (p: Pick<TeamPersonRow, 'active' | 'updates'>) =>
  !p.active ? 'Account inactive' : p.updates ? `${plural(p.updates, 'update')} in 14 days` : 'No updates in 14 days'

// These two are rare, so their columns are drawn only on a day that has one.
const RARE: readonly UrgentKey[] = ['again', 'opened']
// The biggest reason first, as the manager reads it; My day keeps the order of URGENT.
const COLUMN_ORDER: readonly UrgentKey[] = ['again', 'hot', 'new', 'opened', 'negotiation', 'no_answer']
const COLUMNS = COLUMN_ORDER.map(key => URGENT.find(u => u.key === key)!)

type Held = TeamPersonRow & { urgent: TeamRisk[] }

export function TeamUrgent({ data, today, now, canAssign, readOnly, onOpen, onRemind, onRemindAll, onChange, onGive }: {
  data: TeamData; today: string; now: number; canAssign: boolean; readOnly: boolean
  onOpen: (id: string) => void; onRemind: (lead: TeamRisk) => void; onChange: (lead: WorkLead) => void
  onRemindAll: (who: TeamPersonRow) => void; onGive: (who: TeamPersonRow, leads: TeamRisk[]) => void
}) {
  const [open, setOpen] = useState<{ id: string; why: UrgentKey | null } | null>(null)
  const [size, setSize] = useState('')
  // Only this table follows the size: AI reads open leads, so the closed ones counted further down the page have none.
  const all = size ? data.at_risk.filter(l => matchesSize(readOf(l), size)) : data.at_risk
  const total = size ? all.length : data.at_risk_total
  const held: Held[] = data.people
    .map(p => ({ ...p, urgent: all.filter(l => l.assigned_to === p.id) }))
    .filter(p => p.urgent.length > 0)
    .sort((x, y) => y.urgent.length - x.urgent.length)
  const max = held[0]?.urgent.length ?? 1
  const columns = COLUMNS.filter(c => !RARE.includes(c.key) || all.some(l => l.problem === c.key))
  const few = held.filter(fewUpdates)
  const groups = [
    { key: 'few', title: 'Few updates in BOE One', todo: 'Ask them, or give these leads to someone else', people: few },
    { key: 'active', title: 'Active in BOE One', todo: 'A reminder is enough', people: held.filter(p => !fewUpdates(p)) },
  ].filter(g => g.people.length > 0)
  const withFew = few.reduce((n, p) => n + p.urgent.length, 0)
  const press = (id: string, why: UrgentKey | null) => setOpen(o => (o?.id === id && o.why === why ? null : { id, why }))

  if (data.at_risk.length === 0) {
    return (
      <section className={s.card} aria-labelledby="team-urgent">
        <h2 id="team-urgent">No lead needs anyone right now</h2>
        <p className={s.sub}>Nothing is slipping today.</p>
      </section>
    )
  }

  return (
    <section className={s.card} aria-labelledby="team-urgent">
      <div className={s.head}>
        <b className={s.big}>{total}</b>
        <div>
          <h2 id="team-urgent">{total === 1 ? 'lead needs' : 'leads need'} someone now</h2>
          <p className={s.sub}>{withFew > 0 && `${withFew} of them ${withFew === 1 ? 'is' : 'are'} with people who have made few updates in the last 14 days. `}{all.length > 0 ? 'Press any number to see those leads.' : 'Nothing urgent is of this size. Leads marked “Ask first” have no size yet, so they are not counted.'}</p>
        </div>
        <select className={`${b.filter} ${s.size}${size ? ` ${b.filterSet}` : ''}`} aria-label="Size (read by AI)" value={size} onChange={e => setSize(e.target.value)}>
          <option value="">Any size</option>
          {SIZES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      {all.length > 0 && <div className={s.table} style={{ '--cols': columns.length } as React.CSSProperties}>
        <div className={s.cols}>
          <span>Salesperson</span>
          <span>Needs action</span>
          {columns.map(c => {
            const Icon = URGENT_ICONS[c.key]
            return <span key={c.key} className={s.col}><b><Icon aria-hidden="true" />{c.label}</b><small>{c.sub}</small></span>
          })}
        </div>

        {groups.map(g => (
          <div key={g.key} role="group" aria-label={g.title}>
            <div className={`${s.group}${g.key === 'active' ? ` ${s.groupOk}` : ''}`}>
              <b>{g.title}</b><span>{plural(g.people.reduce((n, p) => n + p.urgent.length, 0), 'lead')}</span><em>{g.todo}</em>
            </div>
            {g.people.map(p => {
              const isOpen = open?.id === p.id
              const col = isOpen && open.why ? columns.find(c => c.key === open.why) : undefined
              const leads = col ? p.urgent.filter(l => l.problem === col.key) : p.urgent
              const give = canAssign && fewUpdates(p)
              return (
                <div key={p.id}>
                  <div className={`${s.row}${isOpen ? ` ${s.rowOpen}` : ''}`}>
                    <div className={s.who}>
                      <span className={b.avatar}>{initialsOf(p.name)}</span>
                      <span><b>{p.name}</b><small className={fewUpdates(p) ? s.quiet : s.busy}>{updatesLabel(p)}</small></span>
                    </div>
                    <button type="button" className={s.total} aria-label={`${p.name}: show all ${plural(p.urgent.length, 'lead')}`} onClick={() => press(p.id, null)}>
                      <b>{p.urgent.length}</b><span className={s.track} aria-hidden="true"><i style={{ width: `${(p.urgent.length / max) * 100}%` }} /></span>
                    </button>
                    {columns.map(c => {
                      const n = p.urgent.filter(l => l.problem === c.key).length
                      return (
                        <div key={c.key} className={s.cell} data-l={c.label}>
                          {n ? <button type="button" aria-pressed={isOpen && open.why === c.key} aria-label={`${p.name}: ${n} ${c.label}`} onClick={() => press(p.id, c.key)}>{n}</button> : <span>–</span>}
                        </div>
                      )
                    })}
                    <div className={s.act}>
                      {give
                        ? <button type="button" className={`boe-btn boe-btn-secondary ${s.give}`} onClick={() => onGive(p, p.urgent)}>Give to someone else</button>
                        : <button type="button" className="boe-btn boe-btn-secondary" disabled={readOnly || !p.active} onClick={() => onRemindAll(p)}><BellRing aria-hidden="true" />{/* The reminder always covers every urgent lead of the person. */}{size ? `Remind of all ${data.at_risk.filter(l => l.assigned_to === p.id).length}` : 'Remind'}</button>}
                      <button type="button" className={s.more} aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} the leads of ${p.name}`} onClick={() => setOpen(isOpen ? null : { id: p.id, why: null })}><ChevronDown aria-hidden="true" /></button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className={s.leads}>
                      <p className={s.leadsTitle}>
                        <b>{p.name}: {col ? `${leads.length} of ${plural(p.urgent.length, 'lead')}, ${col.label.toLowerCase()}` : plural(p.urgent.length, 'lead')}</b>
                        {col && <button type="button" onClick={() => setOpen({ id: p.id, why: null })}>Show all {p.urgent.length}</button>}
                      </p>
                      {leads.map(l => (
                        <div key={l.id} className={s.lead}>
                          <button type="button" className={s.name} onClick={() => onOpen(l.id)}>{leadTitle(l)}</button>
                          <UrgentWhy lead={l} today={today} now={now} />
                          <span className={s.value}>{l.expected_value_paise ? valueLabel(l.expected_value_paise) : ''}</span>
                          <span className={s.leadActs}>
                            <button type="button" className="boe-btn boe-btn-secondary" disabled={readOnly || !p.active} onClick={() => onRemind(l)}><BellRing aria-hidden="true" />Remind</button>
                            {canAssign && <button type="button" className="boe-btn boe-btn-secondary" onClick={() => onChange(l)}><UserRoundPen aria-hidden="true" />Change holder</button>}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ))}

        {held.length > 1 && (
          <div className={`${s.row} ${s.sum}`}>
            <div className={s.who}><b>Everyone</b></div>
            <div className={s.total}><b>{all.length}</b></div>
            {columns.map(c => <div key={c.key} className={s.cell}><b>{all.filter(l => l.problem === c.key).length}</b></div>)}
          </div>
        )}
      </div>}
    </section>
  )
}

/** Leads from ClickUp nobody has worked: counted here so they are not forgotten, and kept out of the table above. */
export function OldLeads({ people }: { people: TeamPersonRow[] }) {
  const held = people.filter(p => p.old > 0).sort((x, y) => y.old - x.old)
  if (held.length === 0) return null
  return (
    <section className={s.card} aria-labelledby="team-old">
      <h2 id="team-old">Old leads from ClickUp: {held.reduce((n, p) => n + p.old, 0).toLocaleString('en-IN')}</h2>
      <p className={s.sub}>Open leads nobody has worked in BOE One. They are kept out of the table above, and nothing is deleted.</p>
      <div className={s.old}>
        {held.map(p => <div key={p.id}><span className={b.avatar}>{initialsOf(p.name)}</span>{p.name}<b>{p.old.toLocaleString('en-IN')}</b></div>)}
      </div>
    </section>
  )
}
