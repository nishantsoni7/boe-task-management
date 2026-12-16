// ── Add payment: "Already in the bank" ───────────────────────────────────────
//
// Owner, 15 Dec 2026: a client's transfer often reaches the bank long before its
// PI exists, and sits there as a "Not identified" payment or as a bank credit
// nobody recorded. From Add payment on the PI, Sales search for it and put it on
// the PI in one step. It always lands as Waiting for Finance: a verifier
// confirms the match before it counts, even when Finance had verified the money
// earlier as Not identified.
//
// Both calls are database doors (20271021000000): find_bank_money (at most 20
// rows, needs a name, an amount or a UTR) and claim_bank_money. On a Confirmed
// Order (owner, 16 Dec 2026; 20271023000000): find_order_bank_money and
// claim_order_bank_money, the same search and checks. This file
// decides nothing; it formats, and it turns every refusal into a fixed sentence
// so no database text reaches the screen.

import { formatMoney, paymentModeLabel } from '@/lib/finance/piPaymentView'
import { formatShortDate } from '@/lib/finance/availableMoney'

/** One row of find_bank_money. */
export type BankMoneyRow = {
  /** credit: a bank credit nobody recorded. payment: a Not identified payment. */
  kind: 'credit' | 'payment'
  id: string
  payment_date: string
  amount: string | number
  /** hdfc / hdfc_sec for a credit; the payment's mode for a payment. */
  account: string | null
  /** The bank's own payer text; null for a payment typed in without a credit. */
  payer: string | null
  utr: string | null
  payment_number: string | null
  status: string | null
  verified: boolean
}

type RpcClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string } | null }>
}

/** Where the money goes: the PI page or the Order page. */
export type BankMoneyPlace = 'PI' | 'Order'

/** Words a bank cuts or never prints; a name made only of these finds nothing. */
const COMPANY_WORDS = new Set(['pvt', 'private', 'ltd', 'limited', 'llp', 'the', 'and', 'co', 'company', 'india', 'ms', 'mr', 'mrs', 'pvtltd'])

/**
 * Where the search starts: the first real word of the PI's client name, so
 * "Isprout Business Centres Pvt Ltd" looks for "Isprout" (a bank prints the
 * name cut short, so the whole name would miss it).
 */
export function bankMoneyStartQuery(clientName: string | null | undefined): string {
  for (const word of (clientName ?? '').split(/[^\p{L}\p{N}]+/u)) {
    if (word.length >= 2 && !COMPANY_WORDS.has(word.toLowerCase())) return word
  }
  return ''
}

/** What the search needs before it is worth asking. */
export function canSearchBankMoney(query: string): boolean {
  return query.trim().replace(/[,₹\s]/g, '').length >= 2
}

async function search(client: RpcClient, fn: string, target: Record<string, string>, query: string): Promise<BankMoneyRow[] | null> {
  if (!canSearchBankMoney(query)) return []
  const { data, error } = await client.rpc(fn, { ...target, p_query: query.trim() })
  if (error || !Array.isArray(data)) return null
  return data as BankMoneyRow[]
}

/** The rows, or null when the search itself failed (the panel says so). */
export function searchBankMoney(client: RpcClient, submissionId: string, query: string): Promise<BankMoneyRow[] | null> {
  return search(client, 'find_bank_money', { p_submission_id: submissionId }, query)
}

/** The same search, on a Confirmed Order. */
export function searchOrderBankMoney(client: RpcClient, orderId: string, query: string): Promise<BankMoneyRow[] | null> {
  return search(client, 'find_order_bank_money', { p_order_id: orderId }, query)
}

export type ClaimBankMoneyResult =
  | { ok: true; paymentId: string; paymentNumber: string; requestNumber: string | null; amount: string; kind: 'credit' | 'payment'; wasVerified: boolean }
  | { ok: false; message: string }

const CLAIM_REFUSALS: [string, string][] = [
  ['BANK_MONEY_PICK_ONE',             'Pick one payment from the list.'],
  ['ORDER_SUBMISSION_NOT_FOUND',      'This PI no longer exists.'],
  ['BANK_LINE_ALREADY_LINKED',        'Someone has just put this money on a payment. Search again.'],
  ['BANK_MONEY_ALREADY_USED',         'Someone has just put this money on a PI or Order. Search again.'],
  ['BANK_MONEY_ALREADY_IDENTIFIED',   'Finance has just tied this payment to a client. Search again.'],
  ['BANK_PAYMENT_POSSIBLE_DUPLICATE', 'This client already has a payment of this amount recorded around that date. Ask Finance to match it to this credit instead.'],
  ['BANK_PAYMENT_DUPLICATE',          'This bank reference is already on another payment. Ask Finance about it.'],
  ['BANK_LINE_NOT_AVAILABLE',         'This money cannot be used here. Ask Finance about it.'],
  ['PAYMENT_REJECTED',                'Finance rejected this payment, so it cannot be used.'],
  ['PAYMENT_NOT_FOUND',               'This payment no longer exists. Search again.'],
  ['ORDER_SUBMISSION_REJECTED',       'This PI is closed, so it cannot receive a payment.'],
  ['ORDER_SUBMISSION_CONVERTED',      'This PI is now an Order. Add the payment on the Order instead.'],
  ['ORDER_SUBMISSION_DELETION_CLAIMED', 'This PI is reserved for deletion and cannot receive a payment.'],
  ['ORDER_SUBMISSION_NO_CLIENT',      'This PI has no client name yet, so money cannot be put on it.'],
  ['PI_PAYMENT_NOT_PERMITTED',        'You do not have permission to add a payment to this PI.'],
  ['ORDER_NOT_FOUND',                 'This Order no longer exists.'],
  ['ALLOCATION_TARGET_NOT_ACTIVE',    'This Order is cancelled, so it cannot receive a payment.'],
  ['PAYMENT_LOCKED_BY_CASH_HANDOVER', 'This payment is in a cash handover and cannot be moved right now.'],
]

export function bankMoneyErrorMessage(raw: string | null | undefined, place: BankMoneyPlace = 'PI'): string {
  const message = (raw ?? '').trim()
  for (const [code, friendly] of CLAIM_REFUSALS) {
    if (message.includes(code)) return place === 'Order' ? friendly.replace(/this PI\b/g, 'this Order') : friendly
  }
  return `Could not put this money on the ${place}. Please try again.`
}

async function claim(
  client: RpcClient, fn: string, target: Record<string, string>, place: BankMoneyPlace, row: Pick<BankMoneyRow, 'kind' | 'id'>,
): Promise<ClaimBankMoneyResult> {
  const { data, error } = await client.rpc(fn, {
    ...target,
    p_payment_id:    row.kind === 'payment' ? row.id : null,
    p_line_id:       row.kind === 'credit' ? row.id : null,
  })
  if (error) return { ok: false, message: bankMoneyErrorMessage(error.message ?? null, place) }
  const r = (data ?? {}) as { payment_request_id?: string; payment_number?: string; request_number?: string; amount?: string | number; kind?: string; was_verified?: boolean }
  return {
    ok: true,
    paymentId: r.payment_request_id ?? '',
    paymentNumber: r.payment_number ?? r.request_number ?? 'The payment',
    requestNumber: r.request_number ?? null,
    amount: formatMoney(r.amount ?? 0),
    kind: r.kind === 'credit' ? 'credit' : 'payment',
    wasVerified: r.was_verified === true,
  }
}

/** Puts the picked money on the PI. */
export function claimBankMoney(client: RpcClient, submissionId: string, row: Pick<BankMoneyRow, 'kind' | 'id'>): Promise<ClaimBankMoneyResult> {
  return claim(client, 'claim_bank_money', { p_submission_id: submissionId }, 'PI', row)
}

/** Puts the picked money on a Confirmed Order. */
export function claimOrderBankMoney(client: RpcClient, orderId: string, row: Pick<BankMoneyRow, 'kind' | 'id'>): Promise<ClaimBankMoneyResult> {
  return claim(client, 'claim_order_bank_money', { p_order_id: orderId }, 'Order', row)
}

const ACCOUNT_LABEL: Record<string, string> = { hdfc: 'HDFC PRI', hdfc_sec: 'HDFC SEC' }

/** The words one row is drawn with, in the order the row shows them. */
export function describeBankMoneyRow(row: BankMoneyRow): {
  date: string
  payer: string
  account: string
  utr: string | null
  amount: string
  tag: string
} {
  const payer = (row.payer ?? '').replace(/\s+/g, ' ').trim()
  return {
    date: formatShortDate(row.payment_date),
    payer: payer || 'No bank details recorded',
    account: row.account ? (ACCOUNT_LABEL[row.account] ?? paymentModeLabel(row.account)) : '—',
    utr: row.utr?.trim() || null,
    amount: formatMoney(row.amount),
    tag: row.kind === 'credit'
      ? 'Bank credit, not recorded yet'
      : `Not identified payment ${row.payment_number ?? ''}`.trim(),
  }
}

/** What the confirm line under the picked row says. */
export function bankMoneyConfirmText(row: BankMoneyRow, place: BankMoneyPlace = 'PI'): string {
  const d = describeBankMoneyRow(row)
  const base = `${d.amount} from ${d.date} (${d.account}) goes on this ${place} as Waiting for Finance. Finance confirms it is this client’s money before it counts.`
  return row.kind === 'payment' && row.verified
    ? `${base} Finance had verified it as Not identified, so it goes back to them.`
    : base
}

/** The page's notice once the money is on the PI. */
export function bankMoneyClaimedNotice(result: Extract<ClaimBankMoneyResult, { ok: true }>, place: BankMoneyPlace = 'PI'): string {
  return `${result.paymentNumber} (${result.amount}) is now on this ${place}. It counts once Finance confirms it.`
}
