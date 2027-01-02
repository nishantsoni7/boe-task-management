// What the simple task screen SENDS. Every write is one the full task page already sends; nothing here is a second way
// to change a task. See statusChange.ts, acknowledgeTask.ts and taskListActions.ts for what each answer proves.

import type { SupabaseClient } from '@supabase/supabase-js'
import { acknowledgeTask, acknowledgeMessage, adoptableAck } from '@/lib/tasks/acknowledgeTask'
import { changeTaskStatus, statusChangeMessage } from '@/lib/tasks/statusChange'
import { reviewTaskFromList } from '@/lib/tasks/taskListActions'
import type { WorkTask } from './workList'

export type WorkResult =
  | { ok: true }
  /** `needsNote`: the day-close rule wants one line of what was done. `commentSent`: the typed words are already saved. */
  | { ok: false; message: string; needsNote?: boolean; commentSent?: boolean }

const PROOF_WANTED = /Add proof before finishing/i

/** One comment, saved like Send Update on the task page: the line, the task's "last update", and the notice to the other person. */
export async function postComment(supabase: SupabaseClient, task: WorkTask, me: string, text: string): Promise<WorkResult> {
  const note = text.trim()
  if (!note) return { ok: false, message: 'Write something first.' }
  const { data, error } = await supabase
    .from('task_activity_log')
    .insert({ task_id: task.id, actor_id: me, action: 'note_added', note })
    .select('id, created_at').single()
  if (error || !data) return { ok: false, message: 'Your reply was not sent. Please try again.' }

  // The reply is saved. What follows must not turn it into a failure.
  const bump = await supabase.from('tasks').update({ last_update_at: data.created_at }).eq('id', task.id)
  if (bump.error) console.error('[work] last_update_at bump failed (freshness only):', bump.error.message)
  const recipientId = me === task.created_by ? task.assigned_to : task.created_by
  if (recipientId && recipientId !== me) {
    void fetch('/api/notify-status-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskId: task.id, taskTitle: task.title, createdBy: task.created_by, recipientId, action: 'comment_added', activityLogId: data.id }),
    }).then(res => { if (!res.ok) console.error('[work] comment notice refused:', res.status) })
      .catch(e => console.error('[work] comment notice failed:', e))
  }
  return { ok: true }
}

/**
 * "Mark done". My own task is completed; a task somebody gave me goes to them for approval, and is acknowledged first when it
 * never was (the database asks for it). If the second step fails the task is only acknowledged, and pressing again is safe.
 */
export async function finishTask(supabase: SupabaseClient, task: WorkTask, me: string, note: string): Promise<WorkResult> {
  let commentSent = false
  if (note.trim()) {
    const c = await postComment(supabase, task, me, note)
    if (!c.ok) return c
    commentSent = true
  }
  const fail = (message: string): WorkResult => ({ ok: false, message, commentSent, needsNote: PROOF_WANTED.test(message) })

  if (task.created_by === me) {
    const outcome = await changeTaskStatus(supabase, { task, actorId: me, status: 'completed' })
    const message = statusChangeMessage(outcome, task.status)
    return message ? fail(message) : { ok: true }
  }

  let now = task
  if (!task.acknowledged_at) {
    const outcome = await acknowledgeTask(supabase, { task, actorId: me })
    const ack = adoptableAck(outcome)
    if (!ack) return fail(acknowledgeMessage(outcome) ?? 'This task could not be marked done. Please try again.')
    now = { ...task, acknowledged_at: ack.acknowledged_at, status: ack.status as WorkTask['status'], last_update_at: ack.last_update_at }
  }
  const sent = await reviewTaskFromList(supabase, now, me, 'submit')
  return sent.kind === 'done' ? { ok: true } : fail(sent.message)
}

/** Approve. Words typed in the reply box go first, as a comment, so they are never silently left behind. */
export async function approveTask(supabase: SupabaseClient, task: WorkTask, me: string, note: string): Promise<WorkResult> {
  if (note.trim()) {
    const c = await postComment(supabase, task, me, note)
    if (!c.ok) return c
  }
  const r = await reviewTaskFromList(supabase, task, me, 'approve')
  return r.kind === 'done' ? { ok: true } : { ok: false, message: r.message, commentSent: !!note.trim() }
}

/** Send back. The typed words ARE the reason; the database refuses without one. */
export async function sendBackTask(supabase: SupabaseClient, task: WorkTask, me: string, reason: string): Promise<WorkResult> {
  const r = await reviewTaskFromList(supabase, task, me, 'return', reason.trim())
  return r.kind === 'done' ? { ok: true } : { ok: false, message: r.message }
}

/** Opening a task. `replyNotNeeded`: true = no answer needed, false = take that back. A failure costs a mark, never the task. */
export async function markTaskRead(supabase: SupabaseClient, taskId: string, replyNotNeeded: boolean | null = null): Promise<boolean> {
  const { error } = await supabase.rpc('mark_task_read', { p_task_id: taskId, p_reply_not_needed: replyNotNeeded })
  if (error) console.error('[work] mark_task_read failed:', error.message)
  return !error
}
