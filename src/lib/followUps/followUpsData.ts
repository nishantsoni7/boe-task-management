// Every read and write of Follow-ups. The browser client under owner-only RLS (20270910000000): no API route.
import { createClient } from '@/lib/supabase/client'
import { fetchTaskPeople, type TaskPerson } from '@/lib/tasks/taskPeople'
import type { FollowUpItem, FollowUpNote, FollowUpPerson } from './followUps'

export type FollowUpBook = {
  people: FollowUpPerson[]; items: FollowUpItem[]; notes: FollowUpNote[]
  taskStatus: Record<string, string>; team: TaskPerson[]
}
/** Who a new point is for: an existing box, a BOE One user, or a typed name. */
export type PersonChoice = { personId: string } | { userId: string; name: string } | { name: string }

const ITEM_COLUMNS = 'id, person_id, task_id, title, details, hidden_until, done_at, created_at'

function must<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(error.message)
  return data as T
}

/** `knownTeam`: the staff names already on the page, so a reload after a save skips the slow `/api/tasks/people` read. */
export async function loadFollowUps(knownTeam?: TaskPerson[]): Promise<FollowUpBook> {
  const db = createClient()
  // shortcut: newest 1000 points and notes (PostgREST's cap); page them when a list gets near that.
  const [people, items, notes, team] = await Promise.all([
    db.from('follow_up_people').select('id, user_id, name'),
    db.from('follow_up_items').select(ITEM_COLUMNS).is('deleted_at', null).order('created_at', { ascending: false }),
    db.from('follow_up_notes').select('id, item_id, body, created_at').order('created_at', { ascending: false }),
    knownTeam ?? fetchTaskPeople(),
  ])
  const list = must<FollowUpItem[]>(items)
  const taskIds = [...new Set(list.map(i => i.task_id).filter((id): id is string => !!id))]
  const tasks = taskIds.length
    ? must<{ id: string; status: string }[]>(await db.from('tasks').select('id, status').in('id', taskIds))
    : []
  return {
    people: must<FollowUpPerson[]>(people), items: list, notes: must<FollowUpNote[]>(notes),
    taskStatus: Object.fromEntries(tasks.map(t => [t.id, t.status])),
    team: (team ?? []).filter(p => p.is_active).sort((a, b) => a.full_name.localeCompare(b.full_name)),
  }
}

/** The box for this choice: the one already there, or a new one. */
export async function ensurePerson(choice: PersonChoice): Promise<string> {
  if ('personId' in choice) return choice.personId
  const db = createClient()
  const existing = must<FollowUpPerson[]>(await db.from('follow_up_people').select('id, user_id, name'))
  const name = choice.name.trim()
  const found = existing.find(p => ('userId' in choice && p.user_id === choice.userId) || p.name.trim().toLowerCase() === name.toLowerCase())
  if (found) return found.id
  return must<{ id: string }>(await db.from('follow_up_people')
    .insert({ name, user_id: 'userId' in choice ? choice.userId : null }).select('id').single()).id
}

export async function addFollowUp(choice: PersonChoice, title: string, taskId: string | null = null, details = ''): Promise<FollowUpItem> {
  const person_id = await ensurePerson(choice)
  return must<FollowUpItem>(await createClient().from('follow_up_items')
    .insert({ person_id, title: title.trim().slice(0, 300), details: details.trim() || null, task_id: taskId }).select(ITEM_COLUMNS).single())
}

export type ItemPatch = Partial<{ title: string; details: string | null; person_id: string; hidden_until: string | null; done_at: string | null; deleted_at: string | null }>

export async function updateFollowUp(id: string, patch: ItemPatch): Promise<void> {
  must(await createClient().from('follow_up_items').update(patch).eq('id', id).select('id').single())
}

export async function addFollowUpNote(itemId: string, body: string): Promise<void> {
  must(await createClient().from('follow_up_notes').insert({ item_id: itemId, body: body.trim().slice(0, 2000) }).select('id').single())
}
