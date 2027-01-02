/**
 * System-generated activity must not become a user notification.
 *
 * The rule under test: a record the SYSTEM produced about itself — the hourly
 * `run_task_health_check` job's `escalation` / `overdue` rows, `stale_flag`,
 * the digests — is not something anybody can act on, so it must not create an
 * in-app notification row and must not leave anything for a push transport to
 * pick up. Everything a PERSON did, and every scheduled reminder that asks a
 * person to do something, is untouched.
 *
 * Run:
 *   npx tsx --test src/lib/notificationSystemActivity.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  SYSTEM_GENERATED_NOTIFICATION_TYPES,
  ACTIONABLE_SCHEDULED_NOTIFICATION_TYPES,
  SYSTEM_TYPE_EXCLUSION,
  isSystemGeneratedNotificationType,
  partitionSystemNotifications,
  getNotificationCategoryFilter,
  FINANCE_NOTIFICATION_TYPES,
  ORDER_NOTIFICATION_TYPES,
  ASSET_NOTIFICATION_TYPES,
  ATTENDANCE_PAYROLL_NOTIFICATION_TYPES,
} from './notifications'
import {
  insertUserNotifications,
  type NotificationInsert,
  type NotificationInsertClient,
} from './notificationWrites'
import { assertNamedSuccessors } from '@/lib/testing/migrationOrder'

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** Records every insert so a test can assert that NONE happened. */
function recordingClient(error: { message: string } | null = null) {
  const calls: NotificationInsert[][] = []
  const client: NotificationInsertClient = {
    from: () => ({
      insert: async (rows: NotificationInsert[]) => { calls.push(rows); return { error } },
    }),
  }
  return { client, calls }
}

const row = (type: string, over: Partial<NotificationInsert> = {}): NotificationInsert => ({
  user_id: 'u1', task_id: 't1', type, title: 'Something happened',
  body: 'Task title', is_push_sent: true, ...over,
})

// ── 1. Human-triggered events still notify ───────────────────────────────────

describe('human-triggered task events are untouched', () => {
  // Every event /api/notify-status-update composes, plus the other three Task
  // Management writers. All of them are somebody clicking something.
  const HUMAN_TYPES = ['task_acknowledged', 'task_assigned', 'task_delegated',
                       'delegation_accepted', 'delegation_declined', 'blocker_tagged']

  for (const type of HUMAN_TYPES) {
    test(`${type} is written`, async () => {
      const { client, calls } = recordingClient()
      const result = await insertUserNotifications(client, row(type))
      assert.equal(result.inserted, 1)
      assert.equal(result.suppressed, 0)
      assert.equal(result.error, null)
      assert.equal(calls.length, 1)
      assert.equal(calls[0][0].type, type)
    })
  }

  test('a batch of human events is written whole', async () => {
    const { client, calls } = recordingClient()
    const result = await insertUserNotifications(client, [
      row('task_acknowledged'), row('task_assigned'), row('task_acknowledged'),
    ])
    assert.equal(result.inserted, 3)
    assert.equal(calls[0].length, 3)
  })

  test('an insert failure is reported, not swallowed', async () => {
    const { client } = recordingClient({ message: 'boom' })
    const result = await insertUserNotifications(client, row('task_acknowledged'))
    assert.equal(result.inserted, 0)
    assert.deepEqual(result.error, { message: 'boom' })
  })
})

// ── 2. System activity creates nothing ───────────────────────────────────────

describe('system-generated activity is suppressed', () => {
  for (const type of SYSTEM_GENERATED_NOTIFICATION_TYPES) {
    test(`${type} produces NO in-app notification row`, async () => {
      const { client, calls } = recordingClient()
      const result = await insertUserNotifications(client, row(type))
      assert.equal(result.inserted, 0, 'no row was written')
      assert.equal(result.suppressed, 1)
      assert.equal(calls.length, 0, 'the database was not touched at all')
    })

    test(`${type} dispatches NO push`, async () => {
      // There is no push transport to intercept: a push is delivered by reading
      // notification rows (is_push_sent is the flag one would read). Suppression
      // happens BEFORE the row exists, so there is nothing to deliver — which is
      // what "no push is dispatched" means here, and it is stronger than
      // filtering at delivery time.
      const { client, calls } = recordingClient()
      await insertUserNotifications(client, row(type, { is_push_sent: true }))
      assert.deepEqual(calls, [])
    })
  }

  test('escalation is suppressed even inside a mixed batch, and the rest still send', async () => {
    const { client, calls } = recordingClient()
    const result = await insertUserNotifications(client, [
      row('task_acknowledged', { user_id: 'a' }),
      row('escalation',        { user_id: 'b' }),
      row('overdue',           { user_id: 'c' }),
      row('task_assigned',     { user_id: 'd' }),
    ])
    assert.equal(result.inserted, 2)
    assert.equal(result.suppressed, 2)
    assert.deepEqual(calls[0].map(r => r.user_id), ['a', 'd'])
  })

  test('suppression is not an error — the business action already happened', async () => {
    const { client } = recordingClient()
    const result = await insertUserNotifications(client, row('escalation'))
    assert.equal(result.error, null)
  })

  test('the predicate and the list agree, and nothing else is caught by it', () => {
    for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) {
      assert.equal(isSystemGeneratedNotificationType(t), true, t)
    }
    for (const t of ['task_acknowledged', 'task_assigned', 'finance_submitted',
                     'order_submitted', 'asset_assigned', 'attendance_issue_raised']) {
      assert.equal(isSystemGeneratedNotificationType(t), false, t)
    }
    assert.equal(isSystemGeneratedNotificationType(null), false)
    assert.equal(isSystemGeneratedNotificationType(undefined), false)
  })

  test('partitionSystemNotifications keeps order and loses nothing', () => {
    const rows = [row('overdue'), row('task_assigned'), row('stale_flag'), row('task_acknowledged')]
    const { deliverable, suppressed } = partitionSystemNotifications(rows)
    assert.deepEqual(deliverable.map(r => r.type), ['task_assigned', 'task_acknowledged'])
    assert.deepEqual(suppressed.map(r => r.type),  ['overdue', 'stale_flag'])
    assert.equal(deliverable.length + suppressed.length, rows.length)
  })
})

// ── 3. Actionable scheduled reminders are NOT collateral damage ──────────────

describe('scheduled reminders that need a person stay on', () => {
  for (const type of ACTIONABLE_SCHEDULED_NOTIFICATION_TYPES) {
    test(`${type} survives the rule`, async () => {
      const { client, calls } = recordingClient()
      const result = await insertUserNotifications(client, row(type, { task_id: null, entity_id: 'asset-1' }))
      assert.equal(result.suppressed, 0)
      assert.equal(result.inserted, 1)
      assert.equal(calls[0][0].type, type)
    })
  }

  test('no actionable scheduled type is also listed as system-generated', () => {
    for (const t of ACTIONABLE_SCHEDULED_NOTIFICATION_TYPES) {
      assert.equal(isSystemGeneratedNotificationType(t), false, t)
    }
  })

  test('the warranty sweep still inserts, and is not routed through the guard', () => {
    // Deliberate: it builds `asset_warranty_expiring` rows only, and the guard
    // exists to stop system TYPES, not scheduled writers. If this route were
    // ever "cleaned up" into the suppression path by mistake, admins would stop
    // being told about expiring warranties.
    const sweep = read('src/app/api/assets/warranty-sweep/route.ts')
    assert.ok(sweep.includes("supabase.from('notifications').insert(pending)"))
    assert.ok(sweep.includes("type: 'asset_warranty_expiring'"))
  })
})

// ── 4. No module feed can surface a system row ───────────────────────────────

describe('the read side excludes system types too', () => {
  const CATEGORIES = ['task', 'finance', 'order', 'asset', 'attendance_payroll'] as const

  test('no category whitelist contains a system type', () => {
    const lists = [FINANCE_NOTIFICATION_TYPES, ORDER_NOTIFICATION_TYPES,
                   ASSET_NOTIFICATION_TYPES, ATTENDANCE_PAYROLL_NOTIFICATION_TYPES]
    for (const list of lists) {
      for (const t of list) assert.equal(isSystemGeneratedNotificationType(t), false, t)
    }
  })

  test('no category filter names a system type', () => {
    for (const c of CATEGORIES) {
      const filter = getNotificationCategoryFilter(c)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) {
        assert.equal(filter.includes(t), false, `${c} filter mentions ${t}`)
      }
    }
  })

  test('SYSTEM_TYPE_EXCLUSION is a PostgREST in-list of exactly the system types', () => {
    assert.equal(SYSTEM_TYPE_EXCLUSION, `(${SYSTEM_GENERATED_NOTIFICATION_TYPES.join(',')})`)
    assert.match(SYSTEM_TYPE_EXCLUSION, /^\([a-z_,]+\)$/)
  })

  test('every unread-count path goes through the filtered endpoint', () => {
    // One hook, one endpoint, one filter. Every module sidebar badge and the
    // mobile bottom nav read this, so there is no second place a system row
    // could be counted.
    const unread = read('src/hooks/queries/useUnreadNotifications.ts')
    assert.ok(unread.includes('`/api/notifications?count=1&category=${category}`'))
    for (const f of ['src/components/layout/NotificationsNavItem.tsx',
                     'src/components/layout/MobileBottomNav.tsx',
                     'src/components/layout/IssueNotificationBell.tsx']) {
      assert.equal(/from\('notifications'\)/.test(read(f)), false,
        `${f} must not count notifications itself`)
    }
  })

  test('the list response’s own unreadCount is derived from filtered rows', () => {
    const list = read('src/app/api/notifications/route.ts')
    assert.ok(list.includes('const unreadCount = notifications.filter(n => !n.is_read).length'),
      'counted from the rows that survived the filter, not from a separate query')
  })

  test('no visible notification can become undeletable', () => {
    // Single-delete and delete-selected are scoped by id + user_id and apply NO
    // type filter, so anything the list showed can always be removed. Only the
    // sweeping operations carry the filter, and they carry exactly the same one
    // the list does — so their reach is precisely what is on screen.
    const one      = read('src/app/api/notifications/[id]/route.ts')
    const selected = read('src/app/api/notifications/delete-selected/route.ts')
    for (const [name, src] of [['single', one], ['selected', selected]] as const) {
      assert.equal(src.includes('SYSTEM_TYPE_EXCLUSION'), false,
        `${name} delete must not filter by type — it would strand a listed row`)
      assert.ok(src.includes(".eq('user_id', user.id)"), `${name} delete is scoped to the caller`)
    }
  })

  test('delete-all and mark-all-read reach exactly what the list shows', () => {
    const list = read('src/app/api/notifications/route.ts')
    const mark = read('src/app/api/notifications/mark-read/route.ts')
    // Same category filter AND same type exclusion in all three places, so the
    // sweeping operations cannot be narrower than the feed (a row nobody could
    // clear) or wider (touching rows the feed never showed).
    assert.equal((list.match(/getNotificationCategoryFilter\(categoryResult\.category\)/g) ?? []).length, 2)
    assert.ok(mark.includes('getNotificationCategoryFilter(categoryResult.category)'))
    assert.equal((list.match(/SYSTEM_TYPE_EXCLUSION\)/g) ?? []).length, 5)   // + the two quotation-notice queries
    assert.ok(mark.includes('SYSTEM_TYPE_EXCLUSION)'))
  })

  test('historical system rows are left in place, not deleted', () => {
    // Deliberate: they are invisible either way, deleting them is irreversible,
    // and they are the only evidence of what the cron job has been doing.
    const list = read('src/app/api/notifications/route.ts')
    assert.equal(/delete\(\)[\s\S]{0,200}type', 'in'/.test(list) &&
                 !list.includes(".not('type', 'in', SYSTEM_TYPE_EXCLUSION)"), false)
    assert.ok(list.includes(".not('type', 'in', SYSTEM_TYPE_EXCLUSION)"),
      'delete-all excludes them, so it cannot remove history nobody asked to remove')
  })

  test('no repo migration installs a trigger, webhook or job that sends one', () => {
    // NOTE: this asserts what is IN THE REPOSITORY. run_task_health_check is
    // not here — it was installed directly against the database — so a green
    // result here is not a statement about the live schema. See
    // docs/proposals/NOTIFICATION_NOISE_AND_PAGE_SPEED.md for the read-only SQL
    // that answers that question.
    const dir = 'supabase/migrations'
    const files = readdirSync(join(ROOT, dir)).filter(f => f.endsWith('.sql'))
    assert.ok(files.length > 0)
    const inserters: string[] = []
    // The one deliberate exception: the phone-alerts trigger (20270425000000)
    // is a READER of notifications. It never writes a row; it only asks the app,
    // through pg_net, to send a lock-screen alert for a row a person's action
    // already created, and the app drops every system type
    // (src/lib/push/pushPolicy.ts). It is allowed to install a trigger and an
    // outbound call, and nothing else.
    // 20271108000000 replaces that same function (a new task may reach a phone too) and is held to the same rule.
    const PHONE_PUSH = ['20270425000000_phone_push_notifications.sql', '20271108000000_simple_task_screen_step_2.sql']
    for (const f of files) {
      const sql = read(join(dir, f))
      if (PHONE_PUSH.includes(f)) {
        assert.equal(/insert\s+into\s+(public\.)?notifications/i.test(sql), false,
          'the phone-alerts trigger reads notifications and must never write one')
        continue
      }
      if (/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql)) {
        assert.fail(`${f} installs a trigger on notifications`)
      }
      if (/cron\.schedule|pg_net|net\.http_|supabase_functions\./i.test(sql)) {
        assert.fail(`${f} schedules a job or an outbound call`)
      }
      if (/insert\s+into\s+(public\.)?notifications/i.test(sql)) inserters.push(f)
    }
    // THREE files. Two are the SAME function: 20260833000000 created the
    // human-invoked creator-approval RPC, and 20261016000000 replaces it to add
    // activity_log_id to that one insert. The third is the Review Workflow's
    // Custom Review phase: a trigger on customer_review_custom_submissions — not
    // on notifications — tells reviewers that a PERSON submitted or reapplied a
    // review, inside that person's own transaction. Nothing else in the
    // repository writes a notification from SQL, and none of them writes a
    // system type. A fourth file, 20261207000000, re-creates that same review
    // trail function (the reapplied event's attempt number) and installs nothing.
    const REVIEW_PHASE = '20261206000000_customer_review_custom_reapply_and_monthly_rules.sql'
    const REVIEW_TRAIL_REPAIR = '20261207000000_customer_review_reapplied_event_attempt_number.sql'
    // A fifth, 20261212000000, re-creates the creator-approval RPC once more so
    // that an APPROVAL writes no row; submit and return keep their one insert.
    // It installs nothing.
    const APPROVAL_SILENCE = '20261212000000_task_review_approval_stops_notifying.sql'
    // A sixth, 20261229000000, is the PI-to-operations handoff: a trigger on
    // order_pi_versions — not on notifications — tells the ONE assigned
    // operations reviewer that a PERSON approved a PI version, inside that
    // approval's own transaction; and two RPCs a person presses (assigning the
    // reviewer, deciding the handoff) each write one row to one person. Every
    // type it writes is an Orders type, never a system one, and it schedules
    // nothing.
    const OPERATIONS_HANDOFF = '20261229000000_order_operations_handoff.sql'
    // A seventh, 20261230000000, is a one-time data fix: it sends Order 0524's
    // pre-existing PI V1 approval to that reviewer, writing ONE Orders-type
    // row to ONE person, once. It installs no trigger, function or job.
    const ORDER_0524_HANDOFF = '20261230000000_order_0524_operations_handoff_for_existing_approval.sql'
    // An eighth, 20270112000000, is Order document submissions (Design Files
    // and Client PO). Four RPCs a PERSON presses (create, the admin decision,
    // the operations decision, sending a PI with its documents) act as that
    // signed-in person; the three that notify tell the next owner inside that
    // person's own transaction. Two AFTER triggers also write one Orders-type
    // row each, and only inside a person's own action: the operations
    // reviewer ACCEPTING a PI version (on order_operations_handoffs) tells the
    // submitter their documents were accepted with it, and Control Center
    // REASSIGNING the reviewer (on order_operations_reviewers) tells the new
    // reviewer what now waits on them. Orders types only; nothing scheduled.
    const DOCUMENT_SUBMISSIONS = '20270112000000_order_document_submissions.sql'
    // A ninth, 20270113000000, stages a revised PI at admin approval and
    // promotes it on operations acceptance. Every notification it writes is an
    // Orders type, inside a PERSON'S own action: the admin approving (via the
    // service-role door the route calls for them), the reviewer deciding, or
    // Control Center reassigning (an AFTER trigger on the reviewer row).
    const REVISED_PI_PROMOTION = '20270113000000_order_submission_revised_pi_promotes_on_operations_acceptance.sql'
    // A tenth, 20270116000000, puts a revised PI in force at the admin's
    // approval. It writes ONE Orders-type row, to the person who proposed the
    // revision, inside that approval (the service-role door the route calls
    // for a verified admin); the reviewer is told by 20261229000000's trigger.
    // The 40% advance after alignment (§4d) adds one more Orders type,
    // order_update_production: when a PERSON's own write — an admin amending
    // the value, Finance reversing a payment — leaves an aligned Order short,
    // that same transaction tells the administrators and the reviewer it is on
    // hold. Its re-emitted decide_order_operations_handoff() keeps the
    // reviewer's decision notice. It installs no trigger on notifications and
    // schedules nothing.
    const REVISION_IN_FORCE = '20270116000000_order_pi_revision_in_force_at_admin_approval.sql'
    // An eleventh, 20270120000000, makes the flow's Admin decisions ask Control
    // Center permissions. Its restated Orders functions keep their existing
    // writes (only who may act, and which holders are told, changed), and
    // complete_payment_entry tells the other verify_own_payment holders, for
    // information, that a payment was recorded and verified — a Finance type,
    // inside that person's own Record Payment action. No trigger, nothing scheduled.
    const ADMIN_DECISIONS = '20270120000000_order_submission_admin_decisions_ask_permissions.sql'
    // A twelfth and thirteenth, 20270223000000 and 20270224000000, re-create the SAME review trail
    // function as 20261206000000/20261207000000 (a trigger on customer_review_custom_submissions —
    // not on notifications): a PERSON's own submit, reapply or edit-after-approval tells the
    // reviewers, in that person's transaction, using the same two customer_review_* types. No new
    // type, no trigger on notifications, nothing scheduled.
    const REVIEW_EDIT = '20270223000000_customer_review_custom_edit_delete.sql'
    const REVIEW_DUPLICATE = '20270224000000_customer_review_custom_duplicate_detection.sql'
    // A fourteenth, 20270227000000, measures the 40% advance against the TOTAL BEFORE GST. It
    // re-emits order_advance_hold_recheck() with the percentage and the rupee figure it already
    // told management, now of the pre-GST total: the SAME one Orders-type write
    // (order_update_production) in the transaction of the person's own write that left an aligned
    // Order short. No new type, no trigger on notifications, nothing scheduled.
    const ADVANCE_ON_BASE = '20270227000000_order_submission_advance_on_total_before_gst.sql'
    // 20270304000000 re-creates the SAME review trail function once more (admin reject and delete): still a
    // trigger on customer_review_custom_submissions — not on notifications — still one write using the same
    // customer_review_* types, in the transaction of the person's own submit, reapply or edit. Nothing is scheduled.
    const REVIEW_ADMIN_REJECT = '20270304000000_customer_review_admin_reject_and_delete.sql'
    // A fifteenth, 20270314000100, tells Inventory approvers that a PERSON asked to book units, and tells that person
    // what an approver decided: an AFTER trigger on inventory_bookings — not on notifications — in the transaction of
    // the person's own action, writing the two Inventory types only. Nothing is scheduled.
    const INVENTORY_BOOKINGS = '20270314000100_inventory_booking_notifications.sql'
    // Orders notifications from the database (owner audit, 2026-10-19): AFTER
    // triggers on Orders tables — never on notifications — write Orders-type
    // rows inside a PERSON's own action (a status change, an amendment, a
    // payment decision, a PI sent or decided...), through ONE helper insert.
    // Nothing scheduled, no system type.
    const ORDERS_NOTIFICATIONS = '20270321000001_order_submission_notifications_complete.sql'
    // 20270401000000: the Operations dashboard. Re-emits the revision handoff trigger (no alignment reset) and the
    // handoff decision notice, and its answer RPC tells the approver and the salesperson, through the same helper.
    const OPERATIONS_DASHBOARD = '20270401000000_operations_dashboard.sql'
    // 20270516000000 re-creates complete_payment_entry (20270120000000): the SAME one information note, in
    // the transaction of the person's own entry, with one early return added before it. Nothing new is sent.
    const BANK_PROOF = '20270516000000_finance_bank_proof_before_verify.sql'
    // 20270612000000 restates complete_payment_entry ONCE MORE (the same one information note, in the transaction of
    // the person's own entry, with a second early return before it) and tells a payment's recorder it is confirmed,
    // through the shared helper order_notify_users, inside the custodian's own accept / receive. A person's press
    // each time. Finance types only. Nothing is scheduled.
    const COMPANY_CASH = '20270612000000_finance_non_hdfc_confirmed_on_company_receipt.sql'
    // 20270526000100, Sales going live: ONE helper insert, sales_lead_notify. A person's own action tells one person (a
    // lead allotted, a repeat enquiry, a manager's Remind), and the two daily alerts the owner asked for go through it
    // from a Vercel cron, as the cash handover reminder does. Sales types only. Nothing is scheduled in the database.
    const SALES_GO_LIVE = '20270526000100_sales_go_live.sql'
    // 20270903000100, Sales Incentives piece 3c-B: an AFTER trigger on incentive_order_notes - not on notifications - tells the
    // senior that a PERSON sent a note naming them, and tells the salesperson what the senior answered and what the approver
    // decided, in the transaction of that person's own action. The four Incentive types only; no figure; nothing scheduled.
    const INCENTIVE_NOTIFY = '20270903000100_incentive_notifications.sql'
    // 20270930000000, Review Workflow On hold: the same review trail trigger (on customer_review_custom_submissions, not
    // on notifications) now also tells the EMPLOYEE that a reviewer approved, rejected or held their review, and tells
    // reviewers that the employee says a held review is live. Its daily reminder is a service-role function the Vercel
    // cron calls (/api/customer-reviews/reminders); nothing is scheduled in the database and no system type is written.
    const REVIEW_ON_HOLD = '20270930000000_customer_review_on_hold_and_notices.sql'
    // 20271017000000 (owner, 14 Dec 2026): decide_order_operations_handoff restated (its one decision notice kept), and
    // withdraw_order_pi_revision, an approver's own press, which tells the salesperson when the revised PI goes back to
    // them. The one Orders type only; no trigger on notifications; nothing scheduled.
    const PI_WITHDRAW = '20271017000000_order_submission_pi_withdraw.sql'
    // 20271089000000 (owner, 29 Dec 2026): withdraw_order_pi_revision restated to allow a later revision to wait. Same one notice.
    const PI_WITHDRAW_WAITING = '20271089000000_order_submission_pi_withdraw_while_later_waits.sql'
    const DISPATCH_PLAN = '20271027000000_dispatch_plan.sql'
    // 20271098000000, Repairs: one helper insert (repair_tell), called when a PERSON reports, asks, comments, plans, decides,
    // resolves or opens again. Its triggers are on its own tables. The one new type; nothing scheduled.
    const REPAIRS = '20271098000000_repairs.sql'
    // 20271039000000 (owner, 19 Dec 2026): the revision handoff trigger function restated from 20270401000000 with one
    // sentence added to the SAME reviewer notice (the version just replaced is closed). The same two inserts, the one
    // Orders type; no trigger installed; nothing scheduled.
    const PI_CHANGE_CHAIN = '20271039000000_order_pi_change_chain.sql'
    // 20271060000000, final offers: the owner's own press tells the one person their offer is ready, and that person's own
    // press tells the owner it was accepted. The two Incentive types only; its triggers guard its own table; nothing scheduled.
    const FINAL_OFFER = '20271060000000_incentive_final_offer.sql'
    // 20271095000000, export orders in dollars: withdraw_order_pi_revision restated to put the dollar rate back too. The same
    // send-back notice; its one trigger guards the payment's rate; nothing scheduled.
    const EXPORT_RATE = '20271095000000_order_submission_usd_rate.sql'
    // 20271109000000, private messages: an AFTER trigger on direct_messages - not on notifications - alerts the other person when a
    // PERSON writes to them, without the words, at most once in ten minutes per sender. Its one new type; nothing scheduled.
    const MESSAGES = '20271109000000_direct_messages.sql'
    assertNamedSuccessors(inserters, [
      '20260833000000_task_creator_approval.sql',
      '20261016000000_notifications_link_activity_log.sql',
      REVIEW_PHASE,
      REVIEW_TRAIL_REPAIR,
      APPROVAL_SILENCE,
      OPERATIONS_HANDOFF,
      ORDER_0524_HANDOFF,
      DOCUMENT_SUBMISSIONS,
      REVISED_PI_PROMOTION,
      REVISION_IN_FORCE,
      ADMIN_DECISIONS,
      REVIEW_EDIT,
      REVIEW_DUPLICATE,
      ADVANCE_ON_BASE,
      REVIEW_ADMIN_REJECT,
      INVENTORY_BOOKINGS,
      ORDERS_NOTIFICATIONS,
      OPERATIONS_DASHBOARD,
      BANK_PROOF,
    ])
    {
      const sql = read(join(dir, BANK_PROOF))
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 1, `${BANK_PROOF}: the one note complete_payment_entry already wrote`)
      assert.ok(sql.includes('v_actor    uuid := auth.uid();'), `${BANK_PROOF}: it acts as a signed-in person`)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${BANK_PROOF}: nothing is scheduled`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${BANK_PROOF} must not write ${t}`)
    }
    {
      const sql = read(join(dir, COMPANY_CASH))
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 1, `${COMPANY_CASH}: the one note complete_payment_entry already wrote`)
      assert.ok(sql.includes('v_actor    uuid := auth.uid();'), `${COMPANY_CASH}: complete_payment_entry acts as a signed-in person`)
      assert.ok(sql.includes('public.order_notify_users('), `${COMPANY_CASH}: the confirmation notice goes through the one helper`)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${COMPANY_CASH}: nothing is scheduled`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false, `${COMPANY_CASH}: no trigger on notifications`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${COMPANY_CASH} must not write ${t}`)
    }
    {
      const sql = read(join(dir, OPERATIONS_DASHBOARD))
      assert.equal(/creates+(ors+replaces+)?(constraints+)?trigger/i.test(sql), false, `${OPERATIONS_DASHBOARD}: it replaces functions only and installs no trigger`)
      assert.equal(/cron.schedule|pg_net|http_post/i.test(sql), false, `${OPERATIONS_DASHBOARD}: nothing is scheduled`)
      assert.ok(sql.includes('public.assert_order_submission_actor()'), `${OPERATIONS_DASHBOARD}: the answer acts as a signed-in person`)
      assert.ok(sql.includes('public.order_notify_users('), `${OPERATIONS_DASHBOARD}: the answer notice goes through the one helper`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${OPERATIONS_DASHBOARD} must not write ${t}`)
    }
    {
      const sql = read(join(dir, ORDERS_NOTIFICATIONS))
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 1, `${ORDERS_NOTIFICATIONS}: one write, in order_notify_users`)
      assert.equal(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications\b/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${ORDERS_NOTIFICATIONS}: nothing is scheduled`)
      const types = [...new Set([...(sql.match(/'(\w+)'(?=[,)]|\s*then|;)/g) ?? [])].map(s => s.replace(/'/g, '')))]
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${ORDERS_NOTIFICATIONS} must not write ${t}`)
      assert.ok(types.length > 0)
    }
    {
      const sql = read(join(dir, ADVANCE_ON_BASE))
      const types = [...(sql.match(/'(\w+)'::notification_type/g) ?? [])].map(s => s.replace(/'|::notification_type/g, ''))
      assert.deepEqual(types, ['order_update_production'], `${ADVANCE_ON_BASE}: the one hold notice, Orders type`)
      for (const t of types) assert.equal(isSystemGeneratedNotificationType(t), false)
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 1, `${ADVANCE_ON_BASE}: exactly one notification write`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${ADVANCE_ON_BASE}: nothing is scheduled`)
    }
    for (const f of [REVIEW_EDIT, REVIEW_DUPLICATE, REVIEW_ADMIN_REJECT]) {
      const sql = read(join(dir, f))
      assert.equal((sql.match(/insert\s+into\s+(public\.)?notifications/gi) ?? []).length, 1, `${f}: exactly one notification write`)
      assert.match(sql, /v_kind::notification_type/)
      assert.equal(isSystemGeneratedNotificationType('customer_review_submitted'), false)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false)
    }
    {
      const sql = read(join(dir, ADMIN_DECISIONS))
      const types = [...(sql.match(/'(\w+)'::notification_type/g) ?? [])].map(t => t.replace(/'|::notification_type/g, ''))
      assert.ok(types.length >= 4, `${ADMIN_DECISIONS}: the restated Orders writes are all found`)
      for (const t of types) assert.equal(isSystemGeneratedNotificationType(t), false, `${ADMIN_DECISIONS} writes ${t}`)
      assert.match(sql, /\(case when v_status = 'approved_linked' then 'finance_approved_linked'\s+else 'finance_approved_suspense' end\)::notification_type/)
      assert.equal(isSystemGeneratedNotificationType('finance_approved_linked'), false)
      assert.equal(isSystemGeneratedNotificationType('finance_approved_suspense'), false)
      assert.equal(/create\s+trigger\s+\w+[\s\S]{0,80}on\s+public\.notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${ADMIN_DECISIONS}: nothing is scheduled`)
    }
    {
      const sql = read(join(dir, REVISION_IN_FORCE))
      const types = [...(sql.match(/'(\w+)'::notification_type/g) ?? [])].map(s => s.replace(/'|::notification_type/g, ''))
      // Sales told the version is in force (the approval), the reviewer told an
      // admin approved production below 40% (approve_order_advance_exception, a
      // person's press), management told an aligned Order was put on hold (in
      // the transaction of the person's write that caused it), and the
      // approver told of the reviewer's decision (decide_order_operations_handoff,
      // re-emitted). Orders types only.
      assert.deepEqual(types, ['order_operations_review_decided', 'order_operations_review_requested',
        'order_update_production', 'order_operations_review_decided'], `${REVISION_IN_FORCE}: four Orders-type writes`)
      for (const t of types) assert.equal(isSystemGeneratedNotificationType(t), false)
      assert.ok(/grant\s+execute on function public\.approve_order_pi_revision\(uuid, uuid, jsonb\) to service_role;/.test(sql),
        `${REVISION_IN_FORCE}: the admin approval stays service-role, called by the route for a verified admin`)
      assert.equal(/create\s+trigger\s+\w+[\s\S]{0,80}on\s+public\.notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${REVISION_IN_FORCE}: nothing is scheduled`)
    }
    {
      const sql = read(join(dir, REVISED_PI_PROMOTION))
      const types = [...(sql.match(/'(\w+)'::notification_type/g) ?? [])].map(s => s.replace(/'|::notification_type/g, ''))
      assert.ok(types.length >= 5, `${REVISED_PI_PROMOTION}: its notification writes are all found`)
      for (const t of types) {
        assert.equal(isSystemGeneratedNotificationType(t), false, `${REVISED_PI_PROMOTION} writes ${t}, which must not be a system type`)
        assert.ok(t.startsWith('order_operations_review_'), t)
      }
      // Two person-invoked doors: the reviewer's decision, and an active
      // admin's re-approval when the approving admin has left (§6b).
      assert.equal((sql.match(/public\.assert_order_submission_actor\(\)/g) ?? []).length, 2,
        `${REVISED_PI_PROMOTION}: both person-invoked doors act as a signed-in person`)
      assert.ok(/grant\s+execute on function public\.approve_order_pi_revision\(uuid, uuid, jsonb\) to service_role;/.test(sql),
        `${REVISED_PI_PROMOTION}: the admin approval stays service-role, called by the route for a verified admin`)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${REVISED_PI_PROMOTION}: nothing is scheduled`)
    }
    {
      const sql = read(join(dir, DOCUMENT_SUBMISSIONS))
      const types = [...(sql.match(/'(\w+)'::notification_type/g) ?? [])].map(s => s.replace(/'|::notification_type/g, ''))
      assert.ok(types.length >= 5, `${DOCUMENT_SUBMISSIONS}: its notification writes are all found`)
      for (const t of types) {
        assert.equal(isSystemGeneratedNotificationType(t), false, `${DOCUMENT_SUBMISSIONS} writes ${t}, which must not be a system type`)
        assert.ok(t.startsWith('order_document_review_'), t)
      }
      assert.equal((sql.match(/public\.assert_order_submission_actor\(\)/g) ?? []).length, 4,
        `${DOCUMENT_SUBMISSIONS}: the four RPCs act as a signed-in person`)
      // Its AFTER triggers sit only on tables a PERSON'S action writes — never
      // on a schedule, a job or the notifications table itself.
      const afterTriggers = [...sql.matchAll(/create\s+trigger\s+\w+\s+after\s+[\w\s,]+?\s+on\s+public\.(\w+)/gi)].map(m => m[1]).sort()
      assert.deepEqual(afterTriggers, ['order_operations_handoffs', 'order_operations_reviewers', 'order_submissions'],
        `${DOCUMENT_SUBMISSIONS}: AFTER triggers only where a person decides`)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${DOCUMENT_SUBMISSIONS}: nothing is scheduled`)
    }
    {
      const sql = read(join(dir, ORDER_0524_HANDOFF))
      assert.equal(/create\s+(or\s+replace\s+)?(trigger|function)/i.test(sql), false,
        `${ORDER_0524_HANDOFF}: a data fix installs nothing`)
      assert.equal((sql.match(/insert\s+into\s+(public\.)?notifications/gi) ?? []).length, 1, `${ORDER_0524_HANDOFF}: one insert`)
      assert.deepEqual([...(sql.match(/'(\w+)'::notification_type/g) ?? [])], ["'order_operations_review_requested'::notification_type"])
    }
    {
      const sql = read(join(dir, OPERATIONS_HANDOFF))
      assert.match(sql, /create trigger order_pi_versions_record_operations_handoff\s*\n\s*after insert or update of status on public\.order_pi_versions/,
        `${OPERATIONS_HANDOFF}: it fires on a version becoming approved, nothing scheduled`)
      for (const t of [...(sql.match(/'(\w+)'::notification_type/g) ?? [])].map(s => s.replace(/'|::notification_type/g, ''))) {
        assert.equal(isSystemGeneratedNotificationType(t), false, `${OPERATIONS_HANDOFF} writes ${t}, which must not be a system type`)
        assert.ok(t.startsWith('order_operations_review_'), t)
      }
      // Its two RPCs act as the signed-in person; its trigger acts inside the
      // signed-in approver's own transaction, addressing the reviewer that
      // person's approval is for.
      assert.equal((sql.match(/public\.assert_order_submission_actor\(\)/g) ?? []).length, 3,
        `${OPERATIONS_HANDOFF}: the two handoff RPCs and the re-emitted alignment door all act as a signed-in person`)
      assert.match(sql, /v_reviewer is distinct from new\.decided_by/, `${OPERATIONS_HANDOFF}: the approver is never told about their own approval`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) {
        assert.equal(sql.includes(`'${t}'`), false, `${OPERATIONS_HANDOFF} must not write ${t}`)
      }
    }
    assert.equal(/create\s+(or\s+replace\s+)?trigger/i.test(read(join(dir, APPROVAL_SILENCE))), false,
      `${APPROVAL_SILENCE}: it replaces the function only, and installs no trigger`)
    {
      const sql = read(join(dir, REVIEW_PHASE))
      assert.match(sql, /create trigger customer_review_custom_submissions_trail\s*\n\s*after insert or update of status on public\.customer_review_custom_submissions/,
        `${REVIEW_PHASE}: it fires on a submission or a status change, nothing scheduled`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger/i.test(read(join(dir, REVIEW_TRAIL_REPAIR))), false,
        `${REVIEW_TRAIL_REPAIR}: it replaces the function only, and installs no trigger`)
      for (const f of [REVIEW_PHASE, REVIEW_TRAIL_REPAIR, REVIEW_EDIT, REVIEW_DUPLICATE, REVIEW_ADMIN_REJECT]) {
        const body = read(join(dir, f))
        assert.ok(body.includes("v_kind := 'customer_review_submitted';") && body.includes("v_kind := 'customer_review_reapplied';"),
          `${f}: it writes the two review types`)
        for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) {
          assert.equal(body.includes(`'${t}'`), false, `${f} must not write ${t}`)
        }
      }
    }
    {
      // Inventory: an AFTER trigger on inventory_bookings (not on notifications), in the transaction of the
      // person's own request or decision, writing only the two Inventory types, nothing scheduled.
      const sql = read(join(dir, INVENTORY_BOOKINGS))
      assert.match(sql, /create trigger inventory_bookings_notify\s*\n\s*after insert or update of status on public\.inventory_bookings/, `${INVENTORY_BOOKINGS}: it fires on a booking`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${INVENTORY_BOOKINGS}: nothing is scheduled`)
      const types = [...(sql.match(/'(\w+)'::notification_type/g) ?? [])].map(s => s.replace(/'|::notification_type/g, ''))
      assert.deepEqual([...new Set(types)].sort(), ['inventory_booking_decided', 'inventory_booking_requested'])
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${INVENTORY_BOOKINGS} must not write ${t}`)
    }
    {
      // Sales: one insert, in one helper, and every call names a Sales type.
      const sql = read(join(dir, SALES_GO_LIVE))
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 1, `${SALES_GO_LIVE}: one insert`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${SALES_GO_LIVE}: nothing is scheduled in the database`)
      const sent = [...sql.matchAll(/perform public\.sales_lead_notify\([^']*'(\w+)'/g)].map(m => m[1])
      assert.ok(sent.length >= 5)
      for (const type of sent) assert.ok(type.startsWith('sales_'), `${SALES_GO_LIVE} must write only Sales types, not ${type}`)
    }
    {
      const sql = read(join(dir, REVIEW_ON_HOLD))
      assert.match(sql, /create trigger customer_review_custom_submissions_trail\s+after insert or update of status, deleted_at, edit_count, hold_started_at, hold_check_count\s+on public\.customer_review_custom_submissions/,
        `${REVIEW_ON_HOLD}: it fires on a person's own change to a submission`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${REVIEW_ON_HOLD}: nothing is scheduled in the database`)
      assert.ok(sql.includes('revoke execute on function public.customer_review_send_hold_reminders() from public, anon, authenticated;'))
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${REVIEW_ON_HOLD} must not write ${t}`)
    }
    {
      // Incentives: an AFTER trigger on the notes (not on notifications), one function, the four Incentive types only, nothing scheduled.
      const sql = read(join(dir, INCENTIVE_NOTIFY))
      assert.match(sql, /create trigger incentive_order_notes_notify\s*\n\s*after insert or update on public\.incentive_order_notes/, `${INCENTIVE_NOTIFY}: it fires on a note`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${INCENTIVE_NOTIFY}: nothing is scheduled`)
      const types = [...sql.matchAll(/'(\w+)'::notification_type/g)].map(m => m[1])
      assert.deepEqual([...new Set(types)].sort(), ['incentive_help_answered', 'incentive_help_requested', 'incentive_note_approved', 'incentive_note_returned'])
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${INCENTIVE_NOTIFY} must not write ${t}`)
    }
    {
      const sql = read(join(dir, PI_WITHDRAW_WAITING))
      const types = [...sql.matchAll(/'(\w+)'::notification_type/g)].map(m => m[1])
      assert.deepEqual(types, ['order_operations_review_decided'], `${PI_WITHDRAW_WAITING}: the send-back notice it already wrote`)
      assert.ok(sql.includes('public.assert_order_submission_actor()'), `${PI_WITHDRAW_WAITING}: it acts as a signed-in person`)
      assert.equal(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger|cron\.schedule|pg_net|http_post/i.test(sql), false, `${PI_WITHDRAW_WAITING}: one function, nothing scheduled`)
    }
    {
      const sql = read(join(dir, PI_WITHDRAW))
      const types = [...sql.matchAll(/'(\w+)'::notification_type/g)].map(m => m[1])
      assert.deepEqual(types, ['order_operations_review_decided', 'order_operations_review_decided'], `${PI_WITHDRAW}: the decision notice and the send-back notice`)
      assert.ok(sql.includes('public.assert_order_submission_actor()'), `${PI_WITHDRAW}: it acts as a signed-in person`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${PI_WITHDRAW}: nothing is scheduled`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${PI_WITHDRAW} must not write ${t}`)
    }
    {
      // 20271027000000, the Dispatch plan: the planner's own Share press tells the people who see the plan. One insert, the
      // one new type; no trigger on notifications; nothing scheduled.
      const sql = read(join(dir, DISPATCH_PLAN))
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 1, `${DISPATCH_PLAN}: one insert`)
      assert.deepEqual([...sql.matchAll(/'(\w+)'::notification_type/g)].map(m => m[1]), ['dispatch_plan_shared'])
      assert.ok(sql.includes('v_actor   uuid := auth.uid();') && sql.includes("dispatch_plan_access()->>'canPlan'"), `${DISPATCH_PLAN}: it acts as a signed-in planner`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger/i.test(sql), false, `${DISPATCH_PLAN}: no trigger`)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${DISPATCH_PLAN}: nothing is scheduled`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${DISPATCH_PLAN} must not write ${t}`)
    }
    {
      const sql = read(join(dir, REPAIRS))
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 1, `${REPAIRS}: one insert`)
      assert.deepEqual([...sql.matchAll(/'(\w+)'::notification_type/g)].map(m => m[1]), ['repair_notice'])
      assert.ok(sql.includes('u.id is distinct from auth.uid()'), `${REPAIRS}: nobody is told about their own action`)
      assert.equal(/create\s+(or\s+replace\s+)?trigger[\s\S]{0,200}on\s+(public\.)?notifications/i.test(sql), false)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${REPAIRS}: nothing is scheduled`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${REPAIRS} must not write ${t}`)
    }
    {
      const sql = read(join(dir, PI_CHANGE_CHAIN))
      assert.deepEqual([...sql.matchAll(/'(\w+)'::notification_type/g)].map(m => m[1]),
        ['order_operations_review_requested', 'order_operations_review_requested'], `${PI_CHANGE_CHAIN}: the two notices the trigger already sent`)
      assert.equal(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger/i.test(sql), false, `${PI_CHANGE_CHAIN}: it replaces functions only and installs no trigger`)
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${PI_CHANGE_CHAIN}: nothing is scheduled`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${PI_CHANGE_CHAIN} must not write ${t}`)
    }
    {
      const sql = read(join(dir, FINAL_OFFER))
      assert.deepEqual([...sql.matchAll(/'(\w+)'::notification_type/g)].map(m => m[1]), ['incentive_offer_ready', 'incentive_offer_accepted'], `${FINAL_OFFER}: one notice for each press`)
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 2)
      assert.ok(sql.includes('v_actor uuid := public.incentive_assert_owner();') && sql.includes('v_me   uuid := auth.uid();'), `${FINAL_OFFER}: both doors act as a signed-in person`)
      assert.deepEqual([...new Set([...sql.matchAll(/create trigger \w+\s+before [\w ]+ on public\.(\w+)/g)].map(m => m[1]))], ['incentive_offer_versions'])
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${FINAL_OFFER}: nothing is scheduled`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) assert.equal(sql.includes(`'${t}'`), false, `${FINAL_OFFER} must not write ${t}`)
    }
    {
      const sql = read(join(dir, EXPORT_RATE))
      const types = [...sql.matchAll(/'(\w+)'::notification_type/g)].map(m => m[1])
      assert.deepEqual(types, ['order_operations_review_decided'], `${EXPORT_RATE}: the send-back notice it already wrote`)
      assert.ok(sql.includes('public.assert_order_submission_actor()'), `${EXPORT_RATE}: it acts as a signed-in person`)
      assert.deepEqual([...sql.matchAll(/create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+(\w+)/gi)].map(m => m[1]), ['finance_payment_requests_usd_rate_by_function'])
      assert.equal(/cron\.schedule|pg_net|http_post/i.test(sql), false, `${EXPORT_RATE}: nothing is scheduled`)
    }
    {
      const sql = read(join(dir, MESSAGES))
      const types = [...(sql.match(/'(\w+)'::notification_type/g) ?? [])].map(s => s.replace(/'|::notification_type/g, ''))
      assert.deepEqual(types, ['direct_message'], `${MESSAGES}: the one message alert`)
      assert.equal(isSystemGeneratedNotificationType('direct_message'), false)
      assert.equal((sql.match(/insert\s+into\s+public\.notifications/gi) ?? []).length, 1, `${MESSAGES}: exactly one notification write`)
      assert.doesNotMatch(sql, /new\.body/, `${MESSAGES}: the alert never carries the words`)
    }
    for (const f of inserters.filter(name => name !== MESSAGES && name !== REPAIRS && name !== EXPORT_RATE && name !== FINAL_OFFER && name !== PI_CHANGE_CHAIN && name !== DISPATCH_PLAN && name !== SALES_GO_LIVE && name !== BANK_PROOF && name !== COMPANY_CASH && name !== REVIEW_PHASE && name !== REVIEW_TRAIL_REPAIR && name !== REVIEW_EDIT && name !== REVIEW_DUPLICATE && name !== REVIEW_ADMIN_REJECT && name !== INVENTORY_BOOKINGS && name !== ADVANCE_ON_BASE && name !== OPERATIONS_HANDOFF && name !== ORDER_0524_HANDOFF && name !== DOCUMENT_SUBMISSIONS && name !== REVISED_PI_PROMOTION && name !== REVISION_IN_FORCE && name !== ADMIN_DECISIONS && name !== ORDERS_NOTIFICATIONS && name !== OPERATIONS_DASHBOARD && name !== INCENTIVE_NOTIFY && name !== REVIEW_ON_HOLD && name !== PI_WITHDRAW && name !== PI_WITHDRAW_WAITING)) {
      const rpc = read(join(dir, f))
      assert.ok(rpc.includes('v_uid        uuid := auth.uid()'), `${f}: it acts as a signed-in person`)
      assert.ok(rpc.includes('transition_task_review'), `${f}: and it is that one function`)
      for (const t of SYSTEM_GENERATED_NOTIFICATION_TYPES) {
        assert.equal(rpc.includes(`'${t}'`), false, `${f} must not write ${t}`)
      }
    }
  })

  test('list, count, delete-all and mark-all-read all apply it', () => {
    const list = read('src/app/api/notifications/route.ts')
    const mark = read('src/app/api/notifications/mark-read/route.ts')
    // Three in the list route: the ?count=1 badge path, the list path, and DELETE.
    assert.equal((list.match(/\.not\('type', 'in', SYSTEM_TYPE_EXCLUSION\)/g) ?? []).length, 5,
      'count, list and delete-all must each exclude system rows')
    assert.ok(mark.includes(".not('type', 'in', SYSTEM_TYPE_EXCLUSION)"),
      'mark-all-read must not flip rows the feed never shows')
  })
})

// ── 5. The rule is centralized, not copied ──────────────────────────────────

describe('one rule, one place', () => {
  const TASK_ROUTES = [
    'src/app/api/notify-status-update/route.ts',
    'src/app/api/cancel-task/route.ts',
    'src/app/api/restore-task/route.ts',
    'src/app/api/tasks/[id]/copy/route.ts',
  ]

  for (const path of TASK_ROUTES) {
    test(`${path} writes through the shared guard`, () => {
      const src = read(path)
      // Either directly, or via createAssignmentNotification — which is itself
      // a builder plus insertUserNotifications (asserted below).
      assert.ok(src.includes('insertUserNotifications') || src.includes('createAssignmentNotification'),
        'uses the guard')
      assert.equal(/\.from\('notifications'\)\s*\.insert/.test(src), false,
        'no direct notifications insert bypasses the guard')
    })
  }

  test('the assignment operation is guard-backed, and no browser writes the table', () => {
    // The privileged half. Split out of the browser-safe module so the writer
    // cannot ride into a client bundle — see assignmentServerBoundary.test.ts.
    const writer = read('src/lib/tasks/assignmentNotificationWriter.server.ts')
    assert.ok(writer.includes('insertUserNotifications'),
      'the trusted operation inserts through the guard')
    const browser = read('src/lib/tasks/assignmentNotification.ts')
    assert.equal(/\.from\(['"]notifications['"]\)/.test(browser), false,
      'the browser half writes nothing')

    // The four browser task creators. These are the paths whose direct insert
    // the database refused — a notifications row addressed to somebody else.
    // They ask the server for the alert and touch the table nowhere.
    for (const path of [
      'src/app/tasks/create/page.tsx',
      'src/app/tasks/assigned-by-me/page.tsx',
      'src/components/meetings/MeetingTaskModal.tsx',
    ]) {
      const src = read(path)
      assert.equal(src.includes('requestAssignmentNotification'), true,
        `${path}: a new task asks the server for its alert`)
      assert.equal(/\.from\(['"]notifications['"]\)/.test(src), false,
        `${path} must not touch the notifications table at all`)
    }

    // And the route itself goes through the operation, not around it.
    const route = read('src/app/api/tasks/[id]/notify-assignment/route.ts')
    assert.ok(route.includes('createAssignmentNotification'))
    assert.equal(/\.from\(['"]notifications['"]\)/.test(route), false)
  })

  test('the guard names the rule once, by import', () => {
    const guard = read('src/lib/notificationWrites.ts')
    assert.ok(guard.includes("from '@/lib/notifications'"),
      'the type list is imported, not re-declared')
    assert.equal(guard.includes("'escalation'"), false,
      'no second copy of the suppressed-type list')
  })

  test('activity history is untouched by the rule', () => {
    // The escalation must still HAPPEN and must still be recorded. The guard
    // knows nothing about task_activity_log, and the two routes that write both
    // still write the log.
    const guard = read('src/lib/notificationWrites.ts')
    // The guard now NAMES the table in a doc comment — the row type carries an
    // optional activity_log_id since 20261016000000. What it must never do is
    // read or write that table.
    assert.equal(/from\(['"]task_activity_log['"]\)/.test(guard), false)
    for (const path of ['src/app/api/cancel-task/route.ts', 'src/app/api/restore-task/route.ts']) {
      assert.ok(read(path).includes("task_activity_log"), `${path} still records the action`)
    }
  })
})
