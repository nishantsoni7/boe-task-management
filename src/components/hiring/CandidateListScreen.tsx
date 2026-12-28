'use client'

import { useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FileUp, MessageCircle, Paperclip, Phone, Search, SlidersHorizontal, UserPlus, X } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { telHref, whatsappHref } from '@/lib/exhibitionLeads/phone'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { Highlight, formatDay } from '@/components/vendors/VendorBits'
import { useHiring, useHiringCatalog } from '@/hooks/useHiring'
import { useListUrlState, useUrlSearchInput } from '@/hooks/useListUrlState'
import { enumParam, idParam, optionParam, pageParam, textParam, type ParamCodec } from '@/lib/listState'
import { fetchCandidatePage, listOrder, type CandidateFilter } from '@/lib/hiring/api'
import { HIRING_KEY, SORTS, SOURCES, STAGES, EXIT_STAGES, LINE_STAGES, labelOf, type CandidateSummary, type Sort, type Source, type Stage } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { Stars, rupeesMonth, years } from './HiringBits'
import { QuickSort, StageTag } from './StageControls'

// The resume bank. Departments (with how many people each holds, and "Not sorted") down the side, or a dropdown on a
// narrow screen; the stages as one bar of counts; one toolbar (search reads names, phone, skills, roles, city, company
// and notes; role, experience, salary and sort; the rest under More); then one row per person with Call, WhatsApp and,
// while they are New, Shortlist / Pool / Not suitable. Everything lives in the address bar, so Back, reload and a
// shared link restore the exact view.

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
  const [more, setMore] = useState(false)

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
  const stageCell = (o: { value: Stage; label: string }) => ({ key: o.value, label: o.value === 'withdrew' ? 'Withdrew' : o.label, n: counts?.by_stage[o.value] ?? 0 })
  const stageGroups = [
    LINE_STAGES.map(stageCell),
    EXIT_STAGES.map(stageCell),
    [
      { key: '', label: 'Every stage', n: counts?.stages_all ?? 0 },
      ...((counts?.idle ?? 0) > 0 || state.stage === 'idle' ? [{ key: 'idle', label: 'No activity for 24 months', n: counts?.idle ?? 0 }] : []),
    ],
  ]
  const moreOn = [state.rating, state.source, state.needs === '1'].filter(Boolean).length
  const showMore = more || moreOn > 0
  const clear = () => { setInput(''); resetState() }

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title="Resume Bank" subtitle="Every applicant, kept for years"
                  actions={canCreate ? (
                    <>
                      <Link className={v.secondary} href="/hiring/upload"><FileUp size={15} aria-hidden="true" /> Upload</Link>
                      <Link className={v.primary} href="/hiring/new"><UserPlus size={15} aria-hidden="true" /> Add candidate</Link>
                    </>
                  ) : undefined}>
      <div className={h.page}>
        <nav className={h.rail} aria-label="Department">
          <h2 className={h.railTitle}>Department</h2>
          {tabs.map(t => (
            <button key={t.key || 'all'} type="button" aria-pressed={state.dept === t.key}
                    className={`${h.dept}${state.dept === t.key ? ` ${h.deptOn}` : t.n === 0 ? ` ${h.deptZero}` : ''}`}
                    onClick={() => setState({ dept: t.key, role: '' })}>
              <span>{t.key ? t.label : 'All departments'}</span><span>{t.n}</span>
            </button>
          ))}
        </nav>

        <div className={h.main}>
        <select className={`${v.select} ${h.deptSelect}`} value={state.dept} aria-label="Department"
                onChange={e => setState({ dept: e.target.value, role: '' })}>
          {tabs.map(t => <option key={t.key || 'all'} value={t.key}>{t.key ? t.label : 'All departments'} ({t.n})</option>)}
        </select>

        <div className={h.pipe} role="group" aria-label="Stage">
          {stageGroups.map((group, i) => (
            <div key={i} className={h.pipeGroup}>
              {group.map(t => (
                <button key={t.key || 'every'} type="button" aria-pressed={state.stage === t.key}
                        className={`${h.stage}${state.stage === t.key ? ` ${h.stageOn}` : t.n === 0 ? ` ${h.stageZero}` : ''}`}
                        onClick={() => setState({ stage: t.key as typeof state.stage })}>
                  <span className={h.stageN}>{t.n}</span><span>{t.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        {state.stage === 'idle' && (
          <div className={`${v.banner} ${v.bannerWarn}`}>
            People not hired with nothing on their record for 24 months. You agreed to keep applicants for 24 months; review them here.
          </div>
        )}

        <div className={h.panel}>
        <div className={h.tools} role="group" aria-label="Search and filters">
          <div className={`${v.searchWrap} ${h.search}`}>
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
          <select className={v.select} value={state.role} aria-label="Role" onChange={e => setState({ role: e.target.value })}>
            <option value="">Any role</option>
            {deptRoles.filter(r => r.is_active || r.id === state.role).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select className={v.select} value={state.exp} aria-label="Experience" onChange={e => setState({ exp: e.target.value as typeof state.exp })}>
            <option value="">Any experience</option>
            {EXP.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className={v.select} value={state.sal} aria-label="Expected salary" onChange={e => setState({ sal: e.target.value as typeof state.sal })}>
            <option value="">Any salary</option>
            {SALARY.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <button type="button" className={v.secondary} aria-expanded={showMore} disabled={moreOn > 0} onClick={() => setMore(m => !m)}>
            <SlidersHorizontal size={15} aria-hidden="true" /> More{moreOn > 0 ? ` (${moreOn})` : ''}
          </button>
          <select className={v.select} value={state.sort} aria-label="Sort order" onChange={e => setState({ sort: e.target.value as Sort })}>
            {SORTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        {showMore && (
          <div className={h.tools} role="group" aria-label="More filters">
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
          </div>
        )}

        <div className={`${v.resultLine} ${h.pad}`} aria-live="polite">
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
          <div className={isPlaceholderData ? v.rowsStale : undefined} onClickCapture={() => { listOrder.ids = rows.map(r => r.id) }}>
            <div className={`${h.row} ${h.head}`} aria-hidden="true">
              <span>Candidate</span><span>Role</span><span>Experience</span><span>Expects/mo</span><span>Came from</span><span />
            </div>
            {rows.map(r => <ListRow key={r.id} c={r} q={state.q} supabase={supabase} canSort={canEdit} />)}
          </div>
        )}

        {canCreate && !state.q && rows.length > 0 && total <= 3 && (
          <div className={h.hint}>
            Got more resumes on email or WhatsApp?
            <Link className={v.secondary} href="/hiring/upload"><FileUp size={15} aria-hidden="true" /> Upload resumes</Link>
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
        </div>
      </div>
    </HiringLayout>
  )
}

/** The words typed when marking Not suitable. */
const why = (c: CandidateSummary) => (c.stage === 'not_suitable' && c.stage_note) || undefined

function ListRow({ c, q, supabase, canSort }: {
  c: CandidateSummary; q: string; supabase: ReturnType<typeof useHiring>['supabase']; canSort: boolean
}) {
  const work = [c.current_job_title, c.current_company].filter(Boolean).join(' at ')
  const line = [work, c.city, c.skills.slice(0, 6).join(', ')].filter(Boolean).join(' · ')
  const initials = c.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
  return (
    <div className={h.row}>
      <div className={h.who}>
        <span className={h.avatar} aria-hidden="true">{initials}</span>
        <div className={h.whoText}>
          {/* The name's link is stretched over the whole row; the buttons sit above it. */}
          <Link href={`/hiring/${c.id}`} className={h.open}>
            <span className={h.candName}><Highlight text={c.full_name} q={q} /></span><span className={h.candNo}>#{c.candidate_no}</span>
          </Link>{' '}
          <Stars value={c.rating} />
          {line && <div className={h.meta} title={line}><Highlight text={line} q={q} /></div>}
          {why(c) && <div className={h.meta} title={why(c)}>Why: {why(c)}</div>}
          {!c.phone && <span className={`${v.tag} ${h.needs}`}>Needs details</span>}
        </div>
      </div>
      <div className={h.roles}>
        {c.roles[0] && <span className={`${v.tag} ${v.tagPlain}`} title={c.roles.map(r => r.name).join(', ')}>{c.roles[0].name}</span>}
        {c.roles.length > 1 && <span className={h.meta}>+{c.roles.length - 1}</span>}
      </div>
      <span className={h.fact} data-label="Experience">{years(c.total_experience_years) ?? '—'}</span>
      <span className={h.fact} data-label="Expects">{c.expected_salary === null ? '—' : `Rs ${c.expected_salary.toLocaleString('en-IN')}`}</span>
      <div className={h.from}>
        <div>{labelOf(SOURCES, c.source)}</div>
        <div className={h.meta}>
          {formatDay(c.created_at)}
          {c.file_count > 0 && <> · <Paperclip size={11} aria-label="Files" /> {c.file_count}</>}
        </div>
      </div>
      <div className={h.actions}>
        {c.phone && (
          <>
            <a className={`${v.secondary} ${h.icon}`} href={telHref(c.phone)} aria-label={`Call ${c.full_name}`} title="Call"><Phone size={15} aria-hidden="true" /></a>
            <a className={`${v.secondary} ${h.icon}`} href={whatsappHref(c.phone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${c.full_name}`} title="WhatsApp"><MessageCircle size={15} aria-hidden="true" /></a>
          </>
        )}
        {canSort && c.stage === 'new'
          ? <QuickSort supabase={supabase} candidateId={c.id} name={c.full_name} />
          : <StageTag stage={c.stage} reason={c.stage_reason} />}
      </div>
    </div>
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
        {why(c) && <div className={h.candLine}>Why: {why(c)}</div>}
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
