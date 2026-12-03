import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useViewAs } from '@/hooks/useViewAs'

/** An explicit task_management.use_follow_ups grant, and never while previewing somebody else. */
export function useCanUseFollowUps(): boolean {
  const { permissionsByModule } = usePermissionContext()
  const { viewAsUserId } = useViewAs()
  return !viewAsUserId && (permissionsByModule.get('task_management') ?? []).some(p => p.actionKey === 'use_follow_ups' && p.allowed)
}
