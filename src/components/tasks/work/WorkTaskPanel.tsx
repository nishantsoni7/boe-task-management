'use client'

// One open task: what it is, what was said, and the answer.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, CalendarPlus, Copy, ExternalLink, Paperclip, Pause, Pencil, Pin, PinOff, Play, Send, X } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { AddToFollowUp } from '@/components/followUps/AddToFollowUp'
import { AddToMeetingModal } from '@/components/tasks/AddToMeetingModal'
import { TaskImageViewer } from '@/components/tasks/TaskImageViewer'
import { TaskRowMenu } from '@/components/tasks/TaskRowMenu'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useCanUseFollowUps } from '@/hooks/useCanUseFollowUps'
import { useDragAndPaste } from '@/hooks/useDragAndPaste'
import { ACCEPTED_ATTACHMENT_TYPES, filterAcceptedFiles } from '@/lib/attachment-utils'
import { canOfferAddToMeeting } from '@/lib/tasks/addToMeetingAccess'
import { attachmentStatusLabel, failureSummary, type AttachmentQueue } from '@/lib/tasks/commentAttachments'
import { formatLogAction } from '@/lib/ui'
import { readTaskSecondary } from '@/lib/tasks/taskDetailLoad'
import { taskDetailHref } from '@/lib/tasks/taskReturnPath'
import { buildGalleryEntries, type GalleryEntry } from '@/lib/tasks/taskGallery'
import { signAttachmentThumbnailUrls, signAttachmentUrls } from '@/lib/tasks/attachmentStorage'
import { RETURN_REASON_MAX_LENGTH } from '@/lib/tasks/taskDetailAccess'
import { editTask, giveTaskTo, holdTask, postComment, resumeTask, type TaskEdit, type WorkResult } from '@/lib/tasks/work/workActions'
import { dayLabel, daysLate, dueDay, isFinished, momentLabel, needsMyReply, plainOrderNo, taskOrder, wasOpened, workStatus, type Tone, type WorkTask } from '@/lib/tasks/work/workList'
import type { LogEntry } from '@/lib/types'
import { Chip, DateField, SelectField } from './fields'
import { useReplyFiles } from './useReplyFiles'
import s from './work.module.css'

const TONE: Record<Tone, string> = { plain: '', red: s.red, green: s.green, blue: s.blue, amber: s.amber, outline: s.outline }

export function Pill({ children, tone = 'plain' }: { children: React.ReactNode; tone?: Tone }) {
  return <span className={`${s.pill} ${TONE[tone]}`}>{children}</span>
}

/** The answers that wait a few seconds before they are sent, so they can be undone. */
export type Answer = 'finish' | 'approve' | 'back' | 'cancel'

type Props = {
  task: WorkTask; me: string; today: string; names: Record<string, string>; supabase: SupabaseClient
  people: { id: string; full_name: string }[]
  draft: string; onDraft: (text: string) => void; notice: string | null
  pinned: boolean; onPin: () => void
  onClose: () => void; onCopy: () => void; onNotNeeded: () => void
  onAnswer: (answer: Answer, words: string, files: AttachmentQueue) => void
  onSay: (text: string, bad?: boolean) => void
}

/** A line somebody wrote, as opposed to a change the system recorded. A reason on a status change is something they wrote. */
const isComment = (e: LogEntry) =>
  (e.action === 'note_added' && e.note !== 'Description updated.') || e.action === 'comment_added' || (e.action === 'status_changed' && !!e.note?.trim())

export function WorkTaskPanel({ task, me, today, names, supabase, people, draft, onDraft, notice, pinned, onPin, onClose, onCopy, onNotNeeded, onAnswer, onSay }: Props) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const { profile, permissionsByModule } = usePermissionContext()
  const canFollowUp = useCanUseFollowUps()
  const files = useReplyFiles(supabase, me, task.id)
  const fileInput = useRef<HTMLInputElement>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [asking, setAsking] = useState<'back' | 'hold' | 'cancel' | null>(null)
  const [editing, setEditing] = useState<{ title: string; note: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [meeting, setMeeting] = useState(false)
  const [posting, setPosting] = useState(false)
  const postingRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const replyRef = useRef<HTMLTextAreaElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const talkRef = useRef<HTMLDivElement>(null)
  /** How many comments there were when I sent one; the list scrolls to mine once it is there. */
  const countAtSend = useRef<number | null>(null)

  const order = taskOrder(task)
  const finished = isFinished(task)
  const status = workStatus(task, me)
  const mineToDo = task.assigned_to === me
  const gave = task.created_by === me
  const self = mineToDo && gave
  const review = task.status === 'pending_approval'
  const nameOf = (id: string | null) => (id === me ? 'Me' : (id && names[id]) || 'Team member')
  const other = nameOf(mineToDo ? task.created_by : task.assigned_to)
  const late = daysLate(task, today) ?? 0
  const onHold = task.status === 'waiting' || task.status === 'blocked'
  const ASK = {
    back: { question: `What should ${other} change?`, hint: 'Write the reason', button: 'Send back' },
    hold: { question: 'What is it waiting for?', hint: 'For example: fabric from the client', button: 'Put on hold' },
    cancel: { question: 'Why are you cancelling it?', hint: 'Write the reason', button: 'Cancel task' },
  }
  const ask = asking && ASK[asking]

  /** Only for an order this person may open; for anybody else the number stays plain text. */
  const { data: orderId } = useQuery({
    queryKey: ['tasks', 'work-order', order.no],
    queryFn: async () => (await supabase.from('orders').select('id').eq('display_number', order.no.padStart(4, '0')).maybeSingle()).data?.id as string | undefined ?? null,
    enabled: !!order.no,
    staleTime: 10 * 60 * 1000,
  })

  // Keyed by what moves when anybody does something, so the list's own refresh brings new comments here too.
  const activity = useQuery({
    queryKey: ['tasks', 'work-activity', task.id, task.last_update_at, task.last[0]?.created_at ?? null],
    queryFn: async () => {
      const read = await readTaskSecondary(supabase, task.id)
      if (read.status === 'error') throw new Error(read.message)
      return read
    },
    placeholderData: old => old,
    staleTime: 30 * 1000,
  })
  const comments = useMemo(() => (activity.data?.log ?? []).filter(isComment).reverse(), [activity.data])
  const history = useMemo(() => (activity.data?.log ?? []).filter(e => !isComment(e) || e.action === 'status_changed').reverse(), [activity.data])

  // Ready to write on a computer. On a phone the keyboard would cover the task, so the cursor goes to Close.
  useEffect(() => {
    const target = window.matchMedia('(min-width: 821px)').matches ? replyRef.current : closeRef.current
    target?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (countAtSend.current === null || comments.length <= countAtSend.current) return
    countAtSend.current = null
    talkRef.current?.scrollIntoView({ block: 'end' })
  }, [comments])
  useEffect(() => { if (notice || asking) replyRef.current?.focus() }, [notice, asking])

  /** A change that is saved at once. One at a time. */
  const change = async (run: () => Promise<WorkResult>, done: string) => {
    if (saving) return false
    setSaving(true)
    const result = await run().catch((e): WorkResult => { console.error('[work] change failed:', e); return { ok: false, message: 'That was not saved. Please try again.' } })
    await queryClient.invalidateQueries({ queryKey: ['tasks'] })
    setSaving(false)
    onSay(result.ok ? done : result.message, !result.ok)
    return result.ok
  }
  const save = (edit: TaskEdit, done: string) => change(() => editTask(supabase, task, me, edit), done)
  const giveTo = (person: string) => void change(async () => {
    const r = await giveTaskTo(supabase, task, person)
    return r.ok && !r.told ? { ok: false, message: `The task is with ${nameOf(person)} now, but they were not alerted. Please tell them yourself.` } : r
  }, `Given to ${nameOf(person)}.`)
  const saveText = async () => {
    const title = editing?.title.trim(), note = editing?.note.trim() || null
    if (!title || (title === task.title && note === (task.note ?? null))) { setEditing(null); return }
    if (await save({ title, note }, 'Saved.')) setEditing(null)
  }

  const addFiles = (incoming: File[]) => {
    const { accepted, rejectedNames } = filterAcceptedFiles(incoming)
    setError(rejectedNames.length ? `This kind of file cannot be added: ${rejectedNames.join(', ')}` : null)
    files.add(accepted)
  }
  const { dropActive, ...drop } = useDragAndPaste(addFiles)
  const waitingFiles = files.items()

  const answerWith = (kind: 'back' | 'hold' | 'cancel') => {
    if (!draft.trim()) { setAsking(kind); return }
    if (kind !== 'hold') { onAnswer(kind, draft, files); return }
    void change(() => holdTask(supabase, task, me, draft), 'On hold.').then(ok => { if (ok) { onDraft(''); setAsking(null) } })
  }
  const send = async () => {
    if (asking) { answerWith(asking); return }
    if (postingRef.current || (!draft.trim() && waitingFiles.length === 0)) return
    postingRef.current = true
    setPosting(true)
    setError(null)
    const words = draft
    const result = await postComment(supabase, task, me, words, files).catch(() => ({ ok: false as const, commentSent: false, message: 'Your reply was not sent. Please try again.' }))
    if (result.ok) {
      countAtSend.current = comments.length
      onDraft('')
      await queryClient.invalidateQueries({ queryKey: ['tasks', 'work'] })
      await queryClient.invalidateQueries({ queryKey: ['tasks', 'work-activity', task.id] })
    } else {
      if (result.commentSent) onDraft('')
      setError(result.message)
    }
    postingRef.current = false
    setPosting(false)
    requestAnimationFrame(() => replyRef.current?.focus())
  }

  const canMeet = canOfferAddToMeeting({
    hasMeetingAccess: profile?.role === 'admin' || (permissionsByModule.get('meetings') ?? []).some(p => p.actionKey === 'view' && p.allowed),
    isCreator: gave, isAssignee: mineToDo, isAdmin: profile?.role === 'admin', isQuotation: false,
  })
  const menu = [
    ...(gave && !finished ? [{ key: 'edit', text: 'Edit text', Icon: Pencil, run: () => setEditing({ title: task.title, note: task.note ?? '' }) }] : []),
    ...(mineToDo && !finished && !review ? [
      { key: 'pin', text: pinned ? 'Unpin' : 'Pin to top', Icon: pinned ? PinOff : Pin, run: onPin },
      onHold
        ? { key: 'resume', text: 'Take off hold', Icon: Play, run: () => void change(() => resumeTask(supabase, task, me), 'In progress again.') }
        // Always asked: a half-written reply is not what the task is waiting for.
        : { key: 'hold', text: 'Put on hold', Icon: Pause, run: () => setAsking('hold') },
    ] : []),
    { key: 'copy', text: 'Copy to a new task', Icon: Copy, run: onCopy },
    ...(canMeet ? [{ key: 'meeting', text: 'Add to a meeting', Icon: CalendarPlus, run: () => setMeeting(true) }] : []),
    { key: 'page', text: 'Open full page', Icon: ExternalLink, run: () => router.push(taskDetailHref(task.id, gave && !self ? '/tasks/work?view=by' : '/tasks/work')) },
    ...(gave && !finished ? [{ key: 'cancel', text: 'Cancel task', Icon: Ban, danger: true, run: () => setAsking('cancel') }] : []),
  ]

  return (
    <>
      <header className={s.bar}>
        <button type="button" ref={closeRef} className={s.icon} onClick={onClose} aria-label="Close" title="Close (Esc)"><X aria-hidden="true" /></button>
        <TaskRowMenu label={`More actions: ${order.text}`} items={menu} size={36} />
        {mineToDo && !review && !finished && <button type="button" className={s.main} disabled={posting} onClick={() => onAnswer('finish', draft, files)}>Mark done</button>}
        {gave && !self && review && (
          <>
            {!asking && <button type="button" className={s.button} disabled={posting} onClick={() => answerWith('back')}>Send back</button>}
            <button type="button" className={s.main} disabled={posting} onClick={() => onAnswer('approve', draft, files)}>Approve</button>
          </>
        )}
      </header>

      <div className={s.detail}>
        {editing
          ? (
            <form className={s.edit} onSubmit={e => { e.preventDefault(); void saveText() }}>
              <textarea rows={1} aria-label="Task" autoFocus maxLength={300} value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value.replace(/\n/g, ' ') })}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void saveText() } }} />
              <textarea rows={2} aria-label="Details" placeholder="Details (optional)" value={editing.note} onChange={e => setEditing({ ...editing, note: e.target.value })} />
              <button type="submit" className={s.main} disabled={saving || !editing.title.trim()}>Save</button>
              <button type="button" className={s.button} onClick={() => setEditing(null)}>Cancel</button>
            </form>
          )
          : <h2>{order.text}</h2>}
        <dl className={s.facts}>
          <dt>Status</dt><dd><Pill tone={status.tone}>{status.label}</Pill>{onHold && task.waiting_on_text && <span>{task.waiting_on_text}</span>}</dd>
          <dt>{mineToDo ? 'From' : 'To'}</dt>
          <dd>{gave && !self && task.status === 'pending' && !wasOpened(task)
            ? <SelectField label="Give it to somebody else" value={task.assigned_to} disabled={saving} onChange={giveTo}
                options={[[task.assigned_to, other], ...people.filter(p => p.id !== me && p.id !== task.assigned_to).map(p => [p.id, p.full_name] as const)]} />
            : other}</dd>
          <dt>Order</dt>
          <dd>
            {finished
              ? order.no ? <Pill>{order.no}</Pill> : 'None'
              : <OrderInput key={order.no} value={order.no} disabled={saving} onSave={no => void save({ order_number: no }, no ? `Linked to order ${no}.` : 'Order removed.')} />}
            {order.item && <Pill>{order.item}</Pill>}
            {orderId && <AppLink href={`/orders/${orderId}`} className={s.link}>Open order</AppLink>}
          </dd>
          {finished
            ? <><dt>Closed</dt><dd>{momentLabel(task.completed_at ?? task.cancelled_at ?? task.last_update_at ?? task.created_at, today)}</dd></>
            : (
              <>
                <dt>Due</dt>
                <dd>{gave
                  ? <DateField label="Due date" value={dueDay(task) ?? ''} today={today} disabled={saving} onChange={day => void save({ due_date: day || null }, `Due date: ${dayLabel(day || null, today)}.`)} />
                  : dayLabel(dueDay(task), today)}{late > 0 && !review && <span className={s.lateText}>{late} day{late > 1 ? 's' : ''} late</span>}</dd>
              </>
            )}
          <dt>Priority</dt>
          <dd>{gave && !finished
            ? <SelectField label="Priority" value={task.priority} disabled={saving} onChange={v => void save({ priority: v as WorkTask['priority'] }, 'Priority changed.')}
                options={[['high', 'High'], ['medium', 'Medium'], ...(task.priority === 'low' ? [['low', 'Low'] as const] : [])]} />
            : task.priority === 'high' ? <Pill tone="amber">High</Pill> : task.priority === 'low' ? 'Low' : 'Medium'}</dd>
          {canFollowUp && !finished && <><dt>Follow-up</dt><dd><AddToFollowUp task={task} userId={me} /></dd></>}
        </dl>
        {!editing && task.note?.trim() && <p className={s.words}>{task.note}</p>}
        <Files entries={buildGalleryEntries(null, activity.data?.taskLevelAttachments ?? [])} supabase={supabase} />

        <div className={s.talk} ref={talkRef}>
          <div className={s.switch}>
            <button type="button" aria-pressed={!showHistory} onClick={() => setShowHistory(false)}>Comments{comments.length > 0 && ` ${comments.length}`}</button>
            <button type="button" aria-pressed={showHistory} onClick={() => setShowHistory(true)}>History</button>
          </div>
          {activity.isError && <p className={s.trouble} role="alert">The comments could not be loaded.<button type="button" className={s.button} onClick={() => void activity.refetch()}>Try again</button></p>}
          {activity.isPending && <p className={s.soft} role="status">Loading…</p>}
          {activity.data && (showHistory
            ? history.map(e => (
              <div key={e.id} className={s.past}>
                <span>{nameOf(e.actor_id)}: {formatLogAction(e.action, e.from_status, e.to_status).replaceAll('_', ' ')}
                  {/^(due|deadline)/.test(e.action) && ` to ${dayLabel(e.new_val?.slice(0, 10) ?? null, today)}`}
                  {(e.action === 'priority_changed' || e.action === 'delegated') && e.new_val && ` to ${e.new_val}`}</span>
                <small>{momentLabel(e.created_at, today)}</small>
              </div>
            ))
            : comments.map(e => (
              <article key={e.id} className={s.comment}>
                <b>{nameOf(e.actor_id)}</b><small>{momentLabel(e.created_at, today)}</small>
                {e.note && <p className={s.words}>{e.note}</p>}
                <Files entries={buildGalleryEntries(e, e.attachments ?? [])} supabase={supabase} />
              </article>
            )))}
          {activity.data && !showHistory && comments.length === 0 && <p className={s.soft}>No comments yet.</p>}
        </div>
      </div>

      {finished ? (
        <p className={s.ended}>This task is finished. To open it again, use <AppLink href={taskDetailHref(task.id, '/tasks/work')} className={s.link}>its full page</AppLink>.</p>
      ) : (
      <form className={s.reply} onSubmit={e => { e.preventDefault(); void send() }} {...drop}>
        {(error || notice || failureSummary(waitingFiles)) && <p className={s.lateText} role="alert">{error ?? notice ?? failureSummary(waitingFiles)}</p>}
        {ask
          ? <p className={s.ask}>{ask.question}<button type="button" className={s.quiet} onClick={() => setAsking(null)}>Not now</button></p>
          : needsMyReply(task, me) && <p className={s.ask}>{other} needs a reply<button type="button" className={s.quiet} onClick={onNotNeeded}>Not needed</button></p>}
        {waitingFiles.length > 0 && (
          <div className={s.waiting}>
            {waitingFiles.map(f => (
              <Chip key={f.id} name={f.fileName} state={attachmentStatusLabel(f)} onRemove={() => files.remove(f.id)} onRetry={f.status === 'failed' ? () => files.retry(f.id) : undefined} />
            ))}
          </div>
        )}
        <div className={s.box} data-drop={dropActive}>
          <button type="button" className={s.icon} aria-label="Attach photos or files" title="Attach photos or files" onClick={() => fileInput.current?.click()}><Paperclip aria-hidden="true" /></button>
          <input ref={fileInput} type="file" multiple hidden accept={ACCEPTED_ATTACHMENT_TYPES.join(',')} onChange={e => { addFiles([...e.target.files ?? []]); e.target.value = '' }} />
          <textarea ref={replyRef} rows={1} value={draft} readOnly={posting} maxLength={ask ? RETURN_REASON_MAX_LENGTH : undefined}
            aria-label={ask ? ask.question : 'Write a reply'}
            placeholder={ask ? ask.hint : self ? 'Add a note' : `Reply to ${other}`}
            onChange={e => onDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }} />
          {ask
            ? <button type="submit" className={s.main} disabled={!draft.trim()}>{ask.button}</button>
            : <button type="submit" className={`${s.main} ${s.icon}`} disabled={posting || (!draft.trim() && waitingFiles.length === 0)} aria-label={posting ? 'Sending' : 'Send'}><Send aria-hidden="true" /></button>}
        </div>
      </form>
      )}

      {meeting && (
        <AddToMeetingModal supabase={supabase} task={{ id: task.id, title: task.title, note: task.note ?? null }} userId={me} userRole={profile?.role}
          onClose={() => setMeeting(false)} onDone={text => { setMeeting(false); onSay(text) }} onOpenMeeting={id => router.push(`/meetings/${id}`)} />
      )}
    </>
  )
}

/** Saved on Enter or on leaving the box, only when it changed. */
function OrderInput({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (no: string) => void }) {
  const [typed, setTyped] = useState(value)
  return (
    <label className={s.field}>
      <input type="text" inputMode="numeric" size={5} aria-label="Order number" placeholder="None" autoComplete="off" disabled={disabled}
        value={typed} onChange={e => setTyped(plainOrderNo(e.target.value))}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
          if (e.key === 'Escape') setTyped(value)
        }}
        onBlur={() => { if (typed !== value) onSave(typed) }} />
    </label>
  )
}

/** Photos as small pictures that open large; anything else as a link. Signed with the viewer's own session, freshly on each open. */
function Files({ entries, supabase }: { entries: GalleryEntry[]; supabase: SupabaseClient }) {
  const images = entries.filter(e => e.isImage)
  const key = images.map(i => i.path).join('\n')
  const [viewer, setViewer] = useState<{ at: number; urls: Map<string, string> } | null>(null)
  const [trouble, setTrouble] = useState(false)
  const { data: thumbs } = useQuery({
    queryKey: ['task-photo-thumbs', key],
    queryFn: async () => {
      const paths = key.split('\n')
      const small = await signAttachmentThumbnailUrls(supabase, paths)
      const missing = paths.filter(p => !small.has(p))
      return missing.length ? new Map([...small, ...await signAttachmentUrls(supabase, missing)]) : small
    },
    enabled: key !== '',
    // The links last five minutes.
    staleTime: 4 * 60 * 1000,
    gcTime: 4 * 60 * 1000,
  })
  if (entries.length === 0) return null

  const openImage = async (at: number) => {
    const urls = await signAttachmentUrls(supabase, images.map(i => i.path))
    setTrouble(urls.size === 0)
    if (urls.size > 0) setViewer({ at, urls })
  }
  const openFile = async (path: string) => {
    // Opened before the wait, or the browser blocks it as a pop-up.
    const tab = window.open('', '_blank')
    const url = (await signAttachmentUrls(supabase, [path])).get(path)
    setTrouble(!url)
    if (!tab) return
    tab.opener = null
    if (url) tab.location.href = url
    else tab.close()
  }

  return (
    <div className={s.files}>
      {images.map((image, i) => (
        <button key={image.key} type="button" className={s.photo} onClick={() => void openImage(i)} aria-label={`Open ${image.fileName}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {thumbs?.get(image.path) ? <img src={thumbs.get(image.path)} alt="" /> : <span>{image.fileName}</span>}
        </button>
      ))}
      {entries.filter(e => !e.isImage).map(f => (
        <button key={f.key} type="button" className={s.button} onClick={() => void openFile(f.path)}><Paperclip aria-hidden="true" />{f.fileName}</button>
      ))}
      {trouble && <p className={s.lateText} role="alert">This file could not be opened. Please try again.</p>}
      {viewer && <TaskImageViewer images={images} urls={viewer.urls} startIndex={viewer.at} onClose={() => setViewer(null)} />}
    </div>
  )
}
