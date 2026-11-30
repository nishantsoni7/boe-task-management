import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import PodMemberScreen from '@/components/incentive/PodMemberScreen'

export default async function PodMemberPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params
  return (
    <Suspense fallback={<LoadingScreen />}>
      <PodMemberScreen userId={userId} />
    </Suspense>
  )
}
