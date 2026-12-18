'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LoadingScreen } from '@/components/ui/atoms'
import { createClient } from '@/lib/supabase/client'

// Sign-in only, on purpose: an interviewer (a department head, say) needs NO Hiring access to see the rounds booked
// with them, so there is no module gate here. The database decides what each reader sees: my_hiring_interviews
// and get_hiring_interview only return rounds the caller sits on, unless they have Hiring access.
export default function MyInterviewsRouteLayout({ children }: { children: React.ReactNode }) {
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
  return children
}
