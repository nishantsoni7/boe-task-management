'use client'

import { use } from 'react'
import { PackagingFill } from '@/components/orders/packaging/PackagingFill'

export default function PackagingFillPage({ params }: { params: Promise<{ submissionId: string }> }) {
  return <PackagingFill submissionId={use(params).submissionId} />
}
