import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import OrderBreakdownScreen from '@/components/incentive/OrderBreakdownScreen'

export default async function IncentiveOrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params
  return (
    <Suspense fallback={<LoadingScreen />}>
      <OrderBreakdownScreen orderId={orderId} />
    </Suspense>
  )
}
