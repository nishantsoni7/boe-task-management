// Task Management events that are deliberately NOT announced.
//
// Two business rules (September 2026, docs/BOE Master Context/05_Business_Rules.md
// → NOTIFICATION RULES):
//
//   QUOTATION REQUESTS ARE SILENT, EXCEPT FOR HOW THEY START AND END. A quotation request
//   is a task whose `task_type` is 'quotation_request' — the column, never its
//   title. Nothing that happens to one writes a notification: not its creation,
//   a comment, a status move or reopening. The quotation's own screens (the
//   register, its sidebar count, its activity history) are how it is followed.
//   TWO ENDINGS tell the person who raised it (October 2026), and ONLY them:
//     · the assignee COMPLETES it → the creator is told it is done;
//     · somebody other than the creator (an admin) CANCELS it → the creator is told.
//   The creator cancelling their own request tells nobody, and the assignee is
//   never told about a cancellation.
//   ONE START (owner, 18 Nov 2026): a NEW request tells the person it was sent to
//   (the owner or Nitish), titled "Quotation request sent to you", written by the
//   assignment writer when the form creates it. Nothing else about it is announced.
//
//   APPROVAL IS SILENT. When a creator approves submitted work the task is
//   simply complete; nobody is notified. Submitting for approval still notifies
//   the creator, and returning or reopening still notifies the assignee.
//
//   A NEW TASK TELLS THE PERSON IT WAS GIVEN TO (owner, 2 Jan 2027: "Yes Alerts should be sent", reversing the silent
//   rule of September 2026). Only an ordinary task somebody ELSE gave them; a task for oneself tells nobody. The rows
//   written before the silent rule stay hidden: NEW_TASK_ALERT_FILTER lets through only what was written since the change.
//
// ENFORCED TWICE, NEITHER A SUBSTITUTE FOR THE OTHER.
//
//   Where rows are CREATED. Every Task Management writer asks the predicates
//   below, and transition_task_review() stops inserting the approval row in
//   supabase/migrations/20261212000000_task_review_approval_stops_notifying.sql.
//
//   Where rows are READ. Rows written before either change stay in the table —
//   nothing is deleted — but never surface: the list, the unread count,
//   mark-all-read and delete-all all apply the same exclusion BEFORE paging or
//   counting, so a hidden row can neither fill a page with nothing nor hold a
//   badge up. It also keeps the approval rule true between this code deploying
//   and the migration being applied.

import type { SupabaseClient } from '@supabase/supabase-js'
import { getNotificationCategoryFilter, SYSTEM_TYPE_EXCLUSION } from '@/lib/notifications'
import { TASK_REVIEW_NOTIFICATION_SUFFIXES } from '@/lib/tasks/reviewTransitions'
import { TASK_ASSIGNMENT_NOTIFICATION_TYPE } from '@/lib/tasks/assignmentNotification'

export const QUOTATION_TASK_TYPE = 'quotation_request'

/**
 * The one notice a NEW quotation request leaves, for the person it was sent to (owner, 18 Nov 2026). Deliberately NOT
 * "New quotation request": rows written before the silent rule may carry that title, and the feed must keep them hidden.
 */
export const QUOTATION_REQUEST_NOTIFICATION_TITLE = 'Quotation request sent to you'

type TaskFacts = {
  task_type?: string | null
  created_by?: string | null
  assigned_to?: string | null
}

/** A quotation request, by its stored `task_type`. */
export function isQuotationTask(task: Pick<TaskFacts, 'task_type'> | null | undefined): boolean {
  return task?.task_type === QUOTATION_TASK_TYPE
}

/**
 * May a newly created, copied or assigned task notify its assignee? Yes, when somebody else gave it to them. Asked by
 * createAssignmentNotification, the one writer every creation screen and the copy route go through. A quotation request
 * is announced by its own rule there.
 */
export function shouldNotifyTaskAssignment(task: TaskFacts): boolean {
  return !isQuotationTask(task) && !!task.assigned_to && !!task.created_by && task.assigned_to !== task.created_by
}

/**
 * May /api/notify-status-update announce this event?
 *
 * The route is generic — acknowledge, comment, any status — so it is where an
 * approval could come back by another road. A delegated ordinary task reaches
 * `completed` ONLY through creator approval: tasks_enforce_review_path
 * (20260834000000) refuses every other client write. A generic "completed"
 * event for such a task is therefore the approval again, and is not announced.
 * A self task completing has nobody else to tell and is skipped by the
 * self-notify rule already; a quotation is silent for the reason above.
 */
export function shouldNotifyTaskStatusEvent(task: TaskFacts, action: unknown, recipientId?: string | null): boolean {
  // A quotation announces one event — its completion — to one person, the one who raised it.
  if (isQuotationTask(task)) return action === 'completed' && !!task.created_by && recipientId === task.created_by
  const delegated = !!task.created_by && !!task.assigned_to && task.created_by !== task.assigned_to
  if (action === 'completed' && delegated) return false
  return true
}

/**
 * Who a cancellation of this task is announced to, or null for nobody.
 * An ordinary task tells its assignee; a quotation request tells its CREATOR
 * (the sales person who asked for it) and nobody else. The actor is never told
 * about their own action.
 */
export function cancellationRecipient(task: TaskFacts, actorId: string): string | null {
  const recipient = isQuotationTask(task) ? task.created_by : task.assigned_to
  return recipient && recipient !== actorId ? recipient : null
}

// ─── Read side ────────────────────────────────────────────────────────────────

/**
 * Embedded through `notifications.task_id → tasks.id`. `!inner` makes the task
 * row a condition of the notification row, so a filter on it removes the
 * notification — in the list, and in a `head` count alike.
 */
export const TASK_FEED_TASK_EMBED = 'tasks!inner(task_type)'
export const TASK_FEED_TASK_TYPE_COLUMN = 'tasks.task_type'

/**
 * The approval row transition_task_review() wrote: `task_acknowledged`,
 * titled "<actor> approved and completed task".
 *
 * WHY THE TITLE HERE, WHEN QUOTATIONS USE A COLUMN. A quotation has a column
 * that says what it is. An approval row does not: submit, approve and return
 * all write the same type, and the activity link that could tell them apart
 * (20261016000000) is null on every row written before it. The suffix is the
 * only thing on the row that distinguishes an approval, it is composed by
 * exactly one writer, and it is pinned against that writer's SQL by
 * reviewTransitions.test.ts. No other writer produces a title containing
 * "approved".
 */
export const APPROVAL_NOTIFICATION_TITLE_PATTERN = `*${TASK_REVIEW_NOTIFICATION_SUFFIXES.approve}`

/** The "New task assigned to you" rows written since they are sent again; the 99 from before September 2026 stay hidden. */
export const NEW_TASK_ALERT_FILTER = `type.neq.${TASK_ASSIGNMENT_NOTIFICATION_TYPE},created_at.gte.2027-01-01T00:00:00Z`

/**
 * The notices a quotation request IS allowed to leave behind, by title, as
 * one PostgREST `or` value: "<name> completed task" / "Task completed"
 * (/api/notify-status-update) and "<name> cancelled a task" / "Task cancelled"
 * (/api/cancel-task), and "Quotation request sent to you" (the assignment
 * writer, for a new request; 18 Nov 2026). Quotation rows written before the silent rule carry other
 * titles and stay hidden; an old completion notice may reappear, by decision.
 *
 * WHY A SECOND QUERY RATHER THAN ONE. "Hide quotation rows unless they are one of
 * these" is an OR across two tables (the task's type, the notification's title),
 * which PostgREST cannot express (its parser refuses an embedded column inside a
 * top-level `or`). The feed is therefore two plain queries — ordinary tasks, and
 * quotation completion/cancel notices — whose results are added (counts) or
 * merged newest-first (lists, ids). A row is in exactly one of them.
 */
export const QUOTATION_NOTICE_TITLE_FILTER =
  'title.like.*completed task,title.eq.Task completed,title.like.*cancelled a task,title.eq.Task cancelled,title.eq.Quotation request sent to you'

type FeedRow = { id: string; created_at: string }

/**
 * The newest `n` rows of two newest-first lists, merged. Each list must already
 * be its own newest `n` (a LIMIT n query), which is all the merged top `n` can
 * draw from. Ties on time break on id, descending, as the route's ORDER BY does.
 */
export function mergeNewestFirst<T extends FeedRow>(a: readonly T[], b: readonly T[], n: number): T[] {
  const order = (x: T, y: T) => {
    const dt = Date.parse(y.created_at) - Date.parse(x.created_at)
    return dt !== 0 ? dt : (x.id < y.id ? 1 : x.id > y.id ? -1 : 0)
  }
  return [...a, ...b].sort(order).slice(0, n)
}

/** Drop the embed used for filtering before rows leave the server. */
export function stripTaskFeedEmbed<T>(rows: readonly T[]): T[] {
  return rows.map(row => {
    const copy = { ...(row as Record<string, unknown>) }
    delete copy.tasks
    return copy as T
  })
}

/** PostgREST pages at most this many rows per select. */
export const VISIBLE_ID_PAGE_SIZE = 1000
/** Ids per mutation, so a long IN list never exceeds a URL. */
export const MUTATION_ID_CHUNK_SIZE = 200

export function chunkIds(ids: readonly string[], size = MUTATION_ID_CHUNK_SIZE): string[][] {
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size))
  return chunks
}

/**
 * Chunks in flight at once. Bounded, so the largest real inbox (about 400
 * visible rows in production, September 2026) finishes in one wave while a
 * pathological one can never open dozens of requests.
 */
export const MUTATION_CONCURRENCY = 4

export type ChunkedMutationResult<R> = {
  /** Rows the database reported changed, from every chunk that committed. */
  rows: R[]
  completedChunks: number
  totalChunks: number
  /** The first failure, or null when every chunk committed. */
  error: { message: string } | null
}

/**
 * Apply one id-scoped mutation to `ids`, a chunk at a time, several at once.
 *
 * WHY NOT ONE STATEMENT. The visible set is defined by a filter on the embedded
 * task, which PostgREST refuses on UPDATE and DELETE, so the ids are resolved
 * first and mutated in chunks that fit a URL. Run one after another, every
 * chunk cost a server round trip; run a few at a time, the latency no longer
 * grows with the inbox.
 *
 * PARTIAL FAILURE IS REPORTED, NOT HIDDEN. Chunks are separate statements, so
 * one can fail after others have committed. The first failure stops further
 * chunks from STARTING (those already sent finish), and the result carries the
 * rows that did change beside the error. The routes return both, so the client
 * re-reads the server rather than restoring rows that are really gone. Every
 * mutation is by id and idempotent: pressing the button again finishes the job.
 */
export async function mutateInChunks<R>(
  ids: readonly string[],
  run: (chunk: string[]) => PromiseLike<{ data: R[] | null; error: { message: string } | null }>,
  { size = MUTATION_ID_CHUNK_SIZE, concurrency = MUTATION_CONCURRENCY }: { size?: number; concurrency?: number } = {},
): Promise<ChunkedMutationResult<R>> {
  const chunks = chunkIds(ids, size)
  const rows: R[] = []
  let failure: { message: string } | null = null
  let completedChunks = 0
  let next = 0

  const worker = async () => {
    while (failure === null && next < chunks.length) {
      const chunk = chunks[next++]
      let res: { data: R[] | null; error: { message: string } | null }
      try {
        res = await run(chunk)
      } catch (err) {
        res = { data: null, error: { message: err instanceof Error ? err.message : String(err) } }
      }
      if (res.error) {
        if (failure === null) failure = res.error
        continue
      }
      completedChunks++
      rows.push(...(res.data ?? []))
    }
  }

  const workers = Math.min(Math.max(1, concurrency), chunks.length)
  await Promise.all(Array.from({ length: workers }, () => worker()))
  return { rows, completedChunks, totalChunks: chunks.length, error: failure }
}

/**
 * Every Task notification the reader can SEE, by id — the set a bulk mutation
 * may touch.
 *
 * WHY A SELECT FIRST. PostgREST does not accept a filter on an embedded table
 * in an UPDATE or a DELETE, and the quotation exclusion is exactly such a
 * filter. So mark-all-read and delete-all resolve the visible set with the
 * list's own predicate and then mutate those ids, which keeps a hidden row from
 * being deleted — or silently marked read — by a button that never showed it.
 *
 * Scoped to `userId` like every other notification query.
 */
export async function selectVisibleTaskNotificationIds(
  // No generated Database type in this project — matches the untyped-client
  // pattern the API routes already use.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: SupabaseClient<any, any, any>,
  opts: { userId: string; unreadOnly?: boolean; taskId?: string | null; entityId?: string | null },
): Promise<{ ids: string[]; error: { message: string } | null }> {
  const ids: string[] = []
  // Ordinary tasks first, then the quotation completion/cancel notices — the
  // same two sets the list and the count are made of.
  for (const quotationNotices of [false, true]) {
    for (let from = 0; ; from += VISIBLE_ID_PAGE_SIZE) {
      let query = client
        .from('notifications')
        .select(`id, ${TASK_FEED_TASK_EMBED}`)
        .eq('user_id', opts.userId)
        .or(getNotificationCategoryFilter('task'))
        .not('type', 'in', SYSTEM_TYPE_EXCLUSION)
        .not('title', 'like', APPROVAL_NOTIFICATION_TITLE_PATTERN)
        .or(NEW_TASK_ALERT_FILTER)
      query = quotationNotices
        ? query.eq(TASK_FEED_TASK_TYPE_COLUMN, QUOTATION_TASK_TYPE).or(QUOTATION_NOTICE_TITLE_FILTER)
        : query.neq(TASK_FEED_TASK_TYPE_COLUMN, QUOTATION_TASK_TYPE)
      if (opts.unreadOnly) query = query.eq('is_read', false)
      if (opts.taskId) query = query.eq('task_id', opts.taskId)
      if (opts.entityId) query = query.eq('entity_id', opts.entityId)

      const { data, error } = await query
        .order('id', { ascending: true })
        .range(from, from + VISIBLE_ID_PAGE_SIZE - 1)
      if (error) return { ids: [], error }
      const page = (data ?? []) as { id: string }[]
      for (const row of page) ids.push(row.id)
      if (page.length < VISIBLE_ID_PAGE_SIZE) break
    }
  }
  return { ids, error: null }
}
