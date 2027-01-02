'use client'

import { AppLink as Link } from '@/components/ui/AppLink'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, MessageCircle, Pencil, Phone, PhoneMissed } from 'lucide-react'
import { formatPhone, telHref } from '@/lib/exhibitionLeads/phone'
import { ModulePageSkeleton } from '@/components/layout/ModulePageSkeleton'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useSalesAccess } from '@/hooks/useSalesAccess'
import { fetchMyDay, SALES_KEY, type WorkLead } from '@/lib/salesLeads/api'
import { lastLabel, rankMyDay, whyFirst } from '@/lib/salesLeads/board'
import { dayLabelLong, plural, receivedLabel } from '@/lib/salesLeads/format'
import { Due, Flag, LeadChips, leadTitle, StepLine, TempChip, UrgentWhy, ValueChip } from './LeadBits'
import { ChatWaiting } from './LeadChat'
import { SalesFrame } from './SalesFrame'
import { useLeadWork } from './useLeadWork'
import { WorkPanel } from './WorkPanel'
import { matchesSize, readOf, SIZES } from '@/lib/salesLeads/score'
import { ScoreChip } from './LeadRead'
import s from './leadBoard.module.css'

// My day: who to follow up next. It opens on "Needs you now" (owner, 2 Jan 2027), the few leads that are being lost, and leads from
// ClickUp nobody has ever worked wait in a list of their own at the end. One lead at a time, with the reason it is first, and the rest in order behind it. The
// only big button on the screen is the call to that lead (Call came back, owner 2026-11-13). Saving anything takes the lead off
// the list and the next one comes up.

const HINT_KEY = 'sales-my-day-hint-seen'

type View = { key: string; label: string; test: (l: WorkLead, today: string) => boolean }
const VIEWS: readonly View[] = [
  { key: 'need', label: 'Needs you now', test: l => !!l.urgent },
  { key: 'new', label: 'New', test: l => !l.old && !l.first_attempt_at },
  { key: 'overdue', label: 'Overdue', test: (l, today) => !l.old && !!l.next_due_on && l.next_due_on < today },
  { key: 'today', label: 'Today', test: (l, today) => !l.old && l.next_due_on === today },
  { key: 'hot', label: 'Hot', test: l => !l.old && l.temperature === 'hot' },
  { key: 'all', label: 'All', test: l => !l.old },
  { key: 'old', label: 'Old leads', test: l => !!l.old },
]

const hintChanges = (changed: () => void) => {
  window.addEventListener('storage', changed)
  return () => window.removeEventListener('storage', changed)
}
// Browser storage can be missing (private window): the page simply goes without the hint.
const hintUnseen = () => {
  try { return !window.localStorage.getItem(HINT_KEY) } catch { return false }
}

function useFirstDayHint() {
  const unseen = useSyncExternalStore(hintChanges, hintUnseen, () => false)
  const [dismissed, setDismissed] = useState(false)
  const dismiss = () => {
    setDismissed(true)
    try { window.localStorage.setItem(HINT_KEY, '1') } catch { /* nothing to remember it in */ }
  }
  return { show: unseen && !dismissed, dismiss }
}

export function MyDayScreen() {
  const { ready } = usePermissionContext()
  const { readOnly } = useSalesAccess()
  const work = useLeadWork()
  const hint = useFirstDayHint()
  const [view, setView] = useState('need')
  const [size, setSize] = useState('')
  const [open, setOpen] = useState<{ id: string; log: boolean } | null>(null)
  const today = work.today
  // The clocks move on with every refresh (once a minute), which is as exact as "Waiting 12 min" needs.
  const [openedAt] = useState(() => Date.now())
  // The lead on top stays on top until something is done to it, so a refresh never swaps it under a finger.
  const [pinned, setPinned] = useState<string | null>(null)

  const day = useQuery({
    queryKey: [SALES_KEY, 'my-day'],
    queryFn: () => fetchMyDay(work.supabase),
    staleTime: 15_000,
    refetchInterval: 60_000,
    // Not held back for the permission answer (2026-11-23): the guard builds this page hidden while the check runs, and the
    // database function decides what this person may read. The list is still not drawn until `ready`.
  })

  const now = Math.max(openedAt, day.dataUpdatedAt)
  const ranked = useMemo(() => rankMyDay(day.data?.rows ?? []), [day.data])
  // The lists and their counts follow the size; the day's progress on top stays the whole day's.
  const sized = size ? ranked.filter(l => matchesSize(readOf(l), size)) : ranked
  const shown = sized.filter(l => VIEWS.find(v => v.key === view)?.test(l, today))
  const count = (key: string) => sized.filter(l => VIEWS.find(v => v.key === key)?.test(l, today)).length
  const need = view === 'need'
  // Old leads are a list to pick from, so none of them is put forward as the next one.
  const old = view === 'old'
  const held = pinned ? shown.findIndex(l => l.id === pinned) : -1
  const ordered = held > 0 ? [shown[held], ...shown.slice(0, held), ...shown.slice(held + 1)] : shown
  const first = old ? undefined : ordered[0]
  const rest = old ? shown : ordered.slice(1)
  if (first && first.id !== pinned && held < 0) setPinned(first.id)
  const done = day.data?.done_today ?? 0
  const needs = ranked.filter(l => l.urgent).length
  const others = count('all') - count('need')
  const pickSize = (value: string) => { setSize(value); setPinned(null) }

  let body: React.ReactNode
  if (!ready || (day.isPending && !day.data)) {
    // Grey blocks in the page's place, as the frame drew while the check ran, not a full-screen spinner inside the shell (2026-11-23).
    body = <ModulePageSkeleton variant="list" label="Loading your day" />
  } else if (day.isError && !day.data) {
    body = (
      <div className="boe-empty">
        <p className="boe-empty-title">Your day could not be loaded</p>
        <p>Check your connection and try again.</p>
        <button type="button" className="boe-btn boe-btn-secondary" onClick={() => day.refetch()}>Try again</button>
      </div>
    )
  } else {
    body = (
      <div className={s.day}>
        <div className={s.progress}>
          <span className={s.progressText}><b>{done}</b> done today, <b>{needs}</b> {needs === 1 ? 'needs' : 'need'} you now</span>
          <span className={s.progressTrack} aria-hidden="true"><span className={s.progressFill} style={{ width: `${done + needs ? Math.round((done / (done + needs)) * 100) : 0}%` }} /></span>
        </div>

        {hint.show && first && (
          <div className={s.hint}>
            <span><b>New here?</b> Start with the lead on top. Call, then write what happened. The next lead comes up on its own.</span>
            <button type="button" className="boe-btn boe-btn-secondary" onClick={hint.dismiss}>Got it</button>
          </div>
        )}

        <div className={s.viewsBar}>
        <div className={s.views} role="group" aria-label="Lists">
          {VIEWS.map(v => (
            <button key={v.key} type="button" className={`${s.view}${v.key === 'need' ? ` ${s.viewNeed}` : v.key === 'old' ? ` ${s.viewOld}` : ''}`} aria-pressed={view === v.key} onClick={() => setView(v.key)}>
              {v.label} <span className={s.count}>{count(v.key)}</span>
            </button>
          ))}
        </div>
        <select className={`${s.filter} ${s.sizePick}${size ? ` ${s.filterSet}` : ''}`} aria-label="Size (read by AI)" value={size} onChange={e => pickSize(e.target.value)}>
          <option value="">Any size</option>
          {SIZES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        </div>

        {old && shown.length > 0 && (
          <div className={s.note}><span><b>Brought over from ClickUp and never worked in BOE One.</b> They are kept apart so they do not hide live leads. Update one and it joins your normal list.</span></div>
        )}

        {first ? (
          <Hero lead={first} today={today} now={now} canWork={!readOnly} busy={work.busy}
            onOpen={log => setOpen({ id: first.id, log })} onWhatsApp={() => work.openWhatsApp(first)} onNoAnswer={() => work.noAnswer(first)} />
        ) : size && shown.length === 0 ? (
          <section className={s.done}>
            <h2>No leads of this size in this list</h2>
            <p>Leads marked “Ask first” have no size yet, so they are not shown here.</p>
            <button type="button" className="boe-btn boe-btn-secondary" onClick={() => pickSize('')}>Show every size</button>
          </section>
        ) : need ? (
          <section className={s.done}>
            <Check aria-hidden="true" />
            <h2>Nobody is waiting for you</h2>
            <p>{others > 0 ? `${plural(others, 'other follow-up is', 'other follow-ups are')} due today or earlier.` : `${plural(day.data?.coming_up ?? 0, 'lead comes', 'leads come')} up in the next 7 days.`}</p>
            {others > 0 && <button type="button" className="boe-btn boe-btn-secondary" onClick={() => setView('all')}>Show them</button>}
          </section>
        ) : shown.length === 0 && (
          <section className={s.done}>
            <Check aria-hidden="true" />
            <h2>{view === 'all' ? 'All done for now' : 'Nothing in this list'}</h2>
            <p>{view === 'all' ? `Nothing is overdue. ${plural(day.data?.coming_up ?? 0, 'lead comes', 'leads come')} up in the next 7 days.` : 'Pick another list above.'}</p>
          </section>
        )}

        {rest.length > 0 && (
          <>
            {!old && <h2 className={s.then}>Then, in this order</h2>}
            <div className={`${s.rows}${need ? ` ${s.rowsNeed}` : ''}`}>
              {rest.map(lead => <Row key={lead.id} lead={lead} today={today} now={now} onOpen={() => setOpen({ id: lead.id, log: false })} />)}
            </div>
          </>
        )}

        {need && first && others > 0 && (
          <div className={s.note}>
            <span>{plural(others, 'other follow-up is', 'other follow-ups are')} also due today or earlier. Finish this list first.</span>
            <button type="button" className="boe-btn boe-btn-secondary" onClick={() => setView('all')}>Show all</button>
          </div>
        )}

        <Link className={s.more} href="/sales/board">Coming up in the next 7 days<b>{day.data?.coming_up ?? 0}</b></Link>
      </div>
    )
  }

  return (
    <SalesFrame title="My day" subtitle={`${dayLabelLong(today).slice(0, -5)}, most important first`}>
      {body}
      {open && <WorkPanel leadId={open.id} work={work} nav={{ ids: shown.map(l => l.id), label: 'on My day', peek: id => { const lead = shown.find(l => l.id === id); return lead ? { lead, canWork: !readOnly } : undefined } }} onNavigate={id => setOpen({ id, log: false })} focusLog={open.log} closeAfterPost onClose={() => setOpen(null)} />}
      {work.node}
    </SalesFrame>
  )
}

function Hero({ lead, today, now, canWork, busy, onOpen, onWhatsApp, onNoAnswer }: {
  lead: WorkLead; today: string; now: number; canWork: boolean; busy: boolean
  onOpen: (log: boolean) => void; onWhatsApp: () => void; onNoAnswer: () => void
}) {
  const inner = (run: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); run() }
  return (
    <section className={`${s.hero}${lead.stuck ? ` ${s.heroStuck}` : ''}`} aria-label="Next lead" onClick={() => onOpen(false)}>
      <div className={s.heroTop}>
        <span className={s.heroTag}>Next lead</span>
        {lead.urgent ? <UrgentWhy lead={lead} today={today} now={now} /> : <span className={s.heroWhy}>{whyFirst(lead, today)}</span>}
        <Due lead={lead} today={today} />
      </div>
      <div className={s.heroMain}>
        <div>
          <h2 className={`${s.heroName}${lead.name ? '' : ` ${s.phoneName}`}`}>{leadTitle(lead)}</h2>
          <LeadChips lead={lead} now={now} />
        </div>
        <div className={s.heroDo}>
          <StepLine step={lead.next_step}><Flag lead={lead} now={now} /></StepLine>
          <p>{lead.read?.summary || (lead.requirement ?? lastLabel(lead, today))}</p>
        </div>
      </div>
      <div className={s.heroActs}>
        <a className="boe-btn boe-btn-primary" href={telHref(lead.phone)} onClick={e => e.stopPropagation()}><Phone aria-hidden="true" />Call {formatPhone(lead.phone)}</a>
        <button type="button" className="boe-btn boe-btn-secondary" disabled={!canWork} onClick={inner(() => onOpen(true))}><Pencil aria-hidden="true" />Update</button>
        <button type="button" className="boe-btn boe-btn-secondary" disabled={!canWork} onClick={inner(onWhatsApp)}><MessageCircle aria-hidden="true" />WhatsApp</button>
        <button type="button" className="boe-btn boe-btn-secondary" disabled={!canWork || busy} onClick={inner(onNoAnswer)}><PhoneMissed aria-hidden="true" />No answer</button>
      </div>
    </section>
  )
}

function Row({ lead, today, now, onOpen }: { lead: WorkLead; today: string; now: number; onOpen: () => void }) {
  return (
    <article
      className={`${s.row}${lead.stuck ? ` ${s.rowStuck}` : ''}`}
      tabIndex={0}
      aria-label={leadTitle(lead)}
      onClick={onOpen}
      onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen() }}
    >
      <div className={s.rowWho}>
        <h3 className={`${s.name}${lead.name ? '' : ` ${s.phoneName}`}`}>{leadTitle(lead)}</h3>
        <ScoreChip read={readOf(lead)} />
        <TempChip value={lead.temperature} />
        <ValueChip paise={lead.expected_value_paise} />
        <ChatWaiting since={lead.chat_waiting_since} now={now} />
      </div>
      <div className={s.rowWhat}><UrgentWhy lead={lead} today={today} now={now} /><StepLine step={lead.next_step} /></div>
      <div className={s.rowFlag}>{lead.old ? <span className={s.flag}>{receivedLabel(lead.received_on, today)}</span> : !lead.urgent && <Flag lead={lead} now={now} />}</div>
      <div className={s.rowDue}><Due lead={lead} today={today} /></div>
      <a className={s.rowCall} href={telHref(lead.phone)} aria-label={`Call ${leadTitle(lead)}`} onClick={e => e.stopPropagation()}><Phone aria-hidden="true" /></a>
    </article>
  )
}
