// Follow-ups: the pure rules. Dates are India business dates (YYYY-MM-DD).
import { istDateOf, istToday } from '@/lib/istDate'

export type FollowUpPerson = { id: string; user_id: string | null; name: string }
export type FollowUpNote = { id: string; item_id: string; body: string; created_at: string }
export type FollowUpItem = {
  id: string; person_id: string; task_id: string | null; title: string
  hidden_until: string | null; done_at: string | null; created_at: string
}

export const OLD_AFTER_DAYS = 7
const DAY_MS = 86_400_000

/** Hidden until the morning of `hidden_until`: on that India date it is back. */
export function isHidden(item: FollowUpItem, today = istToday()): boolean {
  return !!item.hidden_until && item.hidden_until > today
}
export const isOpen = (item: FollowUpItem, today = istToday()) => !item.done_at && !isHidden(item, today)

/** The date an item hidden today for `days` days comes back. */
export function returnDate(days: number, today = istToday()): string {
  const n = Math.min(365, Math.max(1, Math.floor(days) || 1))
  return new Date(Date.parse(`${today}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

export function daysOpen(item: FollowUpItem, today = istToday()): number {
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(istDateOf(item.created_at))) / DAY_MS))
}

/** Most open points first; then the oldest waiting; then the name. Oldest point first inside a person. */
export function rankPeople(people: FollowUpPerson[], items: FollowUpItem[], today = istToday()) {
  return people
    .map(person => ({
      person,
      items: items.filter(i => i.person_id === person.id && isOpen(i, today))
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    }))
    .sort((a, b) => b.items.length - a.items.length
      || (a.items[0]?.created_at ?? '~').localeCompare(b.items[0]?.created_at ?? '~')
      || a.person.name.localeCompare(b.person.name))
}

export function shortDate(value: string): string {
  const day = value.length > 10 ? istDateOf(value) : value
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export type PersonChoiceRow = { key: string; name: string; boxId?: string; userId?: string; isNew?: boolean }

/**
 * Who a typed text can mean: boxes first, then team members without a box; names that start with the
 * text come before names that only contain it. A name nobody has is offered last, as a new one.
 */
export function matchPeople(query: string, people: FollowUpPerson[], team: { id: string; full_name: string }[]): PersonChoiceRow[] {
  const typed = query.trim()
  const q = typed.toLowerCase()
  const boxed = new Set(people.map(p => p.user_id))
  const all: PersonChoiceRow[] = [
    ...[...people].sort((a, b) => a.name.localeCompare(b.name))
      .map(p => ({ key: p.user_id ?? p.id, name: p.name, boxId: p.id, userId: p.user_id ?? undefined })),
    ...team.filter(t => !boxed.has(t.id)).map(t => ({ key: t.id, name: t.full_name, userId: t.id })),
  ]
  const starts = (r: PersonChoiceRow) => r.name.toLowerCase().split(/\s+/).some(w => w.startsWith(q))
  const found = all.filter(r => r.name.toLowerCase().includes(q)).sort((a, b) => Number(starts(b)) - Number(starts(a)))
  if (typed && !all.some(r => r.name.trim().toLowerCase() === q)) found.push({ key: 'new', name: typed.slice(0, 80), isNew: true })
  return found
}

/** The owner's starting order for the names row (first names): it settles ties until real use says more. */
export const STARTERS = ['nitish', 'mahendra', 'dhruv', 'jasvi', 'rakesh', 'ashok', 'mohit', 'prerna', 'saksham', 'namrata']

/** The names row, like favourites on a phone: whoever has the most points first; ties follow `starters`, then the name. */
export function rankFavourites(
  people: FollowUpPerson[], team: { id: string; full_name: string }[], items: FollowUpItem[], starters = STARTERS,
): PersonChoiceRow[] {
  const used = new Map<string, number>()
  for (const i of items) used.set(i.person_id, (used.get(i.person_id) ?? 0) + 1)
  const count = (r: PersonChoiceRow) => (r.boxId && used.get(r.boxId)) || 0
  const place = (r: PersonChoiceRow) => {
    const at = starters.indexOf(r.name.trim().split(' ')[0].toLowerCase())
    return at < 0 ? starters.length : at
  }
  return matchPeople('', people, team).sort((a, b) => count(b) - count(a) || place(a) - place(b) || a.name.localeCompare(b.name))
}

/** Boxes keep the places they already have, so nothing jumps while typing; a new box goes first. */
export function keepOrder(order: string[], ranked: string[]): string[] {
  const kept = order.filter(id => ranked.includes(id))
  return [...ranked.filter(id => !order.includes(id)), ...kept]
}

/**
 * Boxes into columns (owner, 14 Dec): in order, each into the shortest column, so short boxes stack and no gaps open.
 * Laid out afresh only when the column count changes; otherwise boxes keep their columns (a box that moved columns
 * would lose the point being typed), a gone box drops, and a new box goes to the top of the first column.
 */
export function placeColumns(prev: string[][], order: string[], size: (id: string) => number, count: number): string[][] {
  if (prev.length !== count) {
    const cols: string[][] = Array.from({ length: count }, () => [])
    const heights = cols.map(() => 0)
    for (const id of order) {
      const at = heights.indexOf(Math.min(...heights))
      cols[at].push(id)
      heights[at] += size(id)
    }
    return cols
  }
  const cols = prev.map(col => col.filter(id => order.includes(id)))
  cols[0].unshift(...order.filter(id => !prev.some(col => col.includes(id))))
  return cols
}
