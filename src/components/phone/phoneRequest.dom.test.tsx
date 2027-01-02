/**
 * Approving and rejecting on the phone's request screen, pressed as a person does.
 *
 * Run: npm run test:file -- src/components/phone/phoneRequest.dom.test.tsx
 */
import '@/lib/testing/cssModuleStub'
import { mount } from '@/lib/testing/domHarness'
import { test, before, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { PhoneRequest as Data } from '@/lib/phone/types'
import { PhoneRequest } from './PhoneRequest'

const data = (over: Partial<Data> = {}): Data => ({
  me: { id: 'a1', firstName: 'Admin', isAdmin: true, operations: false, tabs: { attendance: true, tasks: true, money: true, orders: true } },
  request: {
    id: 'r1', employee_id: 'e1', request_type: 'early_departure', start_date: '2026-03-04', end_date: '2026-03-04',
    expected_arrival_time: null, departure_time: '14:00:00', return_time: null, half_session: null, work_kind: null,
    reason_code: 'other', reason_note: 'Doctor appointment', submitted_at: '2026-03-04T07:46:00Z', original_submitted_at: '2026-03-04T07:46:00Z',
    shift_start_at: '2026-03-04T04:30:00Z', informed_before_shift: false, status: 'pending', decided_by: null, decided_at: null,
    decision_note: null, cancelled_at: null, cancel_reason: null, replaces_request_id: null, updated_at: '2026-03-04T07:46:00Z',
    employee: { full_name: 'Ravi Sample', employee_code: '130', is_active: true },
  },
  shift: { scheduled_in_minutes: 600, scheduled_out_minutes: 1110 }, own: false, workPending: null, month: { informed: 2, uninformed: 1 }, ...over,
})

let sent: Record<string, unknown>[] = []
let reply: () => Promise<Response>
let ui: ReturnType<typeof mount>
const qc = new QueryClient()
const show = (d: Data, rejecting = false) => { ui = mount(<QueryClientProvider client={qc}><PhoneRequest data={d} rejecting={rejecting} /></QueryClientProvider>) }
const settle = async () => { for (let i = 0; i < 3; i++) await ui.settle() }

before(async () => {
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined })
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://sample.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sample'
  const { createClient } = await import('@/lib/supabase/client')
  const client = createClient()
  client.auth.getSession = (async () => ({ data: { session: { access_token: 't' } }, error: null })) as never
  await client.auth.stopAutoRefresh()
  globalThis.fetch = (async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return reply() }) as typeof fetch
  window.scrollTo = () => {}
})
beforeEach(() => { sent = []; reply = async () => new Response('{}', { status: 200 }) })
afterEach(() => { ui.unmount(); qc.clear() })

test('the ask, its cost and the marking are on the screen, and Approve sends permission only', async () => {
  show(data())
  for (const words of ['Left early', '2:00 pm', '4 h 30 min of the shift', 'Doctor appointment', 'Uninformed', '2 informed, 1 uninformed', 'missed time is deducted']) assert.ok(ui.text().includes(words), words)
  ui.click(ui.button('Approve'))
  await settle()
  assert.deepEqual(sent, [{ status: 'approved', note: '' }])
  assert.match(ui.text(), /Approved/)
  assert.doesNotMatch(ui.text(), /Reject/)
})

test('the salary can be changed before approving', async () => {
  show(data())
  ui.click(ui.button('Change'))
  ui.click(ui.all('input[type=radio]')[2])
  ui.click(ui.button('Approve'))
  await settle()
  assert.equal(sent.length, 0)
  assert.match(ui.text(), /Enter the minutes/)
  ui.type(ui.one<HTMLInputElement>('input[type=number]'), '60')
  ui.click(ui.button('Approve'))
  await settle()
  assert.deepEqual(sent, [{ status: 'approved', note: '', pay_effect: 'part', pay_minutes: 60 }])
})

test('a rejection needs a reason, one tap is enough', async () => {
  show(data(), true)
  ui.click(ui.button('Reject request'))
  await settle()
  assert.equal(sent.length, 0)
  assert.match(ui.text(), /Tell Ravi why/)
  ui.click(ui.button('Told too late'))
  ui.click(ui.button('Reject request'))
  await settle()
  assert.deepEqual(sent, [{ status: 'rejected', note: 'Told too late' }])
  assert.match(ui.text(), /Rejected/)
})

test('a refusal is said and the buttons stay', async () => {
  reply = async () => new Response('{"error":"Only the owner can approve this leave."}', { status: 409 })
  show(data())
  ui.click(ui.button('Approve'))
  await settle()
  assert.match(ui.text(), /Only the owner can approve this leave/)
  assert.ok(ui.button('Approve'))
})

test('nobody decides their own, and a decided one is only shown', () => {
  show(data({ own: true }), true)
  assert.throws(() => ui.button(/^(Approve|Reject)/))
  ui.unmount()
  show(data({ request: { ...data().request, status: 'approved' } }), true)
  assert.throws(() => ui.button(/^(Approve|Reject)/))
  assert.ok(ui.button('Change this in the full version'))
})
