'use client'

// Pricing > Training, the same product taught twice (owner, 6 and 7 Dec 2026, piece 3 part 2; 20270921000000).
// TaughtTwice: on the Training list, for an admin: every two products that look like one (rules in related.ts), side by side.
// He picks which one stays; the other is hidden, never deleted, and nothing is copied or re-priced. "Not the same" is final.
// MergedNote: on a product's page: what was merged into it, or, on a hidden entry, where it went and the way back.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { shortDate } from '@/lib/pricing/training/doc'
import { fetchMergeState, fetchPartsReview, mergeCases, notSameCases, photoUrl, trainingKeys, unmergeCase, type CaseRow, type TrainingError } from '@/lib/pricing/training/api'
import type { ReviewCase } from '@/lib/pricing/training/parts'
import { decidedPairs, samePairs, sizeText, taughtTotal } from '@/lib/pricing/training/related'
import t from './training.module.css'

/** For tests; the screen uses the signed-in browser client. */
type Client = ReturnType<typeof createClient>
/** What is waiting for a yes on one pair: keep one (the other is hidden), or with no `keep` a final "Not the same". */
type Ask = { a: ReviewCase; b: ReviewCase; keep?: ReviewCase }
// Every Training read is under this key, and a merge moves the list, the estimator's cases and the picker at once.
const ALL = ['pricing', 'training'] as const

export function TaughtTwice({ rows, client }: { /** The Training list, for who taught each product and when. */ rows: readonly CaseRow[]; client?: Client }) {
  const supabase = useMemo(() => client ?? createClient(), [client])
  const qc = useQueryClient()
  const review = useQuery({ queryKey: trainingKeys.partsReview, queryFn: () => fetchPartsReview(supabase), retry: false })
  const merges = useQuery({ queryKey: trainingKeys.merges, queryFn: () => fetchMergeState(supabase), retry: false })
  const [ask, setAsk] = useState<Ask | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Without the decided pairs nothing is offered: a pair already called "Not the same" must never come back.
  const pairs = useMemo(() => (review.data && merges.data ? samePairs(review.data, decidedPairs(merges.data.not_same)) : []), [review.data, merges.data])
  if (pairs.length === 0) return null

  async function decide() {
    if (!ask) return
    setError(''); setBusy(true)
    try {
      if (ask.keep) await mergeCases(supabase, ask.keep.id, (ask.keep.id === ask.a.id ? ask.b : ask.a).id)
      else await notSameCases(supabase, ask.a.id, ask.b.id)
      setAsk(null)
      await qc.invalidateQueries({ queryKey: ALL })
    } catch (e) { setError((e as TrainingError).message || 'Something went wrong. Try again.') } finally { setBusy(false) }
  }

  return (
    <section className={t.card} aria-label="Taught twice?">
      <div className={t.cardH}><span>Taught twice? <span className={t.muted}>· {pairs.length}</span></span></div>
      <div className={t.cardB}>
        <p className={t.muted} style={{ margin: 0 }}>These look like one product taught two times. Keep one and the other is hidden: nothing is deleted, no price changes, and you can undo it.</p>
        {error && <div className="boe-callout boe-callout-error" role="alert">{error}</div>}
      </div>
      {pairs.map(([a, b]) => {
        const mine = ask && ask.a.id === a.id && ask.b.id === b.id ? ask : null
        const hide = mine?.keep ? (mine.keep.id === a.id ? b : a) : null
        return (
          <div key={`${a.id}|${b.id}`} className={t.oldCase} role="group" aria-label={`#${a.case_no} and #${b.case_no}`}>
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
              {[a, b].map(c => {
                const r = rows.find(x => x.id === c.id)
                return (
                  <div key={c.id} style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
                    <div className={t.nameCell}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- a stored product photo, shown as it is */}
                      {c.image_path ? <img className={t.thumbLg} src={photoUrl(supabase, c.image_path)} alt="" loading="lazy" /> : <span className={t.thumbLg} aria-hidden />}
                      <div style={{ minWidth: 0 }}>
                        <Link href={`/pricing/training/${c.id}`} className={t.name}>{c.name}</Link>
                        <div className={t.muted}>#{c.case_no}{sizeText(c) ? ` · ${sizeText(c)}` : ''}{c.status === 'submitted' ? '' : ' · draft'}</div>
                        <div><b>{formatINR(taughtTotal(c))}</b></div>
                        {r && <div className={t.muted}>Taught by {r.created_by_name ?? 'someone'} · {shortDate(r.created_at)}</div>}
                      </div>
                    </div>
                    {!mine && <button type="button" className="boe-btn boe-btn-secondary" style={{ justifySelf: 'start' }} disabled={busy} aria-label={`Keep #${c.case_no}`} onClick={() => { setError(''); setAsk({ a, b, keep: c }) }}>Keep this one</button>}
                  </div>
                )
              })}
            </div>
            {mine ? (
              <div className={t.row}>
                <span role="status">{mine.keep && hide
                  ? `Keep #${mine.keep.case_no} and hide #${hide.case_no}? #${hide.case_no} leaves this list, the estimator and the quotation picker. You can undo it later.`
                  : `Never ask about #${a.case_no} and #${b.case_no} again? This cannot be changed later.`}</span>
                <button type="button" className="boe-btn boe-btn-primary" disabled={busy} onClick={decide}>{busy ? 'Saving…' : mine.keep ? 'Yes, merge' : 'Yes, not the same'}</button>
                <button type="button" className="boe-btn boe-btn-secondary" disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
              </div>
            ) : <button type="button" className="boe-btn boe-btn-text" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => { setError(''); setAsk({ a, b }) }}>Not the same</button>}
          </div>
        )
      })}
    </section>
  )
}

export function MergedNote({ id, admin, client }: { id: string; /** Only an admin undoes a merge. */ admin: boolean; client?: Client }) {
  const supabase = useMemo(() => client ?? createClient(), [client])
  const qc = useQueryClient()
  const merges = useQuery({ queryKey: trainingKeys.merges, queryFn: () => fetchMergeState(supabase), retry: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const me = merges.data?.merged.find(m => m.id === id)
  const from = merges.data?.merged.filter(m => m.into === id) ?? []
  if (!me && from.length === 0) return null

  async function undo() {
    setError(''); setBusy(true)
    try { await unmergeCase(supabase, id); await qc.invalidateQueries({ queryKey: ALL }) }
    catch (e) { setError((e as TrainingError).message || 'Something went wrong. Try again.') } finally { setBusy(false) }
  }

  return (
    <>
      {me && <div className="boe-callout boe-callout-warning" role="status"><div>
        <span className="boe-callout-title">This entry was merged into <Link href={`/pricing/training/${me.into}`}>#{me.into_no} {me.into_name}</Link>.</span>
        <p style={{ margin: '4px 0 8px' }}>Merged on {shortDate(me.at)}{me.by_name ? ` by ${me.by_name}` : ''}. It is kept whole, but it is not used for any price and cannot be changed while it is merged.</p>
        {admin && <button type="button" className="boe-btn boe-btn-secondary" disabled={busy} onClick={undo}>{busy ? 'Undoing…' : 'Undo merge'}</button>}
        {error && <p role="alert" style={{ margin: '8px 0 0' }}>{error}</p>}
      </div></div>}
      {from.length > 0 && <div className="boe-callout boe-callout-info" role="status"><span>
        Merged from{' '}
        {from.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link href={`/pricing/training/${m.id}`}>#{m.case_no} {m.name}</Link></span>)}
        . {from.length === 1 ? 'That entry is' : 'Those entries are'} hidden, not deleted: open one to undo the merge.
      </span></div>}
    </>
  )
}
