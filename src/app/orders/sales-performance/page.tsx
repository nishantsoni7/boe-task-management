'use client'

// Orders > Sales performance (owner, 16 Dec 2026; mockup v2 approved; migration
// 20271033000000). Total sales by period, each salesperson's share, a scorecard
// for the month with what to discuss, and each person month by month against
// their Scoreboard target. Confirmed Orders only (piece 1). The one read,
// sales_performance_read(), asks for the Orders gate and
// orders.view_sales_performance; this page decides nothing about access.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { readSalesPerformance } from '@/lib/orders/salesPerformance/api'
import type { SalesRead } from '@/lib/orders/salesPerformance/model'
import { Board } from './SalesBoard'
import s from './salesPerformance.module.css'

export default function SalesPerformancePage() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { profile } = usePermissionContext()
  const [read, setRead] = useState<SalesRead | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState('month')
  const [who, setWho] = useState('')
  const [span, setSpan] = useState<6 | 12>(6)
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await readSalesPerformance(supabase)
    if (r.ok) { setRead(r.read); setError(null) } else setError(r.error)
  }, [supabase])
  useEffect(() => {
    let live = true
    void readSalesPerformance(supabase).then(r => { if (!live) return; if (r.ok) setRead(r.read); else setError(r.error) })
    return () => { live = false }
  }, [supabase])

  const handleSignOut = async () => { await supabase.auth.signOut(); router.replace('/login') }
  const picker = read && read.people.length > 0 ? (
    <select className={s.select} aria-label="Salesperson" value={who} onChange={e => { setWho(e.target.value); setOpen(null) }}>
      <option value="">All salespeople</option>
      {[...read.people].sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (left)'}</option>)}
    </select>
  ) : null
  const frame = (body: React.ReactNode) => (
    <OrdersLayout profile={profile} title="Sales performance" subtitle="Confirmed orders · product value excl. GST · by confirmation date"
      actions={picker} onSignOut={handleSignOut} onRefresh={load}>
      <div className={s.screen}>{body}</div>
    </OrdersLayout>
  )

  if (error && !read) return frame(<div className={s.notice}>{error}</div>)
  if (!read) return frame(<div className={s.mut}>Loading sales…</div>)
  if (read.orders.length === 0 && read.people.length === 0) return frame(<div className={s.notice}>No confirmed orders in the last 24 months yet.</div>)
  return frame(<Board read={read} sel={sel} setSel={setSel} who={who} span={span} setSpan={setSpan} open={open} setOpen={setOpen} />)
}

