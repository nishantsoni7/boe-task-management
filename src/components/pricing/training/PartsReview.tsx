'use client'

// Pricing > Training: "Check the old cases" (owner, 6 Dec 2026). The cases taught before a row could be named typed cane six
// ways and finish three, and none says what kind of product it is. This lists each such case with what its name and rows look
// like; a person confirms or corrects, one case at a time. Confirming only names things (pricing_training_tag, 20270917000000):
// no price moves and a submitted case stays submitted. Nothing here is decided by the screen alone.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { fetchPartsReview, photoUrl, tagCase, trainingKeys, type TrainingError } from '@/lib/pricing/training/api'
import { PARTS, PART_LABEL, PRODUCT_KINDS, toCheck, type ReviewLine, type ToCheck } from '@/lib/pricing/training/parts'
import t from './training.module.css'

/** "1.5 sq ft × ₹350 = ₹525", or just the amount when the row was typed as one. */
const rowSum = (l: ReviewLine) => (l.quantity !== null && l.rate !== null ? `${Number(l.quantity)}${l.unit ? ` ${l.unit}` : ''} × ${formatINR(Number(l.rate))} = ` : '') + formatINR(Number(l.amount))

export function PartsReview() {
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()
  // Before its database part is applied this read fails; the section is then simply not shown.
  const review = useQuery({ queryKey: trainingKeys.partsReview, queryFn: () => fetchPartsReview(supabase), retry: false })
  const [open, setOpen] = useState(false)
  // Only what the person changed from the suggestion, by `${case id}:kind` or `${case id}:${row position}`.
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const list = useMemo(() => toCheck(review.data ?? []), [review.data])
  if (list.length === 0) return null

  const pick = (key: string, value: string) => setPicked(p => ({ ...p, [key]: value }))
  async function confirm(x: ToCheck) {
    const kind = x.needsKind ? picked[`${x.c.id}:kind`] ?? x.kindGuess : ''
    if (x.needsKind && !kind) { setError(`Choose the kind of product for #${x.c.case_no} first.`); return }
    setError(''); setBusy(x.c.id)
    try {
      await tagCase(supabase, x.c.id, kind || null, Object.fromEntries(x.rows.map(r => [r.line.position, picked[`${x.c.id}:${r.line.position}`] ?? r.guess])))
      await qc.invalidateQueries({ queryKey: trainingKeys.partsReview })
      await qc.invalidateQueries({ queryKey: trainingKeys.one(x.c.id) })
    } catch (e) { setError((e as TrainingError)?.message || 'Something went wrong. Try again.') } finally { setBusy('') }
  }

  return (
    <section className={t.card} aria-label="Check the old cases">
      <div className={t.cardH}>
        <span>Check the old cases <span className={t.muted}>· {list.length} to check</span></span>
        <button type="button" className="boe-btn boe-btn-secondary" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Check them'}</button>
      </div>
      {!open && <div className={t.cardB}><p className={t.muted} style={{ margin: 0 }}>These cases were taught before a row could be named. Say which rows are cane weaving, wood finish or metal finish, and what kind of product each case is. Only the names change: every price stays as taught and every case stays submitted.</p></div>}
      {open && <>
        {error && <div className={t.cardB}><div className="boe-callout boe-callout-error" role="alert">{error}</div></div>}
        {list.map(x => (
          <div key={x.c.id} className={t.oldCase}>
            <div className={t.nameCell}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a stored product photo, shown as it is */}
              {x.c.image_path ? <img className={t.thumbLg} src={photoUrl(supabase, x.c.image_path)} alt="" loading="lazy" /> : <span className={t.thumbLg} aria-hidden />}
              <div style={{ minWidth: 0 }}>
                <Link href={`/pricing/training/${x.c.id}`} className={t.name}>{x.c.name}</Link>
                <div className={t.muted}>#{x.c.case_no}</div>
              </div>
            </div>
            {x.needsKind && <label className={t.oldRow}><span>Kind of product{x.kindGuess ? <span className={t.muted}> · read from the name</span> : ''}</span>
              <select className="boe-input" value={picked[`${x.c.id}:kind`] ?? x.kindGuess} onChange={e => pick(`${x.c.id}:kind`, e.target.value)}>
                <option value="">Choose…</option>
                {PRODUCT_KINDS.map(k => <option key={k.type} value={k.type}>{k.label}</option>)}
              </select></label>}
            {x.rows.map(r => (
              <label key={r.line.position} className={t.oldRow}><span><b>{r.line.element}</b>{r.line.material ? ` · ${r.line.material}` : ''} <span className={t.muted}>{rowSum(r.line)}</span></span>
                <select className="boe-input" aria-label={`What ${r.line.element} is`} value={picked[`${x.c.id}:${r.line.position}`] ?? r.guess} onChange={e => pick(`${x.c.id}:${r.line.position}`, e.target.value)}>
                  {PARTS.map(p => <option key={p} value={p}>{PART_LABEL[p]}</option>)}
                  <option value="none">None of these</option>
                </select></label>
            ))}
            <div className={t.row}><button type="button" className="boe-btn boe-btn-primary" disabled={busy !== ''} onClick={() => confirm(x)}>{busy === x.c.id ? 'Saving…' : 'Confirm'}</button><span className={t.muted}>No price changes.</span></div>
          </div>
        ))}
      </>}
    </section>
  )
}
