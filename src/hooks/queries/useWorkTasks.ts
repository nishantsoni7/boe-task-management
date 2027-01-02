import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { isValidUUID } from '@/lib/ui'
import type { WorkTask } from '@/lib/tasks/work/workList'

export const workTasksKey = (userId: string | null | undefined) => ['tasks', 'work', userId] as const

const WORK_TASK_SELECT = [
  'id', 'title', 'note', 'status', 'priority', 'is_urgent', 'due_date', 'acknowledged_at', 'created_at', 'last_update_at',
  'assigned_to', 'created_by', 'task_type',
  'last:task_activity_log(actor_id, note, created_at)',
  'reads:task_reads(user_id, read_at, reply_not_needed_at)',
  'files:task_attachments(id)',
].join(', ')

/**
 * What counts as the newest words on a task: a comment, or the reason given with a status change (a task sent back carries
 * its reason there). Not the three lines the app writes by itself.
 */
export const WRITTEN_BY_SOMEBODY =
  'and(action.eq.note_added,or(note.is.null,note.neq."Description updated.")),'
  + 'and(action.eq.status_changed,note.not.is.null,note.not.in.("Reopened task","Cancellation reversed"))'

/**
 * Every open task I gave or was given, with its newest comment, its "opened" marks and whether it has files. ONE request
 * for both lists. Quotation requests live in the Quotations module, as on My Tasks.
 *
 * Re-read on focus and every minute: nothing else tells this screen that the other person did something.
 */
export function useWorkTasks(userId: string | null | undefined) {
  return useQuery<WorkTask[]>({
    queryKey: workTasksKey(userId),
    queryFn: async () => {
      const { data, error } = await createClient()
        .from('tasks')
        .select(WORK_TASK_SELECT)
        .or(`assigned_to.eq.${userId},created_by.eq.${userId}`)
        .not('assigned_to', 'is', null)
        .not('status', 'in', '(completed,cancelled)')
        .neq('task_type', 'quotation_request')
        .or(WRITTEN_BY_SOMEBODY, { referencedTable: 'last' })
        .order('created_at', { referencedTable: 'last', ascending: false })
        .limit(1, { referencedTable: 'last' })
        .order('due_date', { ascending: true, nullsFirst: false })
      if (error) throw error
      return (data ?? []) as unknown as WorkTask[]
    },
    enabled: isValidUUID(userId),
    staleTime: 10 * 1000,
    gcTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
    refetchInterval: 60 * 1000,
  })
}
