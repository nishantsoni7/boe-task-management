import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import ApprovalsScreen from '@/components/incentive/ApprovalsScreen'

export default function ApprovalsPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <ApprovalsScreen />
    </Suspense>
  )
}
