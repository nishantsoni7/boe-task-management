'use client'

// Pricing > Training, on a product's page (owner, 7 Dec 2026, piece 3 part 1): a notice when the product being typed looks like
// one that is already taught, and the list of related products with their prices. Rules in related.ts. It only shows: the
// notice never blocks a save, and nothing here changes a product. Merging the same product taught twice is TaughtTwice.tsx;
// a pair an admin called "Not the same" there is no longer named by the notice.

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { fetchMergeState, fetchPartsReview, photoUrl, trainingKeys } from '@/lib/pricing/training/api'
import { num } from '@/lib/pricing/training/doc'
import { decidedPairs, relatedTo, sameAs, sizeText, taughtTotal } from '@/lib/pricing/training/related'
import t from './training.module.css'

type Props = {
  /** The saved product; none while a new one is being typed. */
  caseId?: string
  /** What the form holds now, so the notice follows the typing. */
  name: string; family: string; size: { width_in: string; depth_in: string; height_in: string }
  /** Inside a quotation the notice names the product without a link (a link would leave the quotation), and the list is left out. */
  embedded?: boolean
  /** For tests; the screen uses the signed-in browser client. */
  client?: ReturnType<typeof createClient>
}

export function Related({ caseId, name, family, size, embedded, client }: Props) {
  const supabase = useMemo(() => client ?? createClient(), [client])
  const review = useQuery({ queryKey: trainingKeys.partsReview, queryFn: () => fetchPartsReview(supabase), retry: false })
  const cases = useMemo(() => review.data ?? [], [review.data])
  // If this read fails (or its database part is not applied yet) no pair is decided, and the notice shows as before.
  const merges = useQuery({ queryKey: trainingKeys.merges, queryFn: () => fetchMergeState(supabase), retry: false })
  const notSame = useMemo(() => decidedPairs(merges.data?.not_same ?? []), [merges.data])
  const same = useMemo(() => (name.trim() ? sameAs({ id: caseId, name, family, width_in: num(size.width_in), depth_in: num(size.depth_in), height_in: num(size.height_in) }, cases, notSame) : []),
    [caseId, name, family, size.width_in, size.depth_in, size.height_in, cases, notSame])
  const mine = caseId ? cases.find(c => c.id === caseId) : undefined
  const related = useMemo(() => (mine && !embedded ? relatedTo(mine, cases, notSame) : []), [mine, embedded, cases, notSame])
  if (same.length === 0 && related.length === 0) return null

  return (
    <>
      {same.length > 0 && <div className="boe-callout boe-callout-warning" role="status"><div>
        <span className="boe-callout-title">This looks like a product that is already taught.</span>
        <p style={{ margin: '4px 0 0' }}>
          {same.map((c, i) => <span key={c.id}>{i > 0 && ', '}{embedded ? <b>#{c.case_no} {c.name}</b> : <Link href={`/pricing/training/${c.id}`}>#{c.case_no} {c.name}</Link>} ({formatINR(taughtTotal(c))}{c.status === 'submitted' ? '' : ', draft'})</span>)}.
          {' '}If it is the same product, change that one instead of teaching it twice. If it is a different one, carry on.
        </p>
      </div></div>}
      {related.length > 0 && <section className={t.card} aria-label="Related products">
        <div className={t.cardH}><span>Related products <span className={t.muted}>· {related.length}</span></span></div>
        {related.map(({ c, why }) => (
          <div key={c.id} className={`${t.oldCase} ${t.head}`}>
            <div className={t.nameCell}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a stored product photo, shown as it is */}
              {c.image_path ? <img className={t.thumbLg} src={photoUrl(supabase, c.image_path)} alt="" loading="lazy" /> : <span className={t.thumbLg} aria-hidden />}
              <div style={{ minWidth: 0 }}>
                <Link href={`/pricing/training/${c.id}`} className={t.name}>{c.name}</Link>
                <div className={t.muted}>#{c.case_no} · {why}{sizeText(c) ? ` · ${sizeText(c)}` : ''}{c.status === 'submitted' ? '' : ' · draft'}</div>
              </div>
            </div>
            <b>{formatINR(taughtTotal(c))}</b>
          </div>
        ))}
      </section>}
    </>
  )
}
