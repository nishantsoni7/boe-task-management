'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LoadingScreen } from '@/components/ui/atoms'
import { createClient } from '@/lib/supabase/client'

// Sign-in only, on purpose: the person a structure page is shared with may hold no Incentives access at all.
// The database decides what each reader sees: incentive_my_offer answers for the caller alone.
export default function MyOfferRouteLayout({ children }: { children: React.ReactNode }) {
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
