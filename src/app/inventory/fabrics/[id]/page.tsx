import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import FabricCatalogScreen from '@/components/inventory/FabricCatalogScreen'

export default function FabricCatalogPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <FabricCatalogScreen />
    </Suspense>
  )
}
