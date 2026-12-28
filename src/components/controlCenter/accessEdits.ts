import { createClient } from '@/lib/supabase/client'
import type { AccessMatrixEmployee, MatrixAction } from '@/hooks/queries/useControlCenterData'
import { changesBetween, choicesForDesired, initialChoices, type OverrideChange } from '@/lib/permissions/accessControlChanges'
import { isAdminEditableAction } from '@/lib/permissions/orderApproval'

/** What the resolver says a person holds in one module, as a plain map. */
export function heldFrom(actions: readonly MatrixAction[]): Record<string, boolean> {
  return Object.fromEntries(actions.map(a => [a.actionKey, a.allowed]))
}

export function sameAccess(a: Readonly<Record<string, boolean>>, b: Readonly<Record<string, boolean>>): boolean {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => (a[k] === true) === (b[k] === true))
}

/**
 * Save one person's access to one module: only the rows that differ, through the shared write rule
 * (accessControlChanges.ts) and the one PUT. Throws a sentence fit for the screen.
 *
 * An Administrator's authority is users.role, so for them only the per-person actions (ADMIN_EDITABLE_ACTIONS) are
 * sent: nothing else an override could carry would decide anything.
 */
export async function saveAccess(employee: AccessMatrixEmployee, moduleKey: string, desired: Readonly<Record<string, boolean>>): Promise<OverrideChange[]> {
  const actions = employee.modules[moduleKey] ?? []
  let changes = changesBetween(moduleKey, actions, initialChoices(actions), choicesForDesired(actions, desired))
  if (employee.role === 'admin') changes = changes.filter(c => isAdminEditableAction(moduleKey, c.actionKey))
  if (changes.length === 0) return changes
  const { data: { session } } = await createClient().auth.getSession()
  if (!session) throw new Error('Your session has expired. Sign in again.')
  const res = await fetch(`/api/control-center/permissions/employees/${employee.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ changes }),
  }).catch(() => null)
  if (!res) throw new Error('Not saved. Check your connection and try again.')
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Not saved. Please try again.')
  return changes
}

const DATE_FMT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })

/** Who last changed this person's access here: "Set by Nishant, 24 Dec". Empty when nobody did. */
export function setByText(actions: readonly MatrixAction[]): string {
  const latest = actions
    .filter(a => a.source === 'employee_override' && a.grantedAt)
    .sort((a, b) => (b.grantedAt ?? '').localeCompare(a.grantedAt ?? ''))[0]
  if (!latest?.grantedAt) return actions.some(a => a.allowed && a.source === 'department') ? 'From their whole team’s rule' : ''
  return `Set by ${latest.grantedBy?.name?.split(' ')[0] ?? 'an administrator'}, ${DATE_FMT.format(new Date(latest.grantedAt))}`
}
