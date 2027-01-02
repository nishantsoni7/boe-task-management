// What the simple task screen SENDS. Every write is one the full task page already sends; nothing here is a second way
// to change a task. See statusChange.ts, acknowledgeTask.ts and taskListActions.ts for what each answer proves.

import type { SupabaseClient } from '@supabase/supabase-js'
import { acknowledgeTask, acknowledgeMessage, adoptableAck } from '@/lib/tasks/acknowledgeTask'
import { requestAssignmentNotification } from '@/lib/tasks/assignmentNotification'
import { attachmentRowsForSubmit, submissionGate, type AttachmentQueue } from '@/lib/tasks/commentAttachments'
import { browserNoticePost, changeTaskStatus, sendStatusNotice, statusChangeMessage, type StatusChangeRequest } from '@/lib/tasks/statusChange'
import { cancelTaskFromList, reviewTaskFromList } from '@/lib/tasks/taskListActions'
import { getFileTypeLabel } from '@/lib/attachment-utils'
import type { WorkTask } from './workList'

export type WorkResult =
  | { ok: true }
  /** `needsNote`: the day-close rule wants one line of what was done. `commentSent`: the typed words are already saved. */
  | { ok: false; message: string; needsNote?: boolean; commentSent?: boolean }

const PROOF_WANTED = /Add proof before finishing/i

/**
 * One comment, saved like Send Update on the task page: the line, its files, the task's "last update", and the notice to the
 * other person. The files are already on their way up; this waits for them, and sends nothing if one of them failed.
 */
export async function postComment(supabase: SupabaseClient, task: WorkTask, me: string, text: string, files?: AttachmentQueue): Promise<WorkResult> {
  const note = text.trim()
  await files?.settleAll()
  const items = files?.items() ?? []
  const gate = submissionGate(items, !!note)
  if (!gate.ok) return { ok: false, message: gate.message ?? 'Write something first.' }
  const { data, error } = await supabase
    .from('task_activity_log')
    .insert({ task_id: task.id, actor_id: me, action: 'note_added', note: note || null })
    .select('id, created_at').single()
  if (error || !data) return { ok: false, message: 'Your reply was not sent. Please try again.' }

  const rows = attachmentRowsForSubmit(items, { taskId: task.id, activityLogId: data.id, userId: me, fileTypeOf: getFileTypeLabel })
  if (rows.length > 0) {
    const linked = await supabase.from('task_attachments').insert(rows)
    if (linked.error) {
      console.error('[work] files not linked:', linked.error.message)
      return { ok: false, commentSent: !!note, message: note ? 'Your words were sent, but the files were not. Send the files again.' : 'The files were not sent. Please try again.' }
    }
  }
  files?.clear()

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

/** The database refuses a change on a task its person never acknowledged. Doing something with it is accepting it. */
async function acknowledged(supabase: SupabaseClient, task: WorkTask, me: string): Promise<{ task: WorkTask } | { message: string }> {
  if (task.acknowledged_at || task.created_by === me) return { task }
  const outcome = await acknowledgeTask(supabase, { task, actorId: me })
  const ack = adoptableAck(outcome)
  if (!ack) return { message: acknowledgeMessage(outcome) ?? 'This task could not be changed. Please try again.' }
  return { task: { ...task, acknowledged_at: ack.acknowledged_at, status: ack.status as WorkTask['status'], last_update_at: ack.last_update_at } }
}

/**
 * "Mark done". My own task is completed; a task somebody gave me goes to them for approval, and is acknowledged first when it
 * never was (the database asks for it). If the second step fails the task is only acknowledged, and pressing again is safe.
 */
export async function finishTask(supabase: SupabaseClient, task: WorkTask, me: string, note: string, files?: AttachmentQueue): Promise<WorkResult> {
  let commentSent = false
  if (note.trim() || files?.items().length) {
    const c = await postComment(supabase, task, me, note, files)
    if (!c.ok) return c
    commentSent = true
  }
  const fail = (message: string): WorkResult => ({ ok: false, message, commentSent, needsNote: PROOF_WANTED.test(message) })

  if (task.created_by === me) {
    const outcome = await changeTaskStatus(supabase, { task, actorId: me, status: 'completed' })
    const message = statusChangeMessage(outcome, task.status)
    return message ? fail(message) : { ok: true }
  }

  const now = await acknowledged(supabase, task, me)
  if ('message' in now) return fail(now.message)
  const sent = await reviewTaskFromList(supabase, now.task, me, 'submit')
  return sent.kind === 'done' ? { ok: true } : fail(sent.message)
}

/** Approve. Words typed in the reply box go first, as a comment, so they are never silently left behind. */
export async function approveTask(supabase: SupabaseClient, task: WorkTask, me: string, note: string, files?: AttachmentQueue): Promise<WorkResult> {
  if (note.trim() || files?.items().length) {
    const c = await postComment(supabase, task, me, note, files)
    if (!c.ok) return c
  }
  const r = await reviewTaskFromList(supabase, task, me, 'approve')
  return r.kind === 'done' ? { ok: true } : { ok: false, message: r.message, commentSent: !!note.trim() }
}

/** Send back. The typed words ARE the reason; the database refuses without one. Files go first, as their own comment. */
export async function sendBackTask(supabase: SupabaseClient, task: WorkTask, me: string, reason: string, files?: AttachmentQueue): Promise<WorkResult> {
  if (files?.items().length) {
    const c = await postComment(supabase, task, me, '', files)
    if (!c.ok) return c
  }
  const r = await reviewTaskFromList(supabase, task, me, 'return', reason.trim())
  return r.kind === 'done' ? { ok: true } : { ok: false, message: r.message }
}

/** Opening a task. `replyNotNeeded`: true = no answer needed, false = take that back. A failure costs a mark, never the task. */
export async function markTaskRead(supabase: SupabaseClient, taskId: string, replyNotNeeded: boolean | null = null): Promise<boolean> {
  const { error } = await supabase.rpc('mark_task_read', { p_task_id: taskId, p_reply_not_needed: replyNotNeeded })
  if (error) console.error('[work] mark_task_read failed:', error.message)
  return !error
}

/** "Mark as Unread" on the Operations screen: shown as new again to me; the giver still sees it was opened. */
export async function markTaskUnread(supabase: SupabaseClient, taskId: string): Promise<boolean> {
  const { error } = await supabase.rpc('mark_task_unread', { p_task_id: taskId })
  if (error) console.error('[work] mark_task_unread failed:', error.message)
  return !error
}

async function setStatus(supabase: SupabaseClient, task: WorkTask, me: string, change: Pick<StatusChangeRequest, 'status' | 'waiting'>): Promise<WorkResult> {
  const now = await acknowledged(supabase, task, me)
  if ('message' in now) return { ok: false, message: now.message }
  const outcome = await changeTaskStatus(supabase, { task: now.task, actorId: me, ...change })
  const message = statusChangeMessage(outcome, now.task.status)
  if (message) return { ok: false, message }
  if (outcome.kind === 'saved') {
    void sendStatusNotice(browserNoticePost, { task, actorId: me, status: change.status, eventId: outcome.change.eventId })
      .then(r => { if (r === 'failed' || r === 'refused') console.error('[work] status notice not sent:', r) })
  }
  return { ok: true }
}

/** On hold: `waiting`, with what it is waiting for in words. */
export const holdTask = (supabase: SupabaseClient, task: WorkTask, me: string, waitingFor: string) =>
  setStatus(supabase, task, me, { status: 'waiting', waiting: { type: 'external', text: waitingFor.trim() } })
export const resumeTask = (supabase: SupabaseClient, task: WorkTask, me: string) => setStatus(supabase, task, me, { status: 'working' })

export async function cancelTask(supabase: SupabaseClient, task: WorkTask, me: string, reason: string, myName: string): Promise<WorkResult> {
  const r = await cancelTaskFromList(supabase, task, me, reason.trim(), myName)
  return r.kind === 'done' ? { ok: true } : { ok: false, message: r.message }
}

export type TaskEdit = { title?: string; note?: string | null; due_date?: string | null; priority?: WorkTask['priority']; order_number?: string }

/** Change what a task says. History is written as the full task page writes it; it has no word for a changed order number. */
export async function editTask(supabase: SupabaseClient, task: WorkTask, me: string, edit: TaskEdit): Promise<WorkResult> {
  const { data, error } = await supabase.from('tasks').update(edit).eq('id', task.id).select('id')
  if (error || !data?.length) {
    if (error) console.error('[work] edit failed:', error.message)
    return { ok: false, message: 'That was not saved. Please try again.' }
  }
  const row = (action: string, old_val: string | null, new_val: string | null, note: string | null = null) => ({ task_id: task.id, actor_id: me, action, note, old_val, new_val })
  const rows = [
    ...(edit.title !== undefined && edit.title !== task.title ? [row('title_changed', task.title, edit.title)] : []),
    ...(edit.note !== undefined && edit.note !== task.note ? [row('note_added', null, null, 'Description updated.')] : []),
    ...(edit.due_date !== undefined ? [row('due_date_changed', task.due_date, edit.due_date)] : []),
    ...(edit.priority !== undefined ? [row('priority_changed', task.priority, edit.priority)] : []),
  ]
  if (rows.length > 0) {
    const log = await supabase.from('task_activity_log').insert(rows)
    if (log.error) console.error('[work] history of the edit not written:', log.error.message)
  }
  return { ok: true }
}

/** Give an unopened task to somebody else. The database decides whether it is still unopened. `told`: the new person was alerted. */
export async function giveTaskTo(supabase: SupabaseClient, task: WorkTask, person: string): Promise<{ ok: true; told: boolean } | { ok: false; message: string }> {
  const { error } = await supabase.rpc('reassign_unopened_task', { p_task_id: task.id, p_person: person })
  if (error) {
    console.error('[work] reassign_unopened_task failed:', error.message)
    return { ok: false, message: /^TASK_/.test(error.message) ? error.message.slice(error.message.indexOf(':') + 1).trim() + '.' : 'That was not saved. Please try again.' }
  }
  return { ok: true, told: (await requestAssignmentNotification(task.id)).ok }
}

export const MOST_PINNED = 3

/** The same three pins as Top 3 Focus. */
export async function togglePin(supabase: SupabaseClient, me: string, taskId: string, pinned: ReadonlySet<string>): Promise<WorkResult> {
  if (!pinned.has(taskId) && pinned.size >= MOST_PINNED) return { ok: false, message: `You can pin ${MOST_PINNED} tasks. Unpin one first.` }
  const { error } = pinned.has(taskId)
    ? await supabase.from('user_top_tasks').delete().eq('user_id', me).eq('task_id', taskId)
    : await supabase.from('user_top_tasks').insert({ user_id: me, task_id: taskId, display_order: pinned.size + 1 })
  if (error) console.error('[work] pin failed:', error.message)
  return error ? { ok: false, message: 'That was not saved. Please try again.' } : { ok: true }
}
