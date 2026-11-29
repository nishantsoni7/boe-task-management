import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import DetailsFormScreen from '@/components/incentive/DetailsFormScreen'

export default async function IncentiveDetailsPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params
  return (
    <Suspense fallback={<LoadingScreen />}>
      <DetailsFormScreen orderId={orderId} />
    </Suspense>
  )
}
