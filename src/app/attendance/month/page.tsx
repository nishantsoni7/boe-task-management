'use client'

// Month: everyone's attendance for a month, one row each (MonthRegister). The
// month is in the address (?year=&month=); with none it is the current IST month.
// Each day shows its in and out times; `&view=codes` shows a code instead (owner, 17 Dec 2026)
// and `&view=notice` counts what was informed and what was not (owner, 30 Dec 2026).
// It reads the same two routes as the Overview and changes nothing. Admins only:
// AttendanceGuard sends everyone else to /my-attendance, and the routes check
// requireAdmin themselves.

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { callerProfile } from '@/hooks/queries/usePermissionContext'
import { useQueryClient } from '@tanstack/react-query'
import type { UserProfile } from '@/lib/types'
import { AttendancePayrollLayout } from '@/components/layout/AttendancePayrollLayout'
import { useRefresh } from '@/contexts/RefreshContext'
import { LoadingScreen } from '@/components/ui/atoms'
import { MONTH_NAMES, MonthPicker, StateBlock, istCurrentYearMonth, ui } from '@/components/attendancePayroll/ui'
import type { OverviewData } from '@/lib/attendance/attendanceScore'
import {
  isFutureMonth, isMachineMonth, machineMonthEmptyMessage, monthNotImportedMessage, selectableYears,
} from '@/lib/attendance/monthAvailability'
import type { MachineDayView } from '@/lib/minop/machineDayView'
import { MonthRegister, type MonthView } from './MonthRegister'

function monthFromParams(params: URLSearchParams): { year: number; month: number } | null {
  const year = Number(params.get('year'))
  const month = Number(params.get('month'))
  const allowed = selectableYears().includes(year) && Number.isInteger(month) && month >= 1 && month <= 12
  return allowed && !isFutureMonth(year, month) ? { year, month } : null
}

async function fetchMonth(token: string, year: number, month: number): Promise<{ data: OverviewData } | { error: string }> {
  try {
    const res = await fetch(`/api/attendance/overview?year=${year}&month=${month}`, { headers: { Authorization: `Bearer ${token}` } })
    const json = await res.json().catch(() => ({}))
    if (res.ok) return { data: json as OverviewData }
    return { error: json.error ?? 'Could not load this month.' }
  } catch {
    return { error: 'Could not reach the server. Check your connection and try again.' }
  }
}

/** Today's column is extra: when it cannot be read the month still stands. */
async function fetchToday(token: string): Promise<MachineDayView | null> {
  try {
    const res = await fetch('/api/attendance/machine-day', { headers: { Authorization: `Bearer ${token}` } })
    return res.ok ? (await res.json() as MachineDayView) : null
  } catch {
    return null
  }
}

export default function AttendanceMonthPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <MonthScreen />
    </Suspense>
  )
}

function MonthScreen() {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [token, setToken] = useState('')
  const [data, setData] = useState<OverviewData | null>(null)
  const [today, setToday] = useState<MachineDayView | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  const router = useRouter()
  const params = useSearchParams()
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()
  const { refreshKey } = useRefresh()

  const current = istCurrentYearMonth()
  const { year, month } = monthFromParams(params) ?? current
  const isCurrent = year === current.year && month === current.month

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }
      const me = await callerProfile(qc, session.user.id)
      if (!me) { router.push('/login'); return }
      setProfile(me as UserProfile)
      setToken(session.access_token)
    }
    void init()
  }, [supabase, qc, router])

  useEffect(() => {
    if (!token) return
    // Only the newest request may fill the page: months can be picked quickly.
    let superseded = false
    void fetchMonth(token, year, month).then(result => {
      if (superseded) return
      if ('data' in result) { setData(result.data); setError('') } else setError(result.error)
    })
    // Today's column belongs to the current month only; MonthRegister ignores it elsewhere.
    if (isCurrent) void fetchToday(token).then(view => { if (!superseded) setToday(view) })
    return () => { superseded = true }
  }, [token, year, month, isCurrent, refreshKey, attempt])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  if (!profile) return <LoadingScreen />

  const monthName = `${MONTH_NAMES[month - 1]} ${year}`
  const asked = params.get('view')
  const view: MonthView = asked === 'codes' || asked === 'notice' ? asked : 'times'
  const go = (y: number, m: number, v: MonthView) =>
    router.replace(`/attendance/month?year=${y}&month=${m}${v === 'times' ? '' : `&view=${v}`}`, { scroll: false })
  const pick = (y: number, m: number) => go(y, m, view)

  return (
    <AttendancePayrollLayout
      profile={profile}
      title="Month"
      subtitle={isCurrent ? 'Everyone’s month, one row each. Today fills in live.' : `Everyone’s ${monthName}, one row each.`}
      onSignOut={handleSignOut}
      actions={
        // On a phone the header is one row, so the month moves into the page.
        <div className={ui.desktopOnly}>
          <MonthPicker year={year} month={month} idPrefix="month-register" onChange={pick} />
        </div>
      }
    >
      <div className={ui.stack}>
        <div className={ui.phoneOnly}>
          <MonthPicker year={year} month={month} idPrefix="month-register-phone" onChange={pick} />
        </div>

        {error && (
          <StateBlock
            kind="error"
            title="Could not load this month"
            action={<button type="button" className={`boe-btn boe-btn-ghost ${ui.btnSm}`} onClick={() => setAttempt(a => a + 1)}>Try again</button>}
          >
            {error}
          </StateBlock>
        )}

        {!data && !error && <StateBlock kind="loading">Loading the month…</StateBlock>}

        {data && !error && (
          data.coverageThrough && data.people.length > 0
            ? <MonthRegister data={data} today={today} view={view} onViewChange={v => go(year, month, v)} />
            : (
              <StateBlock kind="empty" title={`No attendance for ${MONTH_NAMES[month - 1]} yet`}>
                {isMachineMonth(year, month) ? machineMonthEmptyMessage(monthName) : monthNotImportedMessage(monthName)}
              </StateBlock>
            )
        )}
      </div>
    </AttendancePayrollLayout>
  )
}
