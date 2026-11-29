/**
 * What the reader of BOE One's Orders hands back, one row per Order of a sales month
 * (the database function public.incentive_order_facts, migration 20270831000100).
 *
 * These are SOURCE FACTS, not an answer: the engine turns them into an incentive. Money is integer
 * paise (bigint in the database, so PostgREST may send it as a number or a string for very large
 * values; callers convert once at the edge). Dates are 'YYYY-MM-DD', the month 'YYYY-MM'.
 *
 * The column list below is pinned to the SQL by a test, so a column added on one side fails the
 * build until it is added on the other.
 */

export type IncentiveNoteStatus = 'draft' | 'submitted' | 'approved' | 'returned'

/** none = declared no commission; known = an amount worked out; incomplete = said yes but no figure; unknown = never declared. */
export type IncentiveCommissionState = 'none' | 'known' | 'incomplete' | 'unknown'

export type IncentiveOrderFact = {
  order_id: string
  /** The Orders display number (e.g. "0524"). */
  order_number: string | null
  client_name: string | null
  salesperson_id: string | null
  salesperson_name: string | null
  /** The Order's own status: running, on_hold, ready_for_dispatch, dispatched or cancelled. */
  status: string
  /** The Orders "Product Value" (products minus discount); null when the Order carries no value. */
  product_value_paise: number | null
  /** Middleman commission, already worked out (an amount, or a percentage of a named PI figure). 0 unless 'known'. */
  commission_paise: number
  commission_state: IncentiveCommissionState
  short_payment_paise: number
  /** Earliest Finance-confirmed payment to the Order; null when none is on record. */
  first_advance_date: string | null
  /** 'payment' when the month comes from a confirmed payment, 'confirm_date' when it falls back to the Order's date. */
  advance_source: 'payment' | 'confirm_date' | null
  confirm_date: string | null
  sales_month: string
  lead_source: string | null
  /** Repeat client: the note's correction when there is one, otherwise lead source = repeat customer. */
  is_repeat: boolean
  client_kind: string | null
  client_repeat: 'new' | 'repeat' | null
  note_status: IncentiveNoteStatus | null
  assisted_by: string | null
  assist_requested_at: string | null
  decision_note: string | null
  /** Date of the last dispatched lot; null for Orders with no dispatch record (the payout layer decides the fallback). */
  dispatched_on: string | null
  order_created_at: string
}

/** Every column of the reader, in the order the SQL returns them. */
export const INCENTIVE_ORDER_FACT_COLUMNS = [
  'order_id', 'order_number', 'client_name', 'salesperson_id', 'salesperson_name', 'status',
  'product_value_paise', 'commission_paise', 'commission_state', 'short_payment_paise',
  'first_advance_date', 'advance_source', 'confirm_date', 'sales_month', 'lead_source', 'is_repeat',
  'client_kind', 'client_repeat', 'note_status', 'assisted_by', 'assist_requested_at', 'decision_note',
  'dispatched_on', 'order_created_at',
] as const satisfies readonly (keyof IncentiveOrderFact)[]

// Compile-time proof that no key of IncentiveOrderFact is missing from the list above.
type MissingColumns = Exclude<keyof IncentiveOrderFact, (typeof INCENTIVE_ORDER_FACT_COLUMNS)[number]>
const _noMissingColumns: [MissingColumns] extends [never] ? true : never = true
void _noMissingColumns

/**
 * The client type id the engine's rules use: the kind and "new" or "repeat" joined by an underscore
 * (kind "x" and a repeat client is "x_repeat"). null until a kind has been entered. This is the same
 * composition the approval step checks against the rules (incentive_order_note_decide).
 */
export function clientTypeIdFor(fact: Pick<IncentiveOrderFact, 'client_kind' | 'is_repeat'>): string | null {
  return fact.client_kind ? `${fact.client_kind}_${fact.is_repeat ? 'repeat' : 'new'}` : null
}
