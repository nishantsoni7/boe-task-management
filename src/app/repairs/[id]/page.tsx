import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import IssueDetail from '@/components/repairs/IssueDetail'

export default async function RepairIssuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <Suspense fallback={<LoadingScreen />}>
      <IssueDetail id={id} />
    </Suspense>
  )
}
