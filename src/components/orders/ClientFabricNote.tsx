'use client'

// "Client sends the fabric, price not updated yet": shown wherever the approvals and the PI's price disagree about who
// supplies a product's fabric (owner, 29 Dec 2026), with the way to put it right. Nothing is changed from here.

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { fabricEditHref, fabricGapLines, fabricPriceGaps, parseClientFabricRead } from '@/lib/orders/clientFabric'
import { formatInr } from '@/lib/pi/previewView'

export const clientFabricKey = (submissionId: string) => ['order-client-fabric', submissionId] as const

/** Refused or failed reads say nothing: this only ever adds a reminder. */
export function useClientFabric(submissionId: string | null) {
  const supabase = useMemo(() => createClient(), [])
  return useQuery({
    queryKey: clientFabricKey(submissionId ?? ''),
    enabled: submissionId !== null,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('order_client_fabric_read', { p_submission_id: submissionId })
      return error ? null : parseClientFabricRead(data)
    },
  }).data ?? null
}

export function ClientFabricNote({ submissionId, orderId, canUpdate, seq }: {
  submissionId: string; orderId: string; canUpdate: boolean
  /** In one product's own panel: only while that product is among them. The button still settles them all in one PI. */
  seq?: string
}) {
  const gaps = fabricPriceGaps(useClientFabric(submissionId))
  const lines = fabricGapLines(gaps, formatInr)
  if (lines.length === 0 || (seq && ![...gaps.remove, ...gaps.restore].some(g => g.seq === seq))) return null
  return (
    <div className="client-fabric-note" role="status">
      <div><strong>Fabric price not updated yet</strong>{lines.map(l => <p key={l}>{l}</p>)}</div>
      {canUpdate && <Link className="boe-btn boe-btn-ghost" href={fabricEditHref(orderId, gaps)}>Update the PI</Link>}
    </div>
  )
}
