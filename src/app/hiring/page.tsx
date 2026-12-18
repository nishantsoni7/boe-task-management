import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import CandidateListScreen from '@/components/hiring/CandidateListScreen'

export default function HiringPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <CandidateListScreen />
    </Suspense>
  )
}
