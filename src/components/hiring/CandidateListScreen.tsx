'use client'

import { useRef } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FileUp, Paperclip, Search, UserPlus, X } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { Highlight, formatDay } from '@/components/vendors/VendorBits'
import { useHiring, useHiringCatalog } from '@/hooks/useHiring'
import { useListUrlState, useUrlSearchInput } from '@/hooks/useListUrlState'
import { enumParam, idParam, optionParam, pageParam, textParam, type ParamCodec } from '@/lib/listState'
import { fetchCandidatePage, type CandidateFilter } from '@/lib/hiring/api'
import { HIRING_KEY, SORTS, SOURCES, STAGES, labelOf, type CandidateSummary, type Sort, type Source, type Stage } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { Stars, rupeesMonth, years } from './HiringBits'
import { QuickSort, StageTag } from './StageControls'

// The resume bank. A row of stages (New first, with a Shortlist / Pool / Not suitable bar on each New card for sorting
// on a phone), then one search box reads names, phone, skills, roles, city, company and notes; a tab per department
// (with how many people each holds) and "Not sorted" for resumes nobody has read yet; a few filters that matter when
// choosing (role, experience, expected salary, rating, source). Everything lives in the address bar, so Back, reload
// and a shared link restore the exact view.

const PAGE = 30
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const deptParam = (): ParamCodec<string> => ({
  parse: raw => (raw === 'unsorted' || (raw && UUID.test(raw)) ? raw.toLowerCase() : ''),
  serialize: value => value || null,
})
const EXP = [{ value: '1', label: '1+ years' }, { value: '3', label: '3+ years' },
  { value: '5', label: '5+ years' }, { value: '10', label: '10+ years' }] as const
const SALARY = [{ value: '15000', label: 'Up to Rs 15,000' }, { value: '25000', label: 'Up to Rs 25,000' },
  { value: '40000', label: 'Up to Rs 40,000' }, { value: '60000', label: 'Up to Rs 60,000' }] as const
const RATING = [{ value: '3', label: '3 stars and up' }, { value: '4', label: '4 stars and up' }, { value: '5', label: '5 stars' }] as const

const PARAMS = {
  q: textParam(),
  dept: deptParam(),
  role: idParam(),
  source: optionParam(SOURCES.map(o => o.value)),
  stage: optionParam([...STAGES.map(o => o.value), 'idle'] as const),
  exp: optionParam(EXP.map(o => o.value)),
  sal: optionParam(SALARY.map(o => o.value)),
  rating: optionParam(RATING.map(o => o.value)),
  needs: enumParam(['0', '1'] as const, '0'),
  sort: enumParam(SORTS.map(o => o.value), 'newest'),
  page: pageParam(),
}

export default function CandidateListScreen() {
  const { supabase, profile, canCreate, canEdit, loading, signOut } = useHiring()
  const catalog = useHiringCatalog(supabase, !!profile)
  const { state, setState, resetState } = useListUrlState(PARAMS, { pageKey: 'page' })
  const [input, setInput, flush] = useUrlSearchInput(state.q, q => setState({ q }))
  const searchRef = useRef<HTMLInputElement>(null)

  const filter: CandidateFilter = {
    q: state.q || undefined,
    department_id: state.dept || undefined,
    role_id: state.role || undefined,
    source: (state.source || undefined) as Source | undefined,
    stage: (state.stage || undefined) as Stage | 'idle' | undefined,
    exp_min: state.exp ? Number(state.exp) : undefined,
    salary_max: state.sal ? Number(state.sal) : undefined,
    rating_min: state.rating ? Number(state.rating) : undefined,
    needs_details: state.needs === '1' || undefined,
    sort: state.sort,
    limit: PAGE,
    offset: (state.page - 1) * PAGE,
  }
  const { data, isLoading, error, isFetching, isPlaceholderData } = useQuery({
    queryKey: [HIRING_KEY, 'list', filter],
    queryFn: () => fetchCandidatePage(supabase, filter),
    enabled: !!profile,
    placeholderData: keepPreviousData,
  })

  if (loading || !profile) return <LoadingScreen />

  const departments = catalog.data?.departments ?? []
  const roles = catalog.data?.roles ?? []
  const counts = data?.counts
  const rows = data?.rows ?? []
  const total = data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE))
  const deptRoles = roles.filter(r => (state.dept && state.dept !== 'unsorted' ? r.department_id === state.dept : true))
  const anyFilter = !!(state.q || state.dept || state.role || state.source || state.stage || state.exp || state.sal || state.rating || state.needs === '1')
  const tabs = [
    { key: '', label: 'All', n: counts?.all ?? 0 },
    ...departments.filter(d => d.is_active || (counts?.by_department[d.id] ?? 0) > 0)
      .map(d => ({ key: d.id, label: d.name, n: counts?.by_department[d.id] ?? 0 })),
    { key: 'unsorted', label: 'Not sorted', n: counts?.unsorted ?? 0 },
  ]
  const stageChips = [
    { key: '', label: 'Every stage', n: counts?.stages_all ?? 0 },
    ...STAGES.map(o => ({ key: o.value, label: o.label, n: counts?.by_stage[o.value] ?? 0 })),
    ...((counts?.idle ?? 0) > 0 || state.stage === 'idle' ? [{ key: 'idle', label: 'No activity for 24 months', n: counts?.idle ?? 0 }] : []),
  ]
  const sorting = state.stage === 'new' && canEdit
  const clear = () => { setInput(''); resetState() }

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title="Resume Bank" subtitle="Every applicant, kept for years"
                  actions={canCreate ? (
                    <>
                      <Link className={v.secondary} href="/hiring/upload"><FileUp size={15} aria-hidden="true" /> Upload</Link>
                      <Link className={v.primary} href="/hiring/new"><UserPlus size={15} aria-hidden="true" /> Add candidate</Link>
                    </>
                  ) : undefined}>
      <div className={v.wrapWide}>
        <div className={v.tabs} role="tablist" aria-label="Department" style={{ overflowX: 'auto' }}>
          {tabs.map(t => (
            <button key={t.key || 'all'} type="button" role="tab" aria-selected={state.dept === t.key}
                    className={`${v.tab}${state.dept === t.key ? ` ${v.tabOn}` : ''}`}
                    onClick={() => setState({ dept: t.key, role: '' })}>
              {t.label} <span className={v.tabCount}>{t.n}</span>
            </button>
          ))}
        </div>

        <div className={h.stageRow} role="group" aria-label="Stage">
          {stageChips.map(t => (
            <button key={t.key || 'every'} type="button" aria-pressed={state.stage === t.key}
                    className={`${v.fbtn}${state.stage === t.key ? ` ${v.fbtnOn}` : ''}`}
                    style={{ whiteSpace: 'nowrap' }} onClick={() => setState({ stage: t.key as typeof state.stage })}>
              {t.label}<span className={h.count}>{t.n}</span>
            </button>
          ))}
        </div>
        {state.stage === 'idle' && (
          <div className={`${v.banner} ${v.bannerWarn}`}>
            People not hired with nothing on their record for 24 months. You agreed to keep applicants for 24 months; review them here.
          </div>
        )}

        <div className={v.searchWrap}>
          <Search size={16} className={v.searchIcon} aria-hidden="true" />
          <input ref={searchRef} className={`${v.input} ${v.searchInput}`} value={input} type="search" enterKeyHint="search"
                 onChange={e => setInput(e.target.value)} onBlur={flush}
                 onKeyDown={e => { if (e.key === 'Escape') { setInput(''); e.currentTarget.blur() } }}
                 placeholder="Search name, phone, skill, role, city or notes" aria-label="Search candidates" autoComplete="off" />
          {input && (
            <button type="button" className={v.searchClear} aria-label="Clear search" onClick={() => { setInput(''); searchRef.current?.focus() }}>
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className={h.filters} role="group" aria-label="Filters">
          <select className={v.select} value={state.role} aria-label="Role" onChange={e => setState({ role: e.target.value })}>
            <option value="">Any role</option>
            {deptRoles.filter(r => r.is_active || r.id === state.role).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select className={v.select} value={state.exp} aria-label="Experience" onChange={e => setState({ exp: e.target.value as typeof state.exp })}>
            <option value="">Any experience</option>
            {EXP.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className={v.select} value={state.sal} aria-label="Expected salary" onChange={e => setState({ sal: e.target.value as typeof state.sal })}>
            <option value="">Any expected salary</option>
            {SALARY.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className={v.select} value={state.rating} aria-label="Rating" onChange={e => setState({ rating: e.target.value as typeof state.rating })}>
            <option value="">Any rating</option>
            {RATING.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className={v.select} value={state.source} aria-label="Source" onChange={e => setState({ source: e.target.value as typeof state.source })}>
            <option value="">Any source</option>
            {SOURCES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <button type="button" className={`${v.fbtn}${state.needs === '1' ? ` ${v.fbtnOn}` : ''}`} aria-pressed={state.needs === '1'}
                  onClick={() => setState({ needs: state.needs === '1' ? '0' : '1' })}>
            Needs details
          </button>
          <select className={v.select} value={state.sort} aria-label="Sort order" onChange={e => setState({ sort: e.target.value as Sort })}>
            {SORTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>

        <div className={v.resultLine} aria-live="polite">
          {isFetching && isPlaceholderData ? 'Updating…' : `${total} candidate${total === 1 ? '' : 's'}`}
          {anyFilter && <button type="button" className={v.linkBtn} style={{ marginLeft: 10 }} onClick={clear}>Clear all</button>}
        </div>

        {error && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{error instanceof Error ? error.message : 'Could not load the candidates.'}</div>}
        {isLoading && <div className={v.muted}>Loading…</div>}

        {!isLoading && rows.length === 0 && !error && (
          <div className={`${v.emptyState} ${v.fade}`}>
            <div className={v.emptyTitle}>{anyFilter ? 'Nobody matches' : 'No candidates yet'}</div>
            <div className={v.muted}>
              {anyFilter ? 'Try fewer words, or clear the filters.' : canCreate ? 'Add a candidate, or upload the resumes you already have.' : 'Nothing has been added yet.'}
            </div>
            {anyFilter
              ? <button type="button" className={v.secondary} onClick={clear}>Clear search and filters</button>
              : canCreate && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Link className={v.primary} href="/hiring/upload"><FileUp size={15} aria-hidden="true" /> Upload resumes</Link>
                  <Link className={v.secondary} href="/hiring/new"><UserPlus size={15} aria-hidden="true" /> Add candidate</Link>
                </div>
              )}
          </div>
        )}

        {rows.length > 0 && (
          <div className={`${h.list}${isPlaceholderData ? ` ${v.rowsStale}` : ''}`}>
            {rows.map(r => (
              <div key={r.id} className={h.candWrap}>
                <CandidateRow c={r} q={state.q} />
                {sorting && r.stage === 'new' && <QuickSort supabase={supabase} candidateId={r.id} name={r.full_name} />}
              </div>
            ))}
          </div>
        )}

        {total > PAGE && (
          <nav className={v.pager} aria-label="Pages">
            <button type="button" className={v.secondary} disabled={state.page <= 1} onClick={() => setState({ page: state.page - 1 }, 'push')}>Previous</button>
            <span className={v.muted}>Page {state.page} of {pages}</span>
            <button type="button" className={v.secondary} disabled={state.page >= pages} onClick={() => setState({ page: state.page + 1 }, 'push')}>Next</button>
          </nav>
        )}
      </div>
    </HiringLayout>
  )
}

export function CandidateRow({ c, q }: { c: CandidateSummary; q: string }) {
  const work = [c.current_job_title, c.current_company].filter(Boolean).join(' at ')
  const line = [work, c.city].filter(Boolean).join(' · ')
  return (
    <Link href={`/hiring/${c.id}`} className={h.cand}>
      <span>
        <span className={h.candName}><Highlight text={c.full_name} q={q} /><span className={h.candNo}>#{c.candidate_no}</span></span>
        {line && <div className={h.candLine}><Highlight text={line} q={q} /></div>}
        {c.skills.length > 0 && <div className={h.candLine}><Highlight text={c.skills.slice(0, 6).join(', ')} q={q} /></div>}
      </span>
      <span className={h.candTags}>
        <StageTag stage={c.stage} reason={c.stage_reason} />
        {c.roles.map(r => <span key={r.id} className={`${v.tag} ${v.tagPlain}`}>{r.name}</span>)}
        {!c.phone && <span className={`${v.tag} ${h.needs}`}>Needs details</span>}
      </span>
      <span className={h.candSide}>
        <Stars value={c.rating} />
        {years(c.total_experience_years) && <span>{years(c.total_experience_years)}</span>}
        {c.expected_salary !== null && <span>{rupeesMonth(c.expected_salary)?.replace(' a month', '/mo')}</span>}
        <span>{labelOf(SOURCES, c.source)} · {formatDay(c.created_at)}</span>
        {c.file_count > 0 && <span><Paperclip size={12} aria-hidden="true" /> {c.file_count}</span>}
      </span>
    </Link>
  )
}
