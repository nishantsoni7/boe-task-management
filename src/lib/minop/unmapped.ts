// Minop IDs that have punched but belong to no employee yet. Read-only: it
// selects from minop_punches and users and writes nothing.

import type { SupabaseClient } from '@supabase/supabase-js'

export type UnmappedMinopId = {
  minopUserId: string
  punchCount: number
  firstPunchLocal: string
  lastPunchLocal: string
}

export type MinopPunchLite = { minop_user_id: string; punch_local: string }

/**
 * Groups punches by Minop ID, keeping only IDs absent from `mappedIds`.
 * Matching is exact-string, like fingerprint_employee_code ("01" != "1").
 */
export function summariseUnmapped(punches: MinopPunchLite[], mappedIds: Set<string>): UnmappedMinopId[] {
  const byId = new Map<string, UnmappedMinopId>()
  for (const p of punches) {
    if (mappedIds.has(p.minop_user_id)) continue
    const row = byId.get(p.minop_user_id)
    if (!row) {
      byId.set(p.minop_user_id, {
        minopUserId: p.minop_user_id,
        punchCount: 1,
        firstPunchLocal: p.punch_local,
        lastPunchLocal: p.punch_local,
      })
      continue
    }
    row.punchCount += 1
    if (p.punch_local < row.firstPunchLocal) row.firstPunchLocal = p.punch_local
    if (p.punch_local > row.lastPunchLocal) row.lastPunchLocal = p.punch_local
  }
  return [...byId.values()].sort((a, b) => b.lastPunchLocal.localeCompare(a.lastPunchLocal))
}

const PAGE = 1000

export async function readUnmappedMinopIds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  svc: SupabaseClient<any, any, any>,
): Promise<UnmappedMinopId[]> {
  const mappedIds = new Set<string>()
  const users = await svc.from('users').select('minop_user_id').not('minop_user_id', 'is', null)
  if (users.error) throw new Error(users.error.message)
  for (const u of users.data ?? []) mappedIds.add(String(u.minop_user_id))

  const punches: MinopPunchLite[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await svc
      .from('minop_punches')
      .select('minop_user_id, punch_local')
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const batch = (data ?? []) as MinopPunchLite[]
    punches.push(...batch)
    if (batch.length < PAGE) break
  }
  return summariseUnmapped(punches, mappedIds)
}
