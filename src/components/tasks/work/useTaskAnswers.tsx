'use client'

// What both task screens (Sales and Operations) do with an open task: find it, mark it opened, keep what is being typed,
// and hold an answer for a few seconds so it can be undone. How it looks is each screen's own.

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { useWorkTask, workTasksKey } from '@/hooks/queries/useWorkTasks'
import type { AttachmentQueue } from '@/lib/tasks/commentAttachments'
import { createHeldActions, type Held } from '@/lib/tasks/work/heldActions'
import { approveTask, cancelTask, finishTask, markTaskRead, sendBackTask, type WorkResult } from '@/lib/tasks/work/workActions'
import type { WorkTask } from '@/lib/tasks/work/workList'
import { taskDetailHref } from '@/lib/tasks/taskReturnPath'
import type { Answer } from './WorkTaskPanel'
import s from './work.module.css'

/** The task in the address: from the open list, or read by itself when it came from a link or a search. Opening it marks it opened. */
export function useOpenedTask(supabase: SupabaseClient, me: string, tasks: WorkTask[] | undefined, openId: string | null) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const listed = tasks?.find(t => t.id === openId) ?? null
  /** Opened from a link or a search, and not in the open list: a finished task, or a quotation request. */
  const one = useWorkTask(me, tasks && openId && !listed ? openId : null)
  const open = listed ?? (openId ? one.data ?? null : null)
  // A quotation request has its own page; a notification about one should not stop here.
  const quotationId = open?.task_type === 'quotation_request' ? open.id : null
  useEffect(() => { if (quotationId) router.replace(taskDetailHref(quotationId)) }, [quotationId, router])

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

  return { open, one, quotationId }
}

/** Half-written replies, by person and task. Outside the component: nothing typed is lost by moving around the app. */
const drafts = new Map<string, string>()

export type Message = { text: string; action?: { label: string; run: () => void }; bad?: boolean }

export function useTaskAnswers({ supabase, me, nameOf, onAnswered }: {
  supabase: SupabaseClient; me: string; nameOf: (id: string | null) => string
  /** An answer was given: the screen closes that task if it is the open one. */
  onAnswered: (taskId: string) => void
}) {
  const queryClient = useQueryClient()
  const [, redraw] = useState(0)
  const [message, setMessage] = useState<Message | null>(null)
  /** Why a task did not go through, shown inside that task. */
  const [notice, setNotice] = useState<{ taskId: string; text: string } | null>(null)
  const [held, setHeld] = useState<Held[]>([])
  const [actions] = useState(() => createHeldActions(setHeld))
  /** Sent, and waiting for the list to be read again. */
  const [sending, setSending] = useState<readonly string[]>([])

  const firstName = (id: string | null) => nameOf(id).split(' ')[0]
  const draftKey = (taskId: string) => `${me}:${taskId}`
  const draftOf = (taskId: string) => drafts.get(draftKey(taskId)) ?? ''
  const setDraft = (taskId: string, text: string) => {
    if (text) drafts.set(draftKey(taskId), text)
    else drafts.delete(draftKey(taskId))
    redraw(n => n + 1)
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

  // ── The answers that can be undone ─────────────────────────────────────────
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['nav-counts'] })
    void queryClient.invalidateQueries({ queryKey: ['top-tasks'] })
    return queryClient.invalidateQueries({ queryKey: ['tasks'] })
  }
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
          await refresh()
          setSending(ids => ids.filter(id => id !== task.id))
        })
    })
    if (!started) return
    setNotice(null)
    setMessage(null)
    onAnswered(task.id)
  }
  const answer = (t: WorkTask, kind: Answer, words = '', files?: AttachmentQueue) => {
    const [label, send] = {
      finish: [t.created_by === me ? 'Done.' : `Done. ${firstName(t.created_by)} will check it.`, (w: string) => finishTask(supabase, t, me, w, files)],
      approve: ['Approved.', (w: string) => approveTask(supabase, t, me, w, files)],
      back: [`Sent back to ${firstName(t.assigned_to)}.`, (w: string) => sendBackTask(supabase, t, me, w, files)],
      cancel: ['Cancelled.', (w: string) => cancelTask(supabase, t, me, w, nameOf(me))],
    }[kind] as [string, (words: string) => Promise<WorkResult>]
    act(t, label, send, words)
  }

  return {
    answer, refresh, draftOf, setDraft, setMessage,
    noticeOf: (taskId: string) => (notice?.taskId === taskId ? notice.text : null),
    going: new Set([...held.map(h => h.taskId), ...sending]),
    toast: <Toast held={held} message={message} onUndo={() => actions.undoAll()} onActed={() => setMessage(null)} />,
  }
}

function Toast({ held, message, onUndo, onActed }: { held: Held[]; message: Message | null; onUndo: () => void; onActed: () => void }) {
  const heldText = held.length > 1 ? `${held.length} tasks changed.` : held[0]?.label
  return (
    <div className={s.toast} role="status" aria-live="polite" hidden={!heldText && !message}>
      {heldText
        ? <>{heldText}<button type="button" onClick={onUndo}>Undo</button></>
        : message && <>{message.text}{message.action && <button type="button" onClick={() => { message.action?.run(); onActed() }}>{message.action.label}</button>}</>}
    </div>
  )
}
