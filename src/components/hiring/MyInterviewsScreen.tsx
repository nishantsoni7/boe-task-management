'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { useHiring } from '@/hooks/useHiring'
import { fetchMyInterviews } from '@/lib/hiring/api'
import { HIRING_KEY, INTERVIEW_STATUSES, labelOf } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { roundLine } from './InterviewBits'

// The rounds you sit on, for anyone signed in (a department head needs no Hiring access): coming ones first, then
// the cards still to fill.

export default function MyInterviewsScreen() {
  const { supabase, profile, loading, signOut } = useHiring()
  // The page's opening moment: "coming up" does not shift under a reader mid-scroll.
  const [now] = useState(() => Date.now())
  const mine = useQuery({ queryKey: [HIRING_KEY, 'my-interviews'], queryFn: () => fetchMyInterviews(supabase), enabled: !!profile })
  if (loading || !profile) return <LoadingScreen />

  const rows = mine.data ?? []
  const coming = rows.filter(r => r.status === 'booked' && new Date(r.scheduled_at).getTime() >= now).reverse()
  const toFill = rows.filter(r => !r.submitted && !coming.includes(r) && r.status !== 'no_show')
  const rest = rows.filter(r => !coming.includes(r) && !toFill.includes(r))
  const group = (title: string, list: typeof rows, empty?: string) => (
    <section className={v.section}>
      <h2 className={v.sectionTitle}>{title} ({list.length})</h2>
      {list.length === 0 && empty && <div className={v.muted}>{empty}</div>}
      <div className={h.list}>
        {list.map(r => (
          <Link key={r.id} className={h.cand} href={`/my-interviews/${r.id}`}>
            <span><strong>{r.candidate_name}</strong> · {roundLine(r)}</span>
            <span className={v.muted}>{r.submitted ? 'Your card is in' : r.status === 'booked' ? labelOf(INTERVIEW_STATUSES, r.status) : 'Fill your card'}</span>
          </Link>
        ))}
      </div>
    </section>
  )

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title="My Interviews" subtitle="The rounds you interview in">
      <div className={v.wrapWide}>
        {mine.error && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{mine.error instanceof Error ? mine.error.message : 'Could not load your interviews.'}</div>}
        {group('Coming up', coming, 'Nothing booked with you.')}
        {toFill.length > 0 && group('Card to fill', toFill)}
        {rest.length > 0 && group('Done', rest)}
      </div>
    </HiringLayout>
  )
}
