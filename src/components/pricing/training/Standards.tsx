'use client'

// Pricing > Standards: the sizes BOE treats as standard (28 Nov 2026, owner approved the mock-up): chairs, beds, sofas, booth sofa by
// seating capacity, seat heights and the height of a dining table, in inches. A quotation line and a Training case can take a size from
// here when a person asks for it (standards.ts); a change never alters a line or case that already has its size. Reading is open to
// anyone who quotes; changing needs Create on Pricing. Every change is kept with its date, like the rates.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Info, Plus, Save, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { num, shortDate } from '@/lib/pricing/training/doc'
import { fetchAccess, fetchStandardHistory, fetchStandards, removeStandard, saveStandard, trainingKeys, type TrainingError } from '@/lib/pricing/training/api'
import { columns, GROUP_SUB, GROUP_TITLE, GROUPS, inches, seatHeight, sizeLine, sizesOf, type Standard } from '@/lib/pricing/standards'
import t from './training.module.css'

const full = (s: Pick<Standard, 'name' | 'detail'>) => (s.detail ? `${s.name}, ${s.detail}` : s.name)
const current = (s: Standard): string[] => sizesOf(s).map(v => (v === null ? '' : inches(v)))

/** `client` is for tests; the page uses the browser's own. */
export function Standards({ client }: { client?: ReturnType<typeof createClient> }) {
  const supabase = useMemo(() => client ?? createClient(), [client])
  const qc = useQueryClient()
  const access = useQuery({ queryKey: trainingKeys.access, queryFn: () => fetchAccess(supabase), retry: false })
  const list = useQuery({ queryKey: trainingKeys.standards, queryFn: () => fetchStandards(supabase), enabled: access.isSuccess, retry: false })
  const history = useQuery({ queryKey: trainingKeys.standardHistory, queryFn: () => fetchStandardHistory(supabase), enabled: access.isSuccess, retry: false })
  const [typed, setTyped] = useState<Record<string, string[]>>({})
  const [seats, setSeats] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const may = !!access.data?.create
  const rows = list.data ?? []

  // A row is changed when a box holds something other than what is saved; a box that is not a number above zero is named, not saved.
  const changes: { std: Standard; values: (number | null)[] }[] = []
  const wrong: string[] = []
  for (const s of rows) {
    const typedRow = typed[s.key]
    if (!typedRow) continue
    const was = current(s)
    if (typedRow.every((v, i) => (v ?? '').trim() === was[i])) continue
    const values = typedRow.map(v => (v.trim() === '' ? null : num(v)))
    if (typedRow.some((v, i) => v.trim() !== '' && (values[i] === null || values[i] === 0))) wrong.push(full(s))
    else changes.push({ std: s, values })
  }

  const refresh = () => Promise.all([trainingKeys.standards, trainingKeys.standardHistory].map(queryKey => qc.invalidateQueries({ queryKey })))
  async function run(work: () => Promise<unknown>) {
    setError(''); setDone(''); setBusy(true)
    try { await work() } catch (e) { setError((e as TrainingError)?.message || 'Something went wrong. Try again.') } finally { await refresh(); setBusy(false) }
  }
  const saveAll = () => {
    if (wrong.length) { setError(`A size for ${wrong.join(', ')} must be a number above zero.`); return }
    return run(async () => {
      for (const c of changes) await saveStandard(supabase, { key: c.std.key, a: c.values[0] ?? null, b: c.values[1] ?? null, c: c.values[2] ?? null })
      setDone(changes.length === 1 ? `${full(changes[0].std)} is saved.` : `${changes.length} standards saved.`)
      setTyped({})
    })
  }
  const addSeats = () => {
    const n = num(seats)
    if (n === null || !Number.isInteger(n) || n < 1 || n > 30) { setError('Give a number of seats from 1 to 30.'); return }
    if (rows.some(s => s.key === `booth_${n}`)) { setError(`${n} seats is already listed. Enter its length in the list.`); return }
    return run(async () => { await saveStandard(supabase, { key: null, seats: n }); setSeats('') })
  }

  if (list.isError || access.isError) {
    const e = (list.error ?? access.error) as TrainingError
    return <div className={t.wrap}><div className={`boe-callout ${e.kind === 'not_set_up' ? 'boe-callout-warning' : 'boe-callout-error'}`} role="alert">{e.kind === 'not_set_up' ? 'Standards are being set up: their database part has not been applied yet.' : e.message}</div></div>
  }

  const changed = new Set(changes.map(c => c.std.key))
  return (
    <div className={t.wrap}>
      <div className={t.head}>
        <div>
          <h1 className={t.h1}>Standards</h1>
          <p className={t.sub}>The sizes BOE treats as standard, in inches. When a line says only &ldquo;standard size&rdquo;, a quotation line and a Training case can take the numbers kept here, and the estimator then has a size it can read. Every change is kept with its date, and a change never alters a line that already has its size.</p>
        </div>
      </div>
      {error && <div className="boe-callout boe-callout-error" role="alert">{error}</div>}
      {done && <div className="boe-callout boe-callout-success" role="status">{done} It is kept in Every change below.</div>}
      {list.isSuccess && GROUPS.map(g => (
        <div key={g} className={t.card}>
          <div className={t.cardH}>{GROUP_TITLE[g]}</div>
          <p className={t.partNote}>{GROUP_SUB[g]}</p>
          {rows.filter(s => s.grp === g).map(s => {
            const cols = columns(s)
            const boxes = typed[s.key] ?? current(s)
            const sizes = sizesOf(s)
            const seat = seatHeight(s, rows)
            const hasSeat = s.grp === 'chairs'
            return (
              <div key={s.key} className={`${t.std}${changed.has(s.key) ? ` ${t.partChanged}` : ''}`}>
                <div className={t.partName}><b>{s.name}</b>{s.detail && <small>{s.detail}</small>}</div>
                {cols.map((c, i) => may
                  ? <label key={c} className={t.field}><span className="boe-input-label">{c} (in)</span>
                    <span className={t.rateBox}><input className="boe-input" inputMode="decimal" value={boxes[i] ?? ''} placeholder="–" aria-label={`${full(s)}, ${c.toLowerCase()} in inches`}
                      onChange={e => setTyped(x => ({ ...x, [s.key]: cols.map((_, k) => (k === i ? e.target.value : (x[s.key] ?? current(s))[k] ?? '')) }))} /><span>in</span></span></label>
                  : <span key={c}><span className="boe-input-label">{c}</span><br />{sizes[i] === null ? 'Not entered yet' : `${inches(sizes[i]!)} in`}</span>)}
                {Array.from({ length: 3 - cols.length }, (_, k) => <span key={`pad${k}`} />)}
                <span className={t.partSaved}>
                  {sizes.every(v => v === null)
                    ? <b>Not entered yet</b>
                    : <>Last saved {shortDate(s.updated_at)}{s.updated_by_name ? ` by ${s.updated_by_name}` : ''}</>}
                  {hasSeat && sizes.some(v => v !== null) && <> · {seat === null ? <b>seat height not entered in Heights yet</b> : `seat height ${inches(seat)} in, from Heights`}</>}
                </span>
                {may && !s.seeded ? <button type="button" className={t.iconBtn} disabled={busy} onClick={() => run(() => removeStandard(supabase, s.key))} aria-label={`Remove ${full(s)}`}><Trash2 size={16} aria-hidden /></button> : <span />}
              </div>
            )
          })}
          {may && g === 'booth' && (
            <div className={`${t.std} ${t.partAdd}`}>
              <label className={t.field}><span className="boe-input-label">Add a capacity</span><input className="boe-input" inputMode="numeric" value={seats} onChange={e => setSeats(e.target.value)} placeholder="Seats, e.g. 10" onKeyDown={e => { if (e.key === 'Enter') void addSeats() }} /></label>
              <span /><span /><span /><span />
              <button type="button" className="boe-btn boe-btn-primary" disabled={busy} onClick={addSeats}><Plus size={16} aria-hidden /> Add</button>
            </div>
          )}
        </div>
      ))}
      {history.isSuccess && history.data.length > 0 && (
        <div className={t.card}>
          <div className={t.cardH}>Every change</div>
          <div className={t.cardB}>
            <div>{history.data.slice(0, 40).map(h => (
              <div key={h.id} className={t.msg}><span><b>{h.name}</b> {sizeLine([h.a, h.b, h.c].filter((v): v is number => v !== null))} in <span className={t.muted}>from {shortDate(h.set_at)}{h.set_by_name ? `, set by ${h.set_by_name}` : ''}</span></span></div>
            ))}</div>
          </div>
        </div>
      )}
      {access.data && !may && <div className="boe-callout boe-callout-info">You can read the standards. To change them, ask an admin for Create on Pricing.</div>}
      {may && (changes.length > 0 || wrong.length > 0) && (
        <div className={t.bar} role="region" aria-label="Standards to save">
          <b className={t.barH}><Info size={16} aria-hidden /> {changes.length + wrong.length === 1 ? '1 standard changed' : `${changes.length + wrong.length} standards changed`}</b>
          <div className={t.barList}>{changes.map(c => <div key={c.std.key}><b>{full(c.std)}</b> {sizesOf(c.std).every(v => v === null) ? 'new' : `${sizeLine(sizesOf(c.std).filter((v): v is number => v !== null))} in`} → {c.values.every(v => v === null) ? 'cleared' : `${sizeLine(c.values.filter((v): v is number => v !== null))} in`}</div>)}</div>
          <span className={t.muted}>Lines and cases that already have their size keep it. A new line or case takes the size when someone chooses this standard.</span>
          <div className={t.barActs}>
            <button type="button" className="boe-btn boe-btn-secondary" disabled={busy} onClick={() => setTyped({})}>Cancel</button>
            <button type="button" className="boe-btn boe-btn-primary" disabled={busy} onClick={saveAll}><Save size={16} aria-hidden /> {busy ? 'Saving…' : changes.length > 1 ? `Save ${changes.length} standards` : 'Save standard'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
