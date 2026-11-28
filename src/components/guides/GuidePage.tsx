'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { SalesFrame } from '@/components/salesLeads/SalesFrame'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { GUIDES } from '@/lib/guides/guides'
import type { GuideKey } from '@/lib/guides/types'
import { createClient } from '@/lib/supabase/client'
import { GuideView } from './GuideView'

// A working guide inside the shell of the module that owns it: Sales for the Lead Management guide, Orders for the Order
// Management guide. The module's own route guard (src/app/sales/layout.tsx, src/app/orders/layout.tsx) has already decided
// that the person may be here; /api/guides asks the database again before it signs a picture or the PDF.

function OrdersGuideFrame({ children }: { children: React.ReactNode }) {
  const { profile } = usePermissionContext()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const signOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }
  // Nothing here to re-fetch and no money to look up, so neither the refresh control nor the Finance switch is offered.
  return (
    <OrdersLayout profile={profile} title="Working Guide" subtitle="Order Management" onSignOut={signOut} showRefresh={false} showModuleSwitch={false}>
      {children}
    </OrdersLayout>
  )
}

export function GuidePage({ guideKey }: { guideKey: GuideKey }) {
  const guide = GUIDES[guideKey]
  const view = <GuideView guide={guide} />
  if (guide.module === 'sales') return <SalesFrame title="Working Guide" subtitle="Lead Management">{view}</SalesFrame>
  return <OrdersGuideFrame>{view}</OrdersGuideFrame>
}
