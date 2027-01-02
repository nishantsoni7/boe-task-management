import { useViewAs } from '@/hooks/useViewAs'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'

/**
 * Which face of /tasks/work this person is offered: an explicit use_operations_screen or use_simple_tasks grant, the first one
 * winning when somebody has both. null = neither, or previewing somebody else. Decides the screen, not the data.
 */
export function useTaskScreen(): 'operations' | 'work' | null {
  const { viewAsUserId } = useViewAs()
  const { permissionsByModule } = usePermissionContext()
  const has = (action: string) => (permissionsByModule.get('task_management') ?? []).some(p => p.actionKey === action && p.allowed)
  if (viewAsUserId) return null
  return has('use_operations_screen') ? 'operations' : has('use_simple_tasks') ? 'work' : null
}

/** Either face: tasks and notifications open on /tasks/work. */
export const useCanUseSimpleTasks = (): boolean => useTaskScreen() !== null
