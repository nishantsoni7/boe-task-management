'use client'

// The simple task screen (owner, 2 Jan 2027), tried person by person: task_management.use_simple_tasks decides who is offered it.
// Same tasks, same rules, same history as the other task pages; this is only another way to see and answer them.

import { Suspense } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink } from '@/components/ui/AppLink'
import { WorkScreen } from '@/components/tasks/work/WorkScreen'
import { useCanUseSimpleTasks } from '@/hooks/useCanUseSimpleTasks'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useRecordAppOpen } from '@/hooks/useRecordAppOpen'
import { useModuleShown } from '@/lib/moduleShown'

export default function WorkPage() {
  const { ready, userId } = usePermissionContext()
  const allowed = useCanUseSimpleTasks()
  const shown = useModuleShown()
  useRecordAppOpen(!!userId && allowed && shown)

  if (!ready || !userId) return <LoadingScreen />
  if (!allowed) {
    return (
      <main style={{ padding: 32 }}>
        <p>The new task screen is not switched on for you.</p>
        <p><AppLink href="/tasks/my">Open My Tasks</AppLink></p>
      </main>
    )
  }
  return <Suspense fallback={<LoadingScreen />}><WorkScreen me={userId} /></Suspense>
}
