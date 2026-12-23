'use client'

// Picture credits: the founders' tracking page (administrators only; the API refuses anyone else).
//
// Two views: Usage (who used what, when, on what, and whether it was new, made again or an edit) and Limits
// (pause, limits on/off, the team pool, the daily cap and each person's monthly credits).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import type { UserProfile } from '@/lib/types'
import { LoadingScreen } from '@/components/ui/atoms'
import { ImageEditorLayout } from '@/components/layout/ImageEditorLayout'
import { isAdminRole } from '@/lib/permissions/moduleVisibility'
import { CreditsView, type CreditsData } from '@/components/imageCredits/CreditsView'
import s from '@/components/imageCredits/usage.module.css'

export default function ImageCreditsUsagePage() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [data, setData] = useState<CreditsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [loads, setLoads] = useState(0)

  const call = useCallback(async (path: string, init?: RequestInit) => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { router.push('/login'); return null }
    return fetch(path, { ...init, cache: 'no-store', headers: { ...init?.headers, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' } })
  }, [supabase, router])

  const load = useCallback(async () => {
    const res = await call('/api/image-credits/report')
    if (!res) return
    const json = await res.json().catch(() => null) as (CreditsData & { error?: string }) | null
    if (!res.ok || !json?.rows) { setError(json?.error ?? 'The numbers could not be loaded.'); return }
    setError(null); setData(json); setLoads(n => n + 1)
  }, [call])

  useEffect(() => {
    let active = true
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }
      const p = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id))
      if (!active) return
      if (!p) { router.push('/login'); return }
      setProfile(p as UserProfile)
      setAuthLoading(false)
      if (isAdminRole((p as UserProfile).role)) void load()
    })()
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const send = async (path: string, body: unknown) => {
    setSaving(true); setError(null)
    const res = await call(path, { method: 'POST', body: JSON.stringify(body) })
    setSaving(false)
    if (!res) return
    if (!res.ok) { setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'That could not be saved.'); return }
    await load()
  }

  if (authLoading) return <LoadingScreen message="Loading picture credits..." />

  const signOut = async () => { await supabase.auth.signOut(); router.push('/login') }
  const admin = isAdminRole(profile?.role)

  return (
    <ImageEditorLayout profile={profile} title="Picture credits" subtitle="Who is using them, on what, and where to save" onSignOut={signOut}>
      <div className={s.page}>
        {!admin && <div className="boe-alert-amber"><span style={{ fontSize: 13 }}>Only an administrator can open this page.</span></div>}
        {error && <div className="boe-alert-red" role="alert"><span style={{ fontSize: 13, color: '#B42332' }}>{error}</span></div>}
        {admin && !data && !error && <p className={s.hint}>Loading the numbers...</p>}
        {admin && data && <CreditsView data={data} loads={loads} saving={saving} send={send} />}
      </div>
    </ImageEditorLayout>
  )
}
