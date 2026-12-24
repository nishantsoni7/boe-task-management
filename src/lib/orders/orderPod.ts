// ORDERS BY POD (20271056000000): what the screens are told about the reader's pod, and the limited order card.
//
// Nothing here decides access. order_pod_context() says which pod view to draw; row security and pod_orders() decide
// what is in it.

export type PodPerson = { id: string; name: string }
export type Pod = { id: string; name: string; people: PodPerson[] }
/** 'all' sees every order; 'senior' their juniors' too; 'junior' the limited My pod list; 'none' only their own. */
export type OrderPod = { kind: 'all' | 'senior' | 'junior' | 'none'; pods: Pod[] }

export const NO_POD: OrderPod = { kind: 'none', pods: [] }

export function parseOrderPod(raw: unknown): OrderPod {
  const r = raw as { kind?: unknown; pods?: unknown } | null
  if (!r || !Array.isArray(r.pods) || (r.kind !== 'all' && r.kind !== 'senior' && r.kind !== 'junior')) return NO_POD
  return {
    kind: r.kind,
    pods: (r.pods as Pod[]).map(p => ({ id: p.id, name: p.name, people: (p.people ?? []).map(x => ({ id: x.id, name: x.name ?? 'No name' })) })),
  }
}

/** A senior's juniors, once each; empty for everybody else. */
export function podJuniors(pod: OrderPod, viewerId: string | null | undefined): PodPerson[] {
  if (pod.kind !== 'senior') return []
  const seen = new Map(pod.pods.flatMap(p => p.people).filter(p => p.id !== viewerId).map(p => [p.id, p]))
  return [...seen.values()]
}

/** The people a filter value stands for: everybody in that pod, or the one person it names. */
export function peopleFor(pod: OrderPod, value: string): ReadonlySet<string> {
  const group = pod.pods.find(p => p.id === value)
  return new Set(group ? group.people.map(p => p.id) : [value])
}

// ── The limited order card ────────────────────────────────────────────────────

export type PodOrder = {
  order_id: string
  display_number: string
  client_name: string | null
  salesperson: string | null
  confirm_date: string | null
  due_date: string | null
  status: string
  in_production: boolean
  ordered: number | null
  dispatched: number | null
}
export type PodProduct = { name: string | null; size: string | null; quantity: number | null; pictures: string[] }
export type PodOrderDetail = PodOrder & { products: PodProduct[] }

const STATUS: Record<string, { label: string; tone: 'partial' | 'zero' | 'full' | 'neutral' }> = {
  running:            { label: 'Running',           tone: 'partial' },
  on_hold:            { label: 'On hold',           tone: 'zero' },
  ready_for_dispatch: { label: 'Ready to dispatch', tone: 'full' },
  dispatched:         { label: 'Dispatched',        tone: 'neutral' },
}
export const podStatus = (status: string) => STATUS[status] ?? { label: status, tone: 'neutral' as const }

/** Where the order stands in the factory, in one short line. */
export function podProgress(o: Pick<PodOrder, 'status' | 'in_production' | 'ordered' | 'dispatched'>): string {
  const sent = Number(o.dispatched ?? 0)
  const total = Number(o.ordered ?? 0)
  if (o.status !== 'dispatched' && sent > 0 && total > 0) return `${sent} of ${total} pieces dispatched`
  if (o.status !== 'running') return ''
  return o.in_production ? 'In production' : 'Not started in the factory yet'
}
