'use client'

// MY POD (20271056000000): a junior's view of the other orders in their pod, to help the same clients.
// pod_orders() sends a fixed list of columns: no price, payment, approval, PI or file is ever read here.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { AppLink as Link } from '@/components/ui/AppLink'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { FinanceEmpty } from '@/app/finance/components/FinanceListParts'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { formatDate } from '@/lib/orders/orderDashboardSummary'
import { compareOrderNumber } from '@/lib/orders/orderListValue'
import { displayOrderNumber } from '@/lib/orderNumbering'
import { podProgress, podStatus, type PodOrder } from '@/lib/orders/orderPod'

export default function MyPodPage() {
  const { profile } = usePermissionContext()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [orders, setOrders] = useState<PodOrder[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('pod_orders')
    setFailed(!!error)
    if (!error) setOrders(((data ?? []) as PodOrder[]).sort((a, b) => compareOrderNumber(b.display_number, a.display_number)))
  }, [supabase])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read; every set happens after it answers
  useEffect(() => { void load() }, [load])

  const q = search.trim().toLowerCase()
  const shown = (orders ?? []).filter(o => [o.display_number, o.client_name, o.salesperson].some(v => (v ?? '').toLowerCase().includes(q)))
  const groups = [
    { title: 'Open orders', rows: shown.filter(o => o.status !== 'dispatched') },
    { title: 'Dispatched', rows: shown.filter(o => o.status === 'dispatched') },
  ].filter(g => g.rows.length > 0)

  return (
    <OrdersLayout
      profile={profile}
      title="My pod"
      subtitle="Orders of the others in your pod, so you can help their clients. View only."
      onSignOut={async () => { await supabase.auth.signOut(); router.replace('/login') }}
      onRefresh={load}
    >
      <div className="fin-board">
        <div className="fin-viewbar">
          <div className="fin-tools" role="search" aria-label="Search your pod's orders">
            <label className="boe-list-search">
              <input type="search" aria-label="Search your pod's orders" placeholder="Order, client or person…" value={search} onChange={e => setSearch(e.target.value)} />
            </label>
          </div>
        </div>
        {failed ? (
          <FinanceEmpty role="alert" title="Your pod's orders could not be loaded" body="This does not mean there are none."
            action={<button type="button" className="boe-btn boe-btn-secondary" onClick={() => void load()}>Try again</button>} />
        ) : orders === null ? (
          <p className="pod-note" aria-busy="true">Loading…</p>
        ) : groups.length === 0 ? (
          <FinanceEmpty icon={q ? 'search' : 'box'} title={q ? `No results for “${search.trim()}”.` : 'No orders in your pod yet.'} />
        ) : groups.map(g => (
          <section key={g.title} aria-label={g.title}>
            <div className="fin-group">{g.title}<span className="fin-group-count">{g.rows.length}</span></div>
            <ul className="pod-rows">
              {g.rows.map(o => {
                const status = podStatus(o.status)
                return (
                  <li key={o.order_id}>
                    <Link href={`/orders/pod/${o.order_id}`} className="pod-row">
                      <span className="pod-main">
                        <span className="pod-client"><b>{displayOrderNumber(o.display_number)}</b> {o.client_name || 'Client not recorded'}</span>
                        <span className="pod-sub">{[o.salesperson, podProgress(o)].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="pod-sub">{o.due_date ? `Due ${formatDate(o.due_date)}` : 'No due date'}</span>
                      <span className={`fin-pill fin-pill--${status.tone}`}>{status.label}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </OrdersLayout>
  )
}
