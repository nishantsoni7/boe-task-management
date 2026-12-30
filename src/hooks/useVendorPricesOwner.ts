'use client'

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useViewAs } from '@/hooks/useViewAs'
import { fetchIsOwner, vendorOwnerKey } from '@/lib/inventory/vendorPrices'

/** Display only: is this the owner's account, with View As off. Every vendor price function asks again in the database. */
export function useVendorPricesOwner(role: string | null | undefined) {
  const supabase = useMemo(() => createClient(), [])
  const { viewAsUserId } = useViewAs()
  // The owner is an administrator, so nobody else's page asks.
  const q = useQuery({ queryKey: vendorOwnerKey, queryFn: () => fetchIsOwner(supabase), enabled: role === 'admin' && !viewAsUserId, staleTime: Infinity })
  const ask = role === 'admin' && !viewAsUserId
  return { owner: ask && q.data === true, checked: !!role && (!ask || !q.isLoading) }
}
