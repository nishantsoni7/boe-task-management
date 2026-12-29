import type { createClient } from '@/lib/supabase/client'
import { call } from './fabrics'

// Vendor prices (owner, 27 Dec 2026; migration 20271075000000): what BOE pays, for the owner only. The database asks for
// the owner's own account in every function here; this file and the menu only decide what to draw. PUBLIC REPOSITORY:
// no vendor price and no percentage belongs in this code, its tests or the migration.

type Supabase = ReturnType<typeof createClient>

export type VendorRules = { add_pct: number; reduce_pct: number; round_to: 25 | 50; always_up: boolean }
export type VendorLink = { catalog_id: string; catalog: string; /** null = the whole catalog */ codes: string[] | null }
/** One fabric priced on its own (20271076000000): a percentage or a selling price, never both. null = the main percentages. */
export type OwnPricing = { own_add_pct: number | null; own_sell: number | null; own_reduce_pct: number | null }
export type VendorPrice = OwnPricing & {
  id: string; vendor: string; item: string; spec: string | null; roll_rate: number; cut_rate: number
  colours: number | null; list_date: string; links: VendorLink[]
}
export type VendorBook = { rules: VendorRules | null; prices: VendorPrice[] }

/** The selling and the lowest rate for a cut rate. Twin of fabric_vendor_rates() in SQL; whole numbers, so no float drift. */
export function vendorRates(cut: number, r: VendorRules): { sell: number; lowest: number } {
  const num = cut * (10_000 + Math.round(r.add_pct * 100)), den = 10_000 * r.round_to
  let sell = (r.always_up ? Math.ceil(num / den) : Math.floor((2 * num + den) / (2 * den))) * r.round_to
  if (sell < cut) sell = Math.ceil(cut / r.round_to) * r.round_to
  return { sell, lowest: lowestOf(sell, r.reduce_pct) }
}

/** The rates of one fabric, its own pricing first. Twin of fabric_vendor_price_rates() in SQL. */
export function priceRates(p: OwnPricing & { cut_rate: number }, main: VendorRules): { sell: number; lowest: number } {
  const r = { ...main, add_pct: p.own_add_pct ?? main.add_pct, reduce_pct: p.own_reduce_pct ?? main.reduce_pct }
  return p.own_sell === null ? vendorRates(p.cut_rate, r) : { sell: p.own_sell, lowest: lowestOf(p.own_sell, r.reduce_pct) }
}

/** What is kept on one metre: rupees, and percent over the purchase price. */
export const margin = (cost: number, sell: number) => ({ rupees: sell - cost, pct: (sell - cost) / cost * 100 })

const lowestOf = (sell: number, reducePct: number) => Math.min(sell, Math.ceil(sell * (10_000 - Math.round(reducePct * 100)) / 250_000) * 25)

// Never in the device's saved cache: persistedCache keeps listed families only.
export const vendorBookKey = ['inventory', 'vendor-prices', 'book'] as const
export const vendorOwnerKey = ['inventory', 'vendor-prices', 'owner'] as const

export const fetchIsOwner = (s: Supabase) => call<boolean>(() => s.rpc('is_orders_owner'))
export const fetchVendorBook = (s: Supabase) => call<VendorBook>(() => s.rpc('fabric_vendor_book'))
export const saveVendorRules = (s: Supabase, r: VendorRules) =>
  call<number>(() => s.rpc('fabric_vendor_save_rules', { p_add: r.add_pct, p_reduce: r.reduce_pct, p_round: r.round_to, p_up: r.always_up }))
export const saveOwnPricing = (s: Supabase, priceId: string, o: OwnPricing) =>
  call<number>(() => s.rpc('fabric_vendor_save_own', { p_price_id: priceId, p_add: o.own_add_pct, p_sell: o.own_sell, p_reduce: o.own_reduce_pct }))
/** A purchase price typed on the catalog page (20271084000000), with its selling price. */
export const saveCatalogPrice = (s: Supabase, catalogId: string, cost: number, sell: number) =>
  call<null>(() => s.rpc('fabric_vendor_save_catalog_price', { p_catalog_id: catalogId, p_cost: cost, p_sell: sell }))
/** shadeIds null = the whole catalog. */
export const connectVendorPrice = (s: Supabase, priceId: string, catalogId: string, shadeIds: string[] | null) =>
  call<null>(() => s.rpc('fabric_vendor_connect', { p_price_id: priceId, p_catalog_id: catalogId, p_shade_ids: shadeIds }))
export const disconnectVendorPrice = (s: Supabase, priceId: string, catalogId: string) =>
  call<null>(() => s.rpc('fabric_vendor_disconnect', { p_price_id: priceId, p_catalog_id: catalogId }))

/** A typed percentage with at most two decimals, inside the limits, else null. */
export function readPct(v: string, max: number): number | null {
  const t = v.trim()
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null
  const n = Number(t)
  return n <= max ? n : null
}

/** "01 to 06", "01, 03, 05": a run of numbers with the same start is shortened. */
export function codesText(codes: readonly string[]): string {
  const parts: { text: string; pre: string; n: number; from: string }[] = []
  for (const code of codes) {
    const m = /^(.*?)(\d+)$/.exec(code), last = parts[parts.length - 1]
    if (m && last && last.pre === m[1] && Number(m[2]) === last.n + 1) { last.n++; last.text = `${last.from} to ${m[2]}` }
    else parts.push({ text: code, pre: m?.[1] ?? '', n: m ? Number(m[2]) : NaN, from: code })
  }
  return parts.map(p => p.text).join(', ')
}
