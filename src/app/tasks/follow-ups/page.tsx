'use client'

// Follow-ups (owner, 3 Dec 2026): a private list of things to raise with people, inside Task Management.
// The database refuses anyone without task_management.use_follow_ups (20270909000000); this page says so plainly.

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { UserProfile } from '@/lib/types'
import { DashboardLayout } from '@/components/layout/DashboardLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { USER_PROFILE_COLUMNS } from '@/lib/users/safeColumns'
import { FollowUpsBoard } from '@/components/followUps/FollowUpsBoard'
import { useCanUseFollowUps } from '@/hooks/useCanUseFollowUps'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'

export default function FollowUpsPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const allowed = useCanUseFollowUps()
  const { userId } = usePermissionContext()

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.replace('/login?redirect=%2Ftasks%2Ffollow-ups'); return }
      const { data: prof } = await supabase.from('users').select(USER_PROFILE_COLUMNS).eq('id', session.user.id).single()
      if (!prof) { router.replace('/login'); return }
      setProfile(prof as UserProfile)
    }
    void init()
  }, [supabase, router])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  if (!profile || !userId) return <LoadingScreen />
  return (
    <DashboardLayout profile={profile} title="Follow-ups" subtitle="What to raise, and with whom." onSignOut={handleSignOut}>
      {allowed ? <FollowUpsBoard /> : <p>Follow-ups is not switched on for you.</p>}
    </DashboardLayout>
  )
}
