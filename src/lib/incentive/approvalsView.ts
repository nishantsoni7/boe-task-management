/**
 * What the approver sees for each note waiting for them: the facts from `incentive_approval_queue`, the flags that
 * say what to look at, whether the row is CLEAN (no flag at all), and what approving would do. Pure.
 *
 * FLAGS come in two strengths. A "block" is something the database would refuse at approval anyway (no value, a
 * commission without a figure, a client type the rules do not have, help not yet answered): the row cannot be
 * approved until it is sorted out. A "look" is something worth a second glance but not wrong (a commission never
 * answered, a value taken before discount, a new/repeat choice that disagrees with the client's order history).
 * "Approve all clean" takes ONLY rows with no flag of either kind.
 */
import { buildMonthView, kindsFromRules, type IncentiveConfig, type MonthViewOk } from './monthView'
import type { IncentiveOrderFact } from './orderFacts'

export type QueueRow = {
  order_id: string
  order_number: string | null
  client_name: string | null
  salesperson_id: string | null
  salesperson_name: string | null
  order_status: string
  order_value_paise: number | null
  value_basis: 'pi_subtotal' | 'order_product_value'
  value_flag: 'no_value' | 'commission_incomplete' | 'commission_unknown' | null
  product_value_paise: number | null
  commission_paise: number | null
  commission_state: 'none' | 'known' | 'incomplete' | 'unknown' | null
  short_payment_paise: number
  short_payment_note: string | null
  client_kind: string | null
  client_repeat: 'new' | 'repeat' | null
  resolved_repeat: 'new' | 'repeat'
  lead_source: string | null
  kind_known: boolean | null
  assisted_by: string | null
  assisted_by_name: string | null
  assist_response: 'confirmed' | 'declined' | null
  submitted_at: string | null
  first_advance_date: string | null
  advance_source: 'payment' | 'confirm_date' | null
  live_sales_month: string | null
  earlier_orders_same_client: number
  source_submission_id: string | null
}

export type FlagCode =
  | 'no_value' | 'commission_incomplete' | 'kind_unknown' | 'no_rules' | 'help_waiting' | 'no_month'
  | 'commission_unknown' | 'value_before_discount' | 'repeat_mismatch' | 'help_declined' | 'no_payment'

export type Flag = { code: FlagCode; level: 'block' | 'look'; text: string }

export type Effect = {
  /** The salesperson's figure for this order if approved as it stands (null: it earns nothing yet). */
  salesperson: { name: string | null; amountPaise: number | null } | null
  /** The senior's credit and band with this order's confirmed help, and without it. */
  helper: { name: string | null; creditPaise: number; bandWith: string; bandWithout: string } | null
}

export type ApprovalRow = QueueRow & {
  flags: Flag[]
  clean: boolean
  /** Rows with a "block" flag cannot be approved yet. */
  blocked: boolean
  effect: Effect | null
  kinds: { id: string; label: string; description: string | null }[]
}

/** Numbers can arrive from PostgREST/jsonb as strings; convert once. */
export function toQueueRow(raw: Record<string, unknown>): QueueRow {
  const n = (v: unknown): number | null => (v == null ? null : Number(v))
  const r = raw as unknown as QueueRow
  return {
    ...r,
    order_value_paise: n(raw.order_value_paise),
    product_value_paise: n(raw.product_value_paise),
    commission_paise: n(raw.commission_paise),
    short_payment_paise: Number(raw.short_payment_paise ?? 0),
    earlier_orders_same_client: Number(raw.earlier_orders_same_client ?? 0),
  }
}

export function flagsFor(row: QueueRow): Flag[] {
  const flags: Flag[] = []
  const kind = row.client_kind ? `${row.client_kind.replace(/_/g, ' ')} ${row.client_repeat ?? row.resolved_repeat}` : 'this client type'
  if (row.value_flag === 'no_value') flags.push({ code: 'no_value', level: 'block', text: 'The order has no product value yet.' })
  if (row.value_flag === 'commission_incomplete') flags.push({ code: 'commission_incomplete', level: 'block', text: 'The PI says there is a middleman commission but gives no figure. Complete it first.' })
  if (!row.live_sales_month) flags.push({ code: 'no_month', level: 'block', text: 'The order has no confirmed payment and no confirm date, so its month is unknown.' })
  else if (row.kind_known === null) flags.push({ code: 'no_rules', level: 'block', text: `No rules are in force for ${row.live_sales_month} yet.` })
  else if (row.kind_known === false) flags.push({ code: 'kind_unknown', level: 'block', text: `The rules for ${row.live_sales_month} have no client type "${kind}". Change the kind, or return it.` })
  if (row.assisted_by && row.assist_response === null) {
    flags.push({ code: 'help_waiting', level: 'block', text: `Waiting for ${row.assisted_by_name ?? 'the senior'} to say whether they helped.` })
  }
  if (row.value_flag === 'commission_unknown') flags.push({ code: 'commission_unknown', level: 'look', text: 'The PI never answered the middleman commission question, so none was taken off.' })
  if (row.value_basis === 'order_product_value') flags.push({ code: 'value_before_discount', level: 'look', text: 'The value is the order’s own product value, which is before any discount. Check it against the PI.' })
  const earlier = row.earlier_orders_same_client
  if (row.client_repeat === 'new' && earlier > 0) {
    flags.push({ code: 'repeat_mismatch', level: 'look', text: `Chose New, but ${earlier} earlier ${earlier === 1 ? 'order carries' : 'orders carry'} this client’s name.` })
  } else if (row.client_repeat === 'repeat' && earlier === 0) {
    flags.push({ code: 'repeat_mismatch', level: 'look', text: 'Chose Repeat, but no earlier order carries this client’s name.' })
  }
  if (row.assisted_by && row.assist_response === 'declined') {
    flags.push({ code: 'help_declined', level: 'look', text: `${row.assisted_by_name ?? 'The senior'} said they did not help, so the order counts as unassisted.` })
  }
  if (row.advance_source === 'confirm_date') flags.push({ code: 'no_payment', level: 'look', text: 'No payment is confirmed yet: it counts by the order’s confirm date.' })
  return flags
}

/** What approving does, for this one note: the salesperson's figure and, when help is confirmed, the senior's credit and band. */
export function effectFor(row: QueueRow, config: IncentiveConfig, facts: IncentiveOrderFact[]): Effect | null {
  const month = row.live_sales_month
  if (!month || !row.salesperson_id || !row.client_kind) return null
  const mine = buildMonthView({ subjectId: row.salesperson_id, month, config, facts })
  const line = mine.kind === 'ok' ? mine.orders.find(o => o.orderId === row.order_id) : undefined
  const salesperson = { name: row.salesperson_name, amountPaise: line?.amountPaise ?? null }

  let helper: Effect['helper'] = null
  if (row.assisted_by && row.assist_response === 'confirmed') {
    const withHelp = buildMonthView({ subjectId: row.assisted_by, month, config, facts })
    const without = buildMonthView({
      subjectId: row.assisted_by, month, config,
      facts: facts.map(f => (f.order_id === row.order_id ? { ...f, assist_response: null, assist_responded_at: null } : f)),
    })
    if (withHelp.kind === 'ok' && without.kind === 'ok') {
      const credit = (withHelp as MonthViewOk).credits.find(c => c.orderId === row.order_id)
      helper = { name: row.assisted_by_name, creditPaise: credit?.creditPaise ?? 0, bandWith: withHelp.band.id, bandWithout: without.band.id }
    }
  }
  return { salesperson, helper }
}

/** The finished row: flags, clean or not, the effect, and the client kinds the month's rules know (for correcting it). */
export function buildApprovalRow(row: QueueRow, config: IncentiveConfig | null, facts: IncentiveOrderFact[]): ApprovalRow {
  const flags = flagsFor(row)
  return {
    ...row,
    flags,
    clean: flags.length === 0,
    blocked: flags.some(f => f.level === 'block'),
    effect: config ? effectFor(row, config, facts) : null,
    kinds: config?.rules ? kindsFromRules(config.rules.payload) : [],
  }
}
