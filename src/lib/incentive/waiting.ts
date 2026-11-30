/**
 * What is waiting for the signed-in person, for the Modules page's "For you" column (piece 3c-A).
 *
 * Three small reads, each AS THE SIGNED-IN PERSON through the same doors the module's own pages use, so a card can
 * never name something the person could not open there:
 *   details    their own orders (this month and last) with no incentive details yet, or sent back by the approver;
 *   approvals  the approver's queue (the door refuses everybody who may not approve: that is "nothing waiting");
 *   help       a senior's help requests (the door answers "not a senior" to everybody else).
 *
 * Only the parts asked for are read, so a card that is switched off costs nothing. A refusal for lack of access is
 * "nothing waiting", never an error card; anything else is a failed read, which the column says out loud.
 * Pure of the network (a client is handed in), so the tests give it a fake one.
 */
import { loadMonthView, type Failure, type RpcClient } from './api'
import { readHelp, readQueue } from './approvalsApi'
import { shiftMonth } from './format'

export const WAITING_PARTS = ['details', 'approvals', 'help'] as const
export type WaitingPart = (typeof WAITING_PARTS)[number]

export type WaitingItem = {
  orderId: string
  number: string | null
  client: string | null
  /** The other person: who asked for help, or whose note it is. Null for the person's own orders. */
  who: string | null
  /** The sale month of one of the person's own orders (their details form needs it). */
  month: string | null
  /** For details: the approver sent it back. */
  returned: boolean
}

export type Waiting = {
  count: number
  /** How many of them were sent back (details only). */
  returned: number
  /** When the longest-waiting one started waiting (approvals and help), as the database gave it. */
  since: string | null
  /** The first few, longest-waiting first (sent-back ones lead for details). */
  items: WaitingItem[]
}

export type WaitingResult = { ok: true; waiting: Waiting } | { ok: false }
export type WaitingAnswer = Partial<Record<WaitingPart, WaitingResult>>

/** How many items travel with a count: the cards name the first three. */
export const WAITING_ITEMS = 3

const NOTHING: WaitingResult = { ok: true, waiting: { count: 0, returned: 0, since: null, items: [] } }

/** No grant, or not that kind of person: nothing is waiting. */
const noAccess = (f: Failure) => f.status === 403 || f.status === 404

const earliest = (times: (string | null)[]): string | null =>
  times.filter((t): t is string => !!t).sort()[0] ?? null

async function details(client: RpcClient, userId: string, month: string): Promise<WaitingResult> {
  const months = [shiftMonth(month, -1), month]
  const answers = await Promise.all(months.map(m => loadMonthView(client, userId, m)))
  const found: WaitingItem[] = []
  for (let i = 0; i < answers.length; i++) {
    const a = answers[i]
    if (!a.ok) return noAccess(a.failure) ? NOTHING : { ok: false }
    if (a.view.kind !== 'ok') continue
    for (const n of a.view.needsYou) {
      found.push({ orderId: n.orderId, number: n.number, client: n.client, who: null, month: months[i], returned: n.reason === 'returned' })
    }
  }
  // Sent back first (somebody already looked at them), then the older month, then as listed.
  const ordered = found
    .map((item, at) => ({ item, at }))
    .sort((x, y) => Number(y.item.returned) - Number(x.item.returned) || x.at - y.at)
    .map(x => x.item)
  return {
    ok: true,
    waiting: { count: ordered.length, returned: ordered.filter(i => i.returned).length, since: null, items: ordered.slice(0, WAITING_ITEMS) },
  }
}

async function approvals(client: RpcClient): Promise<WaitingResult> {
  const queue = await readQueue(client)
  if (!queue.ok) return noAccess(queue.failure) ? NOTHING : { ok: false }
  const rows = [...queue.rows].sort((a, b) => (a.submitted_at ?? '').localeCompare(b.submitted_at ?? ''))
  return {
    ok: true,
    waiting: {
      count: rows.length,
      returned: 0,
      since: earliest(rows.map(r => r.submitted_at)),
      items: rows.slice(0, WAITING_ITEMS).map(r => ({
        orderId: r.order_id, number: r.order_number, client: r.client_name, who: r.salesperson_name, month: r.live_sales_month, returned: false,
      })),
    },
  }
}

async function help(client: RpcClient): Promise<WaitingResult> {
  const read = await readHelp(client)
  if (!read.ok) return noAccess(read.failure) ? NOTHING : { ok: false }
  if (!read.help.is_senior) return NOTHING
  const rows = [...read.help.requests].sort((a, b) => (a.requested_at ?? '').localeCompare(b.requested_at ?? ''))
  return {
    ok: true,
    waiting: {
      count: rows.length,
      returned: 0,
      since: earliest(rows.map(r => r.requested_at)),
      items: rows.slice(0, WAITING_ITEMS).map(r => ({
        orderId: r.order_id, number: r.order_number, client: r.client_name, who: r.salesperson_name, month: null, returned: false,
      })),
    },
  }
}

/** The parts asked for, read in parallel. `month` is the current month ("2026-12"): the previous one is read too. */
export async function loadWaiting(client: RpcClient, userId: string, month: string, parts: readonly WaitingPart[]): Promise<WaitingAnswer> {
  const want = new Set(parts)
  const [d, a, h] = await Promise.all([
    want.has('details') ? details(client, userId, month) : undefined,
    want.has('approvals') ? approvals(client) : undefined,
    want.has('help') ? help(client) : undefined,
  ])
  const answer: WaitingAnswer = {}
  if (d) answer.details = d
  if (a) answer.approvals = a
  if (h) answer.help = h
  return answer
}

/** `?parts=details,help` to the parts it names (unknown names are dropped); null when none is left. */
export function readParts(raw: string | null): WaitingPart[] | null {
  const parts = (raw ?? '').split(',').map(p => p.trim()).filter((p): p is WaitingPart => (WAITING_PARTS as readonly string[]).includes(p))
  const unique = [...new Set(parts)]
  return unique.length ? unique : null
}
