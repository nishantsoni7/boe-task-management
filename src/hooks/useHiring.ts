'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import type { UserProfile } from '@/lib/types'
import { fetchCatalog, fetchMyAccess } from '@/lib/hiring/api'
import { HIRING_KEY } from '@/lib/hiring/constants'

// The signed-in person and what their access level lets the Hiring screens SHOW. Same shape as useVendors: every
// database function reads auth.uid() and re-checks, so these flags only decide which buttons appear.

export function useHiringAccess(profile: UserProfile | null) {
  const supabase = useMemo(() => createClient(), [])
  const access = useQuery({
    queryKey: [HIRING_KEY, 'my-access'],
    queryFn: () => fetchMyAccess(supabase),
    enabled: !!profile,
    staleTime: 60_000,
    // An interviewer with no Hiring access is refused here on purpose (/my-interviews): no retries, just "no access".
    retry: false,
  })
  const admin = profile?.role === 'admin'
  const a = access.data
  return {
    accessReady: admin || access.isFetched,
    /** Hiring Viewer or more: the bank, openings and candidate pages. */
    canView: admin || access.isSuccess,
    canCreate: admin || a?.can_create === true,
    canEdit: admin || a?.can_edit === true,
    /** Departments and roles (Settings). */
    canManage: admin || a?.can_manage === true,
  }
}

export function useHiring() {
  const router = useRouter()
  const pathname = usePathname()
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        router.replace(`/login?redirect=${encodeURIComponent(pathname)}`)
        return
      }
      const p = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id))
      if (!active) return
      if (!p) { router.replace('/login'); return }
      setProfile(p as UserProfile)
      setLoading(false)
    })()
    return () => { active = false }
  }, [supabase, router, pathname, queryClient])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }, [supabase, router])

  const { accessReady, ...access } = useHiringAccess(profile)
  return { supabase, profile, ...access, loading: loading || !accessReady, signOut }
}

/** Departments and roles: small, read by every screen, changed only in Settings. */
export function useHiringCatalog(supabase: ReturnType<typeof createClient>, enabled: boolean) {
  return useQuery({
    queryKey: [HIRING_KEY, 'catalog'],
    queryFn: () => fetchCatalog(supabase),
    enabled,
    staleTime: 5 * 60_000,
  })
}
