import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import ArrangeScreen from '@/components/catalogManager/ArrangeScreen'

export default function Page() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <ArrangeScreen />
    </Suspense>
  )
}
