/**
 * A senior's pod, read-only (piece 3c-A; mock-up board 9). Pure: the same two database reads the person's own month
 * uses, turned into one summary per junior.
 *
 * WHAT A SENIOR SEES OF A JUNIOR (default of 29 Nov 2026, change it with the owner, not here): progress and orders,
 * NOT the junior's rupee incentive. The target, what has been counted, the band, and each order with its value and
 * where it stands. Never the junior's earned, ready or not-final amounts, never their cap or per-order working.
 * Every shape below is a WHITELIST built field by field from the junior's month, so a field added to the month later
 * cannot reach a senior by accident.
 *
 * Who is a member is decided by the pod the SENIOR leads that month (config.pods, senior_id = the caller); a person
 * outside it is "not found", the same as a person who does not exist. The database already limits the rows (a senior's
 * reads cover themselves, their pod's juniors and the orders they were named on), so this is a second lock, not the first.
 */
import { buildMonthView, type ConfigPod, type HelpStatus, type IncentiveConfig, type MonthViewOk, type OrderState } from './monthView'
import type { IncentiveOrderFact } from './orderFacts'

export type UnavailableReason = 'not_on_scheme' | 'no_joining_date' | 'cannot_work_out'

export type PodOrderCounts = { total: number; needDetails: number; withApprover: number }

export type PodMemberRow =
  | {
      kind: 'ok'
      userId: string
      name: string | null
      tenureYear: number
      targetPaise: number
      targetUsedPaise: number
      targetMet: boolean
      salesPaise: number
      bandId: string
      orders: PodOrderCounts
    }
  | { kind: 'unavailable'; userId: string; name: string | null; reason: UnavailableReason }

export type PodBlock = { id: string; name: string; members: PodMemberRow[]; salesPaise: number }

export type PodOverview =
  | { kind: 'not_live'; month: string }
  | { kind: 'no_pod'; month: string }
  | {
      kind: 'ok'
      month: string
      pods: PodBlock[]
      /** Counted sales of every junior in the senior's pods. */
      salesPaise: number
      /** The credit the senior's confirmed help adds to their OWN target and band; null when their own month cannot be worked out. */
      creditsPaise: number | null
    }

export type MemberOrder = {
  orderId: string
  number: string | null
  client: string | null
  state: OrderState
  helpStatus: HelpStatus
  /** The value the incentive is worked out on: the same figure a senior sees on a help request. */
  valuePaise: number | null
}

export type MemberMonth =
  | {
      kind: 'ok'
      month: string
      person: { userId: string; name: string | null; role: 'senior' | 'junior'; tenureYear: number }
      target: { amountPaise: number; usedPaise: number; met: boolean }
      salesPaise: number
      band: { id: string; fromPaise: number; toPaise: number | null; next: { id: string; fromPaise: number; morePaise: number } | null }
      orders: MemberOrder[]
    }
  | { kind: 'unavailable'; month: string; userId: string; name: string | null; reason: UnavailableReason }

type Input = { me: string; month: string; config: IncentiveConfig; facts: IncentiveOrderFact[] }

/** The pods the caller LEADS this month (a person who can see every pod still has only their own here). */
function ownPods(config: IncentiveConfig, me: string): ConfigPod[] {
  return (config.pods ?? []).filter(p => p.senior_id === me)
}

const nameOf = (config: IncentiveConfig, id: string) => config.profiles.find(p => p.user_id === id)?.full_name ?? null

function unavailable(view: Exclude<ReturnType<typeof buildMonthView>, MonthViewOk>): UnavailableReason {
  if (view.kind === 'cannot_work_out') return view.reason === 'no_joining_date' ? 'no_joining_date' : 'cannot_work_out'
  return 'not_on_scheme'
}

export function countOrders(view: MonthViewOk): PodOrderCounts {
  const live = view.orders.filter(o => o.state !== 'cancelled')
  return {
    total: live.length,
    needDetails: live.filter(o => o.state === 'details_needed' || o.state === 'returned').length,
    withApprover: live.filter(o => o.noteStatus === 'submitted').length,
  }
}

function memberRow(input: Input, userId: string): PodMemberRow {
  const view = buildMonthView({ subjectId: userId, month: input.month, config: input.config, facts: input.facts })
  const name = nameOf(input.config, userId)
  if (view.kind !== 'ok') {
    // (not_live cannot happen here: the rules were checked first; unavailable() reads it as "not on the scheme" if it ever does.)
    return { kind: 'unavailable', userId, name, reason: unavailable(view) }
  }
  return {
    kind: 'ok',
    userId,
    name: view.person.name ?? name,
    tenureYear: view.person.tenureYear,
    targetPaise: view.target.amountPaise,
    targetUsedPaise: view.target.usedPaise,
    targetMet: view.target.met,
    salesPaise: view.salesPaise,
    bandId: view.band.id,
    orders: countOrders(view),
  }
}

export function buildPodOverview(input: Input): PodOverview {
  const { me, month, config } = input
  if (!config.rules) return { kind: 'not_live', month }
  const pods = ownPods(config, me)
  if (!pods.length) return { kind: 'no_pod', month }

  const blocks: PodBlock[] = pods.map(pod => {
    const members = pod.juniors.map(id => memberRow(input, id))
    const salesPaise = members.reduce((sum, m) => sum + (m.kind === 'ok' ? m.salesPaise : 0), 0)
    return { id: pod.id, name: pod.name, members, salesPaise }
  })

  const own = buildMonthView({ subjectId: me, month, config, facts: input.facts })
  return {
    kind: 'ok',
    month,
    pods: blocks,
    salesPaise: blocks.reduce((sum, b) => sum + b.salesPaise, 0),
    creditsPaise: own.kind === 'ok' ? own.credits.reduce((sum, c) => sum + c.creditPaise, 0) : null,
  }
}

/** One junior's month for their senior; null when the person is not in a pod this senior leads this month. */
export function buildMemberMonth(input: Input & { memberId: string }): MemberMonth | null {
  const { me, month, config, memberId } = input
  if (!config.rules) return null
  if (!ownPods(config, me).some(p => p.juniors.includes(memberId))) return null

  const view = buildMonthView({ subjectId: memberId, month, config, facts: input.facts })
  if (view.kind !== 'ok') {
    return { kind: 'unavailable', month, userId: memberId, name: nameOf(config, memberId), reason: unavailable(view) }
  }
  return {
    kind: 'ok',
    month,
    person: { userId: memberId, name: view.person.name, role: view.person.role, tenureYear: view.person.tenureYear },
    target: { amountPaise: view.target.amountPaise, usedPaise: view.target.usedPaise, met: view.target.met },
    salesPaise: view.salesPaise,
    band: {
      id: view.band.id,
      fromPaise: view.band.fromPaise,
      toPaise: view.band.toPaise,
      next: view.band.next ? { id: view.band.next.id, fromPaise: view.band.next.fromPaise, morePaise: view.band.next.morePaise } : null,
    },
    orders: view.orders
      .filter(o => o.state !== 'cancelled')
      .map(o => ({ orderId: o.orderId, number: o.number, client: o.client, state: o.state, helpStatus: o.helpStatus, valuePaise: o.netValuePaise })),
  }
}
