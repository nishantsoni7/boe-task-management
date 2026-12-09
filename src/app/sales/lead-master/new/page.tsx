import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AddLeadScreen } from '@/components/salesLeads/AddLeadScreen'

// useSearchParams (?for=quotation: the way back to New quotation) needs a Suspense boundary.
export default function AddLeadPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <AddLeadScreen />
    </Suspense>
  )
}
