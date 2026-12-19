import type { createClient } from '@/lib/supabase/client'
import { FABRIC_KEY } from './fabrics'

// Inventory › Fabric Stock (owner, 16 Dec 2026; migration 20271024000000): the stock fabric rolls copied from Nitish's
// ERP feed once a night. Read-only here; "Sync now" asks the server route to pull again.

type Supabase = ReturnType<typeof createClient>

export type StockItem = {
  id: string
  erp_id: string
  code: string | null
  name: string | null
  colour: string | null
  photo_url: string | null
  rate: number | null
  quantity: number | null
  unit: string | null
  in_erp: boolean
  last_seen_at: string
}

export type StockSync = {
  id: string
  trigger: 'nightly' | 'manual'
  started_at: string
  finished_at: string | null
  status: 'running' | 'ok' | 'failed'
  seen: number
  added: number
  changed: number
  gone: number
  error: string | null
}

export const stockKey = [...FABRIC_KEY, 'stock'] as const
export const stockSyncKey = [...FABRIC_KEY, 'stock-sync'] as const

/** Rolls in a stock rack now. A roll gone from the feed (issued, used up, on a project) is hidden; its row stays and
 *  comes back when the roll returns (owner, 19 Dec 2026). */
export async function fetchStock(s: Supabase): Promise<StockItem[]> {
  const out: StockItem[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await s.from('fabric_stock_items')
      .select('id, erp_id, code, name, colour, photo_url, rate, quantity, unit, in_erp, last_seen_at')
      .eq('in_erp', true)
      .order('code', { ascending: true, nullsFirst: false }).range(from, from + 999)
    if (error) throw new Error('The stock could not be loaded.')
    out.push(...(data as StockItem[]))
    if (data.length < 1000) return out
  }
}

export async function fetchLastSync(s: Supabase): Promise<StockSync | null> {
  const { data, error } = await s.from('fabric_stock_syncs')
    .select('id, trigger, started_at, finished_at, status, seen, added, changed, gone, error')
    .order('started_at', { ascending: false }).limit(1)
  if (error) throw new Error('The last sync could not be loaded.')
  return (data?.[0] as StockSync | undefined) ?? null
}

export type SyncAnswer = { status: 'ok'; seen: number; added: number; changed: number; gone: number }
  | { status: 'not_set_up' } | { status: 'busy' } | { status: 'failed'; error: string }

export async function runSync(s: Supabase): Promise<SyncAnswer> {
  const { data: { session } } = await s.auth.getSession()
  if (!session) throw new Error('Sign in again.')
  let res: Response
  try {
    res = await fetch('/api/inventory/fabric-stock/sync', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } })
  } catch { throw new Error('No connection. Check the network and try again.') }
  const body = await res.json().catch(() => null) as SyncAnswer | null
  if (!body?.status) throw new Error('The sync did not answer. Try again.')
  return body
}

/** The one line under the title: what the last pull did, in words. */
export function syncLine(last: StockSync | null, now = Date.now()): string {
  if (!last) return 'Not synced yet'
  const when = new Date(last.finished_at ?? last.started_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
  if (last.status === 'running') {
    return now - new Date(last.started_at).getTime() < 10 * 60_000 ? 'Syncing with the ERP…' : `The sync of ${when} did not finish`
  }
  if (last.status === 'failed') return `Last sync failed (${when}): ${last.error ?? 'unknown error'}`
  const parts = [last.added && `${last.added} new`, last.changed && `${last.changed} changed`, last.gone && `${last.gone} no longer in stock`].filter(Boolean)
  return `Synced ${when} · ${last.seen} roll${last.seen === 1 ? '' : 's'}${parts.length ? ` · ${parts.join(', ')}` : ''}`
}

export const quantityText = (q: number | null, unit: string | null) =>
  q === null ? '—' : `${q.toLocaleString('en-IN')}${unit ? ` ${unit}` : ''}`
