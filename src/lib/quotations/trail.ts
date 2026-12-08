// THE PROGRESS TRAIL (owner, 2026-12-08): where a quotation the client confirmed stands on its way to an aligned Order.
//
// Quotation → PI draft → In review → Order confirmed → Aligned. One read (quotation_trails, 20271002000000) and one set
// of words, shown on the lead, the quotation and the Converted list, so the salesperson knows the next step without
// opening Order Management. The trail is information only: what a person may open is decided by Orders' own rules.

import type { SupabaseClient } from '@supabase/supabase-js'

/** One row of quotation_trails: a quotation that has a PI. */
export type TrailRow = {
  quotation_id: string
  lead_id: string | null
  quote_no: string
  pi_reference: string | null
  /** order_submissions.status: draft, submitted, needs_changes, rejected, approved. */
  pi_status: string
  /** The Order's number, once the PI is approved. */
  order_number: string | null
  order_cancelled: boolean
  aligned: boolean
}

export type TrailState = 'done' | 'now' | 'todo' | 'stopped'
export type TrailTone = 'warn' | 'info' | 'good' | 'alert'
export type TrailStep = { key: 'quotation' | 'pi_draft' | 'review' | 'order' | 'aligned'; label: string; state: TrailState }
export type Trail = {
  steps: TrailStep[]
  /** One sentence: where it stands and what happens next. */
  now: string
  /** The same in a few words, for a card. */
  short: string
  tone: TrailTone
}

const LABELS: [TrailStep['key'], string][] = [
  ['quotation', 'Quotation'], ['pi_draft', 'PI draft'], ['review', 'In review'], ['order', 'Order confirmed'], ['aligned', 'Aligned'],
]

/**
 * Steps before `at` are done, `at` takes `state`, the rest are still to do. `at` past the end: all done. While the Order
 * waits for Operations the last step reads "To be aligned": a current step named "Aligned" would say it already is.
 */
const steps = (at: number, state: TrailState): TrailStep[] =>
  LABELS.map(([key, label], i) => ({
    key, label: key === 'aligned' && i === at && state === 'now' ? 'To be aligned' : label, state: i < at ? 'done' : i === at ? state : 'todo',
  }))

export function buildTrail(r: TrailRow): Trail {
  const pi = r.pi_reference ? `PI ${r.pi_reference}` : 'The PI'
  const order = r.order_number ? `Order ${r.order_number}` : 'The Order'
  switch (r.pi_status) {
    case 'submitted':
      return { steps: steps(2, 'now'), tone: 'info', short: 'In review', now: `${pi} is with management for approval.` }
    case 'needs_changes':
      return { steps: steps(1, 'now'), tone: 'alert', short: 'PI returned for changes', now: `${pi} was returned for changes. Open it, correct it and submit it again.` }
    case 'rejected':
      return { steps: steps(2, 'stopped'), tone: 'alert', short: 'PI rejected', now: `${pi} was rejected.` }
    case 'approved':
      if (r.order_cancelled) return { steps: steps(3, 'stopped'), tone: 'alert', short: `${order} cancelled`, now: `${order} was cancelled.` }
      if (r.aligned) return { steps: steps(5, 'done'), tone: 'good', short: `${order} · aligned`, now: `${order} is confirmed and aligned with Operations.` }
      return { steps: steps(4, 'now'), tone: 'info', short: `${order} · not aligned yet`, now: `${order} is confirmed. Operations has not aligned it yet.` }
    default:
      return { steps: steps(1, 'now'), tone: 'warn', short: 'PI draft · not submitted', now: `${pi} is a draft, not submitted yet. Open it and submit it for approval.` }
  }
}

const isRow = (x: unknown): x is TrailRow =>
  !!x && typeof x === 'object' && typeof (x as TrailRow).quotation_id === 'string' && typeof (x as TrailRow).pi_status === 'string'

/**
 * The trails of these leads and quotations, newest PI first. The trail is an extra on screens that work without it, so a
 * database that does not have the function yet, or a read that fails, answers no trail instead of an error.
 */
export async function fetchTrails(supabase: SupabaseClient, leads: readonly string[], quotations: readonly string[]): Promise<TrailRow[]> {
  if (leads.length === 0 && quotations.length === 0) return []
  const { data, error } = await supabase.rpc('quotation_trails', { p_leads: [...leads], p_quotations: [...quotations] })
  return error || !Array.isArray(data) ? [] : data.filter(isRow)
}

/** The newest trail of each lead (a lead can have more than one confirmed quotation). */
export function trailByLead(rows: readonly TrailRow[]): Map<string, TrailRow> {
  const out = new Map<string, TrailRow>()
  for (const r of rows) if (r.lead_id && !out.has(r.lead_id)) out.set(r.lead_id, r)
  return out
}
