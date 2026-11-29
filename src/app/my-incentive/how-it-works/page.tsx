import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import HowItWorksScreen from '@/components/incentive/HowItWorksScreen'

export default function HowItWorksPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <HowItWorksScreen />
    </Suspense>
  )
}
