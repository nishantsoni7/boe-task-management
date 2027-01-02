// The simple task screen's rules: order numbers, replies, groups, the held actions, and what is sent for each answer.
// Run: npm run test:file -- src/lib/tasks/work/work.test.ts
import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { NO_FILTER, dayLabel, hasNewComment, isUnread, operationsTab, momentLabel, needsMyReply, orderTag, passes, searchGroups, searchWords, taskName, taskOrder, whoIsLate, workGroups, workStatus, type WorkTask } from './workList'
import { createHeldActions } from './heldActions'
import { approveTask, finishTask, sendBackTask } from './workActions'
import { savedTitle } from './newTask'

const ME = 'me', OTHER = 'other', TODAY = '2027-01-02'
const task = (over: Partial<WorkTask> = {}): WorkTask => ({
  id: 't', title: 'A task', note: null, status: 'pending', priority: 'medium', is_urgent: false, due_date: `${TODAY}T00:00:00+00:00`,
  acknowledged_at: null, created_at: '2027-01-01T05:00:00+00:00', last_update_at: null, assigned_to: ME, created_by: OTHER,
  task_type: 'general', order_number: null, completed_at: null, cancelled_at: null, waiting_on_text: null, last: [], reads: [], files: [], ...over,
})
const said = (actor_id: string, note: string | null, created_at = '2027-01-01T10:00:00+00:00') => [{ actor_id, note, created_at }]

test('the order number is read the way people type it, and sizes, money, rooms and quantities are not orders', () => {
  const no = (title: string) => orderTag(title).no
  assert.deepEqual(orderTag('335- Repair of chair'), { no: '335', item: '', text: 'Repair of chair' })
  assert.deepEqual(orderTag('547-BE0007: send the photo'), { no: '547', item: 'BE0007', text: 'Send the photo' })
  assert.equal(no('Order no -531 pending'), '531')
  assert.equal(no('Check PI 544 once'), '544')
  assert.equal(no('513 Bharghav'), '513')
  assert.deepEqual(orderTag('547'), { no: '547', item: '', text: '547' })
  for (const title of ['550 mm table top', '550/- to pay', '335 chairs for the lobby', '120 kg foam', 'Room 335 curtain', 'Rs 550 advance', 'Call 9876543210', '2027 plan', '12 tables', 'Order 550 mm sheets', '550.50 paid']) {
    assert.equal(no(title), '', title)
  }
  assert.equal(no('335: chairs for the lobby'), '335')
})

test('a reply is needed when the other person asked last, and not for a bare OK or one marked not needed', () => {
  const needs = (over: Partial<WorkTask>) => needsMyReply(task(over), ME)
  assert.equal(needs({ last: said(OTHER, 'Any update?') }), true)
  assert.equal(needs({ last: said(OTHER, null) }), true, 'a photo with no words')
  assert.equal(needs({ last: said(OTHER, 'Ok, but tell me the date') }), true)
  for (const ok of ['Ok', 'ok sir, thank you.', 'Done', 'Will share tomorrow']) assert.equal(needs({ last: said(OTHER, ok) }), false, ok)
  assert.equal(needs({ last: said(ME, 'Any update?') }), false)
  assert.equal(needs({ last: [] }), false)
  assert.equal(needs({ last: said(OTHER, 'Any update?'), status: 'completed' }), false)
  const mark = (at: string) => [{ user_id: ME, read_at: at, reply_not_needed_at: at }]
  assert.equal(needs({ last: said(OTHER, 'Any update?'), reads: mark('2027-01-01T11:00:00+00:00') }), false)
  assert.equal(needs({ last: said(OTHER, 'Any update?'), reads: mark('2027-01-01T09:00:00+00:00') }), true, 'asked again since')
})

test('status: "Not opened" is the giver\'s, and ends with any sign the person saw it', () => {
  const gave = (over: Partial<WorkTask> = {}) => workStatus(task({ created_by: ME, assigned_to: OTHER, ...over }), ME).label
  assert.equal(gave(), 'Not opened')
  assert.equal(gave({ reads: [{ user_id: OTHER, read_at: TODAY, reply_not_needed_at: null }] }), 'In progress')
  assert.equal(gave({ reads: [{ user_id: ME, read_at: TODAY, reply_not_needed_at: null }] }), 'Not opened', 'my own opening does not count')
  assert.equal(gave({ last: said(OTHER, 'Seen') }), 'In progress')
  assert.equal(gave({ acknowledged_at: TODAY }), 'In progress')
  assert.equal(gave({ status: 'pending_approval' }), 'Ready to approve')
  assert.equal(workStatus(task({ status: 'pending_approval' }), ME).label, 'Waiting for approval')
  assert.equal(workStatus(task({ status: 'blocked' }), ME).label, 'On hold')
  assert.equal(workStatus(task(), ME).label, 'In progress')
})

test('the Operations lists: what I handed in is finished for me and needs review for the giver', () => {
  const handedIn = task({ status: 'pending_approval', assigned_to: ME, created_by: OTHER })
  assert.equal(operationsTab(handedIn, ME), 'done')
  assert.equal(operationsTab(handedIn, OTHER), 'review')
  assert.equal(operationsTab(task({ status: 'waiting' }), ME), 'progress')
  assert.equal(operationsTab(task({ status: 'completed' }), OTHER), 'done')
})

test('unread: given and never opened, marked as unread, or answered since; never my own untouched task', () => {
  const given = task({ status: 'pending', acknowledged_at: null, assigned_to: ME, created_by: OTHER, created_at: '2027-01-01T05:00:00+00:00' })
  const read = (read_at: string) => [{ user_id: ME, read_at, reply_not_needed_at: null }]
  assert.equal(isUnread(given, ME), true)
  assert.equal(isUnread(given, OTHER), false, 'not to the person who gave it')
  assert.equal(isUnread({ ...given, reads: read('2027-01-01T06:00:00+00:00') }, ME), false)
  assert.equal(isUnread({ ...given, reads: read('1970-01-01T00:00:00+00:00') }, ME), true, 'Mark as Unread')
  assert.equal(isUnread({ ...given, reads: read('2027-01-01T06:00:00+00:00'), last: said(OTHER, 'Any update?') }, ME), true)
  assert.equal(isUnread(task({ assigned_to: ME, created_by: ME, status: 'working' }), ME), false)
})

test('a comment is new only after the task was opened once', () => {
  const read = (at: string) => [{ user_id: ME, read_at: at, reply_not_needed_at: null }]
  assert.equal(hasNewComment(task({ last: said(OTHER, 'hi') }), ME), false)
  assert.equal(hasNewComment(task({ last: said(OTHER, 'hi'), reads: read('2027-01-01T09:00:00+00:00') }), ME), true)
  assert.equal(hasNewComment(task({ last: said(OTHER, 'hi'), reads: read('2027-01-01T12:00:00+00:00') }), ME), false)
})

test('groups: every task once, late first, what waits for approval apart', () => {
  const due = (id: string, day: string | null, over: Partial<WorkTask> = {}) => task({ id, due_date: day, ...over })
  const list = [
    due('later', '2027-01-09'), due('none', null), due('today', TODAY), due('late', '2026-12-30'),
    due('sent', '2026-12-30', { status: 'pending_approval' }), due('given', TODAY, { created_by: ME, assigned_to: OTHER }),
    due('check', '2026-12-30', { created_by: ME, assigned_to: OTHER, status: 'pending_approval' }),
  ]
  const shape = (view: 'my' | 'by') => workGroups(list, ME, view, TODAY).map(g => [g.key, g.tasks.map(t => t.id)])
  assert.deepEqual(shape('my'), [['late', ['late']], ['today', ['today']], ['later', ['later', 'none']], ['approval', ['sent']]])
  assert.deepEqual(shape('by'), [['check', ['check']], ['today', ['given']]])
  const sameDay = [due('a', TODAY), due('b', TODAY, { priority: 'high' })]
  assert.deepEqual(workGroups(sameDay, ME, 'my', TODAY)[0].tasks.map(t => t.id), ['b', 'a'], 'High first within a day')
})

test('days and times are India\'s', () => {
  assert.equal(dayLabel('2027-01-03', TODAY), 'Tomorrow')
  assert.equal(dayLabel('2026-12-28', TODAY), '28 Dec')
  assert.equal(dayLabel('2025-12-28', TODAY), '28 Dec 2025')
  assert.equal(momentLabel('2027-01-01T20:00:00Z', TODAY), 'Today, 1:30 AM')
})

test('held actions: undo sends nothing, a second click is not a second action, leaving sends at once, each only once', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const ran: string[] = []
    const h = createHeldActions(() => {}, 5000)
    assert.equal(h.hold('a', 'Done.', () => ran.push('a')), true)
    assert.equal(h.hold('a', 'Done.', () => ran.push('a again')), false)
    h.hold('b', 'Done.', () => ran.push('b'))
    mock.timers.tick(4999)
    assert.equal(ran.length, 0)
    h.undoAll()
    mock.timers.tick(10_000)
    assert.equal(ran.length, 0)
    h.hold('c', 'Done.', () => ran.push('c'))
    h.sendAll()
    mock.timers.tick(10_000)
    assert.deepEqual(ran, ['c'])
    h.hold('d', 'Done.', () => ran.push('d'))
    mock.timers.tick(5000)
    assert.deepEqual(ran, ['c', 'd'])
    assert.deepEqual(h.list(), [])
  } finally { mock.timers.reset() }
})

/** Records every call in order. `fail` maps a function name to the database's refusal. */
function database(fail: Record<string, { message: string; code: string }> = {}) {
  const calls: string[] = []
  const chain = (result: unknown) => {
    const c: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'gt', 'limit', 'abortSignal']) c[m] = () => c
    c.single = () => Promise.resolve(result)
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok)
    return c
  }
  const client = {
    rpc(name: string, args: Record<string, unknown>) {
      const key = name === 'transition_task_review' ? String(args.p_action) : name
      calls.push(args.p_note ? `${key}: ${args.p_note}` : key)
      const error = fail[key] ?? null
      return { abortSignal: () => Promise.resolve({ error, data: error ? null : { status: args.p_status ?? 'working', acknowledged_at: 'now', last_update_at: 'now' } }) }
    },
    from: (table: string) => ({
      insert: (row: { note: string }) => { calls.push(`comment: ${row.note}`); return chain({ data: { id: 'c1', created_at: 'now' }, error: null }) },
      update: () => { calls.push(`update ${table}`); return chain({ error: null }) },
      select: () => chain({ data: null, error: { message: 'unreadable' } }),
    }),
  }
  return { client: client as unknown as SupabaseClient, calls }
}

test('what is sent for Mark done, Approve and Send back', async () => {
  const realFetch = globalThis.fetch, realError = console.error
  globalThis.fetch = (async () => new Response('{}')) as typeof fetch
  console.error = () => {}
  try {
    const given = database()
    assert.deepEqual(await finishTask(given.client, task(), ME, ''), { ok: true })
    assert.deepEqual(given.calls, ['acknowledge_task', 'submit'], 'acknowledged first, then sent for approval')

    const seen = database()
    await finishTask(seen.client, task({ acknowledged_at: 'x', status: 'working' }), ME, ' Photo taken ')
    assert.deepEqual(seen.calls, ['comment: Photo taken', 'update tasks', 'submit'])

    const own = database()
    await finishTask(own.client, task({ created_by: ME }), ME, '')
    assert.deepEqual(own.calls, ['change_task_status'], 'my own task needs nobody')

    const proof = database({ change_task_status: { message: 'DAY_CLOSE_PROOF_REQUIRED: Add proof before finishing this task: post an update.', code: 'P0001' } })
    const refused = await finishTask(proof.client, task({ created_by: ME }), ME, '')
    assert.equal(refused.ok, false)
    assert.equal(!refused.ok && refused.needsNote, true)

    const back = database()
    await sendBackTask(back.client, task({ status: 'pending_approval', created_by: ME, assigned_to: OTHER }), ME, ' Wrong colour ')
    assert.deepEqual(back.calls, ['return: Wrong colour'], 'the typed words are the reason')

    const late = database({ approve: { message: 'TASK_REVIEW_FORBIDDEN: Only the task creator can approve this task', code: '42501' } })
    assert.deepEqual(await approveTask(late.client, task(), ME, 'Good'), { ok: false, message: 'Only the task creator can approve this task', commentSent: true })
  } finally { globalThis.fetch = realFetch; console.error = realError }
})

test('a chosen order number wins over the title, and "no order" stays no order', () => {
  const order = (title: string, order_number: string | null) => taskOrder(task({ title, order_number }))
  assert.deepEqual(order('547-BE0007: send the photo', null), { no: '547', item: 'BE0007', text: 'Send the photo' })
  assert.deepEqual(order('547-BE0007: send the photo', '547'), { no: '547', item: 'BE0007', text: 'Send the photo' })
  assert.deepEqual(order('547: send the photo', '552'), { no: '552', item: '', text: '547: send the photo' })
  assert.deepEqual(order('547: send the photo', ''), { no: '', item: '', text: '547: send the photo' })
  assert.equal(orderTag('0557: fabric').no, '557', 'as the Orders pages show it')
})

test('the order number stands in front of the name, once', () => {
  const name = (title: string, order_number: string | null = null) => taskName(task({ title, order_number }))
  assert.equal(name('335- repair of 4 chairs'), '335: Repair of 4 chairs')
  assert.equal(name('547-BE0007: send the photo'), '547-BE0007: Send the photo')
  assert.equal(name('Order no -531 pending approval'), 'Order no -531 pending approval')
  assert.equal(name('Send the photo', '552'), '552: Send the photo')
  assert.equal(name('Call the client'), 'Call the client')
})

test('a new task keeps the order in its title only when the words do not say it', () => {
  assert.equal(savedTitle({ title: ' 547: photo ', order: null }), '547: photo')
  assert.equal(savedTitle({ title: '547: photo', order: '547' }), '547: photo')
  assert.equal(savedTitle({ title: 'Send the photo', order: '547' }), '547: Send the photo')
  assert.equal(savedTitle({ title: '547: photo', order: '' }), '547: photo')
})

test('pinned tasks lead My tasks and are not listed twice', () => {
  const tasks = [task({ id: 'late', due_date: '2026-12-30' }), task({ id: 'pin', due_date: '2027-01-09' }), task({ id: 'now' })]
  const groups = workGroups(tasks, ME, 'my', TODAY, new Set(['pin']))
  assert.deepEqual(groups.map(g => [g.key, g.tasks.map(t => t.id)]), [['pinned', ['pin']], ['late', ['late']], ['today', ['now']]])
})

test('the filter matches person, priority and status together', () => {
  const held = task({ status: 'waiting', priority: 'high' })
  assert.equal(passes(held, NO_FILTER, ME), true)
  assert.equal(passes(held, { person: OTHER, priority: 'high', status: 'hold' }, ME), true)
  assert.equal(passes(held, { person: 'third', priority: 'high', status: 'hold' }, ME), false)
  assert.equal(passes(held, { ...NO_FILTER, status: 'reply' }, ME), false)
  assert.equal(passes(task({ created_by: ME, assigned_to: OTHER }), { ...NO_FILTER, status: 'unopened' }, ME), true)
})

test('"Who is late" counts what I gave, not what waits for my approval, and "last reply" is theirs', () => {
  const gave = (over: Partial<WorkTask>) => task({ created_by: ME, assigned_to: OTHER, due_date: '2026-12-30', ...over })
  const rows = whoIsLate([
    gave({ last: said(OTHER, 'Tomorrow') }), gave({ status: 'pending_approval', last: said(ME, 'Any update?', '2027-01-02T10:00:00+00:00') }), gave({ last: [] }),
    gave({ assigned_to: 'third', due_date: TODAY, acknowledged_at: TODAY }), task({ due_date: '2026-12-01' }),
  ], ME, TODAY)
  assert.deepEqual(rows, [
    { id: OTHER, open: 3, late: 2, unopened: 1, last: '2027-01-01T10:00:00+00:00' },
    { id: 'third', open: 1, late: 0, unopened: 0, last: null },
  ])
})

test('a search is cut into plain words, so nothing typed can change the question asked of the database', () => {
  assert.deepEqual(searchWords('  Chair, 547%)or(id.eq.1 '), ['chair', '547', 'or', 'id', 'eq'])
  assert.deepEqual(searchWords('कुर्सी'), ['कुर्सी'])
  assert.deepEqual(searchWords('%*,()'), [])
  const groups = searchGroups([task({ id: 'old', status: 'completed', completed_at: '2026-12-01' }), task({ id: 'new', status: 'cancelled', cancelled_at: '2026-12-20' }), task({ id: 'open' })], TODAY)
  assert.deepEqual(groups.map(g => g.tasks.map(t => t.id)), [['open'], ['new', 'old']])
})
