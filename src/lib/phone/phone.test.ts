/**
 * The phone version's data, who may have it, and which browsers are sent to it.
 *
 * Run: npm run test:file -- src/lib/phone/phone.test.ts
 */
import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { MemorySupabase } from '@/lib/attendance/testing/memorySupabase'
import type { Caller } from '@/lib/security/attendancePayrollApiAuth'
import type { Task } from '@/lib/types'
import type { QueueRow } from '@/components/attendanceRequests/RequestReviewDrawer'
import type { MachineDayEntry } from '@/lib/minop/machineDayView'
import { readRequestForReview } from '@/lib/attendance/requestHandlers'
import { attendanceGroups, orderGroups, readPhoneScreen, requestRow, sumRupees, taskGroups, PhoneRefusal } from './phoneServer'
import { PHONE_REDIRECTS, PHONE_USER_AGENT, choseFullVersion } from './fullVersion'
import { POST as approveFromAlert } from '@/app/api/attendance-requests/[id]/approve-from-alert/route'

const TODAY = '2026-12-30'
const at = (clock: string, day = TODAY) => new Date(`${day}T${clock}:00+05:30`).toISOString()

describe('attendance at a glance', () => {
  const entry = (name: string, over: Partial<MachineDayEntry>): MachineDayEntry => ({
    userId: name, name, checkInAt: null, checkOutAt: null, lateMinutes: null, status: 'no_punch_yet', group: 'no_punch', approved: false, note: null, ...over,
  } as MachineDayEntry)
  const view = {
    entries: [
      entry('Ravi Sample', {}),
      entry('Sunita Sample', { status: 'in_office', group: 'in_office', checkInAt: at('09:52') }),
      entry('Pooja Sample', { status: 'left', group: 'left', checkInAt: at('10:41'), checkOutAt: at('18:32'), lateMinutes: 41 }),
      entry('Meena Sample', { status: 'on_leave', group: 'on_leave' }),
    ],
  }
  const before = { date: '2026-12-29', entries: [entry('Ravi Sample', { status: 'left', group: 'left', checkInAt: at('09:58', '2026-12-29'), checkOutAt: at('18:32', '2026-12-29') })] }

  test('everybody is under the right figure, and somebody late still counts as come', () => {
    const groups = attendanceGroups(view, before)
    assert.deepEqual(groups.map(g => [g.label, g.count]), [['Not come', 1], ['Came', 2], ['Late', 1], ['On leave', 1]])
    assert.equal(groups[0].rows[0].sub, 'Tue 29 Dec: 9:58 am to 6:32 pm')
    assert.equal(groups[1].rows[1].sub, 'In 10:41 am · Out 6:32 pm')
    assert.equal(groups[2].rows[0].tag, '41 min late')
  })

  test('a missing punch adds its own figure, and nobody absent is a figure of 0', () => {
    const groups = attendanceGroups({ entries: [entry('Arjun Sample', { status: 'no_machine_id', group: 'needs_look' })] }, null)
    assert.deepEqual([groups[0].count, groups[0].tone], [0, 'plain'])
    assert.deepEqual([groups[4].label, groups[4].rows[0].tag], ['Check', 'No Machine ID'])
  })
})

test('tasks: overdue, today, the rest and what others hold, each task once', () => {
  const task = (id: string, due: string | null, status = 'in_progress') =>
    ({ id, title: id, status, due_date: due, created_at: at('09:00'), last_update_at: at('09:00') }) as unknown as Task
  const groups = taskGroups([task('late', '2026-12-28'), task('now', TODAY), task('parked', '2026-12-28', 'waiting'), task('undated', null)], [task('theirs', TODAY)], TODAY, Date.parse(at('12:00')))
  assert.deepEqual(groups.map(g => g.rows.map(r => r.id)), [['late'], ['now'], ['parked', 'undated'], ['theirs']])
  assert.equal(groups[0].rows[0].sub, 'Was due Mon 28 Dec')
})

test('money is added to the paisa', () => {
  assert.equal(sumRupees([{ amount: '0.10' }, { amount: 0.2 }, { amount: '1200.05' }]), 1200.35)
})

test('orders that cannot be read are an error, never "nothing is late"', () => {
  assert.throws(() => orderGroups(null))
  assert.throws(() => orderGroups({}))
})

test('only a phone browser is sent to the phone version, and the full version switches it off', () => {
  const phone = new RegExp(`^${PHONE_USER_AGENT}$`)
  assert.match('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36', phone)
  assert.match('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', phone)
  assert.doesNotMatch('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36', phone)
  assert.doesNotMatch('Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36', phone)
  for (const rule of PHONE_REDIRECTS) {
    assert.equal(rule.permanent, false)
    assert.deepEqual(rule.has[0], { type: 'header', key: 'user-agent', value: PHONE_USER_AGENT })
    assert.deepEqual(rule.missing, [{ type: 'cookie', key: 'boe_full_version', value: '1' }])
  }
  assert.equal(PHONE_REDIRECTS.find(r => r.source === '/')!.destination, '/phone?start=1', 'opening the app can go on to the Operations screen')
  // Without a request named, the full list stays reachable on a phone.
  assert.ok(PHONE_REDIRECTS.find(r => r.source === '/attendance/requests')!.has.some(h => h.type === 'query' && h.key === 'request'))
  assert.equal(choseFullVersion('a=1; boe_full_version=1'), true)
  assert.equal(choseFullVersion('boe_full_version=10'), false)
})

// ── Who may have it ──────────────────────────────────────────────────────────

const ADMIN = 'aaaaaaaa-0000-4000-8000-00000000000a'
const EMP = 'eeeeeeee-0000-4000-8000-00000000000e'
const REQUEST = '11111111-0000-4000-8000-000000000001'
const request = (over: Record<string, unknown> = {}) => ({
  id: REQUEST, employee_id: EMP, request_type: 'early_departure', start_date: TODAY, end_date: TODAY, expected_arrival_time: null,
  departure_time: '14:00:00', return_time: null, half_session: null, work_kind: null, reason_code: 'medical', reason_note: null,
  submitted_at: at('13:16'), original_submitted_at: at('13:16'), shift_start_at: at('10:00'), informed_before_shift: false, status: 'pending',
  decided_by: null, decided_at: null, decision_note: null, cancelled_at: null, cancel_reason: null, replaces_request_id: null, updated_at: at('13:16'), ...over,
})
let db: MemorySupabase
const caller = (id: string, role: string): Caller => ({ svc: db as unknown as Caller['svc'], id, role, team: null, isAdmin: role === 'admin' })
// Nobody is granted anything: every permission read answers "nothing".
const nobody = { rpc: async () => ({ data: [], error: null }) } as never
const none = { date: null, request: null }
const refusedWith = (status: number) => (e: unknown) => e instanceof PhoneRefusal && e.status === status

describe('access', () => {
  beforeEach(() => {
    db = new MemorySupabase({
      users: [
        { id: ADMIN, full_name: 'Admin Sample', role: 'admin', is_active: true, is_deleted: false, payroll_active: true, employee_code: '1' },
        { id: EMP, full_name: 'Ravi Sample', role: 'member', is_active: true, is_deleted: false, payroll_active: true, employee_code: '130' },
      ],
      attendance_requests: [
        request(),
        request({ id: '11111111-0000-4000-8000-000000000002', start_date: '2026-12-02', end_date: '2026-12-02', informed_before_shift: true, status: 'approved' }),
        request({ id: '11111111-0000-4000-8000-000000000003', start_date: '2026-12-03', end_date: '2026-12-03', status: 'cancelled' }),
        request({ id: '11111111-0000-4000-8000-000000000004', start_date: '2026-11-30', end_date: '2026-11-30' }),
      ],
      day_close_leave_locks: [],
    })
  })

  test('an employee cannot open somebody’s request, or a module that is not theirs', async () => {
    const emp = caller(EMP, 'member')
    await assert.rejects(readPhoneScreen('request', emp, nobody, { ...none, request: REQUEST }), refusedWith(403))
    for (const screen of ['tasks', 'money', 'orders'] as const) await assert.rejects(readPhoneScreen(screen, emp, nobody, none), refusedWith(403), screen)
  })

  test('an employee’s attendance is their own requests and never the team’s day', async () => {
    const res = await readPhoneScreen('attendance', caller(EMP, 'member'), nobody, none) as { me: { isAdmin: boolean }; attendance: { kind: string; requests: { id: string }[] } }
    assert.equal(res.attendance.kind, 'own')
    assert.equal(res.attendance.requests.length, 4)
    assert.equal(res.me.isAdmin, false)
  })

  test('an admin gets the one request, with that month’s marks and no cancelled one counted', async () => {
    const res = await readRequestForReview(caller(ADMIN, 'admin'), REQUEST)
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.month, { informed: 1, uninformed: 1 })
    assert.equal(res.body.own, false)
    assert.equal((await readRequestForReview(caller(ADMIN, 'admin'), 'nonsense')).status, 404)
  })

  test('a waiting request is worded for a list and opens the phone’s request screen', () => {
    const row = requestRow({ ...request(), employee: { full_name: 'Ravi Sample', employee_code: '130', is_active: true } } as unknown as QueueRow, TODAY)
    assert.deepEqual([row.title, row.sub, row.tag, row.href], ['Ravi wants to leave early', 'Today at 2:00 pm', 'Uninformed', `/phone/request?request=${REQUEST}`])
  })
})

test('Approve on an alert is refused without the header only our own worker can send', async () => {
  const call = (headers: Record<string, string>, id: string) =>
    approveFromAlert(new NextRequest(`https://boe.test/api/attendance-requests/${id}/approve-from-alert`, { method: 'POST', headers }), { params: Promise.resolve({ id }) })
  assert.equal((await call({}, REQUEST)).status, 403)
  assert.equal((await call({ 'x-boe-alert': '1' }, 'nonsense')).status, 404)
})
