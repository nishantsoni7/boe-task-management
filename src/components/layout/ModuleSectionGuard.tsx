'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { LoadingScreen } from '@/components/ui/atoms'
import { useModulePages } from '@/hooks/queries/useModulePages'

// Always INSIDE the module's own guard, which decides whether anything is shown at all: may this person open THIS
// section? They go to the first section they do hold; the launcher card always opens the module's first address, so that
// is also how somebody without its first section lands on their own.
//
// While the answer is on its way the page is let through: ModuleGuard renders nothing then, and ModuleGuardStartsEarly
// keeps the page hidden and inert so its reads can start.
export function ModuleSectionGuard({ moduleKey, children }: { moduleKey: string; children: React.ReactNode }) {
  const router = useRouter()
  const { mayOpen, first } = useModulePages(moduleKey)
  const allowed = mayOpen(usePathname() ?? '')
  const elsewhere = first ?? '/coming-soon'

  useEffect(() => {
    if (!allowed) router.replace(elsewhere)
  }, [allowed, elsewhere, router])

  return allowed ? <>{children}</> : <LoadingScreen />
}
