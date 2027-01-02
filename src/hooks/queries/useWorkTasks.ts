import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { isValidUUID } from '@/lib/ui'
import { searchWords, type WorkTask } from '@/lib/tasks/work/workList'

export const workTasksKey = (userId: string | null | undefined) => ['tasks', 'work', userId] as const

const WORK_TASK_SELECT = [
  'id', 'title', 'note', 'status', 'priority', 'is_urgent', 'due_date', 'acknowledged_at', 'created_at', 'last_update_at',
  'assigned_to', 'created_by', 'task_type', 'order_number', 'completed_at', 'cancelled_at', 'waiting_on_text',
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

/** The tasks of one person, each with its newest words, marks and files. The rest of the question is the caller's. */
const workTasks = (userId: string) => createClient()
  .from('tasks')
  .select(WORK_TASK_SELECT)
  .or(`assigned_to.eq.${userId},created_by.eq.${userId}`)
  .not('assigned_to', 'is', null)
  .or(WRITTEN_BY_SOMEBODY, { referencedTable: 'last' })
  .order('created_at', { referencedTable: 'last', ascending: false })
  .limit(1, { referencedTable: 'last' })

/**
 * Every open task I gave or was given, with its newest comment, its "opened" marks and whether it has files. ONE request
 * for both lists. Quotation requests live in the Quotations module, as on My Tasks.
 *
 * Re-read every minute while the window is in view: nothing else tells this screen that the other person did something.
 */
export function useWorkTasks(userId: string | null | undefined) {
  return useQuery<WorkTask[]>({
    queryKey: workTasksKey(userId),
    queryFn: async () => {
      const { data, error } = await workTasks(userId as string)
        .not('status', 'in', '(completed,cancelled)')
        .neq('task_type', 'quotation_request')
        .order('due_date', { ascending: true, nullsFirst: false })
      if (error) throw error
      return (data ?? []) as unknown as WorkTask[]
    },
    enabled: isValidUUID(userId),
    staleTime: 10 * 1000,
    gcTime: 5 * 60 * 1000,
    refetchInterval: 60 * 1000,
  })
}

/** One task of mine that is not in the open list: a finished one, or a quotation request. null = not mine, or gone. */
export function useWorkTask(userId: string, taskId: string | null) {
  return useQuery<WorkTask | null>({
    queryKey: ['tasks', 'work-one', userId, taskId],
    queryFn: async () => {
      const { data, error } = await workTasks(userId).eq('id', taskId as string).maybeSingle()
      if (error) throw error
      return data as unknown as WorkTask | null
    },
    enabled: isValidUUID(taskId),
    staleTime: 10 * 1000,
  })
}

/** The newest finished tasks I gave or was given. Older ones are found by searching. */
export function useFinishedTasks(userId: string, wanted: boolean) {
  return useQuery<WorkTask[]>({
    queryKey: ['tasks', 'work-finished', userId],
    queryFn: async () => {
      const { data, error } = await workTasks(userId).eq('status', 'completed').neq('task_type', 'quotation_request').order('completed_at', { ascending: false, nullsFirst: false }).limit(100)
      if (error) throw error
      return (data ?? []) as unknown as WorkTask[]
    },
    enabled: wanted,
    staleTime: 10 * 1000,
  })
}

const MOST_FOUND = 60

/**
 * My tasks, open and finished, whose title, details, order number or person matches every word, or with one comment that
 * has them all. Null words (nothing typed) ask nothing.
 * shortcut: one word in the title and the other only in a comment is not found; move to a database function if people miss it.
 */
export function useWorkSearch(userId: string, typed: string, names: Record<string, string>) {
  const words = searchWords(typed)
  return useQuery<WorkTask[]>({
    queryKey: ['tasks', 'work-search', userId, words.join(' ')],
    queryFn: async () => {
      const inTask = words.reduce((query, word) => {
        const people = Object.keys(names).filter(id => names[id]?.toLowerCase().includes(word))
        return query.or([
          `title.ilike.*${word}*`, `note.ilike.*${word}*`,
          ...(/^\d+$/.test(word) ? [`order_number.eq.${word.replace(/^0+/, '')}`] : []),
          ...(people.length ? [`assigned_to.in.(${people.join(',')})`, `created_by.in.(${people.join(',')})`] : []),
        ].join(','))
      }, workTasks(userId).neq('task_type', 'quotation_request').order('created_at', { ascending: false }).limit(MOST_FOUND))
      const inWords = words.reduce((query, word) => query.ilike('note', `%${word}%`),
        createClient().from('task_activity_log').select('task_id, tasks!inner(id)').in('action', ['note_added', 'status_changed'])
          .or(`assigned_to.eq.${userId},created_by.eq.${userId}`, { referencedTable: 'tasks' }).order('created_at', { ascending: false }).limit(MOST_FOUND))

      const [byTask, byWords] = await Promise.all([inTask, inWords])
      if (byTask.error ?? byWords.error) throw byTask.error ?? byWords.error
      const found = (byTask.data ?? []) as unknown as WorkTask[]
      const more = [...new Set(((byWords.data ?? []) as unknown as { task_id: string }[]).map(l => l.task_id))].filter(id => !found.some(t => t.id === id))
      if (more.length === 0) return found
      const rest = await workTasks(userId).neq('task_type', 'quotation_request').in('id', more)
      if (rest.error) throw rest.error
      return [...found, ...(rest.data ?? []) as unknown as WorkTask[]]
    },
    enabled: words.length > 0,
    placeholderData: old => old,
    staleTime: 10 * 1000,
  })
}
