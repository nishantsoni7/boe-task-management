'use client'

// Every open Order and how it is packed, for Operations. No money on this screen or in its sheet.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { BCF_MEANS, KIND_LABEL, PACKAGING_LABEL, orderTitle, packagingSummary, type PackagingKind, type PackagingOrder } from '@/lib/orders/packaging'
import { packagingListKey, readPackagingList } from './api'
import { KindPill, PackagingShell, ReadError } from './parts'
import s from './packaging.module.css'

const TABS: readonly ('all' | PackagingKind)[] = ['all', 'bcf', 'carton', 'mix', 'none']
const dueText = (d: string | null) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '–')

async function downloadSheet(orders: PackagingOrder[]) {
  const XLSX = await import('xlsx')
  const rows: (string | number)[][] = [['Order', 'Client', 'Due date', 'Product', 'Code', 'Size', 'Pieces', 'Packaging']]
  for (const o of orders) {
    for (const l of o.lines) {
      rows.push([orderTitle(o.order_number), o.client_name ?? '', o.due_date ?? '', l.name ?? '', l.code ?? '', l.dimensions ?? '', Number(l.quantity), l.packaging ? PACKAGING_LABEL[l.packaging] : 'Not filled'])
    }
  }
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  sheet['!cols'] = [12, 28, 12, 32, 14, 28, 8, 12].map(wch => ({ wch }))
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'Packaging')
  XLSX.writeFile(book, 'Packaging.xlsx')
}

export function PackagingList() {
  const q = useQuery({ queryKey: packagingListKey, queryFn: readPackagingList })
  const [tab, setTab] = useState<'all' | PackagingKind>('all')
  const [find, setFind] = useState('')
  const orders = (q.data ?? []).map(o => ({ ...o, sum: packagingSummary(o.lines) }))
  const needle = find.trim().toLowerCase()
  const shown = orders.filter(o => (tab === 'all' || o.sum.kind === tab)
    && (!needle || [orderTitle(o.order_number), o.client_name, ...o.lines.flatMap(l => [l.name, l.code])].join(' ').toLowerCase().includes(needle)))

  return (
    <PackagingShell title="Packaging" subtitle={BCF_MEANS} onRefresh={() => q.refetch()}>
      {q.isError ? <ReadError error={q.error} retry={() => void q.refetch()} /> : !q.data ? <p role="status" className={s.muted}>Loading…</p> : <>
        <div className={s.row}>
          {TABS.map(t => (
            <button key={t} type="button" className={s.chip} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t === 'all' ? 'All' : KIND_LABEL[t]} {orders.filter(o => t === 'all' || o.sum.kind === t).length}
            </button>
          ))}
          <span className={s.grow} />
          <input type="search" className={s.input} aria-label="Find order, client or product" placeholder="Find order, client or product" value={find} onChange={e => setFind(e.target.value)} />
          <button type="button" className="boe-btn boe-btn-ghost" disabled={!shown.length} onClick={() => void downloadSheet(shown)}>Download Excel</button>
        </div>
        <div className={s.panel}>
          {shown.map(o => {
            const total = o.sum.bcf + o.sum.carton + o.sum.pending
            return (
              <div key={o.submission_id} className={s.order}>
                <div><strong>{orderTitle(o.order_number)}</strong><div className={s.muted}>{o.client_name}</div></div>
                <span>{dueText(o.due_date)}</span>
                <span><KindPill kind={o.sum.kind} /></span>
                <div>
                  <div className={s.meter} aria-hidden="true">
                    <span className={s.fillCarton} style={{ width: `${(o.sum.carton * 100) / total}%` }} />
                    <span className={s.fillBcf} style={{ width: `${(o.sum.bcf * 100) / total}%` }} />
                  </div>
                  {[o.sum.carton && `${o.sum.carton} pcs Carton`, o.sum.bcf && `${o.sum.bcf} pcs BCF`, o.sum.pending && `${o.sum.pending} pcs not filled`].filter(Boolean).join(' · ')}
                </div>
                <Link className="boe-btn boe-btn-ghost" href={`/orders/packaging/${o.submission_id}`}>Open</Link>
              </div>
            )
          })}
          {!shown.length && <p className={s.empty}>{orders.length ? 'No orders match.' : 'No open orders yet.'}</p>}
        </div>
      </>}
    </PackagingShell>
  )
}
