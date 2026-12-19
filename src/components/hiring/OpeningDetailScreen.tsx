'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { formatDay } from '@/components/vendors/VendorBits'
import { useHiring } from '@/hooks/useHiring'
import { fetchCandidatePage, fetchFits, fetchOpening, readResume, setCandidateOpening } from '@/lib/hiring/api'
import { HIRING_KEY, OPENING_STATUSES, STAGES, fitLine, labelOf, openingName, type CandidateSummary } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { rupeesMonth } from './HiringBits'
import { CandidateRow } from './CandidateListScreen'
import { openingCounts } from './OpeningsScreen'

// One vacancy: what it needs, the people on it grouped by stage, and "from your pool": everybody already in the bank
// with this role (except those who joined) who is not on it yet, each one tap from being put forward.

export default function OpeningDetailScreen() {
  const { id } = useParams<{ id: string }>()
  const qc = useQueryClient()
  const { supabase, profile, canEdit, canManage, loading, signOut } = useHiring()
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const enabled = !!profile
  const opening = useQuery({ queryKey: [HIRING_KEY, 'opening', id], queryFn: () => fetchOpening(supabase, id), enabled })
  const on = useQuery({
    queryKey: [HIRING_KEY, 'list', { opening_id: id, limit: 200 }],
    queryFn: () => fetchCandidatePage(supabase, { opening_id: id, limit: 200 }),
    enabled,
  })
  const fits = useQuery({ queryKey: [HIRING_KEY, 'fits', { openingId: id }], queryFn: () => fetchFits(supabase, { openingId: id }), enabled })
  const [checking, setChecking] = useState<string | null>(null)
  const roleId = opening.data?.role_id
  const pool = useQuery({
    queryKey: [HIRING_KEY, 'list', { role_id: roleId, not_opening_id: id, stage: 'not_joined', limit: 30 }],
    queryFn: () => fetchCandidatePage(supabase, { role_id: roleId, not_opening_id: id, stage: 'not_joined', limit: 30 }),
    enabled: enabled && !!roleId,
  })

  if (loading || !profile || (opening.isLoading && !opening.data)) return <LoadingScreen />
  const o = opening.data

  async function put(candidateId: string, onIt: boolean) {
    setBusy(candidateId)
    setProblem(null)
    try {
      await setCandidateOpening(supabase, candidateId, id, onIt)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      // Piece 5: check the newcomer's resume against the must-haves (a failure just leaves no "fits" line).
      if (onIt && opening.data?.must_haves.length) {
        void readResume(supabase, candidateId).then(() => qc.invalidateQueries({ queryKey: [HIRING_KEY] }))
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not change this. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const people = on.data?.rows ?? []
  const closed = o?.status === 'closed'
  const fitOf = (c: CandidateSummary) => (o ? fitLine(fits.data?.find(f => f.candidate_id === c.id), o.must_haves) : null)
  const unchecked = o && o.must_haves.length > 0 ? people.filter(c => !fitOf(c) || fitOf(c)!.startsWith('Must-haves changed')) : []

  // One at a time, as the bulk upload: each reading is one AI call on that person's resume.
  async function checkAll() {
    setProblem(null)
    const failed: string[] = []
    for (const [i, c] of unchecked.entries()) {
      setChecking(`Checking ${i + 1} of ${unchecked.length}…`)
      const r = await readResume(supabase, c.id)
      if (!r.ok) failed.push(`${c.full_name}: ${r.error}`)
    }
    setChecking(null)
    if (failed.length) setProblem(failed.join(' '))
    await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
  }
  const pay = o ? [rupeesMonth(o.salary_min), rupeesMonth(o.salary_max)].filter(Boolean).map(x => x?.replace(' a month', '')).join(' – ') : ''
  const action = (c: CandidateSummary, label: string, onIt: boolean) => canEdit && (
    <div className={h.quick}>
      <div className={h.quickBtns}>
        <button type="button" className={v.secondary} disabled={busy === c.id} onClick={() => void put(c.id, onIt)}>
          {busy === c.id ? 'Saving…' : label}
        </button>
      </div>
    </div>
  )

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title={o ? openingName(o) : 'Opening'}
                  subtitle={o ? `#${o.opening_no} · ${labelOf(OPENING_STATUSES, o.status)}${o.urgent ? ' · Urgent' : ''}` : undefined}
                  actions={o && canManage ? <Link className={v.secondary} href={`/hiring/openings/${o.id}/edit`}><Pencil size={15} aria-hidden="true" /> Change</Link> : undefined}>
      <div className={v.wrapWide}>
        {opening.error && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{opening.error instanceof Error ? opening.error.message : 'This opening is not available to you.'}</div>}
        {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
        {o && (
          <>
            <section className={v.section}>
              <div className={v.muted}>{openingCounts(o)}</div>
              <dl className={v.facts}>
                <div className={v.fact}><dt>Role</dt><dd>{o.role?.name ?? '—'}</dd></div>
                <div className={v.fact}><dt>Seats</dt><dd>{o.seats}</dd></div>
                <div className={v.fact}><dt>Salary a month</dt><dd>{pay || <span className={v.muted}>—</span>}</dd></div>
                <div className={v.fact}><dt>Fill by</dt><dd>{o.target_date ? formatDay(o.target_date) : <span className={v.muted}>—</span>}</dd></div>
                <div className={v.fact}><dt>Must have</dt><dd>{o.must_haves.join(', ') || <span className={v.muted}>—</span>}</dd></div>
              </dl>
              {o.notes && <div className={v.card} style={{ whiteSpace: 'pre-wrap' }}>{o.notes}</div>}
            </section>

            <section className={v.section}>
              <h2 className={v.sectionTitle}>On this opening ({people.length})</h2>
              {canEdit && !closed && unchecked.length > 0 && (
                <button type="button" className={v.secondary} style={{ alignSelf: 'flex-start' }} disabled={!!checking} onClick={() => void checkAll()}>
                  {checking ?? `Check ${unchecked.length} against the must-haves with AI`}
                </button>
              )}
              {on.isLoading && <div className={v.muted}>Loading…</div>}
              {!on.isLoading && people.length === 0 && (
                <div className={v.muted}>Nobody yet. Put people forward from the pool below, or from a candidate’s page.</div>
              )}
              {STAGES.map(s => {
                const group = people.filter(c => c.stage === s.value)
                return group.length === 0 ? null : (
                  <div key={s.value} className={h.stageGroup}>
                    <h3 className={h.stageGroupTitle}>{s.label} <span className={h.count}>{group.length}</span></h3>
                    <div className={h.list}>
                      {group.map(c => (
                        <div key={c.id} className={h.candWrap}>
                          <CandidateRow c={c} q="" />
                          {fitOf(c) && <div className={h.fileMeta}>{fitOf(c)}</div>}
                          {action(c, 'Take off this opening', false)}
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </section>

            {!closed && (
              <section className={v.section}>
                <h2 className={v.sectionTitle}>From your pool ({pool.data?.total ?? 0})</h2>
                <div className={v.muted}>
                  People already in the bank with this role who are not on this opening (everyone except those who joined). Check here before paying for an ad.
                </div>
                {pool.data && pool.data.total === 0 && <div className={v.muted}>Nobody in the bank has this role yet.</div>}
                {(pool.data?.rows ?? []).length > 0 && (
                  <div className={h.list}>
                    {(pool.data?.rows ?? []).map(c => (
                      <div key={c.id} className={h.candWrap}>
                        <CandidateRow c={c} q="" />
                        {action(c, 'Put forward', true)}
                      </div>
                    ))}
                  </div>
                )}
                {(pool.data?.total ?? 0) > 30 && (
                  <Link className={v.linkBtn} href={`/hiring?role=${o.role_id}`}>See all {pool.data?.total} with this role</Link>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </HiringLayout>
  )
}
