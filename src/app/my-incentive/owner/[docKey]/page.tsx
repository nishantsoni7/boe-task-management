import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import { OwnerPageScreen } from '@/components/incentive/OwnerScreens'

export default async function OwnerPagePage({ params }: { params: Promise<{ docKey: string }> }) {
  const { docKey } = await params
  return (
    <Suspense fallback={<LoadingScreen />}>
      <OwnerPageScreen docKey={docKey} />
    </Suspense>
  )
}
