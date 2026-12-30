import type { createClient } from '@/lib/supabase/client'
import { classifyInventoryError, InventoryRequestError } from './errors'
import { fetchAllRows } from '../supabasePaging'

// The Fabric Library (owner, 14 Dec 2026; migration 20271019000000): BOE Standard catalogs, each shade with its code,
// photo and the rate per metre the CLIENT is charged. Managed in Inventory, picked in Quotations. Reads go straight to
// the tables (RLS shows managers hidden rows too); every write is a SECURITY DEFINER function that re-checks the caller.

type Supabase = ReturnType<typeof createClient>
type RpcResult<T> = { data: T | null; error: { message?: string; code?: string; status?: number } | null }

export const FABRIC_BUCKET = 'fabric-swatches'
export const MAX_SHADES_PER_ADD = 300
export const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,39}$/

/** Where a catalog's fabric may be used (migration 20271020000000). 'both' shows under Indoor and Outdoor. */
export type FabricUse = 'indoor' | 'outdoor' | 'both'
export const FABRIC_USES: readonly { value: FabricUse; label: string }[] = [
  { value: 'indoor', label: 'Indoor' }, { value: 'outdoor', label: 'Outdoor' }, { value: 'both', label: 'Indoor & outdoor' },
]
export const fabricUseLabel = (u: FabricUse) => FABRIC_USES.find(x => x.value === u)?.label ?? 'Indoor'
/** The All / Indoor / Outdoor filter: a 'both' catalog passes either. */
export type UseFilterValue = 'all' | 'indoor' | 'outdoor'
export const fitsUse = (u: FabricUse, filter: UseFilterValue) => filter === 'all' || u === filter || u === 'both'

export type FabricCatalog = {
  id: string
  name: string
  use_for: FabricUse
  fabric_type: string | null
  supplier: string | null
  details: string | null
  martindale: string | null
  gsm: string | null
  width: string | null
  weave: string | null
  care: string | null
  /** Whole rupees per metre, for the client, before GST. */
  rate: number
  /** The lowest rate Sales may give (20271075000000); null = none set. Never for the client. */
  lowest_rate: number | null
  shown_to_sales: boolean
  updated_at: string
  created_by: string
  created_at: string
  /** Set by the owner's Verify (20271083000000); null = a draft sales cannot see. */
  verified_at: string | null
  /** Loaded by Claude under the owner's login. */
  via_claude: boolean
  added_by_name?: string | null
}

export type FabricShade = {
  id: string
  catalog_id: string
  code: string
  colour: string | null
  photo_path: string
  /** NULL = the catalog rate. */
  own_rate: number | null
  /** Goes with own_rate; null = none set. */
  own_lowest_rate: number | null
  shown_to_sales: boolean
  /** Added to a verified catalog and waiting for the owner. */
  needs_verify: boolean
}

export type FabricEvent = { id: number; kind: string; detail: Record<string, unknown>; actor: string; created_at: string; actor_name?: string | null }

export const FABRIC_KEY = ['inventory', 'fabrics'] as const
export const catalogsKey = [...FABRIC_KEY, 'catalogs'] as const
export const shadesKey = (catalogId: string | 'all') => [...FABRIC_KEY, 'shades', catalogId] as const
export const fabricEventsKey = (catalogId: string) => [...FABRIC_KEY, 'events', catalogId] as const

export async function call<T>(run: () => PromiseLike<RpcResult<T>>): Promise<T> {
  let res: RpcResult<T>
  try {
    res = await run()
  } catch (e) {
    throw new InventoryRequestError(classifyInventoryError({ message: e instanceof Error ? e.message : 'Failed to fetch', status: 0 }))
  }
  if (res.error) throw new InventoryRequestError(classifyInventoryError(res.error))
  return res.data as T
}

const CATALOG_COLUMNS = 'id, name, use_for, fabric_type, supplier, details, martindale, gsm, width, weave, care, rate, lowest_rate, shown_to_sales, updated_at, created_by, created_at, verified_at, via_claude'
const SHADE_COLUMNS = 'id, catalog_id, code, colour, photo_path, own_rate, own_lowest_rate, shown_to_sales, needs_verify'

// id and full_name only: users has private columns (src/lib/users/safeColumns.ts).
async function peopleNames(s: Supabase, ids: string[]) {
  const { data } = await s.from('users').select('id, full_name').in('id', [...new Set(ids)])
  return new Map(((data ?? []) as { id: string; full_name: string | null }[]).map(p => [p.id, p.full_name]))
}

export const fetchCatalogs = (s: Supabase) =>
  call<FabricCatalog[]>(async () => {
    const { data, error } = await s.from('fabric_catalogs').select(CATALOG_COLUMNS).order('name').range(0, 999)
    const rows = (data ?? []) as FabricCatalog[]
    if (error || !rows.length) return { data: rows, error }
    const names = await peopleNames(s, rows.map(r => r.created_by))
    return { data: rows.map(r => ({ ...r, added_by_name: names.get(r.created_by) ?? null })), error: null }
  })

/** One catalog's shades, or every shade the reader may see ('all', for the library cards and the picker's search). */
export const fetchShades = (s: Supabase, catalogId: string | 'all') =>
  call<FabricShade[]>(async () => {
    // Paged: the server answers at most 1000 rows whatever range is asked. `id` makes the order unique for paging.
    const all = await fetchAllRows<FabricShade>(async (from, to) => {
      let q = s.from('fabric_shades').select(SHADE_COLUMNS)
      if (catalogId !== 'all') q = q.eq('catalog_id', catalogId)
      const { data, error } = await q.order('code').order('id').range(from, to)
      return { data: data as FabricShade[] | null, error }
    })
    return all.ok ? { data: all.rows, error: null } : { data: null, error: { message: all.error } }
  })

export const fetchFabricEvents = (s: Supabase, catalogId: string) =>
  call<FabricEvent[]>(async () => {
    const { data, error } = await s.from('fabric_events').select('id, kind, detail, actor, created_at')
      .eq('catalog_id', catalogId).order('created_at', { ascending: false }).range(0, 49)
    const rows = (data ?? []) as FabricEvent[]
    if (error || !rows.length) return { data: rows, error }
    const names = await peopleNames(s, rows.map(r => r.actor))
    return { data: rows.map(r => ({ ...r, actor_name: names.get(r.actor) ?? null })), error: null }
  })

export type CatalogInput = { name: string; use_for: FabricUse; fabric_type: string; supplier: string; details: string; martindale: string; gsm: string; width: string; weave: string; care: string; rate: number; shown_to_sales: boolean }
export const saveCatalog = (s: Supabase, id: string | null, data: CatalogInput) =>
  call<string>(() => s.rpc('fabric_save_catalog', { p_id: id, p_data: data }))
export const fetchIsOwner = (s: Supabase) => call<boolean>(() => s.rpc('is_orders_owner'))
export const verifyCatalog = (s: Supabase, id: string) => call<null>(() => s.rpc('fabric_verify_catalog', { p_id: id }))
export const setViaClaude = (s: Supabase, id: string, on: boolean) => call<null>(() => s.rpc('fabric_set_via_claude', { p_id: id, p_on: on }))

const istDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
/** "Added by Nishant Soni via Claude · 27 Dec". */
export const addedByText = (c: Pick<FabricCatalog, 'added_by_name' | 'via_claude' | 'created_at'>) =>
  `Added by ${c.added_by_name ?? 'someone'}${c.via_claude ? ' via Claude' : ''} · ${istDay(c.created_at)}`
export const verifiedText = (iso: string) => `Verified ${istDay(iso)}`
/** Waiting for the owner: a draft catalog, or a verified one with new shades. */
export const needsVerify = (c: Pick<FabricCatalog, 'verified_at'>, shades: readonly Pick<FabricShade, 'needs_verify'>[]) =>
  c.verified_at === null || shades.some(x => x.needs_verify)

export const removeCatalog = (s: Supabase, id: string) => call<null>(() => s.rpc('fabric_remove_catalog', { p_id: id }))

export type ShadeRow = { code: string; colour?: string; own_rate?: number | null; photo_path: string; replace?: boolean }
export const addShades = (s: Supabase, catalogId: string, rows: ShadeRow[]) =>
  call<{ added: number; replaced: number }>(() => s.rpc('fabric_add_shades', { p_catalog_id: catalogId, p_rows: rows }))
export const updateShade = (s: Supabase, id: string, data: { code: string; colour: string; photo_path?: string }) =>
  call<null>(() => s.rpc('fabric_update_shade', { p_shade_id: id, p_data: data }))
export const changeShades = (s: Supabase, catalogId: string, ids: string[], change: 'show' | 'hide' | 'remove') =>
  call<number>(() => s.rpc('fabric_change_shades', { p_catalog_id: catalogId, p_shade_ids: ids, p_change: change }))

export type RateMode = 'set' | 'percent' | 'clear'
export type RateChange = { shadeIds: string[] | null; mode: RateMode; value: number; includeOwn: boolean }
export const setRates = (s: Supabase, catalogId: string, c: RateChange) =>
  call<{ catalog_rate: number; shades: number }>(() => s.rpc('fabric_set_rates', {
    p_catalog_id: catalogId, p_shade_ids: c.shadeIds, p_mode: c.mode, p_value: c.mode === 'clear' ? null : c.value, p_include_own: c.includeOwn,
  }))

/** The rate a shade is sold at: its own, else its catalog's. */
export const shadeRate = (sh: Pick<FabricShade, 'own_rate'>, cat: Pick<FabricCatalog, 'rate'>): number => sh.own_rate ?? cat.rate

/** The lowest rate Sales may give for a shade, or null when none is set. */
export const shadeLowest = (sh: Pick<FabricShade, 'own_rate' | 'own_lowest_rate'>, cat: Pick<FabricCatalog, 'lowest_rate'>): number | null =>
  sh.own_rate === null ? cat.lowest_rate : sh.own_lowest_rate

/** A catalog's rate in words: one rate, or "₹450 to ₹900" when its shades differ. */
export function ratesText(cat: Pick<FabricCatalog, 'rate'>, shades: readonly Pick<FabricShade, 'own_rate'>[]): string {
  const all = (shades.length ? shades.map(sh => shadeRate(sh, cat)) : [cat.rate]).filter(n => n > 0)
  if (!all.length) return 'No rate yet'
  const lo = Math.min(...all), hi = Math.max(...all)
  return lo === hi ? rupees(lo) : `${rupees(lo)} to ${rupees(hi)}`
}

const MAX_RATE = 1_000_000
const pct = (rate: number, p: number) => Math.min(MAX_RATE, Math.round(rate * (1 + p / 100)))

/**
 * What fabric_set_rates will do, worked out the same way (the "What will change" box). Returns the new catalog rate and
 * each shade's new own rate (null = takes the catalog rate). Keep in step with the SQL: same rounding, same rules.
 */
export function planRates(cat: Pick<FabricCatalog, 'rate'>, shades: readonly Pick<FabricShade, 'id' | 'own_rate'>[], c: RateChange):
  { catalogRate: number; own: Map<string, number | null> } {
  const own = new Map(shades.map(sh => [sh.id, sh.own_rate] as [string, number | null]))
  if (c.shadeIds === null) {
    const catalogRate = c.mode === 'set' ? c.value : c.mode === 'percent' ? pct(cat.rate, c.value) : cat.rate
    for (const sh of shades) {
      if (sh.own_rate === null) continue
      if (c.mode === 'clear' || (c.mode === 'set' && c.includeOwn)) own.set(sh.id, null)
      else if (c.mode === 'percent' && c.includeOwn) own.set(sh.id, pct(sh.own_rate, c.value))
    }
    return { catalogRate, own }
  }
  const picked = new Set(c.shadeIds)
  for (const sh of shades) {
    if (!picked.has(sh.id)) continue
    const next = c.mode === 'set' ? c.value : c.mode === 'percent' ? pct(sh.own_rate ?? cat.rate, c.value) : null
    own.set(sh.id, next === cat.rate ? null : next)
  }
  return { catalogRate: cat.rate, own }
}

/** A plain summary of planRates for the panel: how many shades end at which rate. */
export function rateSummary(cat: Pick<FabricCatalog, 'rate'>, shades: readonly Pick<FabricShade, 'id' | 'own_rate'>[], c: RateChange) {
  const { catalogRate, own } = planRates(cat, shades, c)
  const moves: { from: number; to: number; count: number }[] = []
  let kept = 0
  for (const sh of shades) {
    const from = shadeRate(sh, cat), to = own.get(sh.id) ?? catalogRate
    if (from === to) { kept++; continue }
    const m = moves.find(x => x.from === from && x.to === to)
    if (m) m.count++
    else moves.push({ from, to, count: 1 })
  }
  return { catalogRate, moves, kept, changed: shades.length - kept }
}

const CAMERA_NAME = /^(img|dsc|dscn|dcim|pxl|whatsapp|screenshot|photo|image|picture|scan)([\s_-]|\d|$)/i

/**
 * The code (and a colour, when the name carries one) from a photo's file name: "F18.jpg" → F18, "F04 navy.jpeg" →
 * F04 + Navy, "Oslo-12a.png" → Oslo-12a. A camera's own name ("IMG_20261214_1043.jpg") gives no code: it is typed.
 */
export function codeFromFileName(fileName: string): { code: string; colour: string } | null {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').trim()
  if (!base || CAMERA_NAME.test(base)) return null
  const [code, ...rest] = base.split(/\s+/)
  if (!CODE_RE.test(code) || /^\d{6,}$/.test(code)) return null
  const colour = rest.join(' ').replace(/[_-]+/g, ' ').trim()
  return { code, colour: colour ? colour.charAt(0).toUpperCase() + colour.slice(1) : '' }
}

/** Rupees per metre in Indian digits: ₹1,250. */
export const rupees = (n: number) => '₹' + n.toLocaleString('en-IN')
