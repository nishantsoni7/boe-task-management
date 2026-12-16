// Find an order that is not on the pending sheet (owner, 16 Dec 2026): Confirmed
// Orders and Old Orders ClickUp, by number or client, through
// dispatch_plan_find_orders (planners only). Adding one puts it in Waiting.

import { useEffect, useState } from 'react'
import { addedLinesOf, agentOf, money, type Found } from '@/lib/orders/dispatchPlan/model'
import s from './dispatchPlan.module.css'

type Search = (q: string) => Promise<{ ok: true; found: Found[] } | { ok: false; error: string }>
type Has = (no: string) => 'sheet' | 'added' | null

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const SOURCE = { confirmed: 'Confirmed', clickup: 'Old order' } as const

/** Why a found order cannot be added, or null when it can. */
export function whyNot(f: Found, has: Has): string | null {
  const h = has(f.no)
  if (h === 'sheet') return 'On the sheet'
  if (h === 'added') return 'Added'
  if (f.source === 'clickup' && f.state !== 'saved') return 'Products not saved'
  if (/^dispatched$/i.test(f.status.trim())) return 'Dispatched'
  if (!addedLinesOf(f).length) return 'Nothing left to pack'
  return null
}

export function FindResults({ found, has, onAdd }: { found: Found[]; has: Has; onAdd: (f: Found) => void }) {
  if (!found.length) return <span className={s.mut}>No Confirmed Order or Old Order matches.</span>
  return (
    <div className={s.box} style={{ maxHeight: 380 }}>
      {found.map(f => {
        const lines = addedLinesOf(f), no = whyNot(f, has)
        const value = lines.reduce((t, l) => t + l.ordered * l.rate, 0)
        return (
          <div key={`${f.source}${f.no}${f.client}`} className={`${s.pick} ${s.foundRow}`}>
            <b>{f.no}</b>
            <span style={{ minWidth: 0 }}>
              <span className={s.el} style={{ display: 'block' }}>{f.client || 'No client name'}</span>
              <span className={`${s.s13} ${s.mut} ${s.el}`} style={{ display: 'block' }}>
                {SOURCE[f.source]}{f.agent ? ` · ${agentOf(f.agent)}` : ''}{f.status ? ` · ${f.status}` : ''}{lines.length ? ` · ${many(lines.length, 'item')} left` : ''}
              </span>
            </span>
            <span className={`${s.n} ${s.s13}`}>{lines.length ? money(value) : ''}</span>
            {no
              ? <span className={`${s.s13} ${s.mut} ${s.n}`}>{no}</span>
              : <button type="button" className={s.add} onClick={() => onAdd(f)} aria-label={`Add ${f.no} ${f.client}`}>Add</button>}
          </div>
        )
      })}
    </div>
  )
}

export function FindDialog({ search, has, onAdd, onClose }: { search: Search; has: Has; onAdd: (f: Found) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  // The answer for one search; an answer for an older search is not shown.
  const [res, setRes] = useState<{ q: string; found?: Found[]; error?: string } | null>(null)
  const t = q.trim()

  useEffect(() => {
    if (!t) return
    let live = true
    const h = setTimeout(() => {
      void search(t).then(r => { if (live) setRes(r.ok ? { q: t, found: r.found } : { q: t, error: r.error }) })
    }, 300)
    return () => { live = false; clearTimeout(h) }
  }, [t, search])

  const now = res && res.q === t ? res : null
  return (<>
    <h3>Find an order not on the sheet</h3>
    <span className={`${s.s13} ${s.mut}`}>
      Search Confirmed Orders and Old Orders ClickUp by order number or client. An order you add goes to Waiting, marked “not on the sheet”, with the pieces not yet dispatched.
    </span>
    <input className={s.find} style={{ height: 38 }} placeholder="Order number or client" value={q} onChange={e => setQ(e.target.value)} aria-label="Order number or client" autoFocus maxLength={60} />
    {!t ? null : !now ? <span className={s.mut}>Searching…</span>
      : now.error ? <div className={`${s.notice} ${s.bad}`} role="alert">{now.error}</div>
      : <FindResults found={now.found ?? []} has={has} onAdd={onAdd} />}
    <span className={`${s.s13} ${s.mut}`}>Packing is counted only from the sheet, so Track shows these orders as “packing not known” until Operations’ sheet lists them. Then the sheet takes over.</span>
    <div className={s.dlgFoot}>
      <button type="button" className={s.btn} onClick={onClose}>Done</button>
    </div>
  </>)
}
