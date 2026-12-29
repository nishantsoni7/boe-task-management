'use client'

// The prompt on a PI draft and on a Confirmed Order: what is packed how, and the way to fill it.
// It takes its own read and draws nothing when the reader may not see the lines.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { lineDone, packagingSummary } from '@/lib/orders/packaging'
import { packagingKey, readPackaging } from './api'
import { KindPill } from './parts'
import s from './packaging.module.css'

export function PackagingCard({ submissionId }: { submissionId: string }) {
  const q = useQuery({ queryKey: packagingKey(submissionId), queryFn: () => readPackaging(submissionId), retry: false })
  const [later, setLater] = useState(false)
  const data = q.data
  if (!data?.lines?.length) return null

  const sum = packagingSummary(data.lines)
  const done = data.lines.filter(lineDone).length
  const notCharged = data.lines.filter(l => l.carton_charged === false).length
  const complete = done === data.lines.length
  const href = `/orders/packaging/${submissionId}`

  return (
    <section className={s.card} aria-label="Packaging">
      <strong>Packaging</strong>
      <KindPill kind={sum.kind} />
      <span className={s.muted}>{done} of {data.lines.length} products filled</span>
      {notCharged > 0 && <span className={`${s.pill} ${s.risk}`}>{notCharged} carton not charged</span>}
      {!complete && !later && data.can_edit && <span>Choose BCF (bubble + foam + corrugate) or Carton for each product.</span>}
      <span className={s.grow} />
      {data.can_edit && (
        <Link className={`boe-btn ${complete || later ? 'boe-btn-ghost' : 'boe-btn-primary'}`} href={`${href}/fill`}>
          {complete ? 'Edit packaging' : 'Fill packaging'}
        </Link>
      )}
      {data.can_edit && !complete && !later && <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setLater(true)}>Not decided yet</button>}
      <Link className="boe-btn boe-btn-ghost" href={href}>View list</Link>
    </section>
  )
}
