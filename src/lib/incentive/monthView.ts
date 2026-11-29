/**
 * From the database reads to what a salesperson's screen shows: the ONE place that turns
 * `incentive_config_read` + `incentive_order_facts` into an engine input and the engine's answer into
 * a view. Pure (no database, no clock, no network), so every rule here is a plain test.
 *
 * The rule table is used here and NEVER sent on: the view carries only the person's own figures.
 *
 * WHAT COUNTS FOR WHAT (owner, 29 Nov 2026)
 *   - An order whose details are APPROVED is priced and final.
 *   - An order that is submitted, or a draft that already names a client kind, is priced but "not final".
 *   - An order with no client kind yet, or one the approver returned, is NOT priced: it still counts for the
 *     person's target and band (it is a sale), it earns nothing yet. It is priced at 0% with a stand-in client
 *     type that only ever exists inside this function.
 *   - An order the engine cannot take (no value, no date, a stage the rules do not know) is left out and said
 *     so, never guessed at; the month is still worked out from the rest.
 */
import { calculateMonth, IncentiveInputError } from './engine'
import { clientTypeIdFor, type IncentiveCommissionState, type IncentiveOrderFact } from './orderFacts'
import type { EngineCredit, EngineEmployee, EngineOrder, IncentiveRules, LineResult } from './types'

/** The stand-in client type for an order that is not priced yet (0%). Lives only inside a copy of the rules. */
export const UNPRICED_TYPE = '__unpriced'

// ── what the two database reads return (the parts used here) ────────────────────────────────────
export type ConfigProfile = {
  user_id: string
  full_name: string | null
  employee_code: string | null
  role: 'senior' | 'junior'
  joining_date: string | null
  exit_date: string | null
  structure_override: string | null
  is_active: boolean
}

export type ConfigCustomTarget = {
  id: string
  user_id: string
  amount_paise: number
  from_month: string
  to_month: string | null
}

/** Optional wording for the client kinds, kept in the rule data (real kinds and words stay out of git). */
export type ClientKindWords = Record<string, { label?: string; description?: string }>

export type RulesPayload = IncentiveRules & { clientKinds?: ClientKindWords }

export type ConfigPod = {
  id: string
  name: string
  senior_id: string
  effective_from: string
  effective_to: string | null
  juniors: string[]
}

export type IncentiveConfig = {
  month: string
  all_people: boolean
  /** false = the rules are a slice (a plain viewer): fine for this person's own month. */
  rules_complete: boolean
  rules: { id: string; effective_from: string; payload: RulesPayload } | null
  profiles: ConfigProfile[]
  custom_targets: ConfigCustomTarget[]
  pods: ConfigPod[]
}

// ── the view ─────────────────────────────────────────────────────────────────────────────────────
/** Where an order stands for its salesperson. */
export type OrderState =
  | 'details_needed' // no client kind yet: counts for band and target, earns nothing
  | 'returned' //       the approver sent it back: same
  | 'not_final' //      priced, waiting for approval
  | 'coming' //         approved, not shipped
  | 'ready' //          approved and shipped
  | 'cancelled'
  | 'no_incentive' //   approved but this stage earns nothing
  | 'needs_checking' // left out of the month: see `problem`

export type HelpStatus = 'none' | 'waiting' | 'confirmed' | 'declined'

/** Where the senior's help stands on a fact: nobody named, named but not answered, confirmed, or declined. */
export function helpStatusOf(f: Pick<IncentiveOrderFact, 'assisted_by' | 'assist_response'>): HelpStatus {
  if (f.assisted_by == null) return 'none'
  return f.assist_response ?? 'waiting'
}

export type OrderProblem = 'no_value' | 'no_date' | 'stage_unknown' | 'commission_incomplete'

export type OrderView = {
  orderId: string
  number: string | null
  client: string | null
  status: string
  state: OrderState
  problem: OrderProblem | null
  noteStatus: IncentiveOrderFact['note_status']
  decisionNote: string | null
  clientKind: string | null
  clientRepeat: 'new' | 'repeat' | null
  /** A senior is NAMED as the helper (whatever their answer). */
  helpedBySenior: boolean
  /** The senior's answer: help counts for pay and credit ONLY when confirmed. */
  helpStatus: HelpStatus
  /** The value the incentive is worked out on (product value minus commission, minus short payment), in paise. */
  netValuePaise: number | null
  /** Product value and commission: only when the reader returned them (the person may read the commission). */
  productValuePaise: number | null
  commissionPaise: number | null
  commissionState: IncentiveCommissionState | null
  shortPaymentPaise: number
  valueBasis: IncentiveOrderFact['value_basis']
  salesMonth: string
  monthDrift: boolean
  /** The engine's working for this order; null for an order left out. */
  working: {
    included: boolean
    absorbedPaise: number
    eligiblePaise: number
    pctBp: number
    uncappedPaise: number
    capPaise: number
    capApplied: boolean
    multiplierBp: number
    incentivePaise: number
  } | null
  /** The figure to show: the incentive for a priced order, null when it earns nothing yet. */
  amountPaise: number | null
  firstAdvanceDate: string | null
}

export type CreditView = {
  orderId: string
  number: string | null
  client: string | null
  salespersonName: string | null
  noteFinal: boolean
  /** The credit counted towards the senior's target and band, in paise. */
  creditPaise: number
}

export type BandView = {
  id: string
  fromPaise: number
  toPaise: number | null
  /** The next band up, with what it would take: null in the top band. */
  next: { id: string; fromPaise: number; morePaise: number; capPaise: number | null } | null
}

export type MonthViewOk = {
  kind: 'ok'
  month: string
  person: { userId: string; name: string | null; role: 'senior' | 'junior'; tenureYear: number }
  target: { amountPaise: number; usedPaise: number; met: boolean }
  /** Sales counted this month (all included orders and credits), and the band they put the person in. */
  salesPaise: number
  band: BandView
  capPaise: number
  totals: { readyPaise: number; comingPaise: number; notFinalPaise: number }
  orders: OrderView[]
  credits: CreditView[]
  needsYou: { orderId: string; number: string | null; client: string | null; reason: 'details_needed' | 'returned'; note: string | null }[]
  kinds: { id: string; label: string; description: string | null }[]
  /** The senior of the pod this person belongs to this month, who may be named as the helper (the name is filled in by the route). */
  podSenior: { userId: string; name: string | null } | null
  ruleVersion: { id: string; effectiveFrom: string }
}

export type MonthView =
  | { kind: 'not_live'; month: string }
  | { kind: 'not_on_scheme'; month: string }
  | { kind: 'cannot_work_out'; month: string; reason: 'no_joining_date' | 'engine'; message: string }
  | MonthViewOk

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────
/** "retail" -> "Retail", "big_buyer" -> "Big buyer": the fallback when the rules carry no wording. */
export function humaniseKind(id: string): string {
  const spaced = id.replace(/_/g, ' ').trim()
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : id
}

/** The client kinds the rules know, from their client type ids (kind + '_new' / '_repeat'). */
export function kindsFromRules(rules: RulesPayload): { id: string; label: string; description: string | null }[] {
  const ids = new Set<string>()
  for (const type of Object.keys(rules.clientTypePctBp)) {
    if (type === UNPRICED_TYPE) continue
    const m = /^(.+)_(new|repeat)$/.exec(type)
    if (m) ids.add(m[1])
  }
  return [...ids].sort().map(id => ({
    id,
    label: rules.clientKinds?.[id]?.label ?? humaniseKind(id),
    description: rules.clientKinds?.[id]?.description ?? null,
  }))
}

/** The date the engine counts the order's month from: it must fall in the order's own (possibly fixed) month. */
function engineDate(f: IncentiveOrderFact): string | null {
  const live = f.first_advance_date ?? f.confirm_date
  if (live && live.slice(0, 7) === f.sales_month) return live
  // An approved order stays in its FIXED month even if its live date has moved: use the first of that month.
  return f.sales_month ? `${f.sales_month}-01` : null
}

type Prepared = {
  fact: IncentiveOrderFact
  priced: boolean
  final: boolean
  problem: OrderProblem | null
  netValue: number
}

/** Whether (and how) the order is priced, and whether the engine can take it at all. */
function prepare(f: IncentiveOrderFact, rules: RulesPayload): Prepared {
  const kindOk = f.client_kind != null && rules.clientTypePctBp[clientTypeIdFor(f) ?? ''] !== undefined
  const final = f.note_status === 'approved'
  const priced = kindOk && (final || f.note_status === 'submitted' || f.note_status === 'draft')
  let problem: OrderProblem | null = null
  if (f.order_value_paise == null) problem = f.value_flag === 'commission_incomplete' ? 'commission_incomplete' : 'no_value'
  else if (!engineDate(f)) problem = 'no_date'
  else if (!rules.stages[f.status]) problem = 'stage_unknown'
  const net = f.order_value_paise == null ? 0 : Math.max(0, f.order_value_paise - f.short_payment_paise)
  return { fact: f, priced, final, problem, netValue: net }
}

function stateOf(p: Prepared, line: LineResult | undefined): OrderState {
  if (p.problem) return 'needs_checking'
  if (line && !line.included) return 'cancelled'
  if (p.fact.note_status === 'returned') return 'returned'
  if (!p.priced) return 'details_needed'
  if (!p.final) return 'not_final'
  if (line?.status === 'realised') return 'ready'
  if (line?.status === 'unrealised') return 'coming'
  return 'no_incentive'
}

// ── the builder ─────────────────────────────────────────────────────────────────────────────────
export function buildMonthView(input: {
  subjectId: string
  month: string
  config: IncentiveConfig
  facts: IncentiveOrderFact[]
}): MonthView {
  const { subjectId, month, config, facts } = input
  if (!config.rules) return { kind: 'not_live', month }
  const profile = config.profiles.find(p => p.user_id === subjectId && p.is_active)
  if (!profile) return { kind: 'not_on_scheme', month }
  if (!profile.joining_date) {
    return {
      kind: 'cannot_work_out', month, reason: 'no_joining_date',
      message: 'Your joining date is not on file yet, so your target and band cannot be worked out. Ask the administrator to add it.',
    }
  }

  const rules = config.rules.payload
  const engineRules: IncentiveRules = { ...rules, clientTypePctBp: { ...rules.clientTypePctBp, [UNPRICED_TYPE]: 0 } }
  const employee: EngineEmployee = {
    joiningDate: profile.joining_date,
    structureOverride: profile.structure_override,
    customTargets: config.custom_targets
      .filter(t => t.user_id === subjectId)
      .map(t => ({ amountPaise: t.amount_paise, fromMonth: t.from_month, toMonth: t.to_month })),
  }

  const own = facts.filter(f => f.salesperson_id === subjectId).map(f => prepare(f, rules))
  // A senior's credit exists only for help they CONFIRMED.
  const helped = facts.filter(f => f.assisted_by === subjectId && f.salesperson_id !== subjectId && f.assist_response === 'confirmed')

  const engineOrders: EngineOrder[] = own
    .filter(p => !p.problem)
    .map(p => ({
      id: p.fact.order_id,
      clientTypeId: p.priced ? (clientTypeIdFor(p.fact) as string) : UNPRICED_TYPE,
      netValue: p.netValue,
      firstAdvanceDate: engineDate(p.fact) as string,
      createdAt: p.fact.order_created_at,
      stage: p.fact.status,
      // The reduced share applies only once the senior has confirmed; a waiting or declined help is ignored.
      isAssisted: p.priced && p.fact.assisted_by != null && p.fact.assist_response === 'confirmed',
    }))

  // A senior's credit follows the parent order; an order that cannot be taken gives no credit.
  const creditSources = helped.map(f => prepare(f, rules)).filter(p => !p.problem)
  const engineCredits: EngineCredit[] = creditSources.map(p => ({
    id: `credit-${p.fact.order_id}`,
    parentOrderId: p.fact.order_id,
    parentNetValue: p.netValue,
    parentClientTypeId: p.priced ? (clientTypeIdFor(p.fact) as string) : UNPRICED_TYPE,
    parentStage: p.fact.status,
    firstAdvanceDate: engineDate(p.fact) as string,
    createdAt: p.fact.order_created_at,
  }))

  let result: ReturnType<typeof calculateMonth>
  try {
    result = calculateMonth({ employee, salesMonth: month, orders: engineOrders, credits: engineCredits, rules: engineRules })
  } catch (e) {
    if (e instanceof IncentiveInputError) {
      return {
        kind: 'cannot_work_out', month, reason: 'engine',
        message: 'Your month cannot be worked out yet because of a gap in the rules. Please tell the administrator.',
      }
    }
    throw e
  }

  const lineById = new Map(result.lines.map(l => [l.id, l]))
  const orders: OrderView[] = own.map(p => {
    const f = p.fact
    const line = lineById.get(f.order_id)
    const state = stateOf(p, line)
    const earns = state === 'ready' || state === 'coming' || state === 'not_final'
    return {
      orderId: f.order_id,
      number: f.order_number,
      client: f.client_name,
      status: f.status,
      state,
      problem: p.problem,
      noteStatus: f.note_status,
      decisionNote: f.decision_note,
      clientKind: f.client_kind,
      clientRepeat: f.client_repeat,
      helpedBySenior: f.assisted_by != null,
      helpStatus: helpStatusOf(f),
      netValuePaise: f.order_value_paise == null ? null : p.netValue,
      productValuePaise: f.product_value_paise,
      commissionPaise: f.commission_paise,
      commissionState: f.commission_state,
      shortPaymentPaise: f.short_payment_paise,
      valueBasis: f.value_basis,
      salesMonth: f.sales_month,
      monthDrift: f.month_drift,
      working: line
        ? {
            included: line.included, absorbedPaise: line.absorbed, eligiblePaise: line.eligible, pctBp: line.pctBp,
            uncappedPaise: line.uncapped, capPaise: line.cap, capApplied: line.capApplied,
            multiplierBp: line.multiplierBp, incentivePaise: line.incentive,
          }
        : null,
      amountPaise: earns && line ? line.incentive : null,
      firstAdvanceDate: f.first_advance_date ?? f.confirm_date,
    }
  })

  const sum = (state: OrderState) => orders.filter(o => o.state === state).reduce((s, o) => s + (o.amountPaise ?? 0), 0)

  const bands = rules.bands
  const at = bands.findIndex(b => b.id === result.bandId)
  const band = bands[at]
  const nextBand = at >= 0 ? bands[at + 1] : undefined
  const bandView: BandView = {
    id: band.id, fromPaise: band.minPaise, toPaise: band.maxPaise,
    next: nextBand
      ? {
          id: nextBand.id,
          fromPaise: nextBand.minPaise,
          morePaise: Math.max(0, nextBand.minPaise - result.totalNet),
          capPaise: rules.caps[result.structureId]?.[result.tenureYear]?.[nextBand.id] ?? null,
        }
      : null,
  }

  return {
    kind: 'ok',
    month,
    person: { userId: subjectId, name: profile.full_name, role: profile.role, tenureYear: result.tenureYear },
    target: { amountPaise: result.target, usedPaise: result.targetAchieved, met: result.targetMet },
    salesPaise: result.totalNet,
    band: bandView,
    capPaise: result.cap,
    totals: { readyPaise: sum('ready'), comingPaise: sum('coming'), notFinalPaise: sum('not_final') },
    orders,
    credits: creditSources.map(p => ({
      orderId: p.fact.order_id,
      number: p.fact.order_number,
      client: p.fact.client_name,
      salespersonName: p.fact.salesperson_name,
      noteFinal: p.final,
      creditPaise: lineById.get(`credit-${p.fact.order_id}`)?.netValue ?? 0,
    })),
    needsYou: orders
      .filter(o => o.state === 'details_needed' || o.state === 'returned')
      .map(o => ({
        orderId: o.orderId, number: o.number, client: o.client,
        reason: o.state as 'details_needed' | 'returned', note: o.state === 'returned' ? o.decisionNote : null,
      })),
    kinds: kindsFromRules(rules),
    podSenior: (() => {
      const pod = (config.pods ?? []).find(p => p.juniors.includes(subjectId))
      return pod ? { userId: pod.senior_id, name: config.profiles.find(p => p.user_id === pod.senior_id)?.full_name ?? null } : null
    })(),
    ruleVersion: { id: config.rules.id, effectiveFrom: config.rules.effective_from },
  }
}
