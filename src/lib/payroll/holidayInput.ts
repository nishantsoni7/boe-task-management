// What the Holidays screen may save into payroll_holidays. One set of rules
// for adding and for changing a holiday (src/app/api/attendance/holidays).

const HOLIDAY_TYPES = ['full_day', 'half_day'] as const
const HALF_SESSIONS  = ['first_half', 'second_half'] as const

export type HolidayRow = {
  holiday_date: string
  description: string
  holiday_type: (typeof HOLIDAY_TYPES)[number]
  half_session: (typeof HALF_SESSIONS)[number] | null
}

export function parseHoliday(body: Record<string, unknown> | null): { error: string } | { row: HolidayRow } {
  const { holiday_date, holiday_name, half_session } = body ?? {}
  // Default 'full_day' so any existing caller that never sends holiday_type
  // keeps behaving exactly as before this field existed.
  const holiday_type = body?.holiday_type ?? 'full_day'

  if (typeof holiday_date !== 'string' || typeof holiday_name !== 'string' || !holiday_name.trim()) {
    return { error: 'holiday_date and holiday_name are required' }
  }
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(holiday_date)) {
    return { error: 'holiday_date must be YYYY-MM-DD' }
  }
  const type = HOLIDAY_TYPES.find(t => t === holiday_type)
  if (!type) return { error: 'holiday_type must be full_day or half_day' }

  const session = HALF_SESSIONS.find(h => h === half_session) ?? null
  if (type === 'half_day') {
    if (!session) return { error: 'A half-day holiday needs First Half or Second Half' }
  } else if (half_session != null) {
    return { error: 'Full-day holiday cannot have a half-day session' }
  }

  return { row: { holiday_date, description: holiday_name.trim(), holiday_type: type, half_session: session } }
}
