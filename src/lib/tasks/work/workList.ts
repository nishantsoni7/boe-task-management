// The simple task screen (/tasks/work): what one row says and which group it stands in. Pure; no Supabase, no DOM.

import type { Task, TaskAttachment } from '@/lib/types'
import { istAddDays, istDateOf } from '@/lib/istDate'

export type WorkTask = Pick<Task,
  'id' | 'title' | 'note' | 'status' | 'priority' | 'due_date' | 'acknowledged_at' | 'created_at' | 'last_update_at'
  | 'assigned_to' | 'created_by' | 'is_urgent'
> & {
  task_type: string | null
  /** null: nobody said, so it is read from the title. '': somebody said "no order". */
  order_number: string | null
  completed_at: string | null
  cancelled_at: string | null
  waiting_on_text: string | null
  /** The newest words somebody wrote, if any: a comment, or the reason with a status change. */
  last: { actor_id: string; note: string | null; created_at: string }[]
  reads: { user_id: string; read_at: string; reply_not_needed_at: string | null }[]
  files: Pick<TaskAttachment, 'id'>[]
}

export type WorkView = 'my' | 'by'
export type Tone = 'plain' | 'red' | 'green' | 'blue' | 'amber' | 'outline' | 'brand'

// ── The order number ─────────────────────────────────────────────────────────
// What somebody chose (tasks.order_number) wins. Otherwise it is read from how people type it: "335- Repair", "547-BE0007", "Order no -531", "PI 0544".
// Sizes, money, rooms and quantities ("550 mm", "Rs 550", "room 335") are not orders.

const NOT_AN_ORDER_AFTER = /^\s*(\/-|%|rs\b|rupees|mm|cm|inch|in\b|ft|feet|"|x\s*\d|×|pcs|pieces|nos\b|kg|days|sq|[.,]\d)/i
const QUANTITY_AFTER = /^\s*(chairs?|tables?|sofas?|beds?|stools?|units?|sets?|rolls?|sheets?|met(er|re)s?|boxes|rooms?|people)\b/i
const AT_START = /^\s*0?(\d{3})(?!\d)(?:-(BE\d+))?\s*[:\-–]?\s*/i
const AFTER_WORD = /\b(?:order|orders|pi)\s*(?:no\.?|number|#)?\s*[:\-–#]?\s*0?(\d{3})(?!\d)/i

export type OrderTag = { no: string; item: string; text: string }

export function orderTag(title: string): OrderTag {
  const start = title.match(AT_START)
  if (start) {
    const after = title.slice(title.indexOf(start[1]) + 3)
    const separated = !!start[2] || /^\s*[:\-–]/.test(after) || after.trim() === ''
    if (!NOT_AN_ORDER_AFTER.test(after) && (separated || !QUANTITY_AFTER.test(after))) {
      const rest = title.slice(start[0].length).trim()
      // "547 order" alone would leave nothing to read: keep the whole title.
      return { no: start[1], item: (start[2] ?? '').toUpperCase(), text: rest && !/^orders?$/i.test(rest) ? rest[0].toUpperCase() + rest.slice(1) : title.trim() }
    }
  }
  const word = title.match(AFTER_WORD)
  if (word && !NOT_AN_ORDER_AFTER.test(title.slice((word.index ?? 0) + word[0].length))) return { no: word[1], item: '', text: title.trim() }
  return { no: '', item: '', text: title.trim() }
}

export function taskOrder(t: Pick<WorkTask, 'title' | 'order_number'>): OrderTag {
  const read = orderTag(t.title)
  return t.order_number === null || t.order_number === read.no ? read : { no: t.order_number, item: '', text: t.title.trim() }
}

/** "547-BE0007:", "PI 544:" or "Order no -531" when the name starts with it; empty otherwise. */
export const orderWords = (t: WorkTask): string =>
  (taskOrder(t).no && taskName(t).match(/^(?:(?:orders?|pi)\s*(?:no\.?|number|#)?\s*[:\-–#]?\s*)?\d{3,6}(?:-BE\d+)?:?(?!\S)/i)?.[0]) || ''

/** The name to show: the order number in front, written one way however it was typed, unless the words already say it. */
export function taskName(t: Pick<WorkTask, 'title' | 'order_number'>): string {
  const { no, item, text } = taskOrder(t)
  return no && !text.includes(no) ? `${no}${item && `-${item}`}: ${text}` : text
}

// ── Who still has to answer ──────────────────────────────────────────────────

const JUST_OK = /^(?:(?:ok|okay|done|noted|sure|yes|thanks|thank you|received|sir|ji|(?:photo|file|drawing|pi)s? sent|will (?:do|send|check|share|update)(?: (?:it|you|photos?|today|tomorrow|soon))*)(?:[\s,.!]+|$))+$/i

/** The last comment is the other person's, it asks for something, and I have not said it needs no answer. */
export function needsMyReply(t: WorkTask, me: string): boolean {
  const last = t.last[0]
  if (!last || last.actor_id === me || t.status === 'pending_approval' || isFinished(t)) return false
  const notNeeded = t.reads.find(r => r.user_id === me)?.reply_not_needed_at
  if (notNeeded && notNeeded >= last.created_at) return false
  return !last.note || /\?/.test(last.note) || !JUST_OK.test(last.note.trim())
}

/** A comment from the other person that I have not opened the task since. Tasks never opened here are not all called new. */
export function hasNewComment(t: WorkTask, me: string): boolean {
  const last = t.last[0]
  const read = t.reads.find(r => r.user_id === me)?.read_at
  return !!last && last.actor_id !== me && !!read && last.created_at > read
}

// ── The Operations screen's lists ────────────────────────────────────────────

export type OperationsTab = 'progress' | 'review' | 'done'

/** A task I handed in is finished for me; for the person who gave it, it needs review. */
export const operationsTab = (t: WorkTask, me: string): OperationsTab =>
  isFinished(t) ? 'done' : t.status !== 'pending_approval' ? 'progress' : t.assigned_to === me ? 'done' : 'review'

/** New to me: given and never opened, marked as unread, or answered since I opened it. */
export function isUnread(t: WorkTask, me: string): boolean {
  const read = t.reads.find(r => r.user_id === me)?.read_at
  if (!read) return t.assigned_to === me && given(t) && !wasOpened(t)
  return t.created_at > read || hasNewComment(t, me)
}

// ── One status, worked out in one place ──────────────────────────────────────

const given = (t: Pick<WorkTask, 'created_by' | 'assigned_to'>) => t.created_by !== t.assigned_to

/** The person it was given to has seen it: here, by acknowledging it, or by anything they did on it. */
export function wasOpened(t: WorkTask): boolean {
  return !!t.acknowledged_at || t.status !== 'pending' || t.reads.some(r => r.user_id === t.assigned_to) || t.last[0]?.actor_id === t.assigned_to
}

export function workStatus(t: WorkTask, me: string): { label: string; tone: Tone } {
  if (t.status === 'completed') return { label: 'Completed', tone: 'green' }
  if (t.status === 'cancelled') return { label: 'Cancelled', tone: 'plain' }
  if (t.status === 'pending_approval') return t.created_by === me ? { label: 'Ready to approve', tone: 'green' } : { label: 'Waiting for approval', tone: 'plain' }
  if (t.status === 'waiting' || t.status === 'blocked') return { label: 'On hold', tone: 'amber' }
  if (t.created_by === me && given(t) && !wasOpened(t)) return { label: 'Not opened', tone: 'outline' }
  return { label: 'In progress', tone: 'blue' }
}

// ── Dates (India time) ───────────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `due_date` is a calendar day stored at midnight UTC, so its first ten characters ARE the day. */
export const dueDay = (t: Pick<WorkTask, 'due_date'>): string | null => t.due_date?.slice(0, 10) ?? null

export function daysLate(t: Pick<WorkTask, 'due_date'>, today: string): number | null {
  const due = dueDay(t)
  return due ? Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000) : null
}

export function dayLabel(day: string | null, today: string): string {
  if (!day) return 'No date'
  if (day === today) return 'Today'
  if (day === istAddDays(today, 1)) return 'Tomorrow'
  if (day === istAddDays(today, -1)) return 'Yesterday'
  const [y, m, d] = day.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}${String(y) === today.slice(0, 4) || Math.abs(Date.parse(day) - Date.parse(today)) < 300 * 86_400_000 ? '' : ` ${y}`}`
}

/** "Today, 4:20 PM" / "28 Dec, 11:05 AM", for comments and history. */
export function momentLabel(iso: string, today: string): string {
  const clock = new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()
  return `${dayLabel(istDateOf(iso), today)}, ${clock}`
}

// ── The list ─────────────────────────────────────────────────────────────────

export type WorkGroup = { key: string; label: string; tone: Tone; tasks: WorkTask[] }

export function inView(t: WorkTask, me: string, view: WorkView): boolean {
  return view === 'my' ? t.assigned_to === me : t.created_by === me && given(t)
}

const byDue = (today: string) => (a: WorkTask, b: WorkTask) =>
  (dueDay(a) ?? '9').localeCompare(dueDay(b) ?? '9')
  || Number(b.priority === 'high') - Number(a.priority === 'high')
  || (daysLate(b, today) ?? 0) - (daysLate(a, today) ?? 0)
  || a.created_at.localeCompare(b.created_at)

export type WorkFilter = { person: string; priority: '' | 'high' | 'medium' | 'low'; status: '' | 'reply' | 'unopened' | 'hold' }
export const NO_FILTER: WorkFilter = { person: '', priority: '', status: '' }

/** The other person on a task; on a task for oneself, oneself. */
export const otherOn = (t: WorkTask, me: string): string => (t.assigned_to === me ? t.created_by : t.assigned_to) ?? ''

export function passes(t: WorkTask, f: WorkFilter, me: string): boolean {
  return (!f.person || otherOn(t, me) === f.person)
    && (!f.priority || t.priority === f.priority)
    && (!f.status || (f.status === 'reply' ? needsMyReply(t, me) : workStatus(t, me).label === (f.status === 'hold' ? 'On hold' : 'Not opened')))
}

/** Everybody with an open task from me, the latest first. Work waiting for MY approval is not theirs to be late with. */
export function whoIsLate(tasks: WorkTask[], me: string, today: string) {
  const rows = new Map<string, { id: string; open: number; late: number; unopened: number; last: string | null }>()
  for (const t of tasks) {
    if (!inView(t, me, 'by')) continue
    const id = t.assigned_to
    const row = rows.get(id) ?? { id, open: 0, late: 0, unopened: 0, last: null }
    row.open++
    if (t.status !== 'pending_approval' && (daysLate(t, today) ?? 0) > 0) row.late++
    if (!wasOpened(t)) row.unopened++
    // Only what THEY wrote says anything about them; my own reminder does not.
    if (t.last[0]?.actor_id === id && (!row.last || t.last[0].created_at > row.last)) row.last = t.last[0].created_at
    rows.set(id, row)
  }
  return [...rows.values()].sort((a, b) => b.late - a.late || b.unopened - a.unopened || b.open - a.open)
}

/** The words of a search, safe to put in a database filter: letters and numbers only. */
export const searchWords = (typed: string): string[] => (typed.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).slice(0, 5)

/** Ready to approve (Assigned by me), Pinned (My tasks), Late, Today, Later, and last what waits for somebody else's approval (My tasks). Empty groups are left out. */
export function workGroups(tasks: WorkTask[], me: string, view: WorkView, today: string, pinned: ReadonlySet<string> = new Set()): WorkGroup[] {
  const mine = tasks.filter(t => inView(t, me, view)).sort(byDue(today))
  const review = mine.filter(t => t.status === 'pending_approval')
  const isPinned = (t: WorkTask) => view === 'my' && pinned.has(t.id)
  const open = mine.filter(t => t.status !== 'pending_approval' && !isPinned(t))
  const late = (t: WorkTask) => daysLate(t, today)
  return [
    { key: 'check', label: 'Ready to approve', tone: 'green' as Tone, tasks: view === 'by' ? review : [] },
    { key: 'pinned', label: 'Pinned', tone: 'plain' as Tone, tasks: mine.filter(t => t.status !== 'pending_approval' && isPinned(t)) },
    { key: 'late', label: 'Late', tone: 'red' as Tone, tasks: open.filter(t => (late(t) ?? 0) > 0) },
    { key: 'today', label: 'Today', tone: 'plain' as Tone, tasks: open.filter(t => late(t) === 0) },
    { key: 'later', label: 'Later', tone: 'plain' as Tone, tasks: open.filter(t => (late(t) ?? -1) < 0) },
    { key: 'approval', label: 'Waiting for approval', tone: 'blue' as Tone, tasks: view === 'my' ? review : [] },
  ].filter(g => g.tasks.length > 0)
}

export const isFinished = (t: Pick<WorkTask, 'status'>): boolean => t.status === 'completed' || t.status === 'cancelled'

/** What a search found: open tasks by date, then finished ones, the newest first. */
export function searchGroups(tasks: WorkTask[], today: string): WorkGroup[] {
  const closed = (t: WorkTask) => t.completed_at ?? t.cancelled_at ?? ''
  return [
    { key: 'open', label: 'Open', tone: 'plain' as Tone, tasks: tasks.filter(t => !isFinished(t)).sort(byDue(today)) },
    { key: 'finished', label: 'Finished', tone: 'green' as Tone, tasks: tasks.filter(isFinished).sort((a, b) => closed(b).localeCompare(closed(a))) },
  ].filter(g => g.tasks.length > 0)
}
