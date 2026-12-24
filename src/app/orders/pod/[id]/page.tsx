'use client'

// ONE ORDER OF THE POD, for a junior (20271056000000). pod_order() answers null for an order outside the pod, and
// storage opens only the product pictures it names, never the PI workbook beside them.

import { use, useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { AppLink as Link } from '@/components/ui/AppLink'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { FinanceEmpty } from '@/app/finance/components/FinanceListParts'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { formatDate } from '@/lib/orders/orderDashboardSummary'
import { displayOrderNumber } from '@/lib/orderNumbering'
import { podProgress, podStatus, type PodOrderDetail } from '@/lib/orders/orderPod'

const PICTURE_SECONDS = 3600

export default function PodOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { profile } = usePermissionContext()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [read, setRead] = useState<{ kind: 'loading' | 'failed' | 'none' } | { kind: 'ready'; order: PodOrderDetail }>({ kind: 'loading' })
  const [urls, setUrls] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('pod_order', { p_order_id: id })
    const order = data as PodOrderDetail | null
    setRead(error ? { kind: 'failed' } : order ? { kind: 'ready', order } : { kind: 'none' })
    const paths = order?.products.flatMap(p => p.pictures) ?? []
    if (paths.length === 0) return
    const { data: signed } = await supabase.storage.from('order-files').createSignedUrls(paths, PICTURE_SECONDS)
    setUrls(Object.fromEntries(((signed ?? []) as { path: string | null; signedUrl: string }[]).filter(s => s.path && s.signedUrl).map(s => [s.path, s.signedUrl])))
  }, [supabase, id])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read; every set happens after it answers
  useEffect(() => { void load() }, [load])

  const order = read.kind === 'ready' ? read.order : null
  const status = order && podStatus(order.status)
  return (
    <OrdersLayout
      profile={profile}
      title={order ? `Order ${displayOrderNumber(order.display_number)}` : 'My pod'}
      subtitle={order ? order.client_name ?? 'Client not recorded' : undefined}
      onSignOut={async () => { await supabase.auth.signOut(); router.replace('/login') }}
      onRefresh={load}
    >
      {read.kind === 'loading' ? <p className="pod-note" aria-busy="true">Loading…</p> : null}
      {read.kind === 'failed' ? (
        <FinanceEmpty role="alert" title="This order could not be loaded"
          action={<button type="button" className="boe-btn boe-btn-secondary" onClick={() => void load()}>Try again</button>} />
      ) : null}
      {read.kind === 'none' ? (
        <FinanceEmpty icon="box" title="This order is not in your pod"
          action={<Link href="/orders/pod" className="boe-btn boe-btn-secondary">Back to My pod</Link>} />
      ) : null}
      {order && status ? (
        <div className="pod-detail">
          <dl className="pod-facts">
            <div><dt>Status</dt><dd><span className={`fin-pill fin-pill--${status.tone}`}>{status.label}</span></dd></div>
            {podProgress(order) ? <div><dt>Factory</dt><dd>{podProgress(order)}</dd></div> : null}
            <div><dt>Salesperson</dt><dd>{order.salesperson ?? 'Not recorded'}</dd></div>
            <div><dt>Confirmed on</dt><dd>{order.confirm_date ? formatDate(order.confirm_date) : 'Not recorded'}</dd></div>
            <div><dt>Due date</dt><dd>{order.due_date ? formatDate(order.due_date) : 'Not recorded'}</dd></div>
          </dl>
          <h2 className="pod-heading">Products <span>{order.products.length}</span></h2>
          {order.products.length === 0 ? <p className="pod-note">No products are recorded on this order.</p> : null}
          <ul className="pod-products">
            {order.products.map((p, i) => (
              <li key={i}>
                <div className="pod-pictures">
                  {p.pictures.filter(path => urls[path]).map(path => (
                    // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
                    <img key={path} src={urls[path]} alt={p.name ?? 'Product'} loading="lazy" />
                  ))}
                  {p.pictures.length === 0 ? <span className="pod-sub">No picture</span> : null}
                </div>
                <b>{p.name || 'Product'}</b>
                <span className="pod-sub">{p.size || 'Size not recorded'}</span>
                <span>Quantity {p.quantity ?? 'not recorded'}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </OrdersLayout>
  )
}
