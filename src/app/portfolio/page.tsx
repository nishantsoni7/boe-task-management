import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import ProjectList from '@/components/portfolio/ProjectList'

export default function PortfolioPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <ProjectList />
    </Suspense>
  )
}
