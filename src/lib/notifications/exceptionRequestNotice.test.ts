/**
 * 20271097000000 and 20271099000000: PI alerts are written by the database with
 * the action, not only by the browser after it (PID-00042, 31 Dec 2026: the
 * browser's alert never arrived). The behaviour was rehearsed against the linked
 * database inside BEGIN…ROLLBACK; this pins what the migration promises.
 *
 * Run:
 *   npx tsx --test src/lib/notifications/exceptionRequestNotice.test.ts
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const sql = readFileSync('supabase/migrations/20271099000000_order_submission_activity_notices.sql', 'utf8')
const route = readFileSync('src/app/api/orders/submissions/notify/route.ts', 'utf8')

/** Activity action → the notice it writes. */
const NOTICES = {
  advance_exception_requested: 'pi_exception_requested',
  advance_exception_approved: 'pi_exception_approved',
  advance_exception_rejected: 'pi_exception_rejected',
  correction_requested: 'pi_correction_requested',
  correction_resolved: 'pi_correction_resolved',
  correction_rejected: 'pi_correction_rejected',
  pi_revision_proposed: 'pi_revision_proposed',
  pi_revision_rejected: 'pi_revision_rejected',
}
const branch = (action: string) => {
  const from = sql.indexOf(`new.action = '${action}' then`)
  assert.ok(from > 0, action)
  return sql.slice(from, sql.indexOf('els', from + 30))
}

test('every PI action writes its notice, in the words the browser route uses', () => {
  for (const [action, type] of Object.entries(NOTICES)) {
    const body = branch(action)
    assert.match(body, new RegExp(`v_type\\s+:= '${type}'`), action)
    const title = /format\('([^']+)', v_client\)/.exec(body)?.[1].replace('%%', '%')
    assert.ok(title && route.includes(title.replace('%s', '${clientName}')), `${action}: ${title}`)
  }
})

test('a take back asks nobody, and an approver’s own revision is not sent to the approvers', () => {
  assert.match(branch('advance_exception_requested'), /taken_back": true\}' then return null/)
  assert.match(branch('pi_revision_proposed'), /user_holds_permission\(new\.actor_id, 'orders', 'approve_order'\), false\) then return null/)
})

test('an approved revision is left to the approving routes, which know the new prices', () => {
  assert.doesNotMatch(sql, /new\.action = 'pi_revision_approved'/)
  for (const file of ['src/app/api/orders/pi-revisions/approve/route.ts', 'src/app/api/orders/pi-edits/route.ts']) {
    assert.match(readFileSync(file, 'utf8'), /await tellRevisionApproved\(req, submissionId\)/, file)
  }
})

test('a failed notice never undoes the action, no client may run it, and the old pair is gone', () => {
  assert.match(sql, /exception when others then\s+raise warning/)
  assert.match(sql, /revoke all on function public\.order_submission_activity_notify\(\) from public, anon, authenticated;/)
  assert.match(sql, /drop trigger if exists order_submission_activity_exception_notify/)
  assert.match(sql, /drop function if exists public\.order_submission_exception_notify\(\)/)
})

test('same record and type as the browser route, so its 2-minute rule skips the second one', () => {
  assert.match(sql, /order_notify_users\(v_users, new\.actor_id, new\.submission_id, v_type, v_title, v_client\)/)
  assert.match(route, /\.eq\('entity_id', submissionId\)\s*\.eq\('type', event\)/)
})
