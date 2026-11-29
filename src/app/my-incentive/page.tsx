import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import MyIncentiveScreen from '@/components/incentive/MyIncentiveScreen'

export default function MyIncentivePage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <MyIncentiveScreen />
    </Suspense>
  )
}
