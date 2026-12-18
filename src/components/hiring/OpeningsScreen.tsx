'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { formatDay, formatWhen } from '@/components/vendors/VendorBits'
import { useHiring } from '@/hooks/useHiring'
import { fetchCandidatePage, fetchOpenings, fetchOverdueScorecards } from '@/lib/hiring/api'
import { HIRING_KEY, OPENING_STATUSES, ROUNDS, SOURCES, labelOf, openingName, type Opening, type OpeningStatus } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { rupeesMonth } from './HiringBits'

// Openings: today at a glance (who came in today, who waits in New, who is shortlisted), then every vacancy with how
// many people are on it at each step. A Manager opens, changes and closes vacancies.

/** Today's date in India, as the list filter reads it. */
const indiaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

export default function OpeningsScreen() {
  const { supabase, profile, canManage, loading, signOut } = useHiring()
  const [status, setStatus] = useState<OpeningStatus>('open')
  const enabled = !!profile
  const openings = useQuery({ queryKey: [HIRING_KEY, 'openings'], queryFn: () => fetchOpenings(supabase), enabled })
  const today = indiaToday()
  const arrived = useQuery({
    queryKey: [HIRING_KEY, 'list', { from: today, to: today, limit: 200 }],
    queryFn: () => fetchCandidatePage(supabase, { from: today, to: today, limit: 200 }),
    enabled,
  })
  const everyone = useQuery({
    queryKey: [HIRING_KEY, 'list', { limit: 1 }],
    queryFn: () => fetchCandidatePage(supabase, { limit: 1 }),
    enabled,
  })

  const overdue = useQuery({ queryKey: [HIRING_KEY, 'overdue-cards'], queryFn: () => fetchOverdueScorecards(supabase), enabled })

  if (loading || !profile) return <LoadingScreen />

  const all = openings.data ?? []
  const shown = all.filter(o => o.status === status)
  const bySource = Object.entries((arrived.data?.rows ?? []).reduce<Record<string, number>>((m, r) => ({ ...m, [r.source]: (m[r.source] ?? 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1])
  const stage = everyone.data?.counts.by_stage ?? {}

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title="Openings" subtitle="Today, and every vacancy"
                  actions={canManage ? <Link className={v.primary} href="/hiring/openings/new"><Plus size={15} aria-hidden="true" /> New opening</Link> : undefined}>
      <div className={v.wrapWide}>
        <section className={h.today} aria-label="Today">
          <div className={h.todayCell}>
            <span className={h.todayN}>{arrived.data?.total ?? '–'}</span>
            <span className={v.muted}>New today{bySource.length > 0 ? `: ${bySource.map(([s, n]) => `${labelOf(SOURCES, s)} ${n}`).join(', ')}` : ''}</span>
          </div>
          <Link className={h.todayCell} href="/hiring?stage=new">
            <span className={h.todayN}>{stage.new ?? 0}</span>
            <span className={v.muted}>Waiting in New</span>
          </Link>
          <Link className={h.todayCell} href="/hiring?stage=screening">
            <span className={h.todayN}>{stage.screening ?? 0}</span>
            <span className={v.muted}>In screening</span>
          </Link>
          <Link className={h.todayCell} href="/hiring?stage=shortlisted">
            <span className={h.todayN}>{stage.shortlisted ?? 0}</span>
            <span className={v.muted}>Shortlisted</span>
          </Link>
        </section>

        {(overdue.data ?? []).length > 0 && (
          <section className={v.section}>
            <h2 className={v.sectionTitle}>Scorecards overdue ({overdue.data?.length})</h2>
            <div className={h.list}>
              {overdue.data?.map(o => (
                <Link key={o.id} className={h.cand} href={`/hiring/${o.candidate_id}`}>
                  <span><strong>{o.candidate_name}</strong> · {labelOf(ROUNDS, o.round)} #{o.interview_no} · {formatWhen(o.scheduled_at)}</span>
                  <span className={v.muted}>Waiting for {o.missing.join(', ')}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className={h.stageRow} role="group" aria-label="Opening status">
          {OPENING_STATUSES.map(s => (
            <button key={s.value} type="button" aria-pressed={status === s.value}
                    className={`${v.fbtn}${status === s.value ? ` ${v.fbtnOn}` : ''}`} onClick={() => setStatus(s.value)}>
              {s.label}<span className={h.count}>{all.filter(o => o.status === s.value).length}</span>
            </button>
          ))}
        </div>

        {openings.error && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{openings.error instanceof Error ? openings.error.message : 'Could not load the openings.'}</div>}
        {openings.isLoading && <div className={v.muted}>Loading…</div>}
        {!openings.isLoading && shown.length === 0 && !openings.error && (
          <div className={`${v.emptyState} ${v.fade}`}>
            <div className={v.emptyTitle}>{status === 'open' ? 'No open vacancies' : `Nothing ${labelOf(OPENING_STATUSES, status).toLowerCase()}`}</div>
            {status === 'open' && (
              <div className={v.muted}>{canManage ? 'Open one for each role you are hiring for.' : 'A Manager opens vacancies.'}</div>
            )}
          </div>
        )}
        {shown.length > 0 && <div className={h.list}>{shown.map(o => <OpeningRow key={o.id} o={o} />)}</div>}
      </div>
    </HiringLayout>
  )
}

/** "Applied 5 · Shortlisted 2 · Interview 1 · Offer 0 · Joined 0". */
export function openingCounts(o: Opening): string {
  const n = (...stages: string[]) => o.stages.filter(s => stages.includes(s)).length
  return [`Applied ${o.stages.length}`, `Shortlisted ${n('shortlisted')}`, `Interview ${n('interview')}`,
    `Offer ${n('offer')}`, `Joined ${n('joined')}`].join(' · ')
}

function OpeningRow({ o }: { o: Opening }) {
  const pay = [rupeesMonth(o.salary_min), rupeesMonth(o.salary_max)].filter(Boolean).map(x => x?.replace(' a month', '')).join(' – ')
  return (
    <Link href={`/hiring/openings/${o.id}`} className={h.cand}>
      <span>
        <span className={h.candName}>{openingName(o)}<span className={h.candNo}>#{o.opening_no}</span></span>
        <div className={h.candLine}>{openingCounts(o)}</div>
        {o.must_haves.length > 0 && <div className={h.candLine}>Must have: {o.must_haves.join(', ')}</div>}
      </span>
      <span className={h.candTags}>
        {o.urgent && <span className={`${v.tag} ${h.tagNo}`}>Urgent</span>}
        {o.title && o.role && <span className={`${v.tag} ${v.tagPlain}`}>{o.role.name}</span>}
      </span>
      <span className={h.candSide}>
        <span>{o.seats} seat{o.seats === 1 ? '' : 's'}</span>
        {pay && <span>{pay}/mo</span>}
        {o.target_date && <span>By {formatDay(o.target_date)}</span>}
      </span>
    </Link>
  )
}
