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
