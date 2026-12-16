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
