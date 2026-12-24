'use client'

import { useDisplaySubject } from '@/hooks/queries/useDisplaySubject'
import { firstPage, mayOpenPage } from '@/lib/permissions/sections'

/** The pages of a module this person may open (the viewed employee in View As). Everything until the answer is known. */
export function useModulePages(moduleKey: string) {
  const { ready, subjectRole, subjectPermissionsByModule } = useDisplaySubject()
  const held = subjectPermissionsByModule.get(moduleKey) ?? []
  return {
    mayOpen: (path: string) => !ready || mayOpenPage(moduleKey, path, subjectRole, held),
    first: ready ? firstPage(moduleKey, subjectRole, held) : null,
  }
}
