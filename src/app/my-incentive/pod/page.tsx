import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import PodScreen from '@/components/incentive/PodScreen'

export default function PodPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <PodScreen />
    </Suspense>
  )
}
