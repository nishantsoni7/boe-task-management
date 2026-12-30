'use client'

// What both Hotel Catalog screens need before they draw: the signed-in profile, the two grants, and a fetch that
// carries the bearer token. The grants here only hide buttons; every route checks them again on the server.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import type { UserProfile } from '@/lib/types'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { CATALOG_MANAGER_MODULE_KEY, deriveHotelCatalogCapabilities } from '@/lib/permissions/catalogManager'

export function useCatalogSession() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()
  const permissionContext = usePermissionContext()
  const { canMakeCatalog: canGenerate, canApprove } = deriveHotelCatalogCapabilities(
    permissionContext.role,
    permissionContext.permissionsByModule.get(CATALOG_MANAGER_MODULE_KEY) ?? [],
  )
  const [profile, setProfile] = useState<UserProfile | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }
      const p = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id))
      if (!active) return
      if (!p) { router.push('/login'); return }
      setProfile(p as UserProfile)
    })()
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Null means the session is gone and the person is on their way to the login page. */
  const call = useCallback(async (path: string, init?: RequestInit) => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { router.push('/login'); return null }
    return fetch(path, { ...init, cache: 'no-store', headers: { ...init?.headers, Authorization: `Bearer ${session.access_token}` } })
  }, [supabase, router])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }, [supabase, router])

  return { profile, canGenerate, canApprove, call, signOut }
}

/** The server's own sentence when it sent one, otherwise the fallback. */
export async function errorOf(res: Response, fallback: string): Promise<string> {
  const json = (await res.json().catch(() => null)) as { error?: string } | null
  return json?.error ?? fallback
}
