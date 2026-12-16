'use client'

// ONE DRAFT ORDER (CLICKUP): everything the copy holds — the client and order
// fields, description, checklists, the files with the date each was uploaded,
// the comments and the status history (drawn by ../OrderView), and the saved products of its PI.
// What can be done here: choose another Excel for the products, change the status, and run payments and dispatch
// (../OrderActions).
// Administrators only.

import { use, useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { AppLink } from '@/components/ui/AppLink'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import type { DraftOrder } from '@/lib/orders/clickupDrafts'
import { callDrafts } from '../callDrafts'
import { PaymentSection, StatusControl } from '../OrderActions'
import { OrderView } from '../OrderView'
import { PiSheetSection } from '../PiSheetSection'

export default function ClickupDraftOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { profile } = usePermissionContext()
  const [order, setOrder] = useState<DraftOrder | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const load = useCallback(() => callDrafts<{ order: DraftOrder }>(`/api/orders/clickup-drafts/${id}`).then(r => {
    if (r.ok) setOrder(r.body.order)
    else setProblem(r.message)
  }), [id])
  useEffect(() => { void load() }, [load])

  const handleSignOut = async () => { await supabase.auth.signOut(); router.replace('/login') }

  return (
    <OrdersLayout profile={profile} title={order ? `${order.order_no ?? ''} ${order.client_name}`.trim() : 'Draft order'}
      onSignOut={handleSignOut} showRefresh={false}>
      <div className="opp-page">
        <AppLink href="/orders/clickup" className="opp-back">← Draft Orders (ClickUp)</AppLink>
        {problem && <p className="opp-warn" role="alert">{problem}</p>}
        {!order && !problem && <p className="opp-note" role="status">Loading…</p>}
        {order && (
          <OrderView order={order}
            piSheet={<PiSheetSection order={order} onSaved={() => void load()} />}
            status={<StatusControl key={order.status} order={order} onChanged={() => void load()} />}
            payments={<PaymentSection order={order} onStarted={() => void load()} />} />
        )}
      </div>
    </OrdersLayout>
  )
}
