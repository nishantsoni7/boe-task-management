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

/** The warning for the payroll periods of the touched months, or null when none was generated. */
export function payrollWarning(
  periods: { payroll_month: number; payroll_year: number; status: string }[],
): string | null {
  const said = periods
    .filter(p => p.status === 'generated' || p.status === 'locked')
    .sort((a, b) => a.payroll_year - b.payroll_year || a.payroll_month - b.payroll_month)
    .map(p => {
      const month = `${MONTHS[p.payroll_month - 1]} ${p.payroll_year}`
      return p.status === 'locked'
        ? `Payroll for ${month} is locked, so the salaries already worked out for it do not change.`
        : `Payroll for ${month} was generated before this change. Generate it again in Payroll Runs so the salaries use the new holiday list.`
    })
  return said.length ? said.join(' ') : null
}
