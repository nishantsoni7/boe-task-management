import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import TeamScreen from '@/components/incentive/TeamScreen'

export default function TeamPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <TeamScreen />
    </Suspense>
  )
}
