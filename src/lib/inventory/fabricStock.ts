import type { createClient } from '@/lib/supabase/client'
import { call, FABRIC_KEY } from './fabrics'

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
  // From the roll's raw ERP record (feed guide v2), read one by one so the rest of raw never reaches the browser.
  material: string | null
  received_as: string | null
  colour_family: string | null
  colour_code: string | null
  catalogue_name: string | null
  swatch_code: string | null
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

const RAW_FIELDS = ['material', 'received_as', 'colour_family', 'colour_code', 'catalogue_name', 'swatch_code'] as const

export const stockKey = [...FABRIC_KEY, 'stock'] as const
export const stockSyncKey = [...FABRIC_KEY, 'stock-sync'] as const

/** Rolls in a stock rack now. A roll gone from the feed (issued, used up, on a project) is hidden; its row stays and
 *  comes back when the roll returns (owner, 19 Dec 2026). */
export async function fetchStock(s: Supabase): Promise<StockItem[]> {
  const out: StockItem[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await s.from('fabric_stock_items')
      .select(`id, erp_id, code, name, colour, photo_url, rate, quantity, unit, in_erp, last_seen_at, ${RAW_FIELDS.map(f => `${f}:raw->>${f}`).join(', ')}`)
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

// ── The sales view (owner, 20 Dec 2026): one card per fabric, its rolls added up, and "I need N pieces × m". ──

/** The ERP's 13 colour families, dot colours and near families, in the ERP's order (feed guide v2, section 9.3). */
export const COLOUR_FAMILIES: readonly { name: string; dot: string; near: readonly string[] }[] = [
  { name: 'Beige', dot: '#D8C3A5', near: ['Brown', 'White/Off-white', 'Yellow/Mustard'] },
  { name: 'Brown', dot: '#7B5236', near: ['Beige', 'Orange/Rust', 'Black'] },
  { name: 'Grey', dot: '#8C8C8C', near: ['Black', 'White/Off-white', 'Blue'] },
  { name: 'Black', dot: '#1F1F1F', near: ['Grey', 'Brown'] },
  { name: 'White/Off-white', dot: '#F3EFE6', near: ['Beige', 'Grey'] },
  { name: 'Blue', dot: '#2F5D9E', near: ['Grey', 'Purple', 'Green'] },
  { name: 'Green', dot: '#4E7D4A', near: ['Blue', 'Yellow/Mustard'] },
  { name: 'Red/Maroon', dot: '#8E2430', near: ['Pink', 'Orange/Rust', 'Purple'] },
  { name: 'Pink', dot: '#E3A1B4', near: ['Red/Maroon', 'Purple'] },
  { name: 'Yellow/Mustard', dot: '#D4A233', near: ['Beige', 'Orange/Rust'] },
  { name: 'Orange/Rust', dot: '#C0602B', near: ['Brown', 'Red/Maroon', 'Yellow/Mustard'] },
  { name: 'Purple', dot: '#6B4A8A', near: ['Blue', 'Pink', 'Red/Maroon'] },
  { name: 'Multicolour', dot: 'conic-gradient(#C0602B, #D4A233, #4E7D4A, #2F5D9E, #6B4A8A, #8E2430, #C0602B)', near: [] },
]

/** The guide's closeness of two colours (lower = closer); null when either is not a #RRGGBB code. */
export function colourDistance(a: string | null, b: string | null): number | null {
  const rgb = (h: string | null) => h && /^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : null
  const x = rgb(a), y = rgb(b)
  if (!x || !y) return null
  const rm = (x[0] + y[0]) / 2
  return Math.sqrt((2 + rm / 256) * (x[0] - y[0]) ** 2 + 4 * (x[1] - y[1]) ** 2 + (2 + (255 - rm) / 256) * (x[2] - y[2]) ** 2)
}

export type StockFabric = {
  key: string
  /** "SULA / 114" for a regular catalogue fabric, the colour ("Olive green") for a one-off. */
  title: string
  colour: string | null
  material: string | null
  regular: boolean
  family: string | null
  hex: string | null
  photo_url: string | null
  catalogue: string | null
  swatch_code: string | null
  metres: number
  unit: string
  /** Biggest first. */
  rolls: { code: string | null; metres: number }[]
}

const isRegular = (x: StockItem) => (x.received_as ?? '').toLowerCase().startsWith('regular')

/**
 * One card per fabric. A regular catalogue fabric is its name (catalogue / code), so all its rolls add up. An "Other
 * catalogue" roll is a one-off: only the rolls of one entry (roll id 1085-1, 1085-2…) count as the same fabric.
 */
export function groupStock(items: readonly StockItem[]): StockFabric[] {
  const groups = new Map<string, StockFabric>()
  for (const x of items) {
    const regular = isRegular(x)
    // The guide's grouping (section 4): catalogue + swatch code, else the first part of the roll id.
    const key = regular && (x.catalogue_name || x.name) ? `r|${(x.catalogue_name && x.swatch_code ? `${x.catalogue_name}|${x.swatch_code}` : x.name ?? '').toLowerCase()}` : `o|${(x.code ?? x.erp_id).split('-')[0]}|${(x.name ?? '').toLowerCase()}`
    let g = groups.get(key)
    if (!g) {
      g = {
        key, regular, title: (regular ? x.name : x.colour ?? x.name) ?? 'Unnamed fabric', colour: x.colour, material: x.material,
        family: x.colour_family, hex: /^#[0-9a-f]{6}$/i.test(x.colour_code ?? '') ? x.colour_code : null, photo_url: x.photo_url,
        catalogue: x.catalogue_name || null, swatch_code: x.swatch_code || null, metres: 0, unit: x.unit ?? 'm', rolls: [],
      }
      groups.set(key, g)
    }
    const m = x.quantity ?? 0
    g.metres = Math.round((g.metres + m) * 100) / 100
    g.rolls.push({ code: x.code, metres: m })
    g.photo_url ??= x.photo_url
    g.hex ??= /^#[0-9a-f]{6}$/i.test(x.colour_code ?? '') ? x.colour_code : null
  }
  for (const g of groups.values()) g.rolls.sort((a, b) => b.metres - a.metres)
  return [...groups.values()]
}

/** Pieces × metres per piece, or 0 while either box is empty or not a number. */
export function needMetres(pieces: string, perPiece: string): number {
  const n = (v: string) => { const x = Number(v.trim().replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : 0 }
  return Math.round(n(pieces) * n(perPiece) * 100) / 100
}

export type StockFilter = {
  q: string; material: 'all' | 'Fabric' | 'Leatherette'; stock: 'all' | 'regular' | 'other'
  /** One regular catalogue (HARIBO, SULA…), or null for all. Counts only with stock 'regular'. */
  catalogue: string | null
  family: string | null; need: number
}

/**
 * The cards to show. Every word typed must appear somewhere on the card ("grey leatherette", "sula 114", a roll id).
 * A colour also brings its near families (guide 9.3), after the exact ones, and lists their keys in `near`.
 * With a need, only fabrics holding at least that much, closest fit first; otherwise a colour sorts by closeness to
 * its dot, and no colour by the most metres.
 */
export function filterStock(list: readonly StockFabric[], f: StockFilter): { shown: StockFabric[]; short: number; near: Set<string> } {
  const words = f.q.toLowerCase().split(/[\s/·,]+/).filter(Boolean)
  const fam = COLOUR_FAMILIES.find(c => c.name === f.family)
  const matched = list.filter(g => (f.material === 'all' || (g.material ?? '').toLowerCase() === f.material.toLowerCase())
    && (f.stock === 'all' || g.regular === (f.stock === 'regular'))
    && (f.stock !== 'regular' || !f.catalogue || g.catalogue === f.catalogue)
    && (!f.family || g.family === f.family || !!fam?.near.includes(g.family ?? ''))
    && (!words.length || words.every(w => haystack(g).includes(w))))
  const near = new Set(f.family ? matched.filter(g => g.family !== f.family).map(g => g.key) : [])
  const enough = f.need > 0 ? matched.filter(g => g.metres >= f.need) : [...matched]
  const far = (g: StockFabric) => colourDistance(g.hex, fam?.dot ?? null) ?? Infinity
  const shown = enough.sort((a, b) => (+near.has(a.key) - +near.has(b.key))
    || (f.need > 0 ? a.metres - b.metres : fam ? far(a) - far(b) || b.metres - a.metres : b.metres - a.metres))
  return { shown, short: matched.length - shown.length, near }
}

/** The regular catalogues in stock, A to Z, for the second row under "Regular". */
export const stockCatalogues = (list: readonly StockFabric[]) =>
  [...new Set(list.filter(g => g.regular && g.catalogue).map(g => g.catalogue!))].sort((a, b) => a.localeCompare(b))

const haystack = (g: StockFabric) =>
  [g.title, g.colour, g.material, g.family, g.catalogue, g.swatch_code, g.regular ? 'regular' : 'other', ...g.rolls.map(r => r.code)]
    .filter(Boolean).join(' ').toLowerCase().replace(/[/·]/g, ' ')

/** The Fabric Library rate (₹ per metre) of the same catalogue and code, when the library has it and the reader may see it. */
export function libraryRates(catalogs: readonly { id: string; name: string; rate: number }[],
  shades: readonly { catalog_id: string; code: string; own_rate: number | null }[]): Map<string, number> {
  const byId = new Map(catalogs.map(c => [c.id, c]))
  const out = new Map<string, number>()
  for (const sh of shades) {
    const c = byId.get(sh.catalog_id)
    if (c) out.set(`${c.name.trim().toLowerCase()}|${sh.code.trim().toLowerCase()}`, sh.own_rate ?? c.rate)
  }
  return out
}
export const rateFor = (g: StockFabric, rates: Map<string, number>) =>
  g.catalogue && g.swatch_code ? rates.get(`${g.catalogue.trim().toLowerCase()}|${g.swatch_code.trim().toLowerCase()}`) ?? null : null

/** The Fabric Library shade of the same catalogue and code, for its specifications. */
export function libraryMatch<C extends { id: string; name: string }, S extends { catalog_id: string; code: string }>(
  g: StockFabric, catalogs: readonly C[], shades: readonly S[]): { cat: C; shade: S } | null {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  if (!g.catalogue || !g.swatch_code) return null
  for (const cat of catalogs) {
    if (!same(cat.name, g.catalogue)) continue
    const shade = shades.find(x => x.catalog_id === cat.id && same(x.code, g.swatch_code!))
    if (shade) return { cat, shade }
  }
  return null
}

// ── MRP and allowed discount (owner, 27 Dec 2026; migration 20271078000000). For staff only, never for a client. ──

export type StockPrice = { ref: string; mrp: number; discount_pct: number | null }
export const stockPricesKey = [...FABRIC_KEY, 'stock-prices'] as const

export const fetchStockPrices = (s: Supabase) =>
  call<StockPrice[]>(async () => {
    // shortcut: one page of 5000 priced fabrics; page it when the stock grows past that.
    const { data, error } = await s.from('fabric_stock_prices').select('ref, mrp, discount_pct').range(0, 4999)
    return { data: data as StockPrice[] | null, error }
  })

/** mrp null removes the price. */
export const setStockPrice = (s: Supabase, ref: string, mrp: number | null, discount: number | null) =>
  call<null>(() => s.rpc('fabric_stock_set_price', { p_ref: ref, p_mrp: mrp, p_discount: discount }))

/** The lowest price the discount allows, or null when none is set. */
export const lowestPrice = (p: Pick<StockPrice, 'mrp' | 'discount_pct'>): number | null =>
  p.discount_pct === null ? null : Math.round(p.mrp * (1 - p.discount_pct / 100))

/** What the two boxes say: whole rupees from 1, and 0 to 90 percent or empty. An empty MRP (with no discount) removes the price. */
export function priceInput(mrp: string, discount: string): { mrp: number | null; discount: number | null } | { error: string } {
  const m = mrp.replace(/[₹,\s]/g, ''), d = discount.replace(/[%\s]/g, '')
  if (!m) return d ? { error: 'Give the MRP too.' } : { mrp: null, discount: null }
  const mv = Number(m), dv = d ? Number(d) : null
  if (!Number.isInteger(mv) || mv < 1 || mv > 1_000_000) return { error: 'The MRP is in whole rupees, for example 1250.' }
  if (dv !== null && !(dv >= 0 && dv <= 90)) return { error: 'The discount is a percentage from 0 to 90.' }
  return { mrp: mv, discount: dv }
}

export const metresText = (m: number) => (Math.round(m * 10) / 10).toLocaleString('en-IN')

/**
 * What a quotation keeps to find a stock fabric again (20271042000000): "R:SULA / 114" for a regular catalogue fabric, "O:1061" for a
 * one-off entry (its roll ids 1061-1, 1061-2…). At most 80 characters, the database's limit.
 */
export const stockRef = (g: StockFabric): string =>
  (g.regular ? `R:${g.title}` : `O:${(g.rolls[0]?.code ?? g.title).split('-')[0]}`).slice(0, 80)

/** The metres in stock now for each ref, for the quotation's cards. */
export const metresByRef = (list: readonly StockFabric[]): Map<string, number> => new Map(list.map(g => [stockRef(g), g.metres]))
