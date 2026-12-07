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

// ─── Warning: payroll for that month was already worked out ─────────────────
// A payroll run reads the holiday list when it is generated. A holiday added,
// changed or deleted afterwards does not reach the salaries already saved.

type PayDay = Pick<HolidayRow, 'holiday_date' | 'holiday_type' | 'half_session'>

/**
 * The months ('YYYY-MM') whose pay a holiday change can alter. `before` is null
 * for a new holiday, `after` is null for a deleted one. A change of name alone
 * touches no month.
 */
export function monthsTouched(before: PayDay | null, after: PayDay | null): string[] {
  if (before && after
    && before.holiday_date === after.holiday_date
    && before.holiday_type === after.holiday_type
    && (before.half_session ?? null) === (after.half_session ?? null)) return []
  return [...new Set([before, after].flatMap(d => d ? [d.holiday_date.slice(0, 7)] : []))]
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

type Period = { payroll_month: number; payroll_year: number; status: string }
const monthName = (p: Period) => `${MONTHS[p.payroll_month - 1]} ${p.payroll_year}`
const inOrder = (a: Period, b: Period) => a.payroll_year - b.payroll_year || a.payroll_month - b.payroll_month

/**
 * Why the change is refused, or null when no touched month is locked. A locked
 * payroll is final until it is unlocked (owner, 7 Dec 2026), so its holiday
 * list must not move under it.
 */
export function lockedRefusal(periods: Period[]): string | null {
  const locked = periods.filter(p => p.status === 'locked').sort(inOrder).map(monthName)
  return locked.length
    ? `Payroll for ${locked.join(' and ')} is locked, so this holiday cannot be added, changed or deleted. Unlock that payroll in Payroll Runs first.`
    : null
}

/** The warning for touched months whose payroll is generated (not locked), or null. */
export function payrollWarning(periods: Period[]): string | null {
  const said = periods.filter(p => p.status === 'generated').sort(inOrder).map(p =>
    `Payroll for ${monthName(p)} was generated before this change. Generate it again in Payroll Runs so the salaries use the new holiday list.`)
  return said.length ? said.join(' ') : null
}
