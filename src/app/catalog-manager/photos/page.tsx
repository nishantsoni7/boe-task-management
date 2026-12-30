import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import PhotosScreen from '@/components/catalogManager/PhotosScreen'

export default function Page() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <PhotosScreen />
    </Suspense>
  )
}
