'use client'

// The simple task screen: one list, and the open task beside it.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, Check, ChevronDown, ChevronRight, CircleCheckBig, House, ListFilter, ListTodo, MessageSquare, Paperclip, PanelsTopLeft, Search, Send, X } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { istDateOf, istToday } from '@/lib/istDate'
import { useActiveUsers, useAllUserNames } from '@/hooks/queries/useMyTasks'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useUnreadMessages } from '@/hooks/queries/useMessages'
import { useTopTasks } from '@/hooks/queries/useTopTasks'
import { useUnreadNotifications } from '@/hooks/queries/useUnreadNotifications'
import { useWorkSearch, useWorkTasks, workTasksKey } from '@/hooks/queries/useWorkTasks'
import { blankTask, type NewTask } from '@/lib/tasks/work/newTask'
import { markTaskRead, togglePin } from '@/lib/tasks/work/workActions'
import {
  NO_FILTER, dayLabel, daysLate, dueDay, hasNewComment, inView, isFinished, needsMyReply, otherOn, passes, searchGroups, searchWords, taskName, orderWords, orderTag, whoIsLate, workGroups, workStatus,
  type WorkFilter, type WorkTask, type WorkView,
} from '@/lib/tasks/work/workList'
import { taskDetailHref } from '@/lib/tasks/taskReturnPath'
import { Chip, PriorityFlag, SelectField } from './fields'
import { MessagesView } from './MessagesView'
import { NewTaskBox } from './NewTaskBox'
import { useOpenedTask, useTaskAnswers } from './useTaskAnswers'
import { Pill, WorkTaskPanel } from './WorkTaskPanel'
import s from './work.module.css'

/** The task being written, by person. Kept the same way. */
const newTasks = new Map<string, NewTask>()

export function WorkScreen({ me }: { me: string }) {
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()
  const params = useSearchParams()
  const openId = params.get('task')

  const query = useWorkTasks(me)
  const tasks = useMemo(() => query.data ?? [], [query.data])
  const { data: names = {} } = useAllUserNames()
  const { data: people = [] } = useActiveUsers()
  const { data: pins } = useTopTasks(me)
  const pinned = pins?.pinnedIds ?? NOTHING

  const [typed, setTyped] = useState('')
  const [searched, setSearched] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearched(typed), 250)
    return () => clearTimeout(timer)
  }, [typed])
  const searching = searchWords(typed).length > 0
  const search = useWorkSearch(me, searched, names)

  const { open, one, quotationId } = useOpenedTask(supabase, me, query.data, openId)
  // A link names only the task; the menu then follows whose task it is.
  const asked = params.get('view')
  const view: WorkView = asked ? (asked === 'by' ? 'by' : 'my') : open && !inView(open, me, 'my') ? 'by' : 'my'
  const lateOpen = view === 'by' && !openId && params.get('late') === '1'
  const unread = useUnreadNotifications()

  // Messages are another page of this screen: ?view=messages, and ?view=team-messages for the admin's reading.
  const { permissionsByModule } = usePermissionContext()
  const mayReadAll = (permissionsByModule.get('task_management') ?? []).some(p => p.actionKey === 'read_all_messages' && p.allowed)
  const readingTeam = asked === 'team-messages' && mayReadAll
  const inMessages = !openId && (asked === 'messages' || readingTeam)
  const newMessages = useUnreadMessages(me)
  const goMessages = ({ reading, other }: { reading?: string | null; other?: string | null }) => {
    const q = new URLSearchParams()
    const whose = reading === undefined ? (readingTeam ? params.get('person') ?? '' : null) : reading
    q.set('view', whose === null ? 'messages' : 'team-messages')
    if (whose) q.set('person', whose)
    if (other) q.set('with', other)
    window.history.pushState(null, '', `/tasks/work?${q}`)
  }
  const today = istToday()

  const [, redraw] = useState(0)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const [filter, setFilter] = useState<WorkFilter>(NO_FILTER)
  const [filterOpen, setFilterOpen] = useState(false)
  const filterBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!filterOpen) return
    const onClick = (e: MouseEvent) => { if (filterBox.current && !e.composedPath().includes(filterBox.current)) setFilterOpen(false) }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [filterOpen])
  const nameOf = (id: string | null) => (id && names[id]) || 'Team member'
  const firstName = (id: string | null) => nameOf(id).split(' ')[0]
  const { answer, refresh, draftOf, setDraft, setMessage, noticeOf, going, toast } = useTaskAnswers({
    supabase, me, nameOf, onAnswered: taskId => { if (openId === taskId) close() },
  })

  const newTask = newTasks.get(me) ?? blankTask(today)
  const setNewTask = (next: NewTask | null) => {
    if (next) newTasks.set(me, next)
    else newTasks.delete(me)
    redraw(n => n + 1)
  }

  // ── Where we are: the address, so Back closes a task and a link opens one ──
  const go = (next: { view?: WorkView; task?: string | null; late?: boolean }) => {
    const q = new URLSearchParams()
    const task = next.task === undefined ? openId : next.task
    if ((next.view ?? view) === 'by') q.set('view', 'by')
    else if (task) q.set('view', 'my')
    if (task) q.set('task', task)
    if (next.late) q.set('late', '1')
    const qs = q.toString()
    window.history.pushState(null, '', `/tasks/work${qs ? `?${qs}` : ''}`)
  }
  const close = () => {
    const row = openId && document.getElementById(`work-row-${openId}`)
    go({ task: null })
    if (row) row.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!open && !lateOpen) return
    const onKey = (e: KeyboardEvent) => {
      // The photo viewer, a menu and the meeting window close first; typing in the search or the new task is not "close".
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[aria-modal="true"], [role="menu"]')) return
      if ((e.target as Element).closest?.('header, form[data-on]')) return
      close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const notNeeded = async (t: WorkTask) => {
    if (!await markTaskRead(supabase, t.id, true)) { setMessage({ text: 'That was not saved. Please try again.', bad: true }); return }
    void queryClient.invalidateQueries({ queryKey: workTasksKey(me) })
    setMessage({
      text: 'Marked as not needed.',
      action: { label: 'Undo', run: () => { void markTaskRead(supabase, t.id, false).then(() => queryClient.invalidateQueries({ queryKey: workTasksKey(me) })) } },
    })
  }

  const pin = async (t: WorkTask) => {
    const result = await togglePin(supabase, me, t.id, pinned)
    await queryClient.invalidateQueries({ queryKey: ['top-tasks'] })
    setMessage(result.ok ? { text: pinned.has(t.id) ? 'Unpinned.' : 'Pinned to the top of My tasks.' } : { text: result.message, bad: true })
  }

  const copy = (t: WorkTask) => {
    if (newTask.title.trim() || newTask.files.length > 0) { setMessage({ text: 'You are already writing a new task. Add it or clear it first.', bad: true }); return }
    setNewTask({ ...blankTask(today), title: t.title, note: t.note ?? '', to: '', order: orderTag(t.title).no === t.order_number ? null : t.order_number, high: t.priority === 'high' })
    setTyped('')
    go({ task: null })
    // The title first: it opens the box the person is in.
    setTimeout(() => {
      document.getElementById('work-new-title')?.focus()
      setTimeout(() => document.getElementById('work-new-person')?.focus())
    })
  }

  const created = (id: string, to: string, trouble: Promise<string | null>) => {
    setNewTask(null)
    const at: WorkView = to === me ? 'my' : 'by'
    setMessage({
      text: to === me ? 'Task added.' : `Task sent to ${firstName(to)}.`,
      action: at === view ? undefined : { label: 'View', run: () => { setFilter(NO_FILTER); go({ view: at, task: id }) } },
    })
    void refresh()
    void trouble.then(text => { if (text) { setMessage({ text, bad: true }); void refresh() } })
  }

  // ── Drawing ────────────────────────────────────────────────────────────────
  /** What needs me there: a reply, or my approval. */
  const waiting = (v: WorkView) => tasks.filter(t => inView(t, me, v) && (needsMyReply(t, me) || (v === 'by' && t.status === 'pending_approval'))).length
  const mine = tasks.filter(t => inView(t, me, view))
  const replies = mine.filter(t => needsMyReply(t, me))
  const filtering = filter.person || filter.priority || filter.status
  const found = search.data ?? []
  const groups = searching ? searchGroups(found, today) : workGroups(mine.filter(t => passes(t, filter, me)), me, view, today, pinned)
  const looking = searching && (typed !== searched || search.isPending)
  const others = [...new Set([...mine.map(t => otherOn(t, me)), ...(filter.person ? [filter.person] : [])])].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
  const team = view === 'by' ? whoIsLate(tasks, me, today) : []
  const teamLate = team.filter(p => p.late > 0).length

  const navItem = (v: WorkView, label: string, short: string, Icon: typeof Send) => (
    <button type="button" aria-current={!inMessages && view === v ? 'page' : undefined} onClick={() => { setFilter(NO_FILTER); setTyped(''); go({ view: v, task: null }) }}>
      <Icon aria-hidden="true" /><span className={s.long}>{label}</span><span className={s.short}>{short}</span>
      {waiting(v) > 0 && <em className={s.fresh} title={v === 'by' ? 'Waiting for your approval or reply' : 'Waiting for your reply'}>{waiting(v)}</em>}
    </button>
  )

  return (
    <div className={s.app}>
      <nav className={s.nav} aria-label="Tasks menu">
        <div className={s.brand}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/svg/boe-one-app-icon.svg" alt="" width={28} height={28} /><b>BOE One</b>
        </div>
        {navItem('my', 'My tasks', 'My tasks', ListTodo)}
        {navItem('by', 'Assigned by me', 'Assigned', Send)}
        <button type="button" aria-current={inMessages ? 'page' : undefined} onClick={() => goMessages({ reading: null })}>
          <MessageSquare aria-hidden="true" /><span>Messages</span>
          {newMessages > 0 && <em className={s.fresh} aria-label={`${newMessages} new`}>{newMessages}</em>}
        </button>
        <AppLink href="/notifications">
          <Bell aria-hidden="true" /><span>Alerts</span>
          {unread > 0 && <em className={s.fresh}>{unread}</em>}
        </AppLink>
        <AppLink href={view === 'by' ? '/tasks/assigned-by-me/completed' : '/tasks/my/completed'} className={s.wide}>
          <CircleCheckBig aria-hidden="true" /><span>Completed</span>
        </AppLink>
        <AppLink href="/dashboard" className={`${s.wide} ${s.foot}`}><PanelsTopLeft aria-hidden="true" /><span>Old task pages</span></AppLink>
        <AppLink href="/modules"><House aria-hidden="true" /><span className={s.long}>All modules</span><span className={s.short}>Modules</span></AppLink>
      </nav>

      {inMessages && (
        <MessagesView me={me} today={today} team={people.find(p => p.id === me)?.team ?? 'sales'} names={names} supabase={supabase}
          reading={readingTeam ? params.get('person') ?? '' : null} mayReadAll={mayReadAll} other={params.get('with')}
          go={goMessages} onOpenTask={id => window.history.pushState(null, '', `/tasks/work?task=${id}`)} onSay={(text, bad) => setMessage({ text, bad })} />
      )}
      {!inMessages && <div className={s.body} data-open={!!openId || lateOpen}>
        <section className={`${s.list} ${view === 'by' && !searching ? s.by : ''}`} aria-label={view === 'my' ? 'My tasks' : 'Assigned by me'}>
          <header className={s.head}>
            <h1>{view === 'my' ? 'My tasks' : 'Assigned by me'}</h1>
            {(replies.length > 0 || filter.status === 'reply') && (
              <button type="button" className={s.quiet} aria-pressed={!searching && filter.status === 'reply'} onClick={() => { setTyped(''); setFilter({ ...filter, status: filter.status === 'reply' ? '' : 'reply' }) }}>
                Reply needed <b data-tone="brand">{replies.length}</b>
              </button>
            )}
            {view === 'by' && team.length > 0 && (
              <button type="button" className={s.quiet} aria-pressed={lateOpen} onClick={() => go({ task: null, late: !lateOpen })}>
                Who is late {teamLate > 0 && <b>{teamLate}</b>}
              </button>
            )}
            <label className={s.search}>
              <Search aria-hidden="true" />
              <input type="search" aria-label="Search all tasks" placeholder="Search" title="Title, order number, person or comment; finished tasks too" autoComplete="off"
                value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setTyped('') }} />
            </label>
            <div className={s.filtering} ref={filterBox} onKeyDown={e => { if (e.key === 'Escape' && filterOpen) { setFilterOpen(false); document.getElementById('work-filter')?.focus() } }}>
            <button type="button" id="work-filter" className={s.quiet} title="Filter" aria-expanded={filterOpen && !searching} aria-pressed={!searching && !!filtering} onClick={() => { setTyped(''); setFilterOpen(searching || !filterOpen) }}><ListFilter aria-hidden="true" /><span>Filter</span></button>
            {filterOpen && !searching && (
            <div className={s.filter} role="group" aria-label="Filter">
              <SelectField label="Person" value={filter.person} onChange={person => setFilter({ ...filter, person })} options={[['', 'Anyone'], ...others.map(id => [id, id === me ? 'Me' : nameOf(id)] as const)]} />
              <SelectField label="Priority" value={filter.priority} onChange={v => setFilter({ ...filter, priority: v as WorkFilter['priority'] })} options={[['', 'Any priority'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]} />
              <SelectField label="Status" value={filter.status} onChange={v => setFilter({ ...filter, status: v as WorkFilter['status'] })}
                options={[['', 'Any status'], ['reply', 'Reply needed'], ...(view === 'by' ? [['unopened', 'Not opened'] as const] : []), ['hold', 'On hold']]} />
            </div>
            )}
            </div>
          </header>

          {filtering && !searching && (
            <div className={s.only}>
              <span>Only</span>
              {filter.person && <Chip name={filter.person === me ? 'Me' : nameOf(filter.person)} onRemove={() => setFilter({ ...filter, person: '' })} />}
              {filter.priority && <Chip name={{ high: 'High', medium: 'Medium', low: 'Low' }[filter.priority]} onRemove={() => setFilter({ ...filter, priority: '' })} />}
              {filter.status && <Chip name={{ reply: 'Reply needed', unopened: 'Not opened', hold: 'On hold' }[filter.status]} onRemove={() => setFilter({ ...filter, status: '' })} />}
            </div>
          )}

          <NewTaskBox me={me} view={view} today={today} team={people.find(p => p.id === me)?.team ?? 'sales'} supabase={supabase} people={people}
            draft={newTask} onDraft={change => setNewTask({ ...(newTasks.get(me) ?? blankTask(today)), ...change })} onClear={() => setNewTask(null)} onCreated={created} />

          {query.isError && (
            <p className={s.trouble} role="alert">
              {query.data ? 'The list could not be refreshed. It may be out of date.' : 'Your tasks could not be loaded.'}
              <button type="button" className={s.button} onClick={() => void query.refetch()}>Try again</button>
            </p>
          )}

          <div className={s.scroll}>
            {search.isError && searching && (
              <p className={s.trouble} role="alert">The search did not work.<button type="button" className={s.button} onClick={() => void search.refetch()}>Try again</button></p>
            )}
            {query.isPending && !searching && <p className={s.empty} role="status">Loading your tasks…</p>}
            {groups.length > 0 && (
              <div className={`${s.row} ${s.titles}`} aria-hidden="true">
                {(searching || view === 'my') && <span />}<span>Task</span><span>{searching ? 'Person' : view === 'my' ? 'From' : 'To'}</span>
                <span>{searching ? 'Date' : 'Due'}</span><span>Status</span>{!searching && view === 'by' && <span className={s.cLast}>Last update</span>}
              </div>
            )}
            {groups.map(g => {
              const shut = folded.has(view + g.key)
              return (
                <section key={g.key} data-group={g.key}>
                  <h2 className={s.group}>
                    <button type="button" aria-expanded={!shut} onClick={() => setFolded(old => {
                      const next = new Set(old)
                      if (!next.delete(view + g.key)) next.add(view + g.key)
                      return next
                    })}>
                      <b data-tone={g.tone}>{g.label}</b><span>{g.tasks.length}</span>{shut ? <ChevronRight aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                    </button>
                  </h2>
                  {!shut && g.tasks.map(t => (
                    <Row key={t.id} task={t} me={me} view={searching ? 'found' : view} today={today} open={t.id === openId} going={going.has(t.id)}
                      person={otherOn(t, me) === me ? 'Me' : nameOf(otherOn(t, me))}
                      draft={!!draftOf(t.id).trim()} onOpen={() => go({ task: t.id })} onFinish={() => answer(t, 'finish')} onApprove={() => answer(t, 'approve')} />
                  ))}
                </section>
              )
            })}
            {searching
              ? groups.length === 0 && !search.isError && <p className={s.empty} role="status">{looking ? 'Searching…' : `No task found for “${typed.trim()}”.`}</p>
              : query.data && groups.length === 0 && (
                filtering
                  ? <div className={s.empty}><p>No task matches this filter.</p><button type="button" className={s.button} onClick={() => setFilter(NO_FILTER)}>Show all</button></div>
                  : <p className={s.empty}>{view === 'my' ? 'You have no open tasks.' : 'Nobody has an open task from you.'}</p>
              )}
            {!searching && query.data && <AppLink href={view === 'by' ? '/tasks/assigned-by-me/completed' : '/tasks/my/completed'} className={`${s.quiet} ${s.ending}`}><CircleCheckBig aria-hidden="true" />Completed tasks</AppLink>}
          </div>
        </section>

        {lateOpen && (
          <section className={s.panel} aria-label="Who is late">
            <div className={s.bar}>
              <button type="button" className={s.icon} aria-label="Close" title="Close" onClick={close}><X aria-hidden="true" /></button>
            </div>
            <div className={s.detail}>
              <h2>Who is late</h2>
              <p className={s.soft}>Open tasks you gave. Click a person to see only theirs.</p>
              <table className={s.team}>
                <thead><tr><th scope="col">Person</th><th scope="col">Late</th><th scope="col">Open</th><th scope="col">Not opened</th><th scope="col">Last reply</th></tr></thead>
                <tbody>
                  {team.map(p => (
                    <tr key={p.id}>
                      <td><button type="button" onClick={() => { setTyped(''); setFilter({ ...NO_FILTER, person: p.id }); go({ task: null }) }}>{nameOf(p.id)}</button></td>
                      <td>{p.late > 0 ? <span className={s.lateText}>{p.late}</span> : 0}</td><td>{p.open}</td><td>{p.unopened}</td>
                      <td>{p.last ? dayLabel(istDateOf(p.last), today) : 'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {openId && (
          <section className={s.panel} aria-label="Open task">
            {open && !quotationId && !going.has(open.id)
              ? <WorkTaskPanel key={open.id} task={open} me={me} today={today} names={names} supabase={supabase} people={people}
                  draft={draftOf(open.id)} onDraft={text => setDraft(open.id, text)} notice={noticeOf(open.id)}
                  pinned={pinned.has(open.id)} onPin={() => void pin(open)} onSay={(text, bad) => setMessage({ text, bad })}
                  onClose={close} onCopy={() => copy(open)} onAnswer={(kind, words, files) => answer(open, kind, words, files)} onNotNeeded={() => void notNeeded(open)} />
              : query.data && !one.isLoading && !open && (
                <div className={s.empty}>
                  <p>{one.isError ? 'This task could not be loaded.' : 'This task is not one of yours, or it was deleted.'}</p>
                  <p><AppLink href={taskDetailHref(openId, '/tasks/work')}>Open its full page</AppLink></p>
                  <button type="button" className={s.button} onClick={close}>Close</button>
                </div>
              )}
          </section>
        )}
      </div>}

      {toast}
    </div>
  )
}

const NOTHING: ReadonlySet<string> = new Set()

type RowProps = {
  task: WorkTask; me: string; view: WorkView | 'found'; today: string; person: string
  open: boolean; going: boolean; draft: boolean
  onOpen: () => void; onFinish: () => void; onApprove: () => void
}

function Row({ task, me, view, today, person, open, going, draft, onOpen, onFinish, onApprove }: RowProps) {
  const name = taskName(task)
  const no = orderWords(task)
  const status = workStatus(task, me)
  const review = task.status === 'pending_approval'
  const finished = isFinished(task)
  /** The open task has its own Approve; here it says its state instead. */
  const canApprove = view === 'by' && review && !going && !open
  /** Its group heading says the same. */
  const said = view !== 'found' && review
  const canTick = !review && !finished && task.assigned_to === me
  const closedAt = task.completed_at ?? task.cancelled_at
  const [first, ...rest] = person.split(' ')
  const late = daysLate(task, today) ?? 0
  const due = finished ? (closedAt ? dayLabel(istDateOf(closedAt), today) : '') : late > 0 && !review ? <span className={s.lateText}>{late} day{late > 1 ? 's' : ''} late</span> : dayLabel(dueDay(task), today)
  const reply = needsMyReply(task, me)
  const state = <Pill tone={reply ? 'brand' : status.tone}>{reply ? 'Reply needed' : status.label}</Pill>
  const who = <>{first}{rest.length > 0 && <span className={s.lastName}> {rest.join(' ')}</span>}</>
  return (
    <div className={s.row} data-open={open} data-going={going}>
      {view !== 'by' && (!canTick ? <span /> : (
        <button type="button" className={s.tick} aria-pressed={going} disabled={going} onClick={onFinish} aria-label={`Mark done: ${name}`} title="Mark done"><i><Check aria-hidden="true" /></i></button>
      ))}
      <button type="button" id={`work-row-${task.id}`} className={s.open} disabled={going} onClick={onOpen} data-new={hasNewComment(task, me)}>
        <span className={s.title} title={name}>{no && <span className={s.orderNo}>{no}</span>}{name.slice(no.length)}</span>
        {hasNewComment(task, me) && <i className={s.news} role="img" aria-label="New comment" title="New comment" />}
        {task.is_urgent && <Pill tone="amber">Important</Pill>}
        {draft && !going && <Pill>Draft</Pill>}
        {task.files.length > 0 && <Paperclip className={s.clip} role="img" aria-label="Has files" />}
        <PriorityFlag priority={task.priority} />
      </button>
      <span className={s.cWho} title={person}>{who}</span>
      <span className={s.cDue}>{due}</span>
      <span className={s.cState}>{canApprove ? <button type="button" className={s.button} onClick={onApprove} aria-label={`Approve: ${name}`}>Approve</button> : !said && state}</span>
      {view === 'by' && <span className={s.cLast}>{task.last_update_at && task.last_update_at !== task.created_at ? dayLabel(istDateOf(task.last_update_at), today) : 'None'}</span>}
      {/* The same facts in one line, for a phone and for the list beside an open task. */}
      <span className={s.meta}><span>{who}</span><span className={s.metaDue}>{due}</span>{!said && !canApprove && state}</span>
    </div>
  )
}
