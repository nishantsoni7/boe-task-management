/**
 * The server side of the approver's and the helping senior's screens. Everything runs AS THE SIGNED-IN PERSON through
 * the database doors (which read auth.uid()); nothing here widens who may do what. Kept apart from the route files so a
 * test can hand it a fake client.
 */
import { mapIncentiveError, readMonth, type Failure, type RpcClient } from './api'
import { buildApprovalRow, flagsFor, toQueueRow, type ApprovalRow, type QueueRow } from './approvalsView'

type Fail = { ok: false; failure: Failure }

export async function readQueue(client: RpcClient): Promise<{ ok: true; rows: QueueRow[] } | Fail> {
  const { data, error } = await client.rpc('incentive_approval_queue')
  if (error) return { ok: false, failure: mapIncentiveError(error) }
  return { ok: true, rows: ((data ?? []) as Record<string, unknown>[]).map(toQueueRow) }
}

/** The queue with each note's flags and effect. One read of the month's rules and orders per month present (a few at most). */
export async function loadApprovals(client: RpcClient): Promise<{ ok: true; rows: ApprovalRow[] } | Fail> {
  const queue = await readQueue(client)
  if (!queue.ok) return queue
  const months = [...new Set(queue.rows.map(r => r.live_sales_month).filter((m): m is string => !!m))]
  const reads = await Promise.all(months.map(async m => [m, await readMonth(client, m)] as const))
  const byMonth = new Map(reads)
  const rows = queue.rows.map(row => {
    const read = row.live_sales_month ? byMonth.get(row.live_sales_month) : undefined
    return buildApprovalRow(row, read && read.ok ? read.config : null, read && read.ok ? read.facts : [])
  })
  return { ok: true, rows }
}

export type Adjust = { clientKind?: string; clientRepeat?: 'new' | 'repeat'; shortPaymentPaise?: number; shortPaymentNote?: string | null }

export type DecideInput = { approve: boolean; note?: string; adjust?: Adjust }

const MAX_PAISE = 10_000_000_000_00 // a hundred crore rupees: a typo guard, not a business rule

/** What the approver changed, validated; null when nothing changed. */
export function cleanAdjust(row: QueueRow, adjust: Adjust | undefined): { adjust: Adjust | null; error: string | null } {
  if (!adjust) return { adjust: null, error: null }
  const out: Adjust = {}
  if (adjust.clientKind !== undefined && adjust.clientKind !== row.client_kind) {
    if (!/^[a-z0-9_]{1,40}$/.test(adjust.clientKind)) return { adjust: null, error: 'That client kind is not valid.' }
    out.clientKind = adjust.clientKind
  }
  if (adjust.clientRepeat !== undefined && adjust.clientRepeat !== row.client_repeat) {
    if (adjust.clientRepeat !== 'new' && adjust.clientRepeat !== 'repeat') return { adjust: null, error: 'Choose new or repeat.' }
    out.clientRepeat = adjust.clientRepeat
  }
  if (adjust.shortPaymentPaise !== undefined && adjust.shortPaymentPaise !== row.short_payment_paise) {
    if (!Number.isInteger(adjust.shortPaymentPaise) || adjust.shortPaymentPaise < 0 || adjust.shortPaymentPaise > MAX_PAISE) {
      return { adjust: null, error: 'Short payment must be a whole number of paise, zero or more.' }
    }
    out.shortPaymentPaise = adjust.shortPaymentPaise
  }
  if (adjust.shortPaymentNote !== undefined && (adjust.shortPaymentNote ?? null) !== (row.short_payment_note ?? null)) {
    if ((adjust.shortPaymentNote ?? '').length > 300) return { adjust: null, error: 'Keep the short-payment note under 300 characters.' }
    out.shortPaymentNote = adjust.shortPaymentNote ?? null
  }
  return { adjust: Object.keys(out).length ? out : null, error: null }
}

export type Decided = { ok: true; status: string } | Fail

/** Approve (after any correction) or return one note. The doors do the checking; this carries the request. */
export async function decideOrder(client: RpcClient, orderId: string, input: DecideInput): Promise<Decided> {
  if (input.approve) {
    const queue = await readQueue(client)
    if (!queue.ok) return queue
    const row = queue.rows.find(r => r.order_id === orderId)
    if (!row) return { ok: false, failure: { status: 404, code: 'NOT_FOUND', message: 'That note is not waiting for you.' } }
    const cleaned = cleanAdjust(row, input.adjust)
    if (cleaned.error) return { ok: false, failure: { status: 422, code: 'REFUSED', message: cleaned.error } }
    if (cleaned.adjust) {
      // The approver may correct a submitted note without changing where it stands; the door keeps its status.
      const saved = await client.rpc('incentive_order_note_save', {
        p_order_id: orderId,
        p_client_kind: cleaned.adjust.clientKind ?? row.client_kind,
        p_client_repeat: cleaned.adjust.clientRepeat ?? row.client_repeat,
        p_short_payment_paise: cleaned.adjust.shortPaymentPaise ?? row.short_payment_paise,
        p_short_payment_note: cleaned.adjust.shortPaymentNote !== undefined ? cleaned.adjust.shortPaymentNote : row.short_payment_note,
        p_assisted_by: row.assisted_by,
        p_submit: false,
      })
      if (saved.error) return { ok: false, failure: mapIncentiveError(saved.error) }
    }
  }
  const { data, error } = await client.rpc('incentive_order_note_decide', {
    p_order_id: orderId, p_approve: input.approve, p_note: input.note?.trim() || null,
  })
  if (error) return { ok: false, failure: mapIncentiveError(error) }
  return { ok: true, status: String(data) }
}

export type CleanResult = { orderId: string; ok: boolean; message: string | null }

/**
 * "Approve all clean": the server decides which rows are clean, NOW, from the queue it reads itself. A request for an
 * order that is no longer clean (or no longer waiting) is skipped and said so, never approved.
 */
export async function approveClean(client: RpcClient, orderIds: string[]): Promise<{ ok: true; results: CleanResult[] } | Fail> {
  const queue = await readQueue(client)
  if (!queue.ok) return queue
  const clean = new Map(queue.rows.filter(r => flagsFor(r).length === 0).map(r => [r.order_id, r]))
  const results: CleanResult[] = []
  for (const id of [...new Set(orderIds)]) {
    if (!clean.has(id)) { results.push({ orderId: id, ok: false, message: 'No longer clean or no longer waiting, so it was not approved.' }); continue }
    const { error } = await client.rpc('incentive_order_note_decide', { p_order_id: id, p_approve: true, p_note: null })
    results.push({ orderId: id, ok: !error, message: error ? mapIncentiveError(error).message : null })
  }
  return { ok: true, results }
}

// ── the helping senior ──────────────────────────────────────────────────────────────────────────
export type HelpRequest = {
  order_id: string
  order_number: string | null
  client_name: string | null
  salesperson_name: string | null
  note_status: string
  order_value_paise: number | null
  requested_at: string | null
  submitted_at: string | null
}
export type HelpAnswered = {
  order_id: string
  order_number: string | null
  client_name: string | null
  salesperson_name: string | null
  note_status: string
  response: 'confirmed' | 'declined'
  responded_at: string
}
export type HelpRead = { is_senior: boolean; requests: HelpRequest[]; answered: HelpAnswered[] }

export async function readHelp(client: RpcClient): Promise<{ ok: true; help: HelpRead } | Fail> {
  const { data, error } = await client.rpc('incentive_help_requests')
  if (error) return { ok: false, failure: mapIncentiveError(error) }
  const raw = (data ?? {}) as Partial<HelpRead>
  const requests = ((raw.requests ?? []) as HelpRequest[]).map(r => ({ ...r, order_value_paise: r.order_value_paise == null ? null : Number(r.order_value_paise) }))
  return { ok: true, help: { is_senior: raw.is_senior === true, requests, answered: (raw.answered ?? []) as HelpAnswered[] } }
}

export async function answerHelp(client: RpcClient, orderId: string, confirm: boolean): Promise<{ ok: true; response: string } | Fail> {
  const { data, error } = await client.rpc('incentive_assist_respond', { p_order_id: orderId, p_confirm: confirm })
  if (error) return { ok: false, failure: mapIncentiveError(error) }
  return { ok: true, response: String(data) }
}
