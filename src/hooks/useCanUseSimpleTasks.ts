import { useViewAs } from '@/hooks/useViewAs'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'

/** An explicit task_management.use_simple_tasks grant, and never while previewing somebody else. Decides the screen, not the data. */
export function useCanUseSimpleTasks(): boolean {
  const { viewAsUserId } = useViewAs()
  const { permissionsByModule } = usePermissionContext()
  return !viewAsUserId && (permissionsByModule.get('task_management') ?? []).some(p => p.actionKey === 'use_simple_tasks' && p.allowed)
}
