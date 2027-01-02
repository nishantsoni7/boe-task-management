'use client'

// One open task: what it is, what was said, and the answer.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Paperclip, Send, X } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { TaskImageViewer } from '@/components/tasks/TaskImageViewer'
import { formatLogAction } from '@/lib/ui'
import { readTaskSecondary } from '@/lib/tasks/taskDetailLoad'
import { taskDetailHref } from '@/lib/tasks/taskReturnPath'
import { buildGalleryEntries, type GalleryEntry } from '@/lib/tasks/taskGallery'
import { signAttachmentThumbnailUrls, signAttachmentUrls } from '@/lib/tasks/attachmentStorage'
import { RETURN_REASON_MAX_LENGTH } from '@/lib/tasks/taskDetailAccess'
import { postComment } from '@/lib/tasks/work/workActions'
import { dayLabel, daysLate, dueDay, momentLabel, needsMyReply, orderTag, workStatus, type Tone, type WorkTask } from '@/lib/tasks/work/workList'
import type { LogEntry } from '@/lib/types'
import s from './work.module.css'

const TONE: Record<Tone, string> = { plain: '', red: s.red, green: s.green, blue: s.blue, amber: s.amber, outline: s.outline }

export function Pill({ children, tone = 'plain' }: { children: React.ReactNode; tone?: Tone }) {
  return <span className={`${s.pill} ${TONE[tone]}`}>{children}</span>
}

type Props = {
  task: WorkTask; me: string; today: string; names: Record<string, string>; supabase: SupabaseClient
  draft: string; onDraft: (text: string) => void; notice: string | null
  onClose: () => void
  onFinish: (words: string) => void; onApprove: (words: string) => void; onSendBack: (words: string) => void; onNotNeeded: () => void
}

/** A line somebody wrote, as opposed to a change the system recorded. A reason on a status change is something they wrote. */
const isComment = (e: LogEntry) =>
  (e.action === 'note_added' && e.note !== 'Description updated.') || e.action === 'comment_added' || (e.action === 'status_changed' && !!e.note?.trim())

export function WorkTaskPanel({ task, me, today, names, supabase, draft, onDraft, notice, onClose, onFinish, onApprove, onSendBack, onNotNeeded }: Props) {
  const queryClient = useQueryClient()
  const [showHistory, setShowHistory] = useState(false)
  const [asking, setAsking] = useState(false)
  const [posting, setPosting] = useState(false)
  const postingRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const replyRef = useRef<HTMLTextAreaElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const talkRef = useRef<HTMLDivElement>(null)
  /** How many comments there were when I sent one; the list scrolls to mine once it is there. */
  const countAtSend = useRef<number | null>(null)

  const order = orderTag(task.title)
  const status = workStatus(task, me)
  const mineToDo = task.assigned_to === me
  const gave = task.created_by === me
  const self = mineToDo && gave
  const review = task.status === 'pending_approval'
  const nameOf = (id: string | null) => (id === me ? 'Me' : (id && names[id]) || 'Team member')
  const other = nameOf(mineToDo ? task.created_by : task.assigned_to)
  const late = daysLate(task, today) ?? 0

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

  const send = async () => {
    if (asking) { sendBack(); return }
    if (postingRef.current || !draft.trim()) return
    postingRef.current = true
    setPosting(true)
    setError(null)
    const words = draft
    const result = await postComment(supabase, task, me, words).catch(() => ({ ok: false as const, message: 'Your reply was not sent. Please try again.' }))
    if (result.ok) {
      countAtSend.current = comments.length
      onDraft('')
      await queryClient.invalidateQueries({ queryKey: ['tasks', 'work'] })
      await queryClient.invalidateQueries({ queryKey: ['tasks', 'work-activity', task.id] })
    } else setError(result.message)
    postingRef.current = false
    setPosting(false)
    requestAnimationFrame(() => replyRef.current?.focus())
  }
  const sendBack = () => {
    if (!draft.trim()) { setAsking(true); return }
    onSendBack(draft)
  }

  return (
    <>
      <header className={s.bar}>
        <button type="button" ref={closeRef} className={s.icon} onClick={onClose} aria-label="Close" title="Close (Esc)"><X aria-hidden="true" /></button>
        <AppLink href={taskDetailHref(task.id, gave && !self ? '/tasks/work?view=by' : '/tasks/work')} className={s.quiet}>Full page</AppLink>
        {mineToDo && !review && <button type="button" className={s.main} disabled={posting} onClick={() => onFinish(draft)}>Mark done</button>}
        {gave && !self && review && (
          <>
            {!asking && <button type="button" className={s.button} disabled={posting} onClick={sendBack}>Send back</button>}
            <button type="button" className={s.main} disabled={posting} onClick={() => onApprove(draft)}>Approve</button>
          </>
        )}
      </header>

      <div className={s.detail}>
        <h2>{order.text}</h2>
        <dl className={s.facts}>
          <dt>Status</dt><dd><Pill tone={status.tone}>{status.label}</Pill></dd>
          <dt>{mineToDo ? 'From' : 'To'}</dt><dd>{other}</dd>
          <dt>Order</dt><dd>{order.no ? <><Pill>{order.no}</Pill>{order.item && <Pill>{order.item}</Pill>}</> : 'None'}</dd>
          <dt>Due</dt><dd>{dayLabel(dueDay(task), today)}{late > 0 && !review && <span className={s.lateText}>{late} day{late > 1 ? 's' : ''} late</span>}</dd>
          <dt>Priority</dt><dd>{task.priority === 'high' ? <Pill tone="amber">High</Pill> : task.priority === 'low' ? 'Low' : 'Medium'}</dd>
        </dl>
        {task.note?.trim() && <p className={s.words}>{task.note}</p>}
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
                  {e.action === 'priority_changed' && e.new_val && ` to ${e.new_val}`}</span>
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

      <form className={s.reply} onSubmit={e => { e.preventDefault(); void send() }}>
        {(error || notice) && <p className={s.lateText} role="alert">{error ?? notice}</p>}
        {asking
          ? <p className={s.ask}>What should {other} change?<button type="button" className={s.quiet} onClick={() => setAsking(false)}>Cancel</button></p>
          : needsMyReply(task, me) && <p className={s.ask}>{other} needs a reply<button type="button" className={s.quiet} onClick={onNotNeeded}>Not needed</button></p>}
        <div className={s.box}>
          <textarea ref={replyRef} rows={1} value={draft} readOnly={posting} maxLength={asking ? RETURN_REASON_MAX_LENGTH : undefined}
            aria-label={asking ? 'Reason for sending it back' : 'Write a reply'}
            placeholder={asking ? 'Write the reason' : self ? 'Add a note' : `Reply to ${other}`}
            onChange={e => onDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }} />
          {asking
            ? <button type="submit" className={s.main} disabled={!draft.trim()}>Send back</button>
            : <button type="submit" className={`${s.main} ${s.icon}`} disabled={posting || !draft.trim()} aria-label={posting ? 'Sending' : 'Send'}><Send aria-hidden="true" /></button>}
        </div>
      </form>
    </>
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
