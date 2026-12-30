import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import ProductsScreen from '@/components/catalogManager/ProductsScreen'

export default function Page() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <ProductsScreen />
    </Suspense>
  )
}
