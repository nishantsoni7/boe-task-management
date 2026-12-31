import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import ReportForm from '@/components/repairs/ReportForm'

export default function ReportRepairPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <ReportForm />
    </Suspense>
  )
}
