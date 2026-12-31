import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import VendorList from '@/components/repairs/VendorList'

export default function RepairVendorsPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <VendorList />
    </Suspense>
  )
}
