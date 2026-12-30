// An attendance request in plain words: "Wants to leave early", "Today at
// 2:03 pm", "4 h 27 min". One place, so the review panel, the list, the launcher
// card and the phone alert say the same thing (owner, 2026-12-30).
//
// Pure: `today` is passed in, so every sentence can be tested.

import {
  clockMinutes, requestedMinutes,
  type AttendanceRequestRow, type ShiftWindow,
} from './requests'
import { istAddDays, istDateOf, istDateRange, istMinutesOfDay } from '../istDate'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Wed 30 Dec". */
export function weekdayDate(date: string): string {
  const [, m, d] = date.split('-').map(Number)
  return `${DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${d} ${MONTHS[m - 1]}`
}

/** "Today", "Tomorrow", "Yesterday", or the date. */
export function dayWord(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === istAddDays(today, 1)) return 'Tomorrow'
  if (date === istAddDays(today, -1)) return 'Yesterday'
  return weekdayDate(date)
}

/** 843 → "2:03 pm". */
export function clock12(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** 267 → "4 h 27 min". */
export function durationWords(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ')
}

type Asked = Pick<AttendanceRequestRow,
  'request_type' | 'start_date' | 'end_date' | 'expected_arrival_time' | 'departure_time' | 'return_time' | 'half_session' | 'work_kind'>

/** What is asked, as a verb phrase that also follows a name: "Ravi wants to leave early". */
export function askWords(r: Pick<Asked, 'request_type' | 'start_date'>, today: string): string {
  const past = r.start_date < today
  switch (r.request_type) {
    case 'late_arrival':    return past ? 'Came late' : 'Wants to come late'
    case 'early_departure': return past ? 'Left early' : 'Wants to leave early'
    case 'time_out':        return past ? 'Went out during the shift' : 'Wants to go out during the shift'
    case 'half_day':        return past ? 'Took a half day' : 'Wants a half day'
    case 'full_day_leave':  return past ? 'Took leave' : 'Wants leave'
  }
}

/** When, with the day given by `day`: "Today at 2:03 pm", "Wed 30 Dec, first half". */
function whenWith(r: Asked, day: (date: string) => string): string {
  const d = day(r.start_date)
  const out = clockMinutes(r.departure_time)
  switch (r.request_type) {
    case 'late_arrival': {
      const at = clockMinutes(r.expected_arrival_time)
      return at === null ? d : `${d} around ${clock12(at)}`
    }
    case 'early_departure': return out === null ? d : `${d} at ${clock12(out)}`
    case 'time_out': {
      const back = clockMinutes(r.return_time)
      return out === null || back === null ? d : `${d}, ${clock12(out)} to ${clock12(back)}`
    }
    case 'half_day':        return `${d}, ${r.half_session === 'first_half' ? 'first half' : 'second half'}`
    case 'full_day_leave':  return r.end_date === r.start_date ? d : `${d} to ${day(r.end_date)}`
  }
}

export const whenWords = (r: Asked, today: string) => whenWith(r, d => dayWord(d, today))

/** The same with real dates only: a stored notification is still read tomorrow. */
export const datedWhenWords = (r: Asked) => whenWith(r, weekdayDate)

/** The part of the shift the person is away, in minutes past midnight. Null when the request does not say. */
export function awaySpan(r: Asked, shift: ShiftWindow): { from: number; to: number } | null {
  if (r.request_type === 'time_out') {
    const from = clockMinutes(r.departure_time)
    const to = clockMinutes(r.return_time)
    return from !== null && to !== null && to > from ? { from, to } : null
  }
  const minutes = requestedMinutes(r, shift)
  if (minutes === null) return null
  return r.request_type === 'late_arrival'
    ? { from: shift.scheduled_in_minutes, to: shift.scheduled_in_minutes + minutes }
    : { from: shift.scheduled_out_minutes - minutes, to: shift.scheduled_out_minutes }
}

/** How much is missed: "4 h 27 min of the shift", "3 days". Null when the request does not say. */
export function missedWords(r: Asked, shift: ShiftWindow | null): string | null {
  if (r.request_type === 'half_day') return 'half the day'
  if (r.request_type === 'full_day_leave') {
    const days = istDateRange(r.start_date, r.end_date).length
    return days === 1 ? 'the whole day' : `${days} days`
  }
  const away = shift && awaySpan(r, shift)
  return away ? `${durationWords(away.to - away.from)} of the shift` : null
}

/** A pending request whose last day is over: nobody decided it in time. */
export function isOverdue(r: Pick<AttendanceRequestRow, 'status' | 'end_date'>, today: string): boolean {
  return r.status === 'pending' && r.end_date < today
}

// ─── Informed or Uninformed ──────────────────────────────────────────────────

/** The marking, in one word. A marking only: it decides no pay and no score. */
export const noticeLabel = (informed: boolean) => (informed ? 'Informed' : 'Uninformed')

/**
 * When it was sent, against the start of the shift: "Sent 12:03 am, 9 h 57 min
 * before the shift". A corrected request that counts as informed is described by
 * its first submission, which is the one that made it so.
 */
export function sentWords(
  r: Pick<AttendanceRequestRow, 'submitted_at' | 'original_submitted_at' | 'shift_start_at' | 'start_date' | 'informed_before_shift'>,
): string {
  const sentAt = r.informed_before_shift ? r.original_submitted_at : r.submitted_at
  const day = istDateOf(sentAt)
  const at = clock12(istMinutesOfDay(sentAt))
  if (day > r.start_date) return `Sent ${weekdayDate(day)}, ${at}, after the day had passed`
  if (day < r.start_date) return `Sent ${weekdayDate(day)}, ${at}, before the day`
  const gap = Math.floor(Math.abs(Date.parse(r.shift_start_at) - Date.parse(sentAt)) / 60_000)
  return `Sent ${at}, ${durationWords(gap)} ${r.informed_before_shift ? 'before the shift' : 'after the shift started'}`
}
