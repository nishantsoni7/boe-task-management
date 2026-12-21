import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import SeniorCalculatorScreen from '@/components/incentive/SeniorCalculatorScreen'

export default function SeniorCalculatorPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <SeniorCalculatorScreen />
    </Suspense>
  )
}
