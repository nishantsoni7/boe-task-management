import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import SettingsScreen from '@/components/catalogManager/SettingsScreen'

export default function Page() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <SettingsScreen />
    </Suspense>
  )
}
