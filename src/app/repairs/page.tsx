import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import IssueList from '@/components/repairs/IssueList'

export default function RepairsPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <IssueList />
    </Suspense>
  )
}
