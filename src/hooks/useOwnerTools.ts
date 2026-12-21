'use client'

import { useViewAs } from '@/hooks/useViewAs'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'

// Display only: does the signed-in person hold incentives.owner_tools, and is View As off. The database doors decide
// for real (the grant AND the owner's own account); this only decides whether the menu draws the entry and whether a
// page bothers to ask. While View As is on the pages are refused outright, so they cannot appear in somebody else's
// skin on a shared screen. The grants are the signed-in person's own, never a previewed person's.
export function useOwnerTools(): { previewing: boolean; offered: boolean } {
  const { viewAsUserId } = useViewAs()
  const holds = (usePermissionContext().permissionsByModule.get('incentives') ?? []).some(p => p.actionKey === 'owner_tools' && p.allowed)
  return { previewing: !!viewAsUserId, offered: holds && !viewAsUserId }
}
