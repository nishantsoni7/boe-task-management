// Review passbook and month report (20271001000000): where each review's credit went, and the month table.
// Made-up people and ids only; the shapes are the function's real answer.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  creditTrails,
  monthOptions,
  monthTable,
  parsePassbook,
  passbookLines,
  type LedgerRow,
  type Passbook,
  type PassbookReview,
} from './passbook'

const SQL = readFileSync(join(process.cwd(), 'supabase/migrations/20271001000000_customer_review_passbook.sql'), 'utf8')

const A = 'emp-a'
const B = 'emp-b'
const SEP = 'period-sep'
const OCT = 'period-oct'

const review = (id: string, over: Partial<PassbookReview> = {}): PassbookReview => ({
  id, ref: `CR-${id}`, employee_id: A, review_type: 'text', published_on: '2026-09-01',
  submitted_at: '2026-09-10T05:00:00Z', status: 'approved', deleted_at: null,
  hold_started_at: null, hold_check_count: 0, hold_next_check_at: null,
  credits_awarded: 1, rejection_reason: null, approved_at: '2026-09-12T05:00:00Z', rejected_at: null, ...over,
})
let n = 0
const tx = (over: Partial<LedgerRow> & Pick<LedgerRow, 'transaction_type' | 'credits' | 'created_at'>): LedgerRow => ({
  id: `tx-${++n}`, employee_id: A, source_type: null, source_id: null, payroll_period_id: null, ...over,
})
const reward = (reviewId: string, credits: number, at: string, employee = A) =>
  tx({ transaction_type: 'review_reward', credits, created_at: at, source_type: 'customer_review_custom_submission', source_id: reviewId, employee_id: employee })
const salary = (credits: number, at: string, period: string, employee = A) =>
  tx({ transaction_type: 'redemption', credits: -credits, created_at: at, source_type: 'payroll_redemption', payroll_period_id: period, employee_id: employee })
const takeBack = (of: LedgerRow, at: string) =>
  tx({ transaction_type: 'reversal', credits: -of.credits, created_at: at, source_type: 'boe_credit_transaction', source_id: of.id, employee_id: of.employee_id })

const book = (reviews: PassbookReview[], ledger: LedgerRow[]): Passbook => ({
  scope: 'all',
  people: [{ id: A, name: 'Asha' }, { id: B, name: 'Bharat' }],
  reviews, ledger,
  periods: [{ id: SEP, month: 9, year: 2026 }, { id: OCT, month: 10, year: 2026 }],
})
const where = (pb: Passbook) => Object.fromEntries(passbookLines(pb).map(l => [l.review.id, l.where]))

describe('where a credit went', () => {
  test('a salary spends the oldest credits first, and what is left stays in the wallet', () => {
    const r1 = reward('r1', 1, '2026-09-12T05:00:00Z')
    const r2 = reward('r2', 1.5, '2026-09-20T05:00:00Z')
    const r3 = reward('r3', 1, '2026-10-02T05:00:00Z')
    const pb = book([review('r1'), review('r2'), review('r3', { submitted_at: '2026-10-01T05:00:00Z', approved_at: '2026-10-02T05:00:00Z' })],
      [r1, r2, r3, salary(2, '2026-10-06T05:00:00Z', SEP)])
    assert.deepEqual(where(pb), {
      r1: 'September 2026 salary',
      r2: '1 credit: September 2026 salary · 0.5 credits: In wallet',
      r3: 'In wallet',
    })
  })

  test('a credit taken back while unspent is simply taken back', () => {
    const r1 = reward('r1', 1, '2026-09-12T05:00:00Z')
    assert.equal(where(book([review('r1', { status: 'rejected' })], [r1, takeBack(r1, '2026-09-15T05:00:00Z')])).r1, 'Taken back')
  })

  test('a credit taken back after it was paid is covered by the wallet first, then by the next credit', () => {
    const r1 = reward('r1', 1.5, '2026-09-12T05:00:00Z')
    const r2 = reward('r2', 1, '2026-09-20T05:00:00Z')
    const r3 = reward('r3', 1, '2026-10-20T05:00:00Z')
    const ledger = [r1, r2, salary(1.5, '2026-10-06T05:00:00Z', SEP), takeBack(r1, '2026-10-06T06:00:00Z'), r3]
    const { owed } = creditTrails(ledger)
    assert.equal(owed.get(A), 0)
    assert.deepEqual(where(book([review('r1', { status: 'rejected' }), review('r2'), review('r3')], ledger)), {
      r1: '1.5 credits: September 2026 salary · 1.5 credits: Taken back after it was paid, covered by other credits',
      r2: 'Used to cover a take-back',
      r3: '0.5 credits: Used to cover a take-back · 0.5 credits: In wallet',
    })
  })

  test('a salary application undone and redone in the same moment spends the same credits again', () => {
    const r1 = reward('r1', 1, '2026-09-12T05:00:00Z')
    const r2 = reward('r2', 1.5, '2026-10-12T05:00:00Z')
    const first = salary(1, '2026-10-20T05:00:00Z', OCT)
    const undo = tx({ transaction_type: 'reversal', credits: 1, created_at: '2026-10-20T06:00:00Z', source_type: 'boe_credit_transaction', source_id: first.id, payroll_period_id: OCT })
    const redo = salary(2.5, '2026-10-20T06:00:00Z', OCT)
    assert.deepEqual(where(book([review('r1'), review('r2')], [r1, r2, first, redo, undo])), {
      r1: 'October 2026 salary',
      r2: 'October 2026 salary',
    })
  })

  test('a review with no credit says where it stands, On hold included', () => {
    const pb = book([
      review('p', { status: 'pending_verification', credits_awarded: null, approved_at: null }),
      review('h', { status: 'pending_verification', credits_awarded: null, approved_at: null, hold_started_at: '2026-09-11T05:00:00Z', hold_check_count: 1, hold_next_check_at: '2026-09-14T05:00:00Z' }),
      review('x', { status: 'rejected', credits_awarded: null, approved_at: null }),
      review('d', { deleted_at: '2026-09-13T05:00:00Z' }),
    ], [])
    assert.deepEqual(where(pb), { p: 'Waiting for approval', h: 'On hold: waiting for Google', x: 'Rejected · no credit', d: 'Deleted' })
    assert.deepEqual(passbookLines(pb).map(l => l.statusLabel), ['Pending Approval', 'On hold: waiting for Google', 'Rejected', 'Deleted'])
  })
})

describe('the month table', () => {
  // r1 sent 30 Sep IST, approved 2 Oct, paid in the September salary; r2 sent and approved in October, in the wallet.
  const r1 = reward('r1', 1, '2026-10-02T05:00:00Z')
  const r2 = reward('r2', 1.5, '2026-10-15T05:00:00Z')
  const rb = reward('rb', 1, '2026-10-03T05:00:00Z', B)
  const pb = book([
    review('r1', { submitted_at: '2026-09-30T17:00:00Z', approved_at: '2026-10-02T05:00:00Z' }),
    review('r2', { submitted_at: '2026-10-14T05:00:00Z', approved_at: '2026-10-15T05:00:00Z' }),
    review('rb', { employee_id: B, submitted_at: '2026-10-01T05:00:00Z', approved_at: '2026-10-03T05:00:00Z' }),
    review('h', { submitted_at: '2026-10-20T05:00:00Z', status: 'pending_verification', approved_at: null, credits_awarded: null, hold_started_at: '2026-10-21T05:00:00Z', hold_check_count: 1, hold_next_check_at: '2026-10-24T05:00:00Z' }),
  ], [r1, rb, salary(1, '2026-10-06T05:00:00Z', SEP), salary(1, '2026-10-06T05:00:00Z', SEP, B), r2])
  const lines = passbookLines(pb)

  test('sent: the IST month of sending (30 Sep 22:30 IST is September)', () => {
    assert.deepEqual(monthOptions(lines, 'sent'), ['2026-10', '2026-09'])
    const oct = monthTable(lines, 'sent', '2026-10', pb.periods)
    assert.deepEqual(oct.rows.map(r => [r.name, r.reviews, r.onHold, r.approved, r.earned, r.paid, r.inWallet]), [
      ['Asha', 2, 1, 1, 1.5, 0, 1.5],
      ['Bharat', 1, 0, 1, 1, 1, 0],
    ])
    assert.equal(oct.total.reviews, 3)
  })

  test('approved: the month of approval', () => {
    const oct = monthTable(lines, 'approved', '2026-10', pb.periods)
    assert.equal(oct.total.reviews, 3)
    assert.equal(oct.total.earned, 3.5)
  })

  test('salary: the reviews a payroll month paid, and only what that month took', () => {
    assert.deepEqual(monthOptions(lines, 'salary'), ['2026-09'])
    const sep = monthTable(lines, 'salary', '2026-09', pb.periods)
    assert.deepEqual(sep.rows.map(r => [r.name, r.reviews, r.paid]), [['Asha', 1, 1], ['Bharat', 1, 1]])
    assert.equal(sep.total.paid, 2)
  })
})

describe('the function', () => {
  test('a shape this screen does not understand is refused', () => {
    assert.equal(parsePassbook(null), null)
    assert.equal(parsePassbook({ scope: 'everyone', people: [], reviews: [], ledger: [], periods: [] }), null)
    assert.equal(parsePassbook({ scope: 'self', people: [], reviews: [{ id: 'x' }], ledger: [], periods: [] }), null)
    assert.ok(parsePassbook({ scope: 'self', people: [], reviews: [], ledger: [], periods: [] }))
  })

  test('reviewers see everyone, others only themselves; read only; not for anon', () => {
    assert.ok(SQL.includes("public.resolve_permission(v_uid, 'customer_review_requests', 'verify')"))
    assert.ok(SQL.includes("CUSTOMER_REVIEW_PASSBOOK_UNAUTHORIZED: You can see only your own reviews"))
    assert.ok(SQL.includes('v_scope := array[v_uid];'))
    assert.match(SQL, /returns jsonb\s+language plpgsql\s+stable\s+security definer\s+set search_path = public, pg_temp/)
    assert.ok(SQL.includes('revoke execute on function public.customer_review_passbook(uuid) from public, anon;'))
    assert.equal(/\b(insert into|update public\.|delete from|alter table|create table|create policy)\b/i.test(SQL), false, 'it writes nothing')
  })
})
