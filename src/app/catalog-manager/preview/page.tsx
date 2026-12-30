import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import PreviewScreen from '@/components/catalogManager/PreviewScreen'

export default function Page() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <PreviewScreen />
    </Suspense>
  )
}
