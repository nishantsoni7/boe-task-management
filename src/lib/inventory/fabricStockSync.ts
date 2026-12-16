import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

// Fabric Stock, piece 1 (owner, 16 Dec 2026; migration 20271024000000): copy the stock fabrics from Nitish's Base44 ERP
// into public.fabric_stock_items. SERVER ONLY (service role). Read-only towards Base44: BOE One never writes there.
//
// Base44 (docs.base44.com, checked 16 Dec 2026): GET https://app.base44.com/api/apps/{app}/entities/{entity}/v2/list
// with "Authorization: Bearer <personal access token>" (a read-only token is enough). Answers
// { items, next_cursor, has_more }; limit up to 5000; page on with ?cursor=; skip is refused on v2.
//
// Setup is three Vercel variables: BASE44_APP_ID, BASE44_API_TOKEN, BASE44_FABRIC_ENTITY. Never logged or returned.

const BASE44 = 'https://app.base44.com'
const PAGE = 5000
const MAX_PAGES = 20
const CHUNK = 500

// shortcut: field names guessed until Nitish sends his (16 Dec); raw keeps every field, so correcting a list here and
// pressing Sync now fixes every row. The first name present in a record wins.
export const FIELD_NAMES = {
  code: ['code', 'fabric_code', 'item_code', 'sku'],
  name: ['name', 'fabric_name', 'title', 'catalog', 'catalog_name', 'collection'],
  colour: ['colour', 'color', 'shade', 'shade_name'],
  photo: ['photo', 'photo_url', 'image', 'image_url', 'picture', 'images', 'photos'],
  rate: ['rate', 'price', 'rate_per_metre', 'rate_per_meter', 'price_per_metre', 'price_per_meter'],
  quantity: ['quantity_available', 'available_quantity', 'available', 'quantity', 'qty', 'stock', 'metres', 'meters'],
  unit: ['unit', 'uom', 'unit_of_measure'],
} as const

export type Base44Config = { appId: string; token: string; entity: string }

export function base44Config(env: Record<string, string | undefined> = process.env): Base44Config | null {
  const appId = env.BASE44_APP_ID?.trim(), token = env.BASE44_API_TOKEN?.trim(), entity = env.BASE44_FABRIC_ENTITY?.trim()
  return appId && token && entity ? { appId, token, entity } : null
}

type Raw = Record<string, unknown>

const pick = (r: Raw, names: readonly string[]) => {
  for (const n of names) if (r[n] !== undefined && r[n] !== null && r[n] !== '') return r[n]
  return undefined
}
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

/** One ERP record as a fabric_stock_items row, or null when it has no id. */
export function mapRecord(r: Raw): StockRow | null {
  const erp_id = text(r.id)
  if (!erp_id) return null
  const rate = num(pick(r, FIELD_NAMES.rate))
  const updated = typeof r.updated_date === 'string' ? new Date(r.updated_date.endsWith('Z') ? r.updated_date : r.updated_date + 'Z') : null
  return {
    erp_id,
    code: text(pick(r, FIELD_NAMES.code), 60),
    name: text(pick(r, FIELD_NAMES.name)),
    colour: text(pick(r, FIELD_NAMES.colour), 80),
    photo_url: photo(pick(r, FIELD_NAMES.photo)),
    rate: rate !== null && rate >= 0 ? rate : null,
    quantity: num(pick(r, FIELD_NAMES.quantity)),
    unit: text(pick(r, FIELD_NAMES.unit), 20),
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

/** Every record of the entity, page by page. Throws a plain message (never the token) when Base44 refuses. */
export async function fetchAllRecords(cfg: Base44Config, doFetch: Fetcher = fetch): Promise<Raw[]> {
  const base = `${BASE44}/api/apps/${encodeURIComponent(cfg.appId)}/entities/${encodeURIComponent(cfg.entity)}/v2/list`
  const out: Raw[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${base}?limit=${PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    let res: Response | null = null
    for (let attempt = 0; attempt < 2; attempt++) {
      res = await doFetch(url, { headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(25_000) })
      if (res.status !== 429 && res.status !== 503) break
      const wait = Math.min(Number(res.headers.get('retry-after')) || 5, 20)
      await new Promise(r => setTimeout(r, wait * 1000))
    }
    if (!res!.ok) {
      const why = res!.status === 401 || res!.status === 403 ? 'the ERP refused the token (check BASE44_API_TOKEN)'
        : res!.status === 404 ? 'the ERP app or table was not found (check BASE44_APP_ID and BASE44_FABRIC_ENTITY)'
        : `the ERP answered ${res!.status}`
      throw new Error(why)
    }
    const body = await res!.json().catch(() => null) as { items?: unknown; next_cursor?: unknown; has_more?: unknown } | null
    if (!body || !Array.isArray(body.items)) throw new Error('the ERP sent an answer that could not be read')
    for (const it of body.items) if (it && typeof it === 'object' && !Array.isArray(it)) out.push(it as Raw)
    cursor = typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor : null
    if (body.has_more !== true || !cursor) return out
  }
  throw new Error(`the ERP has more than ${PAGE * MAX_PAGES} records; the sync stopped`)
}

export type SyncResult =
  | { status: 'ok'; seen: number; added: number; changed: number; gone: number }
  | { status: 'not_set_up' }
  | { status: 'busy' }
  | { status: 'failed'; error: string }

/** Pull the ERP and write the differences. svc = service-role client. */
export async function syncFabricStock(svc: SupabaseClient, trigger: 'nightly' | 'manual', startedBy: string | null,
  cfg: Base44Config | null = base44Config(), doFetch: Fetcher = fetch): Promise<SyncResult> {
  if (!cfg) return { status: 'not_set_up' }

  const recent = new Date(Date.now() - 10 * 60_000).toISOString()
  const { data: running } = await svc.from('fabric_stock_syncs').select('id').eq('status', 'running').gt('started_at', recent).limit(1)
  if (running?.length) return { status: 'busy' }

  const { data: log, error: logErr } = await svc.from('fabric_stock_syncs').insert({ trigger, started_by: startedBy }).select('id').single()
  if (logErr || !log) throw new Error('could not start the sync log')
  const finish = (patch: Record<string, unknown>) =>
    svc.from('fabric_stock_syncs').update({ ...patch, finished_at: new Date().toISOString() }).eq('id', log.id)

  try {
    const rows = (await fetchAllRecords(cfg, doFetch)).map(mapRecord).filter((r): r is StockRow => r !== null)
    const unique = [...new Map(rows.map(r => [r.erp_id, r])).values()]

    const existing: Existing[] = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await svc.from('fabric_stock_items').select('erp_id, raw_hash, in_erp').range(from, from + 999)
      if (error) throw new Error('could not read the stock already copied')
      existing.push(...(data as Existing[]))
      if (data.length < 1000) break
    }
    // An empty answer would mark every fabric gone: almost always a wrong table name, not an empty warehouse.
    if (unique.length === 0 && existing.some(e => e.in_erp)) throw new Error('the ERP sent no fabrics at all; nothing was changed')

    const plan = planSync(unique, existing)
    const now = new Date().toISOString()
    for (let i = 0; i < unique.length; i += CHUNK) {
      const { error } = await svc.from('fabric_stock_items')
        .upsert(unique.slice(i, i + CHUNK).map(r => ({ ...r, in_erp: true, last_seen_at: now })), { onConflict: 'erp_id' })
      if (error) throw new Error('could not save the stock')
    }
    for (let i = 0; i < plan.gone.length; i += CHUNK) {
      const { error } = await svc.from('fabric_stock_items').update({ in_erp: false }).in('erp_id', plan.gone.slice(i, i + CHUNK))
      if (error) throw new Error('could not mark the fabrics no longer in the ERP')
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
