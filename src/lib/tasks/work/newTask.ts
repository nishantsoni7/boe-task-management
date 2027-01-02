// The one-line New task: what it starts as, what is saved, and in which order. The same rows /tasks/create writes, through
// the same flow (taskCreateFlow.ts), plus the order number.

import type { SupabaseClient } from '@supabase/supabase-js'
import { ATTACHMENT_UPLOAD_CONCURRENCY, getExt, getFileTypeLabel, mapWithConcurrency, prepareFiles } from '@/lib/attachment-utils'
import { requestAssignmentNotification } from '@/lib/tasks/assignmentNotification'
import { canonicalAttachmentRef } from '@/lib/tasks/attachmentStorage'
import { findSimilarTitle, runTaskCreation, type SimilarTitleCandidate } from '@/lib/tasks/taskCreateFlow'
import { orderTag } from './workList'

export type NewTask = {
  title: string
  note: string
  /** null = not chosen: me in My tasks, nobody yet in Assigned by me. */
  to: string | null
  /** null = not touched: whatever the title says. '' = no order. */
  order: string | null
  due: string
  high: boolean
  files: File[]
}

export const blankTask = (today: string): NewTask => ({ title: '', note: '', to: null, order: null, due: today, high: false, files: [] })

export const orderOf = (d: Pick<NewTask, 'title' | 'order'>): string => d.order ?? orderTag(d.title).no

/** The title as saved. A chosen order goes in front when the words do not say it, so the older task pages show it too. */
export function savedTitle(d: Pick<NewTask, 'title' | 'order'>): string {
  const title = d.title.trim()
  return d.order && orderTag(title).no !== d.order ? `${d.order}: ${title}` : title
}

export type NewTaskResult =
  | { kind: 'busy' }
  | { kind: 'similar'; title: string }
  | { kind: 'failed'; message: string }
  /** `trouble`: the task exists, but something after it did not work. */
  | { kind: 'created'; id: string; trouble: Promise<string | null> }

export async function createWorkTask(
  supabase: SupabaseClient, me: string, team: string, to: string, d: NewTask,
  { guard, evenIfSimilar }: { guard: { current: boolean }; evenIfSimilar: boolean },
): Promise<NewTaskResult> {
  const found: SimilarTitleCandidate[] = []
  let prepareError = ''
  let filesFailed = false
  let told: Promise<boolean> = Promise.resolve(true)
  const outcome = await runTaskCreation<{ id: string }, File>({
    guard,
    validate: () => !!d.title.trim() && !!to,
    onStart: () => {},
    findSimilar: async () => {
      if (evenIfSimilar) return null
      const { data } = await supabase.from('tasks').select('id, title').eq('assigned_to', to).not('status', 'in', '(completed,cancelled)')
      return findSimilarTitle(d.title, data ?? [])
    },
    confirmSimilar: similar => { found.push(similar); return false },
    prepareAttachments: d.files.length ? async () => {
      const { ready, error } = await prepareFiles(d.files)
      prepareError = error ?? ''
      return error ? null : ready
    } : null,
    insertTask: async () => {
      const self = to === me
      const { data, error } = await supabase.from('tasks').insert({
        title: savedTitle(d), note: d.note.trim() || null, priority: d.high ? 'high' : 'medium', type: 'completion', is_urgent: false,
        due_date: d.due || null, assigned_to: to, created_by: me, team, order_number: d.order ?? (orderTag(d.title).no || null),
        status: self ? 'working' : 'pending', acknowledged_at: self ? new Date().toISOString() : null,
      }).select('id').single()
      if (error || !data) { console.error('[work] new task failed:', error?.message); return { error: 'The task was not saved. Please try again.' } }
      return { task: data as { id: string } }
    },
    insertActivity: async task => {
      const { error } = await supabase.from('task_activity_log').insert({
        task_id: task.id, actor_id: me, action: 'created', note: to === me ? 'Task created for self' : 'Task created and assigned',
      })
      if (error) console.error('[work] history of the new task not written:', error.message)
    },
    notifyAssignee: task => { if (to !== me) told = requestAssignmentNotification(task.id).then(r => r.ok) },
    uploadAttachments: async (task, files) => {
      const done = await mapWithConcurrency(files, ATTACHMENT_UPLOAD_CONCURRENCY, async file => {
        const path = `tasks/${task.id}/${Date.now()}_${Math.random().toString(36).slice(2)}.${getExt(file.name)}`
        const up = await supabase.storage.from('task-attachments').upload(path, file, { upsert: false })
        if (up.error) { console.error('[work] upload failed:', up.error.message); return false }
        const row = await supabase.from('task_attachments').insert({
          task_id: task.id, url: canonicalAttachmentRef(path), storage_path: path, file_name: file.name, file_type: getFileTypeLabel(file.name), created_by: me,
        })
        if (row.error) console.error('[work] file not linked:', row.error.message)
        return !row.error
      })
      filesFailed = done.includes(false)
    },
  })
  if (found.length > 0) return { kind: 'similar', title: found[0].title }
  switch (outcome.status) {
    case 'created': return {
      kind: 'created', id: outcome.task.id,
      trouble: told.then(ok => [
        filesFailed && 'The task is saved, but some files were not added. Open it and attach them again.',
        !ok && 'The task is saved, but the person was not alerted. Please tell them yourself.',
      ].filter(Boolean).join(' ') || null),
    }
    case 'failed': return { kind: 'failed', message: outcome.message }
    case 'attachments_invalid': return { kind: 'failed', message: prepareError }
    case 'invalid': return { kind: 'failed', message: 'Write the task and choose a person.' }
    default: return { kind: 'busy' }
  }
}
