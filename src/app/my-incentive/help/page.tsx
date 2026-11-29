import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import HelpRequestsScreen from '@/components/incentive/HelpRequestsScreen'

export default function HelpRequestsPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <HelpRequestsScreen />
    </Suspense>
  )
}
