// The sums on the Picture credits page, from the ledger rows. Pure and client-safe, so the date and person
// filters answer at once. Days and hours are India time.

import type { CreditTool } from './costs'

export type LedgerRow = {
  id: string; user_id: string | null; tool: CreditTool; credits: number; usd: number
  status: 'charged' | 'refunded'; created_at: string
  /** Written by the route since 23 Dec 2026; null on older presses. */
  action: 'new' | 'edit' | null
  /** What was pictured, e.g. 'hotel:<collection>:<piece>'; null on older presses and Studio Image. */
  subject: string | null
}

export type HotelPicture = {
  collection_id: string; piece: string; created_by: string | null; created_at: string
  parent_id: string | null; instruction: string | null; locked: boolean
}

export type Kind = 'new' | 'again' | 'edit' | 'unknown'
export const KIND_LABEL: Record<Kind, string> = { new: 'New', again: 'Made again', edit: 'Edit', unknown: 'Not recorded' }
export type Press = LedgerRow & { kind: Kind; day: string; hour: number }

const ist = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString()
export const istDay = (iso: string) => ist(iso).slice(0, 10)
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10)

/**
 * Each press with what it was: new, the same thing made again, or an edit. Hotel Catalog presses made before the
 * route recorded it are matched to the picture they produced (same person, saved within two minutes).
 */
export function presses(rows: LedgerRow[], pictures: HotelPicture[]): Press[] {
  const waiting = [...pictures].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const seen = new Set<string>()
  return [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(row => {
    let { action, subject } = row
    if (row.tool === 'hotel_catalog' && !subject && row.status === 'charged') {
      const at = Date.parse(row.created_at)
      const i = waiting.findIndex(p => p.created_by === row.user_id && Date.parse(p.created_at) >= at && Date.parse(p.created_at) - at <= 120_000)
      if (i >= 0) {
        const [p] = waiting.splice(i, 1)
        action = p.parent_id || p.instruction ? 'edit' : 'new'
        subject = `hotel:${p.collection_id}:${p.piece}`
      }
    }
    // Only the quotation's "Change it" says by its own name that it is an edit.
    action ??= row.tool === 'quotation_change' ? 'edit' : row.tool === 'hotel_catalog' ? null : 'new'
    let kind: Kind = action ?? 'unknown'
    if (kind === 'new' && subject && row.status === 'charged') {
      if (seen.has(subject)) kind = 'again'
      seen.add(subject)
    }
    const local = ist(row.created_at)
    return { ...row, action, subject, kind, day: local.slice(0, 10), hour: Number(local.slice(11, 13)) }
  })
}

export type Sum = { presses: number; credits: number; usd: number; new: number; again: number; edit: number; unknown: number }
const zero = (): Sum => ({ presses: 0, credits: 0, usd: 0, new: 0, again: 0, edit: 0, unknown: 0 })

export function total(list: Press[]): Sum {
  const s = zero()
  for (const p of list) {
    if (p.status !== 'charged') continue
    s.presses++; s.credits += p.credits; s.usd += p.usd; s[p.kind]++
  }
  return s
}

/** Sums per key, most credits first. */
export function groupBy(list: Press[], key: (p: Press) => string): [string, Sum][] {
  const groups = new Map<string, Press[]>()
  for (const p of list) if (p.status === 'charged') groups.set(key(p), [...(groups.get(key(p)) ?? []), p])
  return [...groups].map(([k, v]): [string, Sum] => [k, total(v)]).sort((a, b) => b[1].credits - a[1].credits)
}

/** Hotel Catalog pictures each person made and how many of them are locked. */
export function lockedByPerson(pictures: HotelPicture[]): Map<string, { made: number; locked: number }> {
  const by = new Map<string, { made: number; locked: number }>()
  for (const p of pictures) {
    const row = by.get(p.created_by ?? '') ?? { made: 0, locked: 0 }
    row.made++
    if (p.locked) row.locked++
    by.set(p.created_by ?? '', row)
  }
  return by
}
