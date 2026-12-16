'use client'

// ONE DRAFT ORDER (CLICKUP): everything the copy holds — the client and order
// fields, description, checklists, the files with the date each was uploaded,
// the comments and the status history (drawn by ../OrderView), and the saved products of its PI.
// What can be done here: choose another Excel for the products, change the status, and run payments and dispatch
// (../OrderActions).
// Administrators only.

import { use, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { AppLink } from '@/components/ui/AppLink'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import type { DraftOrder } from '@/lib/orders/clickupDrafts'
import type { PiSheetReply } from '@/lib/orders/clickupPiSheet'
import { DRAFT_KEEP_MS, DRAFT_LIST_KEY, DRAFT_ORDERS_KEY, isRefusal, readDrafts } from '../callDrafts'
import { PaymentSection, StatusControl } from '../OrderActions'
import { OrderView } from '../OrderView'
import { PiSheetSection } from '../PiSheetSection'

export default function ClickupDraftOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { profile } = usePermissionContext()
  const qc = useQueryClient()
  type Reply = { order: DraftOrder; piSheet: PiSheetReply | null }
  const key = [...DRAFT_ORDERS_KEY, id]
  const query = useQuery({ queryKey: key, queryFn: () => readDrafts<Reply>(`/api/orders/clickup-drafts/${id}`), gcTime: DRAFT_KEEP_MS })
  const data = isRefusal(query.error) ? undefined : query.data
  const order = data?.order ?? null
  const problem = query.error?.message ?? null
  // After a change made here: this order is read again now, the list when it is next opened.
  const changed = () => { void qc.invalidateQueries({ queryKey: DRAFT_LIST_KEY }); void query.refetch() }

  const handleSignOut = async () => { await supabase.auth.signOut(); router.replace('/login') }

  return (
    <OrdersLayout profile={profile} title={order ? `${order.order_no ?? ''} ${order.client_name}`.trim() : 'Draft order'}
      onSignOut={handleSignOut} showRefresh={false}>
      <div className="opp-page">
        <AppLink href="/orders/clickup" className="opp-back">← Old Orders ClickUp</AppLink>
        {problem && <p className="opp-warn" role="alert">{problem}</p>}
        {!order && !problem && <p className="opp-note" role="status">Loading…</p>}
        {order && (
          <OrderView order={order}
            piSheet={<PiSheetSection orderId={order.id} reply={data?.piSheet ?? null}
              onSaved={piSheet => { qc.setQueryData<Reply>(key, old => old && { ...old, piSheet }); changed() }} />}
            status={<StatusControl key={order.status} order={order} onChanged={changed} />}
            payments={<PaymentSection order={order} onStarted={changed} />} />
        )}
      </div>
    </OrdersLayout>
  )
}
