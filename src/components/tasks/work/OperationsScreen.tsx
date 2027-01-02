'use client'

// The Operations screen (owner, 2 Jan 2027): the tasks and messages of /tasks/work, laid out like the small app Operations
// uses today. OWNER'S RULE: nothing is on it that the other app does not have; its design moves towards ours later, slowly.

import { useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Bell, House, ListTodo, MessageSquare, Users, type LucideIcon } from 'lucide-react'
import { NotificationsView } from '@/components/notifications/NotificationsView'
import { AppLink } from '@/components/ui/AppLink'
import { useUnreadMessages } from '@/hooks/queries/useMessages'
import { useActiveUsers, useAllUserNames } from '@/hooks/queries/useMyTasks'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useUnreadNotifications } from '@/hooks/queries/useUnreadNotifications'
import { useWorkTasks } from '@/hooks/queries/useWorkTasks'
import { istToday } from '@/lib/istDate'
import { createClient } from '@/lib/supabase/client'
import { markTaskUnread } from '@/lib/tasks/work/workActions'
import { inView, type WorkTask, type WorkView } from '@/lib/tasks/work/workList'
import { initials } from '@/lib/ui'
import { MessagesView } from './MessagesView'
import { SelfTask, TaskList, TaskThread, type SelfTaskDraft } from './OperationsTasks'
import { replyFiles } from './useReplyFiles'
import { useOpenedTask, useTaskAnswers } from './useTaskAnswers'
import type { Answer } from './WorkTaskPanel'
import s from './work.module.css'

const NO_TASK: SelfTaskDraft = { text: '', due: '', high: false }

export function OperationsScreen({ me }: { me: string }) {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const params = useSearchParams()
  const openId = params.get('task')
  const asked = params.get('view')
  const today = istToday()

  const query = useWorkTasks(me)
  const { data: names = {} } = useAllUserNames()
  const { data: people = [] } = useActiveUsers()
  const { profile, permissionsByModule } = usePermissionContext()
  const newMessages = useUnreadMessages(me)
  const alerts = useUnreadNotifications()
  const { open, one, quotationId } = useOpenedTask(supabase, me, query.data, openId)
  const everyone = useMemo(() => people.map(p => p.id), [people])
  const team = people.find(p => p.id === me)?.team ?? 'operations'
  const nameOf = (id: string | null) => (id && names[id]) || 'Team member'

  // Where we are is the address, and the same addresses as the other task screen: links and alerts work for both.
  const page = openId || asked === 'my' || asked === 'by' ? 'tasks' : asked === 'messages' ? 'dms' : asked === 'team' || asked === 'alerts' || asked === 'me' ? asked : 'home'
  const view: WorkView = asked === 'by' || (asked !== 'my' && !!open && !inView(open, me, 'my')) ? 'by' : 'my'
  const go = (next: Record<string, string | null>) => {
    const q = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1]))
    window.history.pushState(null, '', `/tasks/work${q.size ? `?${q}` : ''}`)
  }
  const openChat = (person: string | null) => go({ view: 'messages', with: person })
  const closeTask = () => go({ view })

  const { answer, refresh, draftOf, setDraft, setMessage, noticeOf, going, toast } = useTaskAnswers({
    supabase, me, nameOf, onAnswered: taskId => { if (openId === taskId) closeTask() },
  })
  // Whatever waits in the task's comment box goes with the answer, from the list as from the task.
  const give = (t: WorkTask, kind: Answer) => answer(t, kind, draftOf(t.id), replyFiles(supabase, me, t.id))
  const unread = async (t: WorkTask) => {
    if (!await markTaskUnread(supabase, t.id)) { setMessage({ text: 'That was not saved. Please try again.', bad: true }); return }
    closeTask()
    void refresh()
  }

  const [selfTask, setSelfTask] = useState<SelfTaskDraft>(NO_TASK)
  const [writing, setWriting] = useState(false)

  const signOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }
  const hasMore = profile?.role === 'admin' || [...permissionsByModule].some(([key, list]) => key !== 'task_management' && list.some(p => p.actionKey === 'view' && p.allowed))

  const nav = (key: typeof page, label: string, Icon: LucideIcon, to: string | null, count = 0) => (
    <button type="button" aria-current={page === key ? 'page' : undefined} onClick={() => go({ view: to })}>
      <span><Icon aria-hidden="true" />{count > 0 && <em aria-label={`${count} new`}>{count}</em>}</span>{label}
    </button>
  )

  return (
    <div className={`${s.app} ${s.ops}`}>
      <nav className={s.rail} aria-label="Menu">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/svg/boe-one-app-icon.svg" alt="BOE One" width={36} height={36} />
        {nav('home', 'Home', House, null)}
        {nav('dms', 'DMs', MessageSquare, 'messages', newMessages)}
        {nav('tasks', 'Tasks', ListTodo, 'my')}
        {nav('team', 'Team', Users, 'team')}
        {nav('alerts', 'Alerts', Bell, 'alerts', alerts)}
        <button type="button" aria-current={page === 'me' ? 'page' : undefined} onClick={() => go({ view: 'me' })}>
          <span><i className={s.face} aria-hidden="true">{initials(nameOf(me))}</i></span>Me
        </button>
      </nav>

      {(page === 'home' || page === 'dms') && (
        <MessagesView me={me} today={today} team={team} names={names} supabase={supabase} everyone={everyone} reading={null} mayReadAll={false}
          other={params.get('with')} go={({ other = null }) => openChat(other)} onOpenTask={id => go({ task: id })} onSay={(text, bad) => setMessage({ text, bad })} />
      )}

      {page === 'tasks' && (
        <div className={`${s.body} ${s.taskPage}`} data-open={!!openId}>
          <TaskList key={view} me={me} view={view} today={today} tasks={query.data} failed={query.isError} onRetry={() => void query.refetch()} names={names} openId={openId} going={going}
            onView={v => go({ view: v })} onOpen={id => go({ view, task: id })} onNew={() => setWriting(true)} onAnswer={give} />
          {open && !quotationId && !going.has(open.id)
            ? <TaskThread key={open.id} task={open} me={me} today={today} names={names} supabase={supabase} draft={draftOf(open.id)} onDraft={text => setDraft(open.id, text)}
                notice={noticeOf(open.id)} onAnswer={give} onUnread={() => void unread(open)} onChat={openChat} onClose={closeTask} />
            : (
              <section className={s.panel} aria-label="Open task">
                {openId && query.data && !one.isLoading && !open
                  ? <div className={s.empty}><p>{one.isError ? 'This task could not be loaded.' : 'This task is not one of yours, or it was deleted.'}</p><button type="button" className={s.button} onClick={closeTask}>Close</button></div>
                  : !openId && <div className={s.welcome}><h2>Your Tasks</h2><p>Select a task to view its details.</p></div>}
              </section>
            )}
        </div>
      )}

      {page === 'team' && (
        <main className={s.page}>
          <h1>Team Directory</h1>
          <p className={s.soft}>Select a person to open the chat.</p>
          <div className={s.cards}>
            {people.filter(p => p.id !== me).map(p => (
              <button key={p.id} type="button" onClick={() => openChat(p.id)}>
                <i className={s.face} aria-hidden="true">{initials(p.full_name)}</i>
                <span><b>{p.full_name}</b>{p.team && <small>{p.team.replaceAll('_', ' ')}</small>}</span>
              </button>
            ))}
          </div>
        </main>
      )}

      {page === 'alerts' && <NotificationsView category="task" Layout={AlertsPage} />}

      {page === 'me' && (
        <main className={s.page}>
          <h1>{nameOf(me)}</h1>
          <div className={s.links}>
            <AppLink href="/account" className={s.button}>Phone alerts and password</AppLink>
            {hasMore && <AppLink href="/modules" className={s.button}>Full BOE One</AppLink>}
            <button type="button" className={s.button} onClick={() => void signOut()}>Sign out</button>
          </div>
        </main>
      )}

      {writing && (
        <SelfTask me={me} today={today} team={team} supabase={supabase} draft={selfTask} onDraft={setSelfTask} onClose={() => setWriting(false)}
          onCreated={() => { setSelfTask(NO_TASK); setWriting(false); setMessage({ text: 'Task added.' }); void refresh(); go({ view: 'my' }) }} />
      )}
      {toast}
    </div>
  )
}

function AlertsPage({ actions, children }: { actions?: React.ReactNode; children: React.ReactNode }) {
  return <main className={s.page}><header className={s.head}><h1>Notifications</h1>{actions}</header>{children}</main>
}
