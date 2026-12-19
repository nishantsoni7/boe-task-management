import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

// Fabric Stock (owner, 16 Dec 2026; migration 20271024000000): copy the stock fabric ROLLS from Nitish's ERP into
// public.fabric_stock_items. SERVER ONLY (service role). Read-only towards the ERP: BOE One never writes there.
//
// The ERP's own stock feed ("BOE-One stock fabric feed and screen guide v2", Nitish, 18 Dec 2026; switched 19 Dec):
// GET {ERP_STOCK_FEED_URL}?limit=5000[&cursor=] with "Authorization: Bearer {ERP_STOCK_FEED_KEY}". Answers
// { items, next_cursor, has_more }; one item per roll in a stock rack (about 430). A roll left out = not available now
// (issued, used up or on a project), never an error. No rate is sent.
//
// Setup is two Vercel variables: ERP_STOCK_FEED_URL, ERP_STOCK_FEED_KEY. The key is never logged or returned.

const PAGE = 5000
const MAX_PAGES = 20
const CHUNK = 500
const TIMEOUT_MS = 30_000
const BUSY_WAIT_MAX_S = 60

export type FeedConfig = { url: string; key: string }

export function feedConfig(env: Record<string, string | undefined> = process.env): FeedConfig | null {
  const url = env.ERP_STOCK_FEED_URL?.trim(), key = env.ERP_STOCK_FEED_KEY?.trim()
  return url && key && /^https:\/\/\S+$/.test(url) ? { url, key } : null
}

type Raw = Record<string, unknown>

const text = (v: unknown, max = 200) => {
  if (typeof v === 'number') return String(v)
  if (typeof v !== 'string') return null
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/[₹,\s]/g, '')) : NaN
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}
function photo(v: unknown): string | null {
  const first = Array.isArray(v) ? v[0] : v
  const url = typeof first === 'string' ? first : first && typeof first === 'object' ? (first as Raw).url : undefined
  return typeof url === 'string' && /^https:\/\/\S+$/.test(url.trim()) ? url.trim().slice(0, 2000) : null
}

export type StockRow = {
  erp_id: string; code: string | null; name: string | null; colour: string | null; photo_url: string | null
  rate: number | null; quantity: number | null; unit: string | null; raw: Raw; raw_hash: string; erp_updated_at: string | null
}

/** One roll from the feed as a fabric_stock_items row, or null when it has no id. Every other field (material,
 *  received_as, colour_family, colour_code, catalogue_name, swatch_code, rack...) stays in raw for the screen. */
export function mapRecord(r: Raw): StockRow | null {
  const erp_id = text(r.id)
  if (!erp_id) return null
  const updated = typeof r.updated_date === 'string' ? new Date(r.updated_date.endsWith('Z') ? r.updated_date : r.updated_date + 'Z') : null
  return {
    erp_id,
    code: text(r.roll_id, 60),
    name: text(r.fabric),
    colour: text(r.shade_name, 80) ?? text(r.colour_family, 80),
    // Nitish's order for staff and clients: the catalogue's own picture (Regular catalogue), else the roll's photo, else the plain colour tile.
    photo_url: [r.catalogue_swatch_photo, r.swatch_photo, r.colour_tile].map(photo).find(Boolean) ?? null,
    rate: null,
    quantity: num(r.meters),
    unit: text(r.unit, 20) ?? 'm',
    raw: r,
    raw_hash: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    erp_updated_at: updated && !Number.isNaN(updated.getTime()) ? updated.toISOString() : null,
  }
}

type Existing = { erp_id: string; raw_hash: string; in_erp: boolean }

/** What a pull changes: rows to write (new, changed, or back in the ERP), counts, and the ids no longer in the ERP. */
export function planSync(seen: readonly StockRow[], existing: readonly Existing[]) {
  const before = new Map(existing.map(e => [e.erp_id, e]))
  const ids = new Set(seen.map(r => r.erp_id))
  let added = 0, changed = 0
  for (const r of seen) {
    const e = before.get(r.erp_id)
    if (!e) added++
    else if (e.raw_hash !== r.raw_hash || !e.in_erp) changed++
  }
  const gone = existing.filter(e => e.in_erp && !ids.has(e.erp_id)).map(e => e.erp_id)
  return { added, changed, gone }
}

type Fetcher = typeof fetch
type Sleep = (ms: number) => Promise<void>
const sleep: Sleep = ms => new Promise(r => setTimeout(r, ms))

/** One page. On 429 or 5xx waits (Retry-After, else 1 minute, at most 1 minute) and tries once more, as the guide asks. */
async function getPage(url: string, key: string, doFetch: Fetcher, wait: Sleep): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await doFetch(url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch {
      throw new Error('the ERP could not be reached or did not answer within 30 seconds; nothing was changed')
    }
    if (attempt > 0 || (res.status !== 429 && res.status < 500)) return res
    const after = Number(res.headers.get('retry-after'))
    await wait(Math.min(after > 0 ? after : BUSY_WAIT_MAX_S, BUSY_WAIT_MAX_S) * 1000)
  }
}

const refusal = (status: number) =>
  status === 401 || status === 403 ? 'the ERP refused the key (check ERP_STOCK_FEED_KEY, or ask Nitish whether he changed it)'
    : status === 404 ? 'the ERP feed link was not found (check ERP_STOCK_FEED_URL)'
    : status === 429 || status >= 500 ? `the ERP is busy or down (it answered ${status}); nothing was changed`
    : `the ERP answered ${status}`

/** Every roll in the feed, page by page. Throws a plain message (never the key) when the ERP refuses. */
export async function fetchAllRecords(cfg: FeedConfig, doFetch: Fetcher = fetch, wait: Sleep = sleep): Promise<Raw[]> {
  const out: Raw[] = []
  let cursor: string | null = null, restarted = false
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(cfg.url)
    url.searchParams.set('limit', String(PAGE))
    if (cursor) url.searchParams.set('cursor', cursor)
    const res = await getPage(url.toString(), cfg.key, doFetch, wait)
    // 400 = a cursor the ERP no longer knows: start again from the first page, once.
    if (res.status === 400 && cursor && !restarted) { out.length = 0; cursor = null; restarted = true; continue }
    if (!res.ok) throw new Error(refusal(res.status))
    const body = await res.json().catch(() => null) as { items?: unknown; next_cursor?: unknown; has_more?: unknown } | null
    if (!body || !Array.isArray(body.items)) throw new Error('the ERP sent an answer that could not be read')
    for (const it of body.items) if (it && typeof it === 'object' && !Array.isArray(it)) out.push(it as Raw)
    cursor = typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor : null
    if (body.has_more !== true || !cursor) return out
  }
  throw new Error(`the ERP has more than ${PAGE * MAX_PAGES} rolls; the sync stopped`)
}

export type SyncResult =
  | { status: 'ok'; seen: number; added: number; changed: number; gone: number }
  | { status: 'not_set_up' }
  | { status: 'busy' }
  | { status: 'failed'; error: string }

/** Pull the ERP and write the differences. svc = service-role client. */
export async function syncFabricStock(svc: SupabaseClient, trigger: 'nightly' | 'manual', startedBy: string | null,
  cfg: FeedConfig | null = feedConfig(), doFetch: Fetcher = fetch, wait: Sleep = sleep): Promise<SyncResult> {
  if (!cfg) return { status: 'not_set_up' }

  const recent = new Date(Date.now() - 10 * 60_000).toISOString()
  const { data: running } = await svc.from('fabric_stock_syncs').select('id').eq('status', 'running').gt('started_at', recent).limit(1)
  if (running?.length) return { status: 'busy' }

  const { data: log, error: logErr } = await svc.from('fabric_stock_syncs').insert({ trigger, started_by: startedBy }).select('id').single()
  if (logErr || !log) throw new Error('could not start the sync log')
  const finish = (patch: Record<string, unknown>) =>
    svc.from('fabric_stock_syncs').update({ ...patch, finished_at: new Date().toISOString() }).eq('id', log.id)

  try {
    const rows = (await fetchAllRecords(cfg, doFetch, wait)).map(mapRecord).filter((r): r is StockRow => r !== null)
    const unique = [...new Map(rows.map(r => [r.erp_id, r])).values()]

    const existing: Existing[] = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await svc.from('fabric_stock_items').select('erp_id, raw_hash, in_erp').range(from, from + 999)
      if (error) throw new Error('could not read the stock already copied')
      existing.push(...(data as Existing[]))
      if (data.length < 1000) break
    }
    // An empty answer would mark every fabric gone: almost always a wrong table name, not an empty warehouse.
    if (unique.length === 0 && existing.some(e => e.in_erp)) throw new Error('the ERP sent no rolls at all; nothing was changed')

    const plan = planSync(unique, existing)
    const now = new Date().toISOString()
    for (let i = 0; i < unique.length; i += CHUNK) {
      const { error } = await svc.from('fabric_stock_items')
        .upsert(unique.slice(i, i + CHUNK).map(r => ({ ...r, in_erp: true, last_seen_at: now })), { onConflict: 'erp_id' })
      if (error) throw new Error('could not save the stock')
    }
    for (let i = 0; i < plan.gone.length; i += CHUNK) {
      const { error } = await svc.from('fabric_stock_items').update({ in_erp: false }).in('erp_id', plan.gone.slice(i, i + CHUNK))
      if (error) throw new Error('could not mark the rolls no longer in stock')
    }
    const counts = { seen: unique.length, added: plan.added, changed: plan.changed, gone: plan.gone.length }
    await finish({ status: 'ok', ...counts })
    return { status: 'ok', ...counts }
  } catch (e) {
    const error = (e instanceof Error ? e.message : 'unknown error').slice(0, 500)
    await finish({ status: 'failed', error })
    return { status: 'failed', error }
  }
}
