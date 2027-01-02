'use client'

// The simple task screen (owner, 2 Jan 2027), tried person by person: task_management.use_simple_tasks offers it to Sales,
// use_operations_screen offers Operations the same tasks laid out like the app they use today.
// Same tasks, same rules, same history as the other task pages; this is only another way to see and answer them.

import { Suspense } from 'react'
import dynamic from 'next/dynamic'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink } from '@/components/ui/AppLink'
import { useTaskScreen } from '@/hooks/useCanUseSimpleTasks'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useRecordAppOpen } from '@/hooks/useRecordAppOpen'
import { useModuleShown } from '@/lib/moduleShown'

// Each person downloads only the one they are offered.
const WorkScreen = dynamic(() => import('@/components/tasks/work/WorkScreen').then(m => m.WorkScreen), { loading: () => <LoadingScreen /> })
const OperationsScreen = dynamic(() => import('@/components/tasks/work/OperationsScreen').then(m => m.OperationsScreen), { loading: () => <LoadingScreen /> })

export default function WorkPage() {
  const { ready, userId } = usePermissionContext()
  const screen = useTaskScreen()
  const shown = useModuleShown()
  useRecordAppOpen(!!userId && !!screen && shown)

  if (!ready || !userId) return <LoadingScreen />
  if (!screen) {
    return (
      <main style={{ padding: 32 }}>
        <p>The new task screen is not switched on for you.</p>
        <p><AppLink href="/tasks/my">Open My Tasks</AppLink></p>
      </main>
    )
  }
  return <Suspense fallback={<LoadingScreen />}>{screen === 'operations' ? <OperationsScreen me={userId} /> : <WorkScreen me={userId} />}</Suspense>
}
