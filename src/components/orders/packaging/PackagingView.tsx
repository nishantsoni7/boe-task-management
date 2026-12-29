'use client'

// One order for the packaging team: cartons first, then BCF, then what Sales has not chosen.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { BCF_MEANS, orderTitle, packagingSummary, type Packaging } from '@/lib/orders/packaging'
import { packagingKey, readPackaging } from './api'
import { KindPill, PackagingShell, Picture, ReadError, usePictures } from './parts'
import s from './packaging.module.css'

const GROUPS: readonly { type: Packaging | null; title: string; head: string }[] = [
  { type: 'carton', title: 'Pack in CARTON', head: s.headCarton },
  { type: 'bcf', title: 'Pack in BCF', head: s.headBcf },
  { type: null, title: 'Waiting for Sales', head: s.headNone },
]

export function PackagingView({ submissionId }: { submissionId: string }) {
  const q = useQuery({ queryKey: packagingKey(submissionId), queryFn: () => readPackaging(submissionId) })
  const lines = q.data?.lines ?? []
  const urls = usePictures(lines)
  const sub = q.data?.submission
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  const downloadPdf = async () => {
    setBusy(true)
    setFailed(null)
    try {
      const res = await fetch(`/api/orders/packaging/${submissionId}/pdf`)
      if (!res.ok) throw new Error()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await res.blob())
      a.download = `Packing list ${orderTitle(sub?.order_number ?? null)}.pdf`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch {
      setFailed('The PDF could not be made. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <PackagingShell title={sub ? `Packaging · ${orderTitle(sub.order_number)}` : 'Packaging'} subtitle={sub?.client_name ?? BCF_MEANS} onRefresh={() => q.refetch()}>
      {q.isError ? <ReadError error={q.error} retry={() => void q.refetch()} /> : !q.data ? <p role="status" className={s.muted}>Loading…</p> : <>
        <div className={s.row}>
          <Link className="boe-btn boe-btn-ghost" href="/orders/packaging">All orders</Link>
          <KindPill kind={packagingSummary(lines).kind} />
          <span className={s.muted}>{BCF_MEANS}</span>
          <span className={s.grow} />
          {q.data.can_edit && <Link className="boe-btn boe-btn-ghost" href={`/orders/packaging/${submissionId}/fill`}>Edit packaging</Link>}
          <button type="button" className="boe-btn boe-btn-primary" disabled={busy || !lines.length} onClick={() => void downloadPdf()}>{busy ? 'Making the PDF…' : 'Download PDF for packaging team'}</button>
        </div>
        {failed && <div role="alert" className={s.error}>{failed}</div>}
        {GROUPS.map(g => {
          const group = lines.filter(l => l.packaging === g.type)
          if (!group.length) return null
          return (
            <section key={g.title} className={s.panel}>
              <div className={`${s.groupHead} ${g.head}`}><h2>{g.title}</h2><span>{group.reduce((n, l) => n + Number(l.quantity), 0)} pieces</span></div>
              <div className={s.scroll}>
                <table className={s.table}>
                  <thead><tr><th>Product</th><th>Size</th><th className={s.num}>Pieces</th></tr></thead>
                  <tbody>
                    {group.map(l => (
                      <tr key={l.key}>
                        <td><div className={s.product}><Picture url={l.image_path ? urls[l.image_path] : undefined} /><div><strong>{l.name}</strong><div className={s.muted}>{l.code}</div></div></div></td>
                        <td>{l.dimensions ?? '–'}</td>
                        <td className={`${s.num} ${s.qty}`}>{Number(l.quantity)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )
        })}
      </>}
    </PackagingShell>
  )
}
