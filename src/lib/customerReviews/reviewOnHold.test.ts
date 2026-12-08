// Review Workflow: On hold + notices (20270930000000). The pure rules the screens draw from, and the
// migration's promises that the screens rely on.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  HOLD_RECHECK_DAYS,
  HOLD_SUGGEST_REJECT_DAYS,
  ON_HOLD_META,
  daysOnHold,
  holdCheckDue,
  holdSummary,
  holdSuggestsReject,
  isOnHold,
  submissionStatusMeta,
} from './customSubmissions'
import { REVIEW_NOTIFICATION_TYPES } from '../notifications'

const SQL = readFileSync(join(process.cwd(), 'supabase/migrations/20270930000000_customer_review_on_hold_and_notices.sql'), 'utf8')
const VERCEL = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8')) as { crons: { path: string; schedule: string }[] }

// 8 Dec 2026 10:00 IST
const NOW = new Date('2026-12-08T04:30:00Z')
const held = {
  status: 'pending_verification' as const,
  deleted_at: null,
  hold_started_at: '2026-12-04T05:00:00Z',
  hold_check_count: 2,
  hold_next_check_at: '2026-12-10T05:00:00Z',
}

describe('a review on hold', () => {
  test('is a pending review with a hold; approved, rejected or deleted rows never are', () => {
    assert.equal(isOnHold(held), true)
    assert.equal(isOnHold({ ...held, hold_started_at: null }), false)
    assert.equal(isOnHold({ ...held, status: 'approved' }), false)
    assert.equal(isOnHold({ ...held, deleted_at: '2026-12-05T00:00:00Z' }), false)
    assert.deepEqual(submissionStatusMeta(held), ON_HOLD_META)
    assert.equal(submissionStatusMeta({ ...held, hold_started_at: null }).label, 'Pending Approval')
  })

  test('days are counted in Asia/Kolkata days', () => {
    assert.equal(daysOnHold('2026-12-04T05:00:00Z', NOW), 4)
    // 7 Dec 23:30 IST to 8 Dec 10:00 IST is one IST day, though under 24 hours.
    assert.equal(daysOnHold('2026-12-07T18:00:00Z', NOW), 1)
    assert.equal(daysOnHold('2026-12-08T04:00:00Z', NOW), 0)
  })

  test('the summary says how long, how often checked, and when next', () => {
    assert.equal(holdSummary(held, NOW), 'On hold for 4 days · checked 2 times · next check 10 Dec 2026')
    assert.equal(holdSummary({ ...held, hold_next_check_at: '2026-12-08T04:00:00Z' }, NOW), 'On hold for 4 days · checked 2 times · check again now')
    assert.equal(holdSummary({ ...held, hold_started_at: '2026-12-08T04:00:00Z', hold_check_count: 1 }, NOW).startsWith('On hold since today · checked 1 time'), true)
    assert.equal(holdSummary({ ...held, hold_started_at: null }, NOW), '')
  })

  test('a check is due once its date passes; rejection is suggested after 10 days', () => {
    assert.equal(holdCheckDue(held, NOW), false)
    assert.equal(holdCheckDue(held, new Date('2026-12-10T05:00:00Z')), true)
    assert.equal(holdSuggestsReject(held, NOW), false)
    assert.equal(holdSuggestsReject({ hold_started_at: '2026-11-28T05:00:00Z' }, NOW), true)
    assert.equal(HOLD_SUGGEST_REJECT_DAYS, 10)
  })
})

describe('the database promises the screens rely on', () => {
  test('the re-check gap the screens print is the one the hold function sets', () => {
    assert.equal(HOLD_RECHECK_DAYS, 3)
    assert.ok(SQL.includes("now() + interval '3 days'"))
  })

  test('the five new notice types are added in the migration and filed under Reviews (so they push)', () => {
    for (const t of ['customer_review_approved', 'customer_review_rejected', 'customer_review_on_hold', 'customer_review_live_again', 'customer_review_reminder']) {
      assert.ok(SQL.includes(`alter type notification_type add value if not exists '${t}';`), t)
      assert.ok((REVIEW_NOTIFICATION_TYPES as readonly string[]).includes(t), t)
    }
  })

  test('only the employee can say it is live; the reviewer who holds cannot be the employee', () => {
    assert.ok(SQL.includes('CUSTOMER_REVIEW_CUSTOM_NOT_OWNER'))
    assert.ok(SQL.includes('hold_started_by <> submitted_by'))
  })

  test('the reminder runs from the service role only, daily at 09:30 IST', () => {
    assert.ok(SQL.includes('revoke execute on function public.customer_review_send_hold_reminders() from public, anon, authenticated;'))
    assert.ok(SQL.includes('grant  execute on function public.customer_review_send_hold_reminders() to service_role;'))
    assert.deepEqual(VERCEL.crons.filter(c => c.path === '/api/customer-reviews/reminders'), [{ path: '/api/customer-reviews/reminders', schedule: '0 4 * * *' }])
  })
})
