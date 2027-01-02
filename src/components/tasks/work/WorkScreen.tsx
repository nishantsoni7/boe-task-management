'use client'

// The simple task screen: one list, and the open task beside it.

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, Check, ChevronDown, ChevronRight, CircleCheckBig, House, ListTodo, Paperclip, PanelsTopLeft, Plus, Send } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { istDateOf, istToday } from '@/lib/istDate'
import { useAllUserNames } from '@/hooks/queries/useMyTasks'
import { useUnreadNotifications } from '@/hooks/queries/useUnreadNotifications'
import { useWorkTasks, workTasksKey } from '@/hooks/queries/useWorkTasks'
import { createHeldActions, type Held } from '@/lib/tasks/work/heldActions'
import { approveTask, finishTask, markTaskRead, sendBackTask, type WorkResult } from '@/lib/tasks/work/workActions'
import {
  dayLabel, daysLate, dueDay, hasNewComment, inView, needsMyReply, orderTag, workGroups, workStatus,
  type WorkTask, type WorkView,
} from '@/lib/tasks/work/workList'
import { taskDetailHref } from '@/lib/tasks/taskReturnPath'
import { Pill, WorkTaskPanel } from './WorkTaskPanel'
import s from './work.module.css'

/** Half-written replies, by person and task. Outside the component: nothing typed is lost by moving around the app. */
const drafts = new Map<string, string>()

type Message = { text: string; undo?: () => void; bad?: boolean }

export function WorkScreen({ me }: { me: string }) {
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()
  const params = useSearchParams()
  const view: WorkView = params.get('view') === 'by' ? 'by' : 'my'
  const openId = params.get('task')

  const query = useWorkTasks(me)
  const tasks = useMemo(() => query.data ?? [], [query.data])
  const { data: names = {} } = useAllUserNames()
  const unread = useUnreadNotifications()
  const today = istToday()

  const [, redraw] = useState(0)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const [replyOnly, setReplyOnly] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  /** Why a task did not go through, shown inside that task. */
  const [notice, setNotice] = useState<{ taskId: string; text: string } | null>(null)
  const [held, setHeld] = useState<Held[]>([])
  const [actions] = useState(() => createHeldActions(setHeld))
  /** Sent, and waiting for the list to be read again. */
  const [sending, setSending] = useState<readonly string[]>([])

  const nameOf = (id: string | null) => (id && names[id]) || 'Team member'
  const firstName = (id: string | null) => nameOf(id).split(' ')[0]
  const draftKey = (taskId: string) => `${me}:${taskId}`
  const draftOf = (taskId: string) => drafts.get(draftKey(taskId)) ?? ''
  const setDraft = (taskId: string, text: string) => {
    if (text) drafts.set(draftKey(taskId), text)
    else drafts.delete(draftKey(taskId))
    redraw(n => n + 1)
  }

  // ── Where we are: the address, so Back closes a task and a link opens one ──
  const go = (next: { view?: WorkView; task?: string | null }) => {
    const q = new URLSearchParams()
    if ((next.view ?? view) === 'by') q.set('view', 'by')
    const task = next.task === undefined ? openId : next.task
    if (task) q.set('task', task)
    const qs = q.toString()
    window.history.pushState(null, '', `/tasks/work${qs ? `?${qs}` : ''}`)
  }
  const close = () => {
    const row = openId && document.getElementById(`work-row-${openId}`)
    go({ task: null })
    if (row) row.focus({ preventScroll: true })
  }

  // ── Held actions are never dropped ─────────────────────────────────────────
  const busy = held.length > 0 || sending.length > 0
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') actions.sendAll() }
    document.addEventListener('visibilitychange', onHide)
    return () => { document.removeEventListener('visibilitychange', onHide); actions.sendAll() }
  }, [actions])
  useEffect(() => {
    if (!busy) return
    const onLeave = (e: BeforeUnloadEvent) => { actions.sendAll(); e.preventDefault() }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [busy, actions])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(null), message.bad ? 9000 : 5000)
    return () => clearTimeout(timer)
  }, [message])

  // ── Opening a task marks it opened ─────────────────────────────────────────
  const open = tasks.find(t => t.id === openId) ?? null
  const openTaskId = open?.id
  const lastCommentAt = open?.last[0]?.created_at
  useEffect(() => {
    if (!openTaskId) return
    void markTaskRead(supabase, openTaskId).then(ok => {
      if (!ok) return
      const now = new Date().toISOString()
      queryClient.setQueryData<WorkTask[]>(workTasksKey(me), old => old?.map(t => t.id !== openTaskId ? t : {
        ...t,
        reads: [...t.reads.filter(r => r.user_id !== me), {
          user_id: me,
          // Never behind the comment on screen, whatever this computer's clock says.
          read_at: lastCommentAt && lastCommentAt > now ? lastCommentAt : now,
          reply_not_needed_at: t.reads.find(r => r.user_id === me)?.reply_not_needed_at ?? null,
        }],
      }))
    })
  }, [openTaskId, lastCommentAt, me, supabase, queryClient])

  useEffect(() => {
    if (!openTaskId) return
    const onKey = (e: KeyboardEvent) => {
      // The photo viewer closes first; it takes the key itself.
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[aria-modal="true"]')) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ── The three answers ──────────────────────────────────────────────────────
  const act = (task: WorkTask, label: string, send: (words: string) => Promise<WorkResult>, words: string) => {
    if (sending.includes(task.id)) return
    const started = actions.hold(task.id, label, () => {
      setSending(ids => [...ids, task.id])
      void send(words)
        .catch((e): WorkResult => { console.error('[work] action failed:', e); return { ok: false, message: 'Something went wrong. Please try again.' } })
        .then(async result => {
          // Only the words that were sent are cleared: something newer may have been typed since.
          if ((result.ok || result.commentSent) && drafts.get(draftKey(task.id))?.trim() === words.trim()) setDraft(task.id, '')
          if (!result.ok) {
            setMessage({ text: result.needsNote ? 'This task is not finished yet. Say in one line what you did, then press Mark done.' : result.message, bad: true })
            setNotice({ taskId: task.id, text: result.needsNote ? 'Say in one line what you did, then press Mark done.' : result.message })
          }
          await queryClient.invalidateQueries({ queryKey: ['tasks'] })
          void queryClient.invalidateQueries({ queryKey: ['nav-counts'] })
          void queryClient.invalidateQueries({ queryKey: ['top-tasks'] })
          setSending(ids => ids.filter(id => id !== task.id))
        })
    })
    if (!started) return
    setNotice(null)
    setMessage(null)
    if (openId === task.id) close()
  }
  const finish = (t: WorkTask, words = '') =>
    act(t, t.created_by === me ? 'Done.' : `Done. ${firstName(t.created_by)} will check it.`, w => finishTask(supabase, t, me, w), words)
  const approve = (t: WorkTask, words = '') => act(t, 'Approved.', w => approveTask(supabase, t, me, w), words)
  const sendBack = (t: WorkTask, words: string) => act(t, `Sent back to ${firstName(t.assigned_to)}.`, w => sendBackTask(supabase, t, me, w), words)

  const notNeeded = async (t: WorkTask) => {
    if (!await markTaskRead(supabase, t.id, true)) { setMessage({ text: 'That was not saved. Please try again.', bad: true }); return }
    void queryClient.invalidateQueries({ queryKey: workTasksKey(me) })
    setMessage({
      text: 'Marked as not needed.',
      undo: () => { void markTaskRead(supabase, t.id, false).then(() => queryClient.invalidateQueries({ queryKey: workTasksKey(me) })) },
    })
  }

  // ── Drawing ────────────────────────────────────────────────────────────────
  const count = (v: WorkView) => tasks.filter(t => inView(t, me, v) && (v === 'by' || t.status !== 'pending_approval')).length
  const waiting = (v: WorkView) => tasks.filter(t => inView(t, me, v) && needsMyReply(t, me)).length
  const mine = tasks.filter(t => inView(t, me, view))
  const replies = mine.filter(t => needsMyReply(t, me))
  const filtering = replyOnly && replies.length > 0
  const groups = workGroups(filtering ? replies : mine, me, view, today)
  const going = new Set([...held.map(h => h.taskId), ...sending])
  const heldText = held.length > 1 ? `${held.length} tasks done.` : held[0]?.label

  const navItem = (v: WorkView, label: string, short: string, Icon: typeof Send) => (
    <button type="button" aria-current={view === v ? 'page' : undefined} onClick={() => { setReplyOnly(false); go({ view: v, task: null }) }}>
      <Icon aria-hidden="true" /><span className={s.long}>{label}</span><span className={s.short}>{short}</span>
      {waiting(v) > 0 && <i className={s.dot} role="img" aria-label={`${waiting(v)} waiting for your reply`} title={`${waiting(v)} waiting for your reply`} />}
      {count(v) > 0 && <em>{count(v)}</em>}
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
        <AppLink href="/notifications">
          <Bell aria-hidden="true" /><span className={s.long}>Notifications</span><span className={s.short}>Alerts</span>
          {unread > 0 && <em className={s.red}>{unread}</em>}
        </AppLink>
        <AppLink href={view === 'by' ? '/tasks/assigned-by-me/completed' : '/tasks/my/completed'} className={s.wide}>
          <CircleCheckBig aria-hidden="true" /><span>Completed</span>
        </AppLink>
        <AppLink href="/dashboard" className={`${s.wide} ${s.foot}`}><PanelsTopLeft aria-hidden="true" /><span>Full task pages</span></AppLink>
        <AppLink href="/modules"><House aria-hidden="true" /><span className={s.long}>All modules</span><span className={s.short}>Modules</span></AppLink>
      </nav>

      <div className={s.body} data-open={!!openId}>
        <section className={`${s.list} ${view === 'by' ? s.by : ''}`} aria-label={view === 'my' ? 'My tasks' : 'Assigned by me'}>
          <header className={s.head}>
            <h1>{view === 'my' ? 'My tasks' : 'Assigned by me'}</h1>
            {replies.length > 0 && (
              <button type="button" className={s.quiet} aria-pressed={filtering} onClick={() => setReplyOnly(!filtering)}>
                Reply needed <b>{replies.length}</b>
              </button>
            )}
            <AppLink href={view === 'my' ? '/tasks/create-self' : '/tasks/create'} className={s.button}><Plus aria-hidden="true" />New task</AppLink>
          </header>

          {query.isError && (
            <p className={s.trouble} role="alert">
              {query.data ? 'The list could not be refreshed. It may be out of date.' : 'Your tasks could not be loaded.'}
              <button type="button" className={s.button} onClick={() => void query.refetch()}>Try again</button>
            </p>
          )}

          <div className={s.scroll}>
            {query.isPending && <p className={s.empty} role="status">Loading your tasks…</p>}
            {groups.length > 0 && (
              <div className={`${s.row} ${s.titles}`} aria-hidden="true">
                {view === 'my' && <span />}<span>Task</span><span className={s.cOrder}>Order</span><span className={s.cWho}>{view === 'my' ? 'From' : 'To'}</span>
                {view === 'by' && <span className={s.cLast}>Last update</span>}<span className={s.cDue}>Due</span>{view === 'by' && <span className={s.cAct} />}
              </div>
            )}
            {groups.map(g => {
              const shut = folded.has(view + g.key)
              return (
                <section key={g.key}>
                  <h2 className={s.group}>
                    <button type="button" aria-expanded={!shut} onClick={() => setFolded(old => {
                      const next = new Set(old)
                      if (!next.delete(view + g.key)) next.add(view + g.key)
                      return next
                    })}>
                      <Pill tone={g.tone}>{g.label}</Pill><span>{g.tasks.length}</span>{shut ? <ChevronRight aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                    </button>
                  </h2>
                  {!shut && g.tasks.map(t => (
                    <Row key={t.id} task={t} me={me} view={view} today={today} open={t.id === openId} going={going.has(t.id)}
                      person={view === 'my' && t.created_by === me ? 'Me' : nameOf(view === 'my' ? t.created_by : t.assigned_to)}
                      draft={!!draftOf(t.id).trim()} onOpen={() => go({ task: t.id })} onFinish={() => finish(t)} onApprove={() => approve(t)} />
                  ))}
                </section>
              )
            })}
            {query.data && groups.length === 0 && (
              <p className={s.empty}>{view === 'my' ? 'You have no open tasks.' : 'Nobody has an open task from you.'}</p>
            )}
          </div>
        </section>

        {openId && (
          <section className={s.panel} aria-label="Open task">
            {open && !going.has(open.id)
              ? <WorkTaskPanel key={open.id} task={open} me={me} today={today} names={names} supabase={supabase}
                  draft={draftOf(open.id)} onDraft={text => setDraft(open.id, text)} notice={notice?.taskId === open.id ? notice.text : null}
                  onClose={close} onFinish={w => finish(open, w)} onApprove={w => approve(open, w)} onSendBack={w => sendBack(open, w)} onNotNeeded={() => void notNeeded(open)} />
              : query.data && (
                <div className={s.empty}>
                  <p>This task is not in your open list. It may be finished.</p>
                  <p><AppLink href={taskDetailHref(openId, '/tasks/work')}>Open its full page</AppLink></p>
                  <button type="button" className={s.button} onClick={close}>Close</button>
                </div>
              )}
          </section>
        )}
      </div>

      <div className={s.toast} role="status" aria-live="polite" hidden={!heldText && !message}>
        {heldText
          ? <>{heldText}<button type="button" onClick={() => actions.undoAll()}>Undo</button></>
          : message && <>{message.text}{message.undo && <button type="button" onClick={() => { message.undo?.(); setMessage(null) }}>Undo</button>}</>}
      </div>
    </div>
  )
}

type RowProps = {
  task: WorkTask; me: string; view: WorkView; today: string; person: string
  open: boolean; going: boolean; draft: boolean
  onOpen: () => void; onFinish: () => void; onApprove: () => void
}

function Row({ task, me, view, today, person, open, going, draft, onOpen, onFinish, onApprove }: RowProps) {
  const order = orderTag(task.title)
  const status = workStatus(task, me)
  const review = task.status === 'pending_approval'
  const [first, ...rest] = person.split(' ')
  const late = daysLate(task, today) ?? 0
  const due = late > 0 && !review ? <span className={s.lateText}>{late} day{late > 1 ? 's' : ''} late</span> : dayLabel(dueDay(task), today)
  const tag = order.no ? <Pill>{order.no}{order.item && <span className={s.item}> {order.item}</span>}</Pill> : null
  return (
    <div className={s.row} data-open={open} data-going={going}>
      {view === 'my' && (review ? <span /> : (
        <button type="button" className={s.tick} aria-pressed={going} disabled={going} onClick={onFinish} aria-label={`Mark done: ${order.text}`} title="Mark done"><i><Check aria-hidden="true" /></i></button>
      ))}
      <button type="button" id={`work-row-${task.id}`} className={s.open} disabled={going} onClick={onOpen} data-new={hasNewComment(task, me)}>
        <span className={s.title}>{order.text}</span>
        {task.priority === 'high' && <Pill tone="amber">High</Pill>}
        {task.is_urgent && <Pill tone="amber">Important</Pill>}
        {(status.label === 'Not opened' || status.label === 'On hold') && <Pill tone={status.tone}>{status.label}</Pill>}
        {needsMyReply(task, me) && <Pill tone="blue">Reply needed</Pill>}
        {draft && !going && <Pill>Draft</Pill>}
        {task.files.length > 0 && <Paperclip className={s.clip} role="img" aria-label="Has files" />}
      </button>
      <span className={s.cOrder}>{tag}</span>
      <span className={s.cWho} title={person}>{first}{rest.length > 0 && <span className={s.lastName}> {rest.join(' ')}</span>}</span>
      {view === 'by' && <span className={s.cLast}>{task.last_update_at && task.last_update_at !== task.created_at ? dayLabel(istDateOf(task.last_update_at), today) : 'None'}</span>}
      <span className={s.cDue}>{due}</span>
      {view === 'by' && <span className={s.cAct}>{review && !going && <button type="button" className={s.button} onClick={onApprove} aria-label={`Approve: ${order.text}`}>Approve</button>}</span>}
      <span className={s.meta}>{tag}<span>{person}</span><span>{due}</span></span>
    </div>
  )
}
