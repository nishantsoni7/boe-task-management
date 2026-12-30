'use client'

import { use } from 'react'
import { PackagingView } from '@/components/orders/packaging/PackagingView'

export default function PackagingViewPage({ params }: { params: Promise<{ submissionId: string }> }) {
  return <PackagingView submissionId={use(params).submissionId} />
}
