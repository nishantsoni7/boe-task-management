/**
 * The server side of the Incentives screens: reading through the database doors AS THE SIGNED-IN PERSON, and
 * turning refusals into plain answers. The doors decide who may do what (they read auth.uid()); nothing here
 * widens that. Kept apart from the route files so a test can hand it a fake client.
 */
import { buildMonthView, type IncentiveConfig, type MonthView, type MonthViewOk } from './monthView'
import type { IncentiveOrderFact } from './orderFacts'

export type RpcError = { message: string; code?: string | null }
export type RpcClient = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>
}

export { MONTH_RE } from './format'

export type Failure = { status: number; code: string; message: string }

/** The sentence after "INCENTIVE_X:" in a database refusal (these are written for people). */
function sentence(message: string): string {
  return message.replace(/^[A-Z_]+:\s*/, '').trim()
}

/** A database refusal as an HTTP answer. Anything we do not recognise is a plain 500 that leaks nothing. */
export function mapIncentiveError(error: RpcError): Failure {
  const m = error.message ?? ''
  if (/INCENTIVE_UNAUTHENTICATED/.test(m) || error.code === '28000') {
    return { status: 401, code: 'UNAUTHENTICATED', message: 'Please sign in again.' }
  }
  if (/INCENTIVE_FORBIDDEN/.test(m)) {
    // "incentives.view is required" is for the log, not for a salesperson: say it in words.
    return { status: 403, code: 'FORBIDDEN', message: 'You do not have access to My Role & Pay yet. Please ask the administrator.' }
  }
  if (/INCENTIVE_(NOT_YOUR_ORDER|OWN_SALE|SHORT_PAYMENT_APPROVER_ONLY|ASSIST_OWN)/.test(m) || error.code === '42501') {
    return { status: 403, code: 'FORBIDDEN', message: sentence(m) || 'You do not have permission to do this.' }
  }
  if (/INCENTIVE_[A-Z_]*NOT_FOUND/.test(m) || error.code === 'P0002') {
    return { status: 404, code: 'NOT_FOUND', message: sentence(m) || 'That order was not found.' }
  }
  if (/^INCENTIVE_/.test(m) || error.code === '22023') {
    return { status: 422, code: 'REFUSED', message: sentence(m) || 'That could not be saved.' }
  }
  return { status: 500, code: 'FAILED', message: 'Something went wrong. Please try again.' }
}

const num = (v: unknown): number | null => (v == null ? null : Number(v))

/** PostgREST may send a bigint as a number or a string; convert once, here. */
export function toFact(row: Record<string, unknown>): IncentiveOrderFact {
  const r = row as unknown as IncentiveOrderFact
  return {
    ...r,
    order_value_paise: num(row.order_value_paise),
    product_value_paise: num(row.product_value_paise),
    commission_paise: num(row.commission_paise),
    short_payment_paise: Number(row.short_payment_paise ?? 0),
  }
}

export type MonthRead =
  | { ok: true; config: IncentiveConfig; facts: IncentiveOrderFact[] }
  | { ok: false; failure: Failure }

/** The two reads a month needs, as the signed-in person. */
export async function readMonth(client: RpcClient, month: string): Promise<MonthRead> {
  const [config, facts] = await Promise.all([
    client.rpc('incentive_config_read', { p_month: month }),
    client.rpc('incentive_order_facts', { p_month: month }),
  ])
  const error = config.error ?? facts.error
  if (error) return { ok: false, failure: mapIncentiveError(error) }
  return {
    ok: true,
    config: config.data as IncentiveConfig,
    facts: ((facts.data ?? []) as Record<string, unknown>[]).map(toFact),
  }
}

export type MonthAnswer = { ok: true; view: MonthView } | { ok: false; failure: Failure }

/** A person's own month. The subject is ALWAYS the signed-in person: there is no parameter to ask for somebody else's. */
export async function loadMonthView(client: RpcClient, userId: string, month: string): Promise<MonthAnswer> {
  const read = await readMonth(client, month)
  if (!read.ok) return read
  return { ok: true, view: buildMonthView({ subjectId: userId, month, config: read.config, facts: read.facts }) }
}

// ── "what would I earn?" ────────────────────────────────────────────────────────────────────────
export type PreviewChoice = { clientKind: string; clientRepeat: 'new' | 'repeat'; helpedBySenior: boolean }

export type PreviewAnswer = {
  /** What the order would earn with the senior's help, and without it, in paise; null when it cannot be worked out. */
  withHelpPaise: number | null
  withoutHelpPaise: number | null
}

/** Re-run the month with this order's details replaced by the choice. Nothing is saved. */
export function previewChoice(input: {
  subjectId: string
  month: string
  config: IncentiveConfig
  facts: IncentiveOrderFact[]
  orderId: string
  choice: PreviewChoice
  /** The senior to pretend was named: the person's own pod senior (any id works for the arithmetic). */
  seniorId: string | null
}): PreviewAnswer {
  const run = (helped: boolean): number | null => {
    const facts = input.facts.map(f =>
      f.order_id !== input.orderId
        ? f
        : {
            ...f,
            client_kind: input.choice.clientKind,
            client_repeat: input.choice.clientRepeat,
            is_repeat: input.choice.clientRepeat === 'repeat',
            assisted_by: helped ? input.seniorId : null,
            // "With help" means the help CONFIRMED: only then does it change anything.
            assist_response: helped ? ('confirmed' as const) : null,
            assist_responded_at: helped ? new Date(0).toISOString() : null,
            note_status: 'draft' as const,
          },
    )
    const view = buildMonthView({ subjectId: input.subjectId, month: input.month, config: input.config, facts })
    if (view.kind !== 'ok') return null
    const line = (view as MonthViewOk).orders.find(o => o.orderId === input.orderId)
    return line?.working ? line.working.incentivePaise : null
  }
  return { withHelpPaise: input.seniorId ? run(true) : null, withoutHelpPaise: run(false) }
}
