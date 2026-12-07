'use client'

// Pricing > Training: what Training wants to know (owner, 6 Dec 2026). Fixed rules (ask.ts) read each taught product and list
// what it leaves unsaid: no size, cane as one amount, a metal frame not weighed, no wood named, a row called "Other". On the
// Training page this is "Questions waiting", over every product; on a product's own page it is that product's questions.
// A question never blocks a submit. An answer fills a blank or is remembered; it never moves a price by itself. Only cane
// turned into square feet at the Rates price changes one, and that is shown old against new and pressed by the person.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { answerCase, clearAnswer, fetchCase, fetchPartRates, fetchPartsReview, fetchQuestions, fetchWoods, photoUrl, trainingKeys, type TrainingError } from '@/lib/pricing/training/api'
import { DIM_LABEL, answered, buildAnswer, caneWorked, changeCane, skipAnswer, waiting, type Ask, type Built, type CaneWorked, type Typed } from '@/lib/pricing/training/ask'
import type { ReviewCase } from '@/lib/pricing/training/parts'
import t from './training.module.css'

/** `client` is for tests; the screen uses the signed-in browser client. */
export function Questions({ caseId, client }: { caseId?: string; client?: ReturnType<typeof createClient> }) {
  const supabase = useMemo(() => client ?? createClient(), [client])
  const qc = useQueryClient()
  // Before its database part is applied this read carries no answers, so nothing is asked and the section is not shown.
  const review = useQuery({ queryKey: trainingKeys.partsReview, queryFn: () => fetchPartsReview(supabase), retry: false })
  const rates = useQuery({ queryKey: trainingKeys.partRates, queryFn: () => fetchPartRates(supabase), retry: false })
  const woods = useQuery({ queryKey: trainingKeys.woods, queryFn: () => fetchWoods(supabase), retry: false })
  // The admin's list: which built-in questions are off, and his own. Before 20270919000000 is applied it fails: every built-in is then asked.
  const setup = useQuery({ queryKey: trainingKeys.questions, queryFn: () => fetchQuestions(supabase), retry: false })
  const [open, setOpen] = useState(!!caseId)
  // What is being typed, by `${case id}:${question key}`.
  const [typed, setTyped] = useState<Record<string, Typed>>({})
  const [cane, setCane] = useState<{ id: string; w: CaneWorked } | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const [notice, setNotice] = useState('')
  const all = useMemo(() => waiting(review.data ?? [], setup.data ?? []), [review.data, setup.data])
  const list = caseId ? all.filter(x => x.c.id === caseId) : all
  const mine = caseId ? (review.data ?? []).find(c => c.id === caseId) : undefined
  const done = mine ? answered(mine) : []
  if (list.length === 0 && done.length === 0) return null

  const caneRate = rates.data?.find(r => r.key === 'cane')?.rate ?? null
  const count = list.reduce((n, x) => n + x.asks.length, 0)
  const set = (id: string, patch: Typed) => { setTyped(v => ({ ...v, [id]: { ...v[id], ...patch } })); if (cane?.id === id) setCane(null) }
  const fail = (id: string, e: unknown) => setError({ id, text: (e as TrainingError)?.message || 'Something went wrong. Try again.' })

  async function run(id: string, c: ReviewCase, work: () => Promise<string>) {
    setError(null); setNotice(''); setBusy(id)
    try {
      const said = await work()
      setCane(null)
      await qc.invalidateQueries({ queryKey: trainingKeys.partsReview })
      await qc.invalidateQueries({ queryKey: trainingKeys.one(c.id) })
      await qc.invalidateQueries({ queryKey: trainingKeys.list })
      setNotice(said)
    } catch (e) { fail(id, e) } finally { setBusy('') }
  }
  const keep = (id: string, c: ReviewCase, q: Ask, built: Built | string) => {
    if (typeof built === 'string') { setError({ id, text: built }); return }
    void run(id, c, async () => { await answerCase(supabase, c.id, q.key, built.value, built.facts); return `Saved for #${c.case_no}. No price changed.` })
  }
  // Cane: work the row out at the Rates price first, so the person sees old against new before anything is saved.
  async function workCane(id: string, c: ReviewCase, q: Ask) {
    const v = typed[id] ?? {}
    const checked = buildAnswer(q, v)
    if (typeof checked === 'string') { setError({ id, text: checked }); return }
    if (caneRate === null) { keep(id, c, q, checked); return }
    setError(null); setBusy(id)
    try {
      const w = caneWorked(await fetchCase(supabase, c.id), q, v, Number(caneRate))
      if (!w) throw new Error('This product has changed since the question was asked. Open it and check its cane row.')
      setCane({ id, w })
    } catch (e) { fail(id, e) } finally { setBusy('') }
  }

  const box = (id: string, field: keyof Typed, label: string, wide = false, listId?: string, width = wide ? 260 : 110) => (
    <input className="boe-input" style={{ width }} aria-label={label} placeholder={label} inputMode={wide ? undefined : 'decimal'} list={listId}
      value={typed[id]?.[field] ?? ''} onChange={e => set(id, { [field]: e.target.value })} />
  )

  function one(c: ReviewCase, q: Ask) {
    const id = `${c.id}:${q.key}`
    const v = typed[id] ?? {}
    const w = cane?.id === id ? cane.w : null
    const off = busy !== ''
    return (
      <div key={q.key} className={t.question}>
        <div><b>{q.text}</b><div className={t.muted}>{q.why}</div></div>
        <div className={t.row}>
          {q.type === 'size' && (q.missing ?? []).map(d => <span key={d}>{box(id, d, `${DIM_LABEL[d]} (in)`)}</span>)}
          {q.type === 'cane' && <>{box(id, 'width_in', 'Cane width (in)', false, undefined, 130)}<span className={t.muted}>×</span>{box(id, 'height_in', 'Cane height (in)', false, undefined, 130)}<span className={t.muted}>or</span>{box(id, 'sqft', 'Sq ft')}</>}
          {q.type === 'frame' && <>{box(id, 'kg', 'Weight')}<span className={t.muted}>kg</span></>}
          {q.type === 'wood' && <>{box(id, 'text', 'The wood', true, 'training-ask-woods')}</>}
          {(q.type === 'what' || q.type === 'usual') && <>{(q.chips ?? []).map(chip => <button key={chip} type="button" className={t.chip} disabled={off} onClick={() => keep(id, c, q, buildAnswer(q, { text: chip }))}>{chip}</button>)}{box(id, 'text', q.type === 'usual' ? 'Where it is priced' : q.chips?.length ? 'Something else' : 'What it covers', true)}</>}
          {q.type === 'material' && box(id, 'text', 'What it is made of', true)}
          {(q.type === 'pct' || q.type === 'amount') && box(id, 'text', 'The reason', true)}
          {q.type === 'own' && (q.chips ? q.chips.map(chip => <button key={chip} type="button" className={t.chip} disabled={off} onClick={() => keep(id, c, q, buildAnswer(q, { text: chip }))}>{chip}</button>)
            : q.own?.answer === 'number' ? <>{box(id, 'text', 'Number')}{q.own.unit && <span className={t.muted}>{q.own.unit}</span>}</> : box(id, 'text', 'Your answer', true))}
        </div>
        {w && <div className="boe-callout boe-callout-info" role="status"><div>
          <span className="boe-callout-title">{w.sqft} sq ft × {formatINR(Number(caneRate))} from Rates = {formatINR(w.rowAfter)}. This product has {formatINR(w.rowBefore)}.</span>
          <p style={{ margin: '4px 0 8px' }}>Keeping {formatINR(w.rowBefore)} changes nothing and remembers the size. Changing it puts this row at {formatINR(w.rowAfter)}, and the product&apos;s price goes from {formatINR(w.before)} to {formatINR(w.after)}{c.status === 'submitted' ? ', submitted again straight away' : ''}.</p>
          <div className={t.row}>
            <button type="button" className="boe-btn boe-btn-primary" disabled={off} onClick={() => keep(id, c, q, buildAnswer(q, v))}>Keep {formatINR(w.rowBefore)}</button>
            <button type="button" className="boe-btn boe-btn-secondary" disabled={off} onClick={() => void run(id, c, async () => { const r = await changeCane(supabase, c.id, q, v, Number(caneRate)); return `#${c.case_no}: cane now by the square foot. Price ${formatINR(r.before)} → ${formatINR(r.after)}.` })}>Change to {formatINR(w.rowAfter)}</button>
          </div>
        </div></div>}
        {error?.id === id && <div className="boe-callout boe-callout-error" role="alert">{error.text}</div>}
        {!w && <div className={t.row}>
          {q.type === 'cane'
            ? <button type="button" className="boe-btn boe-btn-primary" disabled={off} onClick={() => void workCane(id, c, q)}>{busy === id ? 'Working…' : caneRate === null ? 'Save answer' : 'Work it out'}</button>
            : !(q.type === 'own' && q.chips) && <button type="button" className="boe-btn boe-btn-primary" disabled={off} onClick={() => keep(id, c, q, buildAnswer(q, v))}>{busy === id ? 'Saving…' : 'Save answer'}</button>}
          <button type="button" className="boe-btn boe-btn-secondary" disabled={off} onClick={() => keep(id, c, q, skipAnswer(q))}>Not needed for this product</button>
        </div>}
      </div>
    )
  }

  const title = caseId ? 'What Training wants to know' : 'Questions waiting'
  return (
    <section className={t.card} aria-label={title}>
      <div className={t.cardH}>
        <span>{title} <span className={t.muted}>· {caseId ? (count ? `${count} to answer` : 'all answered') : `${count} on ${list.length} product${list.length === 1 ? '' : 's'}`}</span></span>
        {!caseId && <button type="button" className="boe-btn boe-btn-secondary" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Answer them'}</button>}
      </div>
      {!open && <div className={t.cardB}><p className={t.muted} style={{ margin: 0 }}>Things these products leave unsaid: a size, the wood, how big the cane is, what a row called &quot;Other&quot; covers. Each answer makes the next price easier to work out. No price changes unless you press a button that says so, and every product stays submitted.</p></div>}
      {open && <>
        <datalist id="training-ask-woods">{(woods.data ?? []).map(w => <option key={w.name} value={w.name} />)}</datalist>
        {notice && <div className={t.cardB}><div className="boe-callout boe-callout-success" role="status">{notice}</div></div>}
        {list.map(x => (
          <div key={x.c.id} className={t.oldCase}>
            {!caseId && <div className={t.nameCell}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a stored product photo, shown as it is */}
              {x.c.image_path ? <img className={t.thumbLg} src={photoUrl(supabase, x.c.image_path)} alt="" loading="lazy" /> : <span className={t.thumbLg} aria-hidden />}
              <div style={{ minWidth: 0 }}>
                <Link href={`/pricing/training/${x.c.id}`} className={t.name}>{x.c.name}</Link>
                <div className={t.muted}>#{x.c.case_no}</div>
              </div>
            </div>}
            {x.asks.map(q => one(x.c, q))}
          </div>
        ))}
        {done.length > 0 && <div className={t.oldCase}>
          <div className={t.muted}>Already answered</div>
          {done.map(d => <div key={d.key} className={t.row} style={{ fontSize: 13.5 }}><span>{d.q} <b>{d.a}</b></span>
            {/* A typed size, wood or material is on the product now and is changed there, so those have no button. */}
            {error?.id === `${mine?.id}:${d.key}` && <span className="boe-callout boe-callout-error" role="alert">{error.text}</span>}
            {d.again && mine && <button type="button" className="boe-btn boe-btn-secondary" disabled={busy !== ''} aria-label={`Ask again: ${d.q}`} onClick={() => void run(`${mine.id}:${d.key}`, mine, async () => { await clearAnswer(supabase, mine.id, d.key); return 'That answer is forgotten. The question is asked again.' })}>Ask again</button>}</div>)}
        </div>}
      </>}
    </section>
  )
}
