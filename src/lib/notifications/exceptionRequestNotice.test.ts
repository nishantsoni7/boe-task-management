/**
 * 20271097000000: a PI sent below the 40% advance tells its approvers from the
 * database, not only from the salesperson's browser (PID-00042, 31 Dec 2026:
 * the browser's notice never arrived). The behaviour was rehearsed against the
 * linked database inside BEGIN…ROLLBACK; this pins what it promises.
 *
 * Run:
 *   npx tsx --test src/lib/notifications/exceptionRequestNotice.test.ts
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const sql = readFileSync('supabase/migrations/20271097000000_order_submission_exception_request_notice.sql', 'utf8')
const route = readFileSync('src/app/api/orders/submissions/notify/route.ts', 'utf8')

test('the notice is written with the request, and a take back asks nobody', () => {
  assert.match(sql, /after insert on public\.order_submission_activity/)
  assert.match(sql, /new\.action = 'advance_exception_requested' and not \(new\.metadata @> '\{"taken_back": true\}'\)/)
})

test('a failed notice never undoes the submission, and no client may run it', () => {
  assert.match(sql, /exception when others then\s+raise warning/)
  assert.match(sql, /revoke all on function public\.order_submission_exception_notify\(\) from public, anon, authenticated;/)
})

test('same type, people and record as the browser route, so its 2-minute rule skips the second one', () => {
  assert.match(sql, /users_with_module_permission\('orders', 'approve_advance_exception'\)/)
  assert.match(sql, /new\.actor_id, new\.submission_id, 'pi_exception_requested'/)
  assert.match(route, /p_action_key: 'approve_advance_exception'/)
  assert.match(route, /\.eq\('entity_id', submissionId\)\s*\.eq\('type', event\)/)
})
