'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import ModuleGuard from '@/components/layout/ModuleGuard'
import { ModuleSectionGuard } from '@/components/layout/ModuleSectionGuard'
import { LoadingScreen } from '@/components/ui/atoms'
import { createClient } from '@/lib/supabase/client'
import { CATALOG_MANAGER_MODULE_KEY } from '@/lib/permissions/catalogManager'

// Three gates, in order: sign-in (with a safe way back to this exact page), the module access check every
// engine-gated module uses, then the section on screen (Product catalogues or the Hotel Catalog). The database refuses the product
// catalogue's data on its own as well (every table carries its own policies and the module gate), and the Hotel
// Catalog's routes check each caller.
export default function CatalogManagerRouteLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let active = true
    createClient().auth.getSession().then(({ data: { session } }: { data: { session: unknown } }) => {
      if (!active) return
      if (!session) {
        const here = `${window.location.pathname}${window.location.search}`
        router.replace(`/login?redirect=${encodeURIComponent(here)}`)
        return
      }
      setReady(true)
    })
    return () => { active = false }
  }, [router])

  if (!ready) return <LoadingScreen />
  return (
    <ModuleGuard moduleKey={CATALOG_MANAGER_MODULE_KEY}>
      <ModuleSectionGuard moduleKey={CATALOG_MANAGER_MODULE_KEY}>{children}</ModuleSectionGuard>
    </ModuleGuard>
  )
}
