'use client'

// Tasks on the Operations screen: the list, one task as a conversation, and a task for oneself.

import { useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Check, MessageSquare, Plus, Search, Send, X } from 'lucide-react'
import { useFinishedTasks, useWorkSearch } from '@/hooks/queries/useWorkTasks'
import { ACCEPTED_ATTACHMENT_TYPES } from '@/lib/attachment-utils'
import { istDateOf } from '@/lib/istDate'
import { attachmentStatusLabel } from '@/lib/tasks/commentAttachments'
import { RETURN_REASON_MAX_LENGTH } from '@/lib/tasks/taskDetailAccess'
import { buildGalleryEntries } from '@/lib/tasks/taskGallery'
import { taskFromText } from '@/lib/tasks/work/messages'
import { blankTask, createWorkTask } from '@/lib/tasks/work/newTask'
import { dayLabel, dueDay, inView, isFinished, isUnread, momentLabel, operationsTab, otherOn, searchWords, type OperationsTab, type WorkTask, type WorkView } from '@/lib/tasks/work/workList'
import { initials } from '@/lib/ui'
import { Chip, DateField, SelectField } from './fields'
import { useReply, useTaskTalk } from './useTaskTalk'
import { Files, type Answer } from './WorkTaskPanel'
import s from './work.module.css'

const PRIORITY = { high: 'High', medium: 'Medium', low: 'Low' }

export function TaskList({ me, view, today, tasks, failed, onRetry, names, openId, going, onView, onOpen, onNew, onAnswer }: {
  me: string; view: WorkView; today: string
  /** The open tasks; undefined while they are being read. */
  tasks: WorkTask[] | undefined; failed: boolean; onRetry: () => void
  names: Record<string, string>; openId: string | null; going: ReadonlySet<string>
  onView: (view: WorkView) => void; onOpen: (id: string) => void; onNew: () => void; onAnswer: (t: WorkTask, answer: Answer) => void
}) {
  const [tab, setTab] = useState<OperationsTab>('progress')
  const [person, setPerson] = useState('')
  const [typed, setTyped] = useState('')
  const [searched, setSearched] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearched(typed), 250)
    return () => clearTimeout(timer)
  }, [typed])
  const done = tab === 'done'
  const searching = done && searchWords(typed).length > 0
  const finished = useFinishedTasks(me, done)
  const search = useWorkSearch(me, done ? searched : '', names)

  const nameOf = (id: string) => (id === me ? 'Self' : names[id] ?? 'Team member')
  const closed = (t: WorkTask) => t.completed_at ?? t.last_update_at ?? t.created_at
  const count = (which: OperationsTab) => (tasks ?? []).filter(t => inView(t, me, view) && operationsTab(t, me) === which).length
  const inTab = (searching ? search.data ?? [] : done ? [...tasks ?? [], ...finished.data ?? []] : tasks ?? [])
    .filter(t => inView(t, me, view) && operationsTab(t, me) === tab && t.status !== 'cancelled')
  const rows = inTab.filter(t => !done || !person || otherOn(t, me) === person)
    .sort((a, b) => (done ? closed(b).localeCompare(closed(a)) : b.created_at.localeCompare(a.created_at)))
  const reading = !tasks || (done && (searching ? typed !== searched || search.isPending : finished.isPending))
  const broken = failed || (done && (searching ? search.isError : finished.isError))
  const others = [...new Set([...inTab.map(t => otherOn(t, me)), ...(person ? [person] : [])])].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))

  const show = (next: OperationsTab) => { setTab(next); setPerson(''); setTyped('') }
  const tabButton = (which: OperationsTab, label: string) => (
    <button type="button" aria-pressed={tab === which} onClick={() => show(which)}>{label}{which !== 'done' && count(which) > 0 && <em>{count(which)}</em>}</button>
  )

  return (
    <section className={s.list} aria-label="Tasks">
      <header className={s.head}>
        <h1>Tasks</h1>
        <button type="button" className={s.icon} aria-label="Create self task" title="Create self task" onClick={onNew}><Plus aria-hidden="true" /></button>
      </header>
      <div className={s.sides}>
        <button type="button" aria-pressed={view === 'my'} onClick={() => { show('progress'); onView('my') }}>My tasks</button>
        <button type="button" aria-pressed={view === 'by'} onClick={() => { show('progress'); onView('by') }}>Assigned by me</button>
      </div>
      <div className={s.tabs}>
        {tabButton('progress', 'In progress')}
        {view === 'by' && tabButton('review', 'Needs review')}
        {tabButton('done', 'Completed')}
      </div>
      {done && (
        <div className={s.find}>
          <label className={s.search}>
            <Search aria-hidden="true" />
            <input type="search" aria-label="Search completed tasks" placeholder="Search completed tasks..." autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} />
          </label>
          <SelectField label={view === 'my' ? 'Assigned by' : 'Assigned to'} value={person} onChange={setPerson}
            options={[['', view === 'my' ? 'All assigners' : 'All assignees'], ...others.map(id => [id, nameOf(id)] as const)]} />
        </div>
      )}
      <div className={s.scroll}>
        {broken && <p className={s.trouble} role="alert">The tasks could not be loaded.<button type="button" className={s.button} onClick={() => { onRetry(); if (done) void (searching ? search : finished).refetch() }}>Try again</button></p>}
        {rows.map(t => {
          const canTick = tab === (view === 'my' ? 'progress' : 'review')
          const gone = going.has(t.id)
          return (
            <div key={t.id} className={s.job} data-open={t.id === openId} data-high={t.priority === 'high'} data-going={gone}>
              <button type="button" disabled={gone} data-new={isUnread(t, me)} onClick={() => onOpen(t.id)}>
                <span>{t.title}</span>
                <small>{nameOf(otherOn(t, me))}{done && (isFinished(t) ? `, completed ${dayLabel(istDateOf(closed(t)), today)}` : ', waiting for approval')}</small>
              </button>
              {canTick && <button type="button" className={s.ok} disabled={gone} aria-label={`${view === 'my' ? 'Mark done' : 'Approve'}: ${t.title}`} title={view === 'my' ? 'Mark done' : 'Approve'} onClick={() => onAnswer(t, view === 'my' ? 'finish' : 'approve')}><Check aria-hidden="true" /></button>}
            </div>
          )
        })}
        {rows.length === 0 && !broken && <p className={s.empty} role="status">{reading ? 'Loading…' : 'No tasks found'}</p>}
      </div>
    </section>
  )
}

export function TaskThread({ task, me, today, names, supabase, draft, onDraft, notice, onAnswer, onUnread, onChat, onClose }: {
  task: WorkTask; me: string; today: string; names: Record<string, string>; supabase: SupabaseClient
  draft: string; onDraft: (text: string) => void; notice: string | null
  onAnswer: (t: WorkTask, answer: Answer) => void; onUnread: () => void; onChat: (person: string) => void; onClose: () => void
}) {
  const { activity, comments } = useTaskTalk(supabase, task)
  const countAtSend = useRef<number | null>(null)
  const reply = useReply({ supabase, me, task, draft, onDraft, onSent: () => { countAtSend.current = comments.length } })
  /** Sending back needs a reason: what is typed next is it. */
  const [asking, setAsking] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (countAtSend.current === null || comments.length <= countAtSend.current) return
    countAtSend.current = null
    end.current?.scrollIntoView({ block: 'end' })
  }, [comments])
  useEffect(() => { if (asking || notice) box.current?.focus() }, [asking, notice])

  const nameOf = (id: string | null) => (id && names[id]) || 'Team member'
  const gave = task.created_by === me, self = gave && task.assigned_to === me
  const other = otherOn(task, me)
  const tab = operationsTab(task, me)
  const review = tab === 'review'
  const mineToDo = task.assigned_to === me && tab === 'progress'
  const due = dueDay(task)
  const words = !task.note?.trim() ? task.title : task.note.startsWith(task.title) ? task.note : `${task.title}\n${task.note}`
  const sendBack = () => { if (draft.trim()) onAnswer(task, 'back'); else setAsking(true) }

  return (
    <section className={s.panel} aria-label="Open task">
      <header className={s.labels}>
        <span>Priority: <b data-high={task.priority === 'high'}>{PRIORITY[task.priority]}</b></span>
        <span>{gave ? 'Assigned to' : 'Assigned by'}: <b>{self ? 'Self' : nameOf(other)}</b></span>
        {due && <span>Due: <b>{due.split('-').reverse().join('-')}</b></span>}
        <div>
          {review && !asking && <button type="button" className={s.text} disabled={reply.posting} onClick={sendBack}>Send back</button>}
          {(review || mineToDo) && <button type="button" className={s.ok} disabled={reply.posting} aria-label={review ? 'Approve' : 'Mark done'} title={review ? 'Approve' : 'Mark done'} onClick={() => onAnswer(task, review ? 'approve' : 'finish')}><Check aria-hidden="true" /></button>}
          <button type="button" className={s.text} onClick={onUnread}>Mark as Unread</button>
          <button type="button" className={s.icon} aria-label="Close" title="Close" onClick={onClose}><X aria-hidden="true" /></button>
        </div>
      </header>
      <div className={s.detail}>
        {!self && <button type="button" className={`${s.text} ${s.toChat}`} onClick={() => onChat(other)}><MessageSquare aria-hidden="true" />View in Chat</button>}
        <article className={s.said} data-first="true">
          <i className={s.face} aria-hidden="true">{initials(nameOf(task.created_by))}</i>
          <div>
            <b>{nameOf(task.created_by)}</b><small>{momentLabel(task.created_at, today)}</small>
            <p className={s.words}>{words}</p>
            <Files entries={buildGalleryEntries(null, activity.data?.taskLevelAttachments ?? [])} supabase={supabase} />
          </div>
        </article>
        {activity.isPending && <p className={s.soft} role="status">Loading…</p>}
        {activity.isError && <p className={s.trouble} role="alert">The comments could not be loaded.<button type="button" className={s.button} onClick={() => void activity.refetch()}>Try again</button></p>}
        {comments.map(c => (
          <article key={c.id} className={s.said}>
            <i className={s.face} aria-hidden="true">{initials(nameOf(c.actor_id))}</i>
            <div>
              <b>{nameOf(c.actor_id)}</b><small>{momentLabel(c.created_at, today)}</small>
              {c.note && <p className={s.words}>{c.note}</p>}
              <Files entries={buildGalleryEntries(c, c.attachments ?? [])} supabase={supabase} />
            </div>
          </article>
        ))}
        <div ref={end} />
      </div>
      {isFinished(task) ? <p className={s.ended}>This task is {task.status}.</p> : (
        <form className={s.reply} onSubmit={e => { e.preventDefault(); if (asking) sendBack(); else void reply.send() }} {...reply.drop}>
          {(reply.trouble || notice) && <p className={s.lateText} role="alert">{reply.error ?? notice ?? reply.trouble}</p>}
          {asking && <p className={s.ask}>What should {nameOf(other)} change?<button type="button" className={s.text} onClick={() => setAsking(false)}>Not now</button></p>}
          {reply.waiting.length > 0 && (
            <div className={s.waiting}>
              {reply.waiting.map(f => (
                <Chip key={f.id} name={f.fileName} state={attachmentStatusLabel(f)} onRemove={() => reply.files.remove(f.id)} onRetry={f.status === 'failed' ? () => reply.files.retry(f.id) : undefined} />
              ))}
            </div>
          )}
          <div className={s.box} data-drop={reply.dropActive}>
            <textarea ref={box} rows={1} value={draft} readOnly={reply.posting} maxLength={asking ? RETURN_REASON_MAX_LENGTH : undefined}
              aria-label={asking ? 'What should change' : 'Add a comment'} placeholder={asking ? 'Write the reason...' : 'Add a comment...'} onChange={e => onDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }} />
            <button type="button" className={s.icon} aria-label="Attach photos or files" title="Attach photos or files" onClick={() => fileInput.current?.click()}><Plus aria-hidden="true" /></button>
            <input ref={fileInput} type="file" multiple hidden accept={ACCEPTED_ATTACHMENT_TYPES.join(',')} onChange={e => { reply.addFiles([...e.target.files ?? []]); e.target.value = '' }} />
            <button type="submit" className={`${s.main} ${s.icon}`} disabled={reply.posting || (asking ? !draft.trim() : reply.empty)} aria-label={asking ? 'Send back' : reply.posting ? 'Sending' : 'Send comment'}><Send aria-hidden="true" /></button>
          </div>
        </form>
      )}
    </section>
  )
}

export type SelfTaskDraft = { text: string; due: string; high: boolean }

export function SelfTask({ me, today, team, supabase, draft, onDraft, onClose, onCreated }: {
  me: string; today: string; team: string; supabase: SupabaseClient
  draft: SelfTaskDraft; onDraft: (next: SelfTaskDraft) => void; onClose: () => void; onCreated: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [similar, setSimilar] = useState<string | null>(null)
  const guard = useRef(false)
  const save = async (evenIfSimilar: boolean) => {
    setSaving(true)
    setError(null)
    setSimilar(null)
    const made = await createWorkTask(supabase, me, team, me, { ...blankTask(today), ...taskFromText(draft.text), due: draft.due, high: draft.high }, { guard, evenIfSimilar })
      .catch(e => { console.error('[operations] self task failed:', e); return { kind: 'failed' as const, message: 'The task was not saved. Please try again.' } })
    setSaving(false)
    if (made.kind === 'similar') setSimilar(made.title)
    else if (made.kind === 'failed') setError(made.message)
    else if (made.kind === 'created') onCreated()
  }
  return (
    <div className={s.shade} onClick={onClose}>
      <form role="dialog" aria-modal="true" aria-labelledby="self-task-title" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') onClose() }}
        onSubmit={e => { e.preventDefault(); void save(!!similar) }}>
        <h2 id="self-task-title">Create Self Task</h2>
        <label>Task Description
          <textarea rows={3} autoFocus placeholder="Enter task description" value={draft.text} onChange={e => { setSimilar(null); onDraft({ ...draft, text: e.target.value }) }} />
        </label>
        <div>
          <label>Priority<SelectField label="Priority" value={draft.high ? 'high' : 'medium'} options={[['medium', 'Medium'], ['high', 'High']]} onChange={v => onDraft({ ...draft, high: v === 'high' })} /></label>
          <span>Due Date<DateField label="Due date" value={draft.due} today={today} empty="Choose a date" onChange={due => onDraft({ ...draft, due })} /></span>
        </div>
        {error && <p className={s.lateText} role="alert">{error}</p>}
        {similar && <p className={s.lateText} role="alert">You already have a similar task: “{similar}”</p>}
        <footer>
          <button type="button" className={s.button} onClick={onClose}>Cancel</button>
          <button type="submit" className={s.main} disabled={saving || !draft.text.trim()}>{similar ? 'Create anyway' : 'Create Task'}</button>
        </footer>
      </form>
    </div>
  )
}
