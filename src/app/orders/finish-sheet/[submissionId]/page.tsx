'use client'

// The staff's copy of the client's finish PDF (?copy=approved: the approved copy), read with the person's own access.

import { Suspense, useMemo } from 'react'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { DocumentPage } from '@/components/orders/finishes/FinishDocument'
import { clientSheetOf, picturePaths } from '@/lib/orders/finishApprovals'
import { productPicturePaths, readFinishes, signFinishPictures } from '@/lib/orders/finishApprovalsApi'

export default function FinishSheetPage() {
  const { submissionId } = useParams<{ submissionId: string }>()
  const supabase = useMemo(() => createClient(), [])
  const q = useQuery({
    queryKey: ['order-finish-sheet', submissionId],
    queryFn: async () => {
      const [read, products] = await Promise.all([readFinishes(supabase, submissionId), productPicturePaths(supabase, submissionId)])
      const sheet = clientSheetOf(read, submissionId)
      const urls = await signFinishPictures(supabase, [...new Set([...picturePaths(sheet.items), ...Object.values(products)])])
      return { sheet, urls, orderId: read.order.id, productUrls: Object.fromEntries(Object.entries(products).flatMap(([seq, p]) => (urls[p] ? [[seq, urls[p]]] : []))) }
    },
  })
  if (q.isError) return <p role="alert" style={{ padding: 40, textAlign: 'center' }}>{q.error.message}</p>
  if (!q.data) return <p role="status" style={{ padding: 40, textAlign: 'center' }}>Preparing the finishes…</p>
  return <Suspense><DocumentPage {...q.data} back={q.data.orderId ? `/orders/${q.data.orderId}?view=approvals` : '/orders/all'} /></Suspense>
}
