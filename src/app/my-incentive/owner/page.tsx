import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import { OwnerHubScreen } from '@/components/incentive/OwnerScreens'

export default function OwnerHubPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <OwnerHubScreen />
    </Suspense>
  )
}
