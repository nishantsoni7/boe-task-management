'use client'

import { AppLink as Link } from '@/components/ui/AppLink'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircle, Plus, Upload, UserRoundCheck, X } from 'lucide-react'
import { ModulePageSkeleton } from '@/components/layout/ModulePageSkeleton'
import { PhoneHeaderMenu } from '@/components/layout/PhoneHeaderMenu'
import { PhoneFilterSheet } from '@/components/ui/PhoneFilters'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useListUrlState, useUrlSearchInput } from '@/hooks/useListUrlState'
import { useSalesAccess } from '@/hooks/useSalesAccess'
import { dateParam, enumParam, idParam, optionParam, textParam, type ParamCodec } from '@/lib/listState'
import {
  allotLead, allotWaiting, fetchHeldChats, fetchLeadPage, fetchPeople, HELD_KEY, SALES_KEY, SalesRequestError,
  type LeadPage, type SalesLead,
} from '@/lib/salesLeads/api'
import { allotStep } from '@/lib/salesLeads/allot'
import { LEAD_SOURCES, LEAD_SOURCE_VALUES, PAGE_SIZE, PERIODS, PERIOD_KEYS } from '@/lib/salesLeads/constants'
import { hasDays, leadWhen, NO_DAYS, rangeLabel, whenWords } from '@/lib/salesLeads/dateRange'
import { plural } from '@/lib/salesLeads/format'
import { SIZES } from '@/lib/salesLeads/score'
import { istToday } from '@/lib/istDate'
import { createClient } from '@/lib/supabase/client'
import { ConfirmChange } from './AllotParts'
import { AutoAllotSwitch } from './AutoAllotSwitch'
import { DatesChip, DatesFields, PersonChip } from './LeadFilters'
import { LeadPanel } from './LeadPanel'
import { LeadTable } from './LeadTable'
import { SalesFrame } from './SalesFrame'
import { useToast } from './useToast'
import s from './salesLeads.module.css'

// The Lead Master: every lead, newest first, and who holds it. The period cards, the "Custom dates" button and the
// "Allotted to" row are the filters (the URL keeps them). Leads are allotted here, from the name dropdown on each row:
// the first name saves at once, and changing a name that is already there asks first.

const holderId = idParam()
/** '' = everyone, 'none' = not allotted yet, or a user id. */
const holderParam: ParamCodec<string> = {
  parse: raw => (raw === 'none' ? 'none' : holderId.parse(raw)),
  serialize: value => (value === 'none' ? 'none' : holderId.serialize(value)),
}

const LIST_PARAMS = {
  period: enumParam(PERIOD_KEYS, 'today'),
  // Chosen days win over the period card. Either may be left empty (open on that side).
  from: dateParam(),
  to: dateParam(),
  holder: holderParam,
  source: optionParam(LEAD_SOURCE_VALUES),
  size: optionParam(SIZES.map(x => x.value)),
  q: textParam(),
}

function WhoChip({ pressed, label, count, kind, onClick }: {
  pressed: boolean; label: string; count: number | null; kind: 'all' | 'none'; onClick: () => void
}) {
  const cls = `${s.who}${kind === 'all' ? ` ${s.whoAll}` : ` ${s.whoNone}`}`
  return (
    <button type="button" className={cls} aria-pressed={pressed} onClick={onClick}>
      {kind === 'none' && <span className="fin-dot fin-dot--zero" aria-hidden="true" />}
      {label} <span className={s.count}>{count ?? '–'}</span>
    </button>
  )
}

export function LeadMasterScreen() {
  const { ready, role } = usePermissionContext()
  const { canCreate, canEdit, canAssign, readOnly } = useSalesAccess()
  // The switch belongs to Admin: the database refuses everybody else.
  const isAdmin = role === 'admin' && !readOnly
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()
  const router = useRouter()
  // shallow: a period card, a filter or a search changes the address with the browser's own history call, not through the router,
  // which asks the server for the page again each time (measured on the Lead Board at 0.1 to 3.4 s before the change took effect).
  const { state, setState } = useListUrlState(LIST_PARAMS, { shallow: true })
  const [searchInput, setSearchInput, flushSearch] = useUrlSearchInput(state.q, next => setState({ q: next }))
  const [openId, setOpenId] = useState<string | null>(null)
  const [pending, setPending] = useState<{ lead: SalesLead; toId: string } | null>(null)
  /** Allotments being saved: lead id → the person it is being saved to. Several can run at once. */
  const [saving, setSaving] = useState<Record<string, string>>({})
  const [allotting, setAllotting] = useState(false)
  const toast = useToast()
  const today = istToday()
  // A search looks through every day: a person looking for a number that came in last week must find it.
  const searching = state.q !== ''
  // Chosen days win over a card; Yesterday is sent as the day itself (see leadWhen).
  const days = useMemo(() => ({ from: state.from, to: state.to }), [state.from, state.to])
  const rangeOn = hasDays(days)
  const when = leadWhen(state.period, days, today, searching)

  const people = useQuery({
    queryKey: [SALES_KEY, 'people'],
    queryFn: () => fetchPeople(supabase),
    staleTime: 5 * 60_000,
    // The reads here are not held back for the permission answer (2026-11-23): the guard builds the page hidden while the check
    // runs and each database function checks the caller itself. Only the held-chats count needs to know who may allot.
  })

  // WhatsApp chats judged not to be leads (20270613000000): only people who allot see them, and only the count here.
  const held = useQuery({
    queryKey: HELD_KEY,
    queryFn: () => fetchHeldChats(supabase),
    staleTime: 60_000,
    enabled: ready && canAssign,
  })
  const heldLabel = `Filtered chats${held.data?.rows.length ? ` (${held.data.rows.length})` : ''}`

  const list = useInfiniteQuery({
    queryKey: [SALES_KEY, 'list', when.period, when.from, when.to, state.holder, state.source, state.size, state.q],
    queryFn: ({ pageParam }) => fetchLeadPage(supabase, {
      period: when.period, from: when.from, to: when.to, holder: state.holder, source: state.source, size: state.size, q: state.q, limit: PAGE_SIZE, offset: pageParam,
    }),
    initialPageParam: 0,
    getNextPageParam: (last: LeadPage, all: LeadPage[]) => {
      const loaded = all.reduce((n, p) => n + p.rows.length, 0)
      return loaded < last.total ? loaded : undefined
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })

  const first = list.data?.pages[0]
  const rows = useMemo(() => {
    // A lead added while the list is open can shift a later page by one: never show a row twice.
    const seen = new Map<string, SalesLead>()
    for (const page of list.data?.pages ?? []) for (const r of page.rows) if (!seen.has(r.id)) seen.set(r.id, r)
    return [...seen.values()]
  }, [list.data])

  const peopleList = useMemo(() => people.data ?? [], [people.data])
  const chips = useMemo(() => {
    const held = new Map((first?.holders ?? []).map(h => [h.id, h]))
    const named = peopleList.map(p => ({ id: p.id, name: p.full_name, n: held.get(p.id)?.n ?? 0 }))
    // Somebody who still holds leads but no longer counts as a sales candidate is still a name to filter by.
    const extra = (first?.holders ?? []).filter(h => !peopleList.some(p => p.id === h.id)).map(h => ({ id: h.id, name: h.name, n: h.n }))
    return [...named, ...extra]
  }, [first, peopleList])
  const nameOf = (id: string) => peopleList.find(p => p.id === id)?.full_name ?? 'this person'
  const holderName = state.holder && state.holder !== 'none' ? chips.find(c => c.id === state.holder)?.name ?? null : null

  async function allot(lead: SalesLead, toId: string) {
    setSaving(s => ({ ...s, [lead.id]: toId }))
    try {
      await allotLead(supabase, lead.id, toId, lead.assigned_to)
      toast.show(lead.assigned_to
        ? `Lead #${lead.lead_no} moved from ${lead.holder_name ?? 'its holder'} to ${nameOf(toId)}`
        : `Lead #${lead.lead_no} allotted to ${nameOf(toId)}`)
    } catch (e) {
      toast.show(e instanceof SalesRequestError ? e.message : 'Something went wrong. Nothing was changed.', true)
    }
    try {
      // Either way the list is read again (a refused change means the screen was out of date), and the row keeps
      // showing the person it was saved to until the fresh list is in: never the old name with an "allotted" toast.
      await queryClient.invalidateQueries({ queryKey: [SALES_KEY] })
    } finally {
      setSaving(s => { const next = { ...s }; delete next[lead.id]; return next })
      // Only this lead's own question closes: another lead finishing must not take away one still being asked.
      setPending(p => (p && p.lead.id === lead.id ? null : p))
    }
  }

  // The same rule the website leads follow (Control Center, Sales team), over everything waiting, at once.
  async function allotAllWaiting() {
    setAllotting(true)
    try {
      const r = await allotWaiting(supabase)
      toast.show(r.allotted
        ? `${plural(r.allotted, 'lead')} allotted by the rule`
        : 'Nothing was allotted: nobody is in and under their daily limit, or these are old leads. Allot them by name.', !r.allotted)
    } catch (e) {
      toast.show(e instanceof SalesRequestError ? e.message : 'Something went wrong. Nothing was changed.', true)
    } finally {
      setAllotting(false)
      void queryClient.invalidateQueries({ queryKey: [SALES_KEY] })
    }
  }

  function pick(lead: SalesLead, toId: string) {
    const step = allotStep(lead.assigned_to, toId)
    if (step === 'save') void allot(lead, toId)
    else if (step === 'confirm') setPending({ lead, toId })
  }

  const hasFilters = state.q !== '' || state.holder !== '' || state.source !== '' || state.size !== ''
  const periods = first?.periods
  const words = whenWords(when)
  const dayChip = rangeLabel(days, today)

  let body: React.ReactNode
  if (!ready || (list.isPending && !first)) {
    body = <ModulePageSkeleton variant="list" label="Loading leads" />
  } else if (list.isError && !first) {
    body = (
      <div className="boe-empty">
        <p className="boe-empty-title">The leads could not be loaded</p>
        <p>Check your connection and try again.</p>
        <button type="button" className="boe-btn boe-btn-secondary" onClick={() => list.refetch()}>Try again</button>
      </div>
    )
  } else {
    body = (
      <div className={s.wrap}>
        <div className={`fin-stats ${s.periodCards}`} role="group" aria-label="Leads received">
          {/* A phone has no dates button in the toolbar (it is in the Filter sheet): chosen days show here instead, as the first chip. */}
          {rangeOn && (
            <button
              type="button"
              className={`fin-stat ${s.rangeChip} ${s.phoneOnly}`}
              aria-pressed={!searching}
              aria-label={`${dayChip}. Press to clear the dates`}
              onClick={() => setState(NO_DAYS)}
            >
              <span className="fin-stat-label">{dayChip}</span>
              <span className="fin-stat-value">{first ? first.everyone.toLocaleString('en-IN') : '—'}</span>
              <X size={14} aria-hidden="true" />
            </button>
          )}
          {PERIODS.map(p => {
            const n = periods?.[p.key]
            return (
              <button key={p.key} type="button" className="fin-stat" aria-pressed={!searching && !rangeOn && state.period === p.key} onClick={() => setState({ period: p.key, ...NO_DAYS })}>
                <span className="fin-stat-label">{p.label}</span>
                <span className="fin-stat-value" style={{ display: 'block' }}>{n === undefined ? '—' : n.toLocaleString('en-IN')}</span>
                <span className="fin-stat-sub" style={{ display: 'block' }}>{n === 1 ? 'lead' : 'leads'}</span>
              </button>
            )
          })}
        </div>

        <section className="fin-board" aria-label="Leads">
          <div className="fin-viewbar">
            <div className="fin-tools" role="search" aria-label="Search leads">
              <label className="boe-list-search">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#686D6C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                  <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="search"
                  aria-label="Search leads"
                  placeholder="Phone, name, email or location"
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                  onBlur={flushSearch}
                />
                {searchInput && <button type="button" className="boe-list-search-clear" aria-label="Clear search" onClick={() => { setSearchInput(''); setState({ q: '' }) }}>✕</button>}
              </label>
              {/* A phone: one Filter button holds Source and the dates (the dates button, the select and the count are hidden there). */}
              <PhoneFilterSheet
                triggerClassName="boe-phone-only p3-filter" sheetClassName="p3-sheet"
                activeCount={(state.source ? 1 : 0) + (state.size ? 1 : 0) + (rangeOn ? 1 : 0)}
                groups={[{
                  id: 'source', label: 'Source', value: state.source,
                  options: [{ value: '', label: 'All sources' }, ...LEAD_SOURCES.map(o => ({ value: o.value, label: o.label }))],
                  onChange: v => setState({ source: v as typeof state.source }),
                }, {
                  id: 'size', label: 'Size (read by AI)', value: state.size,
                  options: [{ value: '', label: 'Any size' }, ...SIZES],
                  onChange: v => setState({ size: v as typeof state.size }),
                }, {
                  id: 'received', label: 'Received on',
                  content: <div className={s.sheetDates}><DatesFields variant="sheet" days={days} today={today} onChange={d => setState(d)} /></div>,
                }]}
                applyLabel={first ? `Show ${plural(first.total, 'lead')}` : 'Show leads'}
                onClearAll={() => setState({ source: '', size: '', ...NO_DAYS })}
              />
              <DatesChip className={s.phoneHide} days={days} today={today} active={!searching} onChange={d => setState(d)} />
              <select
                className={`${s.sourceSelect} ${s.phoneHide}${state.source ? ` ${s.sourceSet}` : ''}`}
                aria-label="Source"
                value={state.source}
                onChange={e => setState({ source: e.target.value as typeof state.source })}
              >
                <option value="">All sources</option>
                {LEAD_SOURCES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <span className={`fin-count ${s.phoneHide}`}>{first ? plural(first.total, 'lead') : ''}</span>
              {(canCreate || canAssign) && (
                <div className={`${s.headActions} ${s.phoneHide}`}>
                  {canAssign && <Link className={`boe-btn boe-btn-secondary ${s.add}`} href="/sales/lead-master/filtered-chats"><MessageCircle aria-hidden="true" />{heldLabel}</Link>}
                  {canAssign && <Link className={`boe-btn boe-btn-secondary ${s.add}`} href="/sales/import"><Upload aria-hidden="true" />Import from ClickUp</Link>}
                  {canCreate && <Link className={`boe-btn boe-btn-primary ${s.add}`} href="/sales/lead-master/new"><Plus aria-hidden="true" />Add lead</Link>}
                </div>
              )}
            </div>
          </div>

          <div className={s.whoBar} role="group" aria-label="Allotted to">
            <span className={`${s.whoLabel} ${s.phoneHide}`}>Allotted to</span>
            <WhoChip kind="all" label="Everyone" count={first?.everyone ?? null} pressed={state.holder === ''} onClick={() => setState({ holder: '' })} />
            <WhoChip kind="none" label="Not allotted" count={first?.unallotted ?? null} pressed={state.holder === 'none'} onClick={() => setState({ holder: 'none' })} />
            <PersonChip people={chips} holder={state.holder} onPick={id => setState({ holder: id })} />
            {/* In this row, not beside Source: that one is full with the buttons at laptop width. */}
            <select
              className={`${s.sourceSelect} ${s.sizeSelect} ${s.phoneHide}${state.size ? ` ${s.sourceSet}` : ''}`}
              aria-label="Size (read by AI)"
              value={state.size}
              onChange={e => setState({ size: e.target.value as typeof state.size })}
            >
              <option value="">Any size</option>
              {SIZES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            {isAdmin && <span style={{ marginLeft: 'auto' }}><AutoAllotSwitch readOnly={readOnly} /></span>}
            {canAssign && state.holder === 'none' && (first?.unallotted ?? 0) > 0 && (
              <button type="button" className="boe-btn boe-btn-secondary" style={{ marginLeft: isAdmin ? 0 : 'auto' }} disabled={allotting} onClick={() => void allotAllWaiting()}>
                <UserRoundCheck aria-hidden="true" />{allotting ? 'Allotting...' : 'Allot waiting leads now'}
              </button>
            )}
          </div>

          {canAssign && people.isError && (
            <div className="boe-callout boe-callout-error" role="alert" style={{ margin: 12 }}>
              <div>
                <span className="boe-callout-title">The Sales team could not be loaded</span>
                <span>Without it a lead cannot be allotted. <button type="button" className="boe-btn boe-btn-secondary" onClick={() => people.refetch()}>Try again</button></span>
              </div>
            </div>
          )}

          {rows.length > 0 && (
            <LeadTable rows={rows} people={peopleList} canAssign={canAssign} today={today} saving={saving} onOpen={l => setOpenId(l.id)} onPick={pick} />
          )}

          {rows.length === 0 && (
            <div className={s.empty} style={{ display: 'block' }}>
              {hasFilters
                ? <>No lead matches. {state.size && 'The cards above show which days have leads of this size. '}<button type="button" className="boe-btn boe-btn-secondary" onClick={() => { setSearchInput(''); setState({ holder: '', source: '', size: '', q: '' }) }}>Clear the filters</button></>
                : <>{when.from || when.to ? `No leads received ${words}.` : `No leads ${words} yet.`}{canCreate && <> <Link className="boe-btn boe-btn-secondary" href="/sales/lead-master/new">Add a lead</Link></>}</>}
            </div>
          )}

          <div className="fin-footer">
            <span>
              {first ? plural(first.total, 'lead') : 'No leads'} received {words}
              {state.holder === 'none' ? ', not allotted yet' : holderName ? `, allotted to ${holderName}` : ''}. Newest first.
              {searching && ' A search looks through every day.'}
            </span>
            {list.hasNextPage && (
              <button type="button" className="boe-btn boe-btn-secondary" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                {list.isFetchingNextPage ? 'Loading…' : `Show more (${(first?.total ?? 0) - rows.length} left)`}
              </button>
            )}
          </div>
        </section>
      </div>
    )
  }

  return (
    <SalesFrame
      title="Lead Master"
      subtitle="Every lead, and who holds it"
      // A phone: Add lead and Import sit behind the header's + (the toolbar keeps the search and one Filter button).
      actions={(canCreate || canAssign) ? (
        <PhoneHeaderMenu
          label="Add leads"
          kind="add"
          items={[
            ...(canCreate ? [{ key: 'add', label: 'Add lead', icon: <Plus size={18} />, primary: true, onSelect: () => router.push('/sales/lead-master/new') }] : []),
            ...(canAssign ? [{ key: 'held', label: heldLabel, icon: <MessageCircle size={18} />, onSelect: () => router.push('/sales/lead-master/filtered-chats') }] : []),
            ...(canAssign ? [{ key: 'import', label: 'Import from ClickUp', icon: <Upload size={18} />, onSelect: () => router.push('/sales/import') }] : []),
          ]}
        />
      ) : undefined}
    >
      {body}
      {openId && (
        <LeadPanel
          leadId={openId}
          people={peopleList}
          canAssign={canAssign}
          canEdit={canEdit}
          saving={saving}
          onClose={() => setOpenId(null)}
          onPick={pick}
          onSaved={toast.show}
        />
      )}
      {pending && (
        <ConfirmChange
          lead={pending.lead}
          fromName={pending.lead.holder_name ?? 'its holder'}
          toName={nameOf(pending.toId)}
          saving={pending.lead.id in saving}
          onConfirm={() => void allot(pending.lead, pending.toId)}
          onCancel={() => setPending(null)}
        />
      )}
      {toast.node}
    </SalesFrame>
  )
}
