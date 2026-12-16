/**
 * TAKE BACK A PI FROM SALES (20271030000000, owner 2026-12-16).
 *
 * The rule lives in submit_pi_for_review_internal; its behaviour was rehearsed
 * on the live database inside BEGIN…ROLLBACK (take back, then Approve PI &
 * Create Order). These pin the text so a later re-emit cannot drop it.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describeActivityEntries } from './submissionActivity'
import { ownerProductionReason } from './advanceRequirement'

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20271030000000_pi_take_back_from_sales.sql'), 'utf8')
  .replace(/\r\n/g, '\n')

describe('take back a returned PI', () => {
  test('only a returned PI, and only by an exception approver; everyone else still gets NOT_OWNER', () => {
    assert.ok(/if v_sub\.status = 'needs_changes'\s+and public\.actor_has_module_permission\('orders', 'approve_advance_exception'\) then\s+v_taken_back := true;\s+else\s+raise exception\s+'ORDER_SUBMISSION_ADVANCE_NOT_OWNER/.test(sql))
  })

  test('the exception is written pending, then approved by the same call with its decided basis', () => {
    const approve = sql.slice(sql.indexOf('if v_taken_back then\n      update public.order_submissions'))
    assert.ok(approve.startsWith('if v_taken_back then'), 'second statement present')
    for (const col of ["advance_exception_status = 'approved'", 'advance_exception_decided_by = v_actor',
      'advance_exception_decided_grand_total     = v_sub.grand_total', 'advance_exception_decided_verified        = v_verified']) {
      assert.ok(approve.includes(col), col)
    }
    assert.ok(sql.includes("'exception_taken_back', v_taken_back and not v_keep"))
  })

  test('the trail marks the submit as taken back', () => {
    const [entry] = describeActivityEntries([
      { id: '1', action: 'submitted', actor_id: 'a', note: null, created_at: '2026-12-16T10:00:00Z', metadata: { taken_back: true } },
    ], new Map([['a', 'Nishant']]), () => 'now')
    assert.equal(entry.label, 'Taken back from Sales')
    const [plain] = describeActivityEntries([
      { id: '2', action: 'submitted', actor_id: 'a', note: null, created_at: '2026-12-16T10:00:00Z', metadata: {} },
    ], new Map(), () => 'now')
    assert.equal(plain.label, 'Submitted for approval')
  })
})

// 20271032000000 (owner, 2026-12-16): the same door on a DRAFT, for the owner account only.
const draftSql = readFileSync(join(process.cwd(), 'supabase/migrations/20271032000000_pi_draft_without_payment.sql'), 'utf8')
  .replace(/\r\n/g, '\n')

describe('owner submits a draft PI without payment', () => {
  test('a draft by the owner account, whoever made it; a returned PI keeps its rule; everyone else still gets NOT_OWNER', () => {
    assert.ok(/if v_sub\.status = 'draft' and public\.is_orders_owner\(\) then\s+v_taken_back := true;\s+elsif not \(v_sub\.created_by = v_actor or v_sub\.submitted_by = v_actor\) then\s+if v_sub\.status = 'needs_changes'\s+and public\.actor_has_module_permission\('orders', 'approve_advance_exception'\) then\s+v_taken_back := true;\s+else\s+raise exception\s+'ORDER_SUBMISSION_ADVANCE_NOT_OWNER/.test(draftSql))
  })

  test('only the rule changed: the rest of the function is the 20271030000000 text', () => {
    const body = (s: string) => s.slice(s.indexOf('create or replace function'), s.indexOf('-- The replacement kept'))
    const before = body(sql).split('    if not (v_sub.created_by = v_actor or v_sub.submitted_by = v_actor) then')
    const after = body(draftSql).split(/    -- 20271032000000[\s\S]*?    elsif not \(v_sub\.created_by = v_actor or v_sub\.submitted_by = v_actor\) then/)
    assert.equal(before.length, 2)
    assert.deepEqual(after, before)
  })

  test('the trail says Submitted without payment for a draft', () => {
    const [entry] = describeActivityEntries([
      { id: '1', action: 'submitted', actor_id: 'a', note: null, created_at: '2026-12-16T10:00:00Z', metadata: { taken_back: true, resubmitted: false } },
    ], new Map([['a', 'Nishant']]), () => 'now')
    assert.equal(entry.label, 'Submitted without payment')
  })
})

describe('Approve PI & Create Order clears production for the owner\'s own exception', () => {
  const own = { advance_exception_status: 'approved', advance_exception_requested_by: 'me', advance_exception_decided_by: 'me', advance_exception_reason: 'Sample order' }
  test('owner asked and approved: the PI reason is used', () => {
    assert.equal(ownerProductionReason(own, 'me', true), 'Sample order')
  })
  test('anything else waits for the Order-level approval', () => {
    assert.equal(ownerProductionReason(own, 'me', false), null, 'not the owner account')
    assert.equal(ownerProductionReason({ ...own, advance_exception_requested_by: 'sales' }, 'me', true), null, 'a salesperson asked')
    assert.equal(ownerProductionReason({ ...own, advance_exception_status: 'pending' }, 'me', true), null)
    assert.equal(ownerProductionReason({ ...own, advance_exception_reason: 'short' }, 'me', true), null, 'under 10 characters')
    assert.equal(ownerProductionReason(own, null, true), null)
  })
  test('the page calls the Order-level door after a new Order only', () => {
    const page = readFileSync(join(process.cwd(), 'src/app/orders/drafts/[submissionId]/page.tsx'), 'utf8')
    assert.ok(/if \(outcome && !outcome\.alreadyApproved && productionReason\) \{\s+await supabase\.rpc\('approve_order_advance_exception', \{ p_order_id: outcome\.orderId, p_reason: productionReason \}\)/.test(page))
  })
})
