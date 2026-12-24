'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { LoadingScreen } from '@/components/ui/atoms'
import { useDisplaySubject } from '@/hooks/queries/useDisplaySubject'
import {
  deriveImageEditorCapabilities, imageEditorSectionAt, IMAGE_EDITOR_MODULE_KEY, IMAGE_EDITOR_SECTIONS,
} from '@/lib/permissions/imageEditor'

// Inside ModuleGuard: may this person open THIS section? A section that is off never mounts, so typing its address
// does not open it. They go to the first section they do hold; the launcher card always opens /image-editor, so that
// is also how somebody without Studio Image lands on their own section. The routes check again on the server.
export function ImageEditorSectionGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const section = imageEditorSectionAt(usePathname() ?? '')
  const { ready, subjectRole, subjectPermissionsByModule } = useDisplaySubject()
  const { sections } = deriveImageEditorCapabilities(subjectRole, subjectPermissionsByModule.get(IMAGE_EDITOR_MODULE_KEY) ?? [])

  const allowed = section === null || sections.includes(section)
  const firstHref = IMAGE_EDITOR_SECTIONS.find(s => sections.includes(s.key))?.href ?? '/coming-soon'

  useEffect(() => {
    if (ready && !allowed) router.replace(firstHref)
  }, [ready, allowed, firstHref, router])

  if (!ready || !allowed) return <LoadingScreen />
  return <>{children}</>
}
