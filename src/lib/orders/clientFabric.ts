// ── Fabric the client buys and sends for a product (owner, 29 Dec 2026) ──────
//
// The Approvals tab's "Client is sending this" says who sends the cloth; the PRICE is the PI's. So the products
// whose fabric BOE no longer charges for are kept on the PI version itself (order_pi_versions.proposal.client_fabric,
// by item number): approving, withdrawing or replacing a version carries the right ones with it. Pure.

import { fabricResponsibilityStatement } from './piTerms'

/** Item number → what BOE's fabric for it would cost (null: not known), and the part BOE still supplies (0: none). */
export type ClientFabric = Record<string, { was: number | null; left: number }>

export function parseClientFabric(raw: unknown): ClientFabric {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return Object.fromEntries(Object.entries(raw as Record<string, { was?: unknown; left?: unknown } | null>).flatMap(([seq, v]) => {
    const left = Number(v?.left ?? 0)
    if (!v || typeof v !== 'object' || !Number.isFinite(left) || left < 0) return []
    return [[seq, { was: typeof v.was === 'number' ? v.was : null, left }]]
  }))
}

/** order_client_fabric_read (20271090000000). */
export type ClientFabricRead = {
  in_force: ClientFabric
  /** A revised PI that still waits: what it says counts, so nobody is asked to do it twice. */
  waiting: { version: number; client_fabric: ClientFabric; all_client: boolean } | null
  /** The whole PI says the client provides the fabric. */
  all_client: boolean
  pi_fabric_cost: number | null
  products: { seq: string; name: string | null; /** Approvals: every fabric chosen for it is marked as sent by the client. */ marked: boolean; has_fabric: boolean; cost: number | null }[]
}

export function parseClientFabricRead(raw: unknown): ClientFabricRead | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as ClientFabricRead
  return {
    ...r, in_force: parseClientFabric(r.in_force), products: r.products ?? [],
    waiting: r.waiting ? { ...r.waiting, client_fabric: parseClientFabric(r.waiting.client_fabric) } : null,
  }
}

export type FabricPriceGap = { seq: string; name: string; cost: number | null }

/** Products whose fabric the approvals and the PI's price disagree about. */
export function fabricPriceGaps(read: ClientFabricRead | null | undefined): { remove: FabricPriceGap[]; restore: FabricPriceGap[] } {
  if (!read) return { remove: [], restore: [] }
  const pi = read.waiting?.client_fabric ?? read.in_force
  if (read.waiting?.all_client ?? read.all_client) return { remove: [], restore: [] }
  const of = (p: ClientFabricRead['products'][number]): FabricPriceGap => ({ seq: p.seq, name: p.name ?? 'Product', cost: p.cost })
  return {
    // Nothing is charged for this product, so there is nothing to take off.
    remove: read.products.filter(p => p.marked && !pi[p.seq] && (p.cost === null ? (read.pi_fabric_cost ?? 0) > 0 : p.cost > 0)).map(of),
    // Only where the approvals name a fabric: without one they say nothing about who sends it. A part still from BOE is no disagreement.
    restore: read.products.filter(p => p.has_fabric && !p.marked && pi[p.seq] && pi[p.seq].left === 0).map(of),
  }
}

const named = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** The two sentences the Order shows until the PI's price agrees. */
export function fabricGapLines(gaps: ReturnType<typeof fabricPriceGaps>, money: (n: number) => string): string[] {
  const sum = (g: FabricPriceGap[]) => (g.some(x => x.cost === null) ? null : g.reduce((a, x) => a + (x.cost as number), 0))
  const { remove, restore } = gaps
  const off = sum(remove)
  return [
    ...(remove.length ? [`The client sends the fabric for ${named(remove.map(g => g.name))}. The PI still charges ${off === null ? 'for it' : `${money(off)} for it`}.`] : []),
    ...(restore.length ? [`BOE supplies the fabric for ${named(restore.map(g => g.name))} again. The PI does not charge for it yet.`] : []),
  ]
}

/** Edit PI, opened with these products already ticked (or unticked). */
export function fabricEditHref(orderId: string, gaps: ReturnType<typeof fabricPriceGaps>): string {
  const q = new URLSearchParams()
  if (gaps.remove.length) q.set('clientFabric', gaps.remove.map(g => g.seq).join(','))
  if (gaps.restore.length) q.set('boeFabric', gaps.restore.map(g => g.seq).join(','))
  return `/orders/${orderId}/edit-pi?${q}`
}

/** Who provides the fabric, as the PI says it to the client, naming the products whose fabric the client sends. */
export function fabricStatement(responsibility: string | null | undefined, client: ClientFabric | null | undefined, items: readonly { seq: string | null; name: string | null }[]): string | null {
  const all = fabricResponsibilityStatement(responsibility)
  if (responsibility === 'client' || !client) return all
  const names = items.filter(i => i.seq && client[i.seq] && client[i.seq].left === 0).map(i => i.name?.trim() || 'Product')
  if (names.length === 0) return all
  return `Fabric for ${named(names)} will be sent by the client.${responsibility === 'boe' ? ' All other fabric will be provided by BOE.' : ''}`
}
