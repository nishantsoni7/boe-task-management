// What the Attendance issues page shows, worked out from the issue list alone:
// filters, months, and the machine record in words. No React here.

import { employeeStatusLabel, type ObjectionRow } from '@/lib/objections'
import { issueSide } from './issues'

export type BoardIssue = ObjectionRow & { employee?: { full_name?: string | null; employee_code?: string | null } | null }
export type StatusKey = 'waiting' | 'decided' | 'all'
export type ReasonKey = 'all' | 'company' | 'personal' | 'none'
/** payroll_periods.status by 'YYYY-MM'. A month that is missing has no salary yet. */
export type SalaryMonths = Record<string, string>

export const isWaiting = (i: Pick<BoardIssue, 'status'>) => i.status === 'pending'

/** Resolved before approvals changed salary (20271071000000), so nothing was applied. */
export const salaryNotChanged = (i: Pick<BoardIssue, 'status' | 'decision_effect'>) => i.status === 'approved' && !i.decision_effect

export const resultLabel = (i: BoardIssue) => salaryNotChanged(i) ? 'Salary not changed' : employeeStatusLabel(i.status, i.decision_effect)

export function matches(i: BoardIssue, search: string, reason: ReasonKey): boolean {
  if (reason !== 'all' && (issueSide(i.reason_code) ?? 'none') !== reason) return false
  const q = search.trim().toLowerCase()
  return !q || `${i.employee?.full_name ?? ''} ${i.employee?.employee_code ?? ''}`.toLowerCase().includes(q)
}

export const hasStatus = (i: BoardIssue, status: StatusKey) => status === 'all' || isWaiting(i) === (status === 'waiting')

/** Newest month first. In a month: the longest waiting first, then decided days, latest first. */
export function byMonth(issues: readonly BoardIssue[]): { month: string; issues: BoardIssue[] }[] {
  const months = new Map<string, BoardIssue[]>()
  for (const i of issues) {
    const m = i.attendance_date!.slice(0, 7)
    months.set(m, [...(months.get(m) ?? []), i])
  }
  return [...months].sort(([a], [b]) => b.localeCompare(a)).map(([month, list]) => ({
    month,
    issues: list.sort((a, b) =>
      Number(isWaiting(b)) - Number(isWaiting(a))
      || (isWaiting(a) ? a.created_at.localeCompare(b.created_at) : b.attendance_date!.localeCompare(a.attendance_date!))),
  }))
}

/** Whole days since it was reported. */
export const daysWaiting = (createdAt: string, now: number) => Math.max(0, Math.floor((now - Date.parse(createdAt)) / 86_400_000))

/** "2026-12-02 · 10:20 → no punch-out · checked_in" becomes "In 10:20, no punch-out". */
export function machineRecord(snapshot: string): string {
  const [inAt, outAt] = (snapshot.split(' · ')[1] ?? '').split(' → ')
  if (!inAt || !outAt) return snapshot
  const noIn = inAt === 'no punch-in', noOut = outAt === 'no punch-out'
  if (noIn && noOut) return 'No punches'
  return `${noIn ? 'No punch-in' : `In ${inAt}`}, ${noOut ? 'no punch-out' : `out ${outAt}`}`
}

export const isSalaryGenerated = (status: string | undefined) => status === 'generated' || status === 'locked'

export function salaryText(status: string | undefined, waiting: number): string {
  if (status === 'locked') return 'Salary locked'
  if (status === 'generated') return 'Salary generated'
  return waiting > 0 ? 'Decide before you generate the salary' : 'Salary not generated yet'
}
