'use client'

// The staff's copy of the client's finish PDF (?copy=approved: the approved copy), read with the person's own access.

import { Suspense, useMemo } from 'react'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { DocumentPage } from '@/components/orders/finishes/FinishDocument'
import { clientSheetOf, picturePaths, withOrderCodes } from '@/lib/orders/finishApprovals'
import { productFacts, readFinishes, signFinishPictures } from '@/lib/orders/finishApprovalsApi'

export default function FinishSheetPage() {
  const { submissionId } = useParams<{ submissionId: string }>()
  const supabase = useMemo(() => createClient(), [])
  const q = useQuery({
    queryKey: ['order-finish-sheet', submissionId],
    queryFn: async () => {
      const [read, { pictures: products, boe }] = await Promise.all([readFinishes(supabase, submissionId), productFacts(supabase, submissionId)])
      const sheet = withOrderCodes(clientSheetOf(read, submissionId), boe)
      const urls = await signFinishPictures(supabase, [...new Set([...picturePaths(sheet.items), ...Object.values(products)])])
      return { sheet, urls, orderId: read.order.id, productUrls: Object.fromEntries(Object.entries(products).flatMap(([seq, p]) => (urls[p] ? [[seq, urls[p]]] : []))) }
    },
  })
  if (q.isError) return <p role="alert" style={{ padding: 40, textAlign: 'center' }}>{q.error.message}</p>
  if (!q.data) return <p role="status" style={{ padding: 40, textAlign: 'center' }}>Preparing the PDF…</p>
  return <Suspense><DocumentPage {...q.data} back={q.data.orderId ? `/orders/${q.data.orderId}?view=approvals` : '/orders/all'} /></Suspense>
}
