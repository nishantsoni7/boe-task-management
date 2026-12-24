// Piece 3c-B: the Incentives notifications. The category and its feed, what each row says and where it opens, the phone
// alert, and the three migrations pinned in the source (the trigger itself is rehearsed against the live schema by
// supabase/tests/incentives_notify_rehearsal_footer.sql).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ASSET_NOTIFICATION_TYPES, ATTENDANCE_PAYROLL_NOTIFICATION_TYPES, FINANCE_NOTIFICATION_TYPES, INCENTIVE_NOTIFICATION_TYPES,
  INVENTORY_NOTIFICATION_TYPES, ORDER_NOTIFICATION_TYPES, REVIEW_NOTIFICATION_TYPES, SALES_NOTIFICATION_TYPES,
  getNotificationCategoryFilter, resolveNotificationCategory,
} from '../notifications'
import { NOTIFICATION_CATEGORIES } from '../notificationCache'
import { getNotificationMeta } from '../notificationMeta'
import { PUSH_CATEGORIES, PUSH_CATEGORY_LABELS, buildPushPayload, pushCategoryFor, shouldPushNotification, type PushSourceRow } from '../push/pushPolicy'
import type { Notification } from '../types'

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\r/g, '')
// The four about an order's notes (piece 3c-B); the two about a final offer came later (20271060000000) and never touch a note.
const NOTE_TYPES = ['incentive_help_requested', 'incentive_help_answered', 'incentive_note_returned', 'incentive_note_approved']
const ORDER_ID = '8f3b1c52-1111-4222-8333-444455556666'

const row = (type: string, over: Partial<Notification> = {}): Notification => ({
  id: 'n1', user_id: 'u1', task_id: null, entity_id: ORDER_ID, type, title: 'Help requested: order 0577',
  body: 'Meera Joshi says you helped on order 0577 for Aravali Heritage Retreat. Please confirm, or say you did not help.',
  is_read: false, is_push_sent: true, is_digest: false, created_at: '2026-12-24T10:00:00Z', read_at: null, activity_log_id: null, ...over,
} as unknown as Notification)

describe('the Incentives category and its feed', () => {
  test('six types, each its own, in no other module\'s feed', () => {
    assert.deepEqual([...INCENTIVE_NOTIFICATION_TYPES], [...NOTE_TYPES, 'incentive_offer_ready', 'incentive_offer_accepted'])
    const others: readonly (readonly string[])[] = [
      FINANCE_NOTIFICATION_TYPES, ORDER_NOTIFICATION_TYPES, ASSET_NOTIFICATION_TYPES, ATTENDANCE_PAYROLL_NOTIFICATION_TYPES,
      REVIEW_NOTIFICATION_TYPES, INVENTORY_NOTIFICATION_TYPES, SALES_NOTIFICATION_TYPES,
    ]
    for (const t of INCENTIVE_NOTIFICATION_TYPES) for (const list of others) assert.ok(!list.includes(t), t)
  })
  test('the feed filter names exactly these six, and the category is a valid request', () => {
    assert.equal(getNotificationCategoryFilter('incentive'), `type.in.(${INCENTIVE_NOTIFICATION_TYPES.join(',')})`)
    assert.deepEqual(resolveNotificationCategory('incentive'), { ok: true, category: 'incentive' })
    assert.equal(resolveNotificationCategory('incentives').ok, false, 'a typo is refused loudly, not routed into another feed')
    assert.ok(NOTIFICATION_CATEGORIES.includes('incentive'))
  })
})

describe('what a row says and where it opens', () => {
  test('a help request opens Help requests, the rest open My Incentive; the order id is never in the link', () => {
    const open = (type: string) => getNotificationMeta(row(type))
    assert.equal(open('incentive_help_requested').href, '/my-incentive/help')
    for (const t of ['incentive_help_answered', 'incentive_note_returned', 'incentive_note_approved']) assert.equal(open(t).href, '/my-incentive', t)
    assert.equal(open('incentive_offer_ready').href, '/my-offer')
    assert.equal(open('incentive_offer_accepted').href, '/my-incentive/owner')
    for (const t of INCENTIVE_NOTIFICATION_TYPES) {
      const meta = open(t)
      assert.equal(meta.heading, 'My Role & Pay')
      assert.ok(meta.badge.label.length > 2, t)
      assert.ok(!(meta.href ?? '').includes(ORDER_ID), 'the id grants nothing and stays out of the link')
    }
  })
})

describe('the phone alert', () => {
  test('the four types file under Incentives and may be muted like any other category', () => {
    for (const t of INCENTIVE_NOTIFICATION_TYPES) assert.equal(pushCategoryFor({ task_id: null, type: t as PushSourceRow['type'] }), 'incentive', t)
    assert.ok(PUSH_CATEGORIES.includes('incentive'))
    assert.equal(PUSH_CATEGORY_LABELS.incentive, 'My Role & Pay')
    assert.equal(shouldPushNotification(row('incentive_note_approved') as unknown as PushSourceRow), true)
    assert.equal(shouldPushNotification(row('incentive_note_approved') as unknown as PushSourceRow, ['incentive']), false)
  })
  test('the lock screen is generic: no name, order, client or figure', () => {
    for (const t of INCENTIVE_NOTIFICATION_TYPES) {
      const payload = buildPushPayload(row(t, { title: 'Order 0577 approved ₹54,000', body: 'Meera Joshi, Aravali Heritage Retreat' }) as unknown as PushSourceRow)
      const text = JSON.stringify(payload)
      assert.doesNotMatch(text, /Meera|Aravali|0577|₹|54,000/, t)
      assert.equal(payload.title, 'Incentive update')
      assert.equal(payload.tag, 'boe-incentive')
    }
    assert.equal(buildPushPayload(row('incentive_help_requested') as unknown as PushSourceRow).url, '/my-incentive/help')
  })
  test('every category a person can mute is in the database check on the mute list (the Sales mute failed because one was missing)', () => {
    const sql = read('supabase/migrations/20270903000200_push_mute_list_sales_incentive.sql')
    const list = /array\[([^\]]+)\]::text\[\]/.exec(sql)?.[1] ?? ''
    const inCheck = list.split(',').map(x => x.trim().replace(/'/g, '')).filter(Boolean).sort()
    assert.deepEqual(inCheck, [...PUSH_CATEGORIES].sort())
  })
})

describe('the three migrations', () => {
  const types = read('supabase/migrations/20270903000000_incentive_notification_types.sql')
  const trigger = read('supabase/migrations/20270903000100_incentive_notifications.sql')
  const mute = read('supabase/migrations/20270903000200_push_mute_list_sales_incentive.sql')

  test('the types are added alone, additively, and exactly the four the code names', () => {
    const statements = types.split('\n').filter(l => /^\s*alter\s+type/i.test(l))
    assert.equal(statements.length, 4)
    for (const t of NOTE_TYPES) assert.match(types, new RegExp(`ADD VALUE IF NOT EXISTS '${t}'`))
    assert.ok(!/create\s|insert\s|update\s|delete\s|drop\s/i.test(types.replace(/--.*$/gm, '')), 'nothing but the four ADD VALUEs')
  })

  test('the trigger fires after an insert or update on the notes, in the same transaction, and the function is closed to clients', () => {
    assert.match(trigger, /create trigger incentive_order_notes_notify\s+after insert or update on public\.incentive_order_notes\s+for each row/)
    assert.match(trigger, /security definer\s+set search_path = public, pg_temp/)
    assert.match(trigger, /revoke all on function public\.incentive_notes_notify\(\) from public, anon, authenticated/)
  })
  test('it writes the four types, one event each, and never tells a person about their own action', () => {
    for (const t of NOTE_TYPES) assert.match(trigger, new RegExp(`'${t}'::notification_type`), t)
    assert.equal((trigger.match(/is distinct from v_actor/g) ?? []).length, 4)
    assert.match(trigger, /new\.status = 'submitted' and new\.assisted_by is not null and new\.assist_response is null/)
    assert.match(trigger, /new\.assist_response is not null and new\.assist_response is distinct from v_old_answer/)
    assert.match(trigger, /new\.status = 'returned' and v_old_status is distinct from 'returned'/)
    assert.match(trigger, /new\.status = 'approved' and v_old_status is distinct from 'approved'/)
  })
  test('no text it writes can carry a figure: it never reads an amount, a commission, a target or a band', () => {
    const body = trigger.slice(trigger.indexOf('create or replace function'))
    assert.ok(!/₹|short_payment|commission|amount|paise|target|band|incentive_paise|order_value/i.test(body.replace(/--.*$/gm, '')))
  })
  test('a notification can never undo the action: every error is caught and logged', () => {
    assert.match(trigger, /exception when others then\s+-- [^\n]*\n\s+raise warning 'incentive_notes_notify failed: %', sqlerrm;\s+return new;/)
  })
  test('the mute list is replaced, not appended to, and holds every category', () => {
    assert.match(mute, /drop constraint push_preferences_muted_categories_check/)
    assert.match(mute, /add constraint push_preferences_muted_categories_check/)
    assert.ok(!/update\s|delete\s|insert\s/i.test(mute.replace(/--.*$/gm, '')), 'no row is changed')
  })
  test('all three are in both migration ledgers of the security test', () => {
    const src = read('src/lib/finance/participantAndOrderTotalSecurity.test.ts')
    for (const f of ['20270903000000_incentive_notification_types.sql', '20270903000100_incentive_notifications.sql', '20270903000200_push_mute_list_sales_incentive.sql']) {
      assert.equal((src.match(new RegExp(f.replace(/\./g, '\\.'), 'g')) ?? []).length, 2, f)
    }
  })
})

describe('the inbox page and the menu', () => {
  test('the page is the shared inbox narrowed to Incentives, inside the Incentives shell', () => {
    const page = 'src/app/my-incentive/notifications/page.tsx'
    assert.ok(existsSync(join(root, page)))
    assert.match(read(page), /<NotificationsView category="incentive" Layout=\{IncentivesLayout\} \/>/)
  })
  test('the menu shows the unread count of exactly this category', () => {
    const layout = read('src/components/layout/IncentivesLayout.tsx')
    assert.match(layout, /useUnreadIncentiveNotifications\(!!profile\)/)
    assert.match(layout, /<NotificationsNavItem onNavigate=\{\(\) => setSidebarOpen\(false\)\} count=\{unreadNotifications\} href=\{`\$\{INCENTIVES_BASE\}\/notifications`\} \/>/)
    assert.match(read('src/hooks/queries/useUnreadNotifications.ts'), /useUnreadCount\('incentive', enabled\)/)
  })
})
