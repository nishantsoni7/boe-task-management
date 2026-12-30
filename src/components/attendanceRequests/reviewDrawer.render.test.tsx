// The review panel rendered: what an admin reads first, and that the salary
// choice and both decisions are on the first screen.
import '@/lib/testing/cssModuleStub'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { RequestReviewDrawer, type QueueRow } from './RequestReviewDrawer'

const row: QueueRow = {
  id: 'r1', employee_id: 'e1', request_type: 'early_departure', start_date: '2026-03-04', end_date: '2026-03-04',
  expected_arrival_time: null, departure_time: '14:03:00', return_time: null, half_session: null, work_kind: null,
  reason_code: 'other', reason_note: 'Doctor appointment', submitted_at: '2026-03-03T18:33:00Z', original_submitted_at: '2026-03-03T18:33:00Z',
  shift_start_at: '2026-03-04T04:30:00Z', informed_before_shift: true, status: 'pending', decided_by: null, decided_at: null,
  decision_note: null, cancelled_at: null, cancel_reason: null, replaces_request_id: null, updated_at: '2026-03-03T18:33:00Z',
  employee: { full_name: 'Ravi Sample', employee_code: '130', is_active: true },
}
const render = (over: Partial<QueueRow> = {}, own = false) => renderToStaticMarkup(
  <RequestReviewDrawer
    row={{ ...row, ...over }} punch={undefined} shift={{ scheduled_in_minutes: 600, scheduled_out_minutes: 1110 }} own={own}
    getToken={async () => null} onClose={() => {}} onDecide={async () => null}
  />,
).replace(/<!-- -->/g, '')

test('a pending request: the ask, its cost, the reason once, the mark, the salary choice and both decisions', () => {
  const html = render()
  for (const words of ['Left early', 'Wed 4 Mar at 2:03 pm', '4 h 27 min of the shift', '>Informed<', '9 h 57 min before the shift',
    'what about the 4 h 27 min?', 'Do not deduct', 'Deduct only some', 'Deduct as normal', '>Reject<', '>Approve<', 'nobody has decided it'])
    assert.ok(html.includes(words), words)
  assert.equal(html.split('Doctor appointment').length - 1, 1)
  assert.equal(html.split('Ravi Sample').length - 1, 1)
  assert.equal(html.includes('checked=""'), false, 'no salary choice is made for the admin')
})

test('leave has no salary choice, a sent-late request is Uninformed', () => {
  const html = render({ request_type: 'full_day_leave', departure_time: null, informed_before_shift: false })
  assert.equal(html.includes('type="radio"'), false)
  assert.ok(html.includes('>Uninformed<'))
  assert.ok(html.includes('>Approve<'))
})

test('nobody decides their own, and an approved one can only be changed to rejected', () => {
  const own = render({}, true)
  assert.equal(/>Approve<|>Reject</.test(own), false)
  assert.ok(own.includes('another admin must decide it'))
  const approved = render({ status: 'approved', decided_at: '2026-03-04T05:00:00Z' })
  assert.ok(approved.includes('Change to rejected'))
  assert.equal(approved.includes('Change to approved'), false)
})
