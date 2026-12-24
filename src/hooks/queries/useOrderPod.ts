import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { NO_POD, parseOrderPod, type OrderPod } from '@/lib/orders/orderPod'

/** The reader's pod (20271056000000). One small read shared by every Orders screen; no pod until it lands, or if it fails. */
export function useOrderPod(): OrderPod {
  const { profile } = usePermissionContext()
  const { data } = useQuery({
    queryKey: ['orders', 'pod-context', profile?.id],
    enabled: !!profile?.id,
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await createClient().rpc('order_pod_context')
      if (error) throw error
      return parseOrderPod(data)
    },
  })
  return data ?? NO_POD
}
