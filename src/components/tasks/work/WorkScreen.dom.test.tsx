// The simple task screen, run for real in jsdom: typing is kept, a double click is one action, Undo sends nothing,
// Send back needs a reason, Back closes a task, and a new task is saved once and its person alerted.
// Run: npm run test:file -- src/components/tasks/work/WorkScreen.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { after, afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime'
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import type { WorkTask } from '@/lib/tasks/work/workList'
import { workTasksKey } from '@/hooks/queries/useWorkTasks'
import { createClient } from '@/lib/supabase/client'
import { istToday } from '@/lib/istDate'
import { WorkScreen } from './WorkScreen'

const ME = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'
globalThis.self ??= window
// The sign-in library opens one to talk to other windows; in Node an open channel keeps the file running for ever.
Reflect.deleteProperty(globalThis, 'BroadcastChannel')
window.matchMedia ??= (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://127.0.0.1:9'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'test'

const sent: string[] = []
/** What was written, by table or address. */
const posted: { to: string; body: Record<string, unknown> }[] = []
/** Answers other than an empty list, by a piece of the address. */
const answers = new Map<string, unknown>()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input)
  sent.push(url)
  const body = init?.method && init.method !== 'GET' && typeof init.body === 'string' ? JSON.parse(init.body) : null
  if (body) posted.push({ to: new URL(url, 'http://x').pathname, body })
  const single = new Headers(init?.headers).get('accept')?.includes('pgrst.object')
  const answer = [...answers].find(([piece]) => url.includes(piece))?.[1] ?? (single ? { id: 'new-id' } : [])
  return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
}) as typeof fetch
const writes = () => sent.filter(u => /rpc\/(?!mark_task_read)|rest\/v1\/tasks|notify/.test(u))

const task = (id: string, title: string, over: Partial<WorkTask> = {}): WorkTask => ({
  id, title, note: null, status: 'working', priority: 'medium', is_urgent: false, due_date: istToday(), acknowledged_at: '2027-01-01T05:00:00Z',
  created_at: '2027-01-01T05:00:00Z', last_update_at: null, assigned_to: ME, created_by: OTHER, task_type: 'general', order_number: null, completed_at: null, cancelled_at: null, waiting_on_text: null, last: [], reads: [], files: [], ...over,
})
const TASKS = [
  task('a', '547-BE0007: send the photo', { last: [{ actor_id: OTHER, note: 'Any update?', created_at: '2027-01-01T06:00:00Z' }] }),
  task('b', 'Call the Jaipur client', { created_by: ME }),
  task('c', 'Chair picture', { created_by: ME, assigned_to: OTHER, status: 'pending_approval' }),
]

const PANEL = '[aria-label="Open task"]'
let cleanup: (() => void) | null = null
const clients: QueryClient[] = []
afterEach(async () => {
  cleanup?.(); cleanup = null
  // A read that lands after the clear would start a five-minute timer, and the file would wait for it.
  await new Promise(done => setTimeout(done, 50))
  for (const client of clients.splice(0)) client.clear()
  sent.length = 0
  posted.length = 0
  answers.clear()
})

// The sign-in library renews on a timer, which would keep the file running for ever.
after(() => createClient().auth.stopAutoRefresh())

function open(query = '') {
  window.history.replaceState(null, '', `/tasks/work${query}`)
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false } } })
  client.setQueryData(workTasksKey(ME), TASKS)
  client.setQueryData(['user-names', 'all'], { [ME]: 'Ashok', [OTHER]: 'Mahendra Singh' })
  client.setQueryData(['users', 'active'], [{ id: ME, full_name: 'Ashok', team: 'sales' }, { id: OTHER, full_name: 'Mahendra Singh', team: 'operations' }])
  client.setQueryData(['top-tasks', ME], { pinnedIds: new Set(), tasks: [] })
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} }
  const tree = () => createElement(AppRouterContext.Provider, { value: router as never },
    createElement(SearchParamsContext.Provider, { value: new URLSearchParams(window.location.search) as never },
      createElement(QueryClientProvider, { client }, createElement(WorkScreen, { me: ME }))))
  const ui = mount(tree())
  clients.push(client)
  cleanup = () => ui.unmount()
  /** Next gives useSearchParams the new address after pushState; here it is handed over. */
  const follow = async () => { ui.render(tree()); await ui.settle() }
  return { ui, follow, row: (id: string) => ui.one(`#work-row-${id}`), box: () => ui.one<HTMLTextAreaElement>(`${PANEL} textarea`) }
}

async function submit(form: HTMLFormElement) {
  const { act } = await import('react')
  act(() => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
}

test('a half-written reply is still there after opening another task', async () => {
  const t = open()
  t.ui.click(t.row('a')); await t.follow()
  t.ui.type(t.box(), 'half a reply')
  t.ui.click(t.row('b')); await t.follow()
  assert.equal(t.box().value, '')
  t.ui.click(t.row('a')); await t.follow()
  assert.equal(t.box().value, 'half a reply')
  assert.match(t.row('a').textContent ?? '', /Draft/)
  t.ui.type(t.box(), '')
})

test('a double click on a tick finishes one task, and Undo sends nothing', async () => {
  const t = open()
  const tick = () => t.ui.one('button[aria-label="Mark done: Call the Jaipur client"]')
  t.ui.click(tick()); t.ui.click(tick())
  assert.match(t.ui.text(), /Done\.Undo/)
  assert.equal(t.ui.all('[data-going="true"]').length, 1)
  t.ui.click(t.ui.button('Undo'))
  await t.ui.settle()
  assert.equal(t.ui.all('[data-going="true"]').length, 0)
  assert.deepEqual(writes(), [])
})

test('leaving the screen sends what was held', async () => {
  const t = open()
  t.ui.click(t.ui.one('button[aria-label="Mark done: Call the Jaipur client"]'))
  assert.deepEqual(writes(), [])
  cleanup?.(); cleanup = null
  await new Promise(r => setTimeout(r, 20))
  assert.ok(writes().some(u => u.includes('change_task_status')), sent.join('\n'))
})

test('Send back asks for the reason first, and holds it until Undo has passed', async () => {
  const t = open('?view=by&task=c')
  await t.ui.settle()
  t.ui.click(t.ui.button('Send back'))
  assert.match(t.ui.text(), /What should Mahendra Singh change\?/)
  assert.equal(t.ui.button('Send back').disabled, true)
  t.ui.type(t.box(), 'Seat colour is wrong')
  await submit(t.ui.one<HTMLFormElement>(`${PANEL} form`))
  assert.match(t.ui.text(), /Sent back to Mahendra\.Undo/)
  assert.equal(t.ui.all('button[aria-label^="Approve"]').length, 0, 'one answer at a time')
  t.ui.click(t.ui.button('Undo')); await t.follow()
  assert.deepEqual(writes(), [])
  t.ui.click(t.row('c')); await t.follow()
  assert.equal(t.box().value, 'Seat colour is wrong', 'the reason is kept after Undo')
  t.ui.type(t.box(), '')
})

test('opening a task is a step in the address, so Back closes it', async () => {
  const t = open()
  t.ui.click(t.row('a')); await t.follow()
  assert.equal(window.location.search, '?view=my&task=a')
  assert.ok(t.box())
  window.history.replaceState(null, '', '/tasks/work'); await t.follow()
  assert.equal(t.ui.all(PANEL).length, 0)
})

test('the order number in front of a name has its own colour, and the name still reads whole', () => {
  const t = open()
  assert.equal(t.ui.one('#work-row-a .orderNo').textContent, '547-BE0007:')
  assert.equal(t.ui.one('#work-row-a .title').textContent, '547-BE0007: Send the photo')
  assert.equal(t.ui.all('#work-row-b .orderNo').length, 0)
})

const field = (t: ReturnType<typeof open>, label: string) => t.ui.one<HTMLInputElement>(`form[data-on] [aria-label="${label}"]`)
const addForm = (t: ReturnType<typeof open>) => t.ui.one<HTMLFormElement>('form[data-on]')

test('one line adds a task for me: the order is read from the title, and nobody is alerted', async () => {
  const t = open()
  t.ui.type(field(t, 'New task'), '557: send the fabric photo')
  await submit(addForm(t)); await submit(addForm(t))
  await t.ui.settle()
  const made = posted.filter(p => p.to === '/rest/v1/tasks')
  assert.equal(made.length, 1, 'pressing Enter twice is one task')
  const { title, assigned_to, created_by, order_number, priority, status } = made[0].body
  assert.deepEqual({ title, assigned_to, created_by, order_number, priority, status },
    { title: '557: send the fabric photo', assigned_to: ME, created_by: ME, order_number: '557', priority: 'medium', status: 'working' })
  assert.equal(sent.some(u => u.includes('notify-assignment')), false)
  assert.match(t.ui.text(), /Task added\./)
  assert.equal(field(t, 'New task').value, '')
})

test('the number in the name is the link to the order: editing the name changes it', async () => {
  const t = open('?view=by')
  t.ui.click(t.row('c')); await t.follow()
  t.ui.click(t.ui.one(`${PANEL} button[aria-label^="More actions"]`))
  t.ui.click(t.ui.all('[role="menuitem"]').find(b => /Edit text/.test(b.textContent ?? ''))!)
  t.ui.type(t.ui.one<HTMLTextAreaElement>(`${PANEL} textarea[aria-label="Task"]`), '552: chair picture')
  await submit(t.ui.one<HTMLFormElement>(`${PANEL} form`)); await t.ui.settle()
  assert.deepEqual(posted.find(p => p.to === '/rest/v1/tasks')?.body, { title: '552: chair picture', note: null, order_number: '552' })
})

test('a task for somebody else needs a person, asks about a similar one, and alerts them', async () => {
  const t = open('?view=by')
  t.ui.type(field(t, 'New task'), 'Send the packing photos')
  await submit(addForm(t)); await t.ui.settle()
  assert.match(t.ui.text(), /Choose who it is for\./)
  assert.equal(posted.length, 0)

  const person = t.ui.one<HTMLSelectElement>('#work-new-person')
  const { act } = await import('react')
  act(() => { person.value = OTHER; person.dispatchEvent(new Event('change', { bubbles: true })) })
  answers.set('/rest/v1/tasks?select=id%2Ctitle&', [{ id: 'z', title: 'Send the packing photos' }])
  await submit(addForm(t)); await t.ui.settle()
  assert.match(t.ui.text(), /A similar task is already open/)
  assert.equal(posted.length, 0)

  answers.set('notify-assignment', { status: 'created' })
  t.ui.click(t.ui.button('Add anyway')); await t.ui.settle()
  const made = posted.filter(p => p.to === '/rest/v1/tasks')
  assert.deepEqual([made.length, made[0].body.assigned_to, made[0].body.status], [1, OTHER, 'pending'])
  assert.ok(sent.some(u => u.includes('/api/tasks/new-id/notify-assignment')), sent.join('\n'))
  assert.match(t.ui.text(), /Task sent to Mahendra\./)
})

test('a new task being written survives a change of list, and Copy does not write over it', async () => {
  const t = open()
  t.ui.type(field(t, 'New task'), 'Half a task')
  t.ui.click(t.ui.all('nav button')[1]); await t.follow()
  assert.equal(field(t, 'New task').value, 'Half a task')
  t.ui.click(t.row('c')); await t.follow()
  t.ui.click(t.ui.one('button[aria-label^="More actions"]')); await t.ui.settle()
  t.ui.click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(b => b.textContent?.includes('Copy'))!); await t.follow()
  assert.match(t.ui.text(), /already writing a new task/)
  assert.equal(field(t, 'New task').value, 'Half a task')
  t.ui.type(field(t, 'New task'), 'Half a task!')
  t.ui.click(t.ui.button('Clear'))
  assert.equal(field(t, 'New task').value, '')
})

test('opening a task folds the new task box: one line, marked, with the words kept', async () => {
  const t = open('?view=by')
  t.ui.type(field(t, 'New task'), 'Send the packing photos')
  assert.equal(t.ui.button('Add').disabled, false)
  t.ui.click(t.row('c')); await t.follow()
  assert.equal(t.ui.all('[aria-label="Who it is for"]').length, 0)
  assert.match(t.ui.text(), /Not added yet/)
  t.ui.type(field(t, 'New task'), '')
  assert.equal(t.ui.button('Add').disabled, true, 'nothing to add, so no strong button')
})

test('the filters are in a menu; what is chosen stays in sight and is taken off one by one', async () => {
  const t = open('?view=by')
  assert.equal(t.ui.all('[aria-label="Priority"]').length, 0)
  t.ui.click(t.ui.one('#work-filter'))
  const pick = t.ui.one<HTMLSelectElement>('[role="group"] [aria-label="Priority"]')
  const { act } = await import('react')
  act(() => { pick.value = 'low'; pick.dispatchEvent(new Event('change', { bubbles: true })) })
  assert.match(t.ui.text(), /No task matches this filter/)
  t.ui.click(t.ui.one('h1'))
  assert.equal(t.ui.all('[aria-label="Priority"]').length, 0, 'a click elsewhere closes the menu')
  t.ui.click(t.ui.one('button[aria-label="Remove Low"]'))
  assert.doesNotMatch(t.ui.text(), /No task matches this filter/)
})

test('the Status of a task I have is a choice: On hold asks what it waits for first', async () => {
  const t = open('?task=a')
  await t.ui.settle()
  const status = () => t.ui.one<HTMLSelectElement>(`${PANEL} [aria-label="Status"]`)
  const { act } = await import('react')
  act(() => { status().value = 'hold'; status().dispatchEvent(new Event('change', { bubbles: true })) })
  assert.match(t.ui.text(), /What is it waiting for\?/)
  assert.equal(status().value, 'go', 'nothing is saved before the reason')
  assert.ok(!posted.some(p => p.to.endsWith('/change_task_status')))
})

test('Put on hold asks what it waits for, and saves it', async () => {
  answers.set('change_task_status', { status: 'waiting', acknowledged_at: '2027-01-01T05:00:00Z', last_update_at: '2027-01-02T05:00:00Z' })
  const t = open('?task=a')
  await t.ui.settle()
  t.ui.click(t.ui.one('button[aria-label^="More actions"]')); await t.ui.settle()
  t.ui.click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(b => b.textContent?.includes('hold'))!)
  assert.match(t.ui.text(), /What is it waiting for\?/)
  t.ui.type(t.box(), 'Fabric from the client')
  await submit(t.ui.one<HTMLFormElement>(`${PANEL} form`)); await t.ui.settle()
  const change = posted.find(p => p.to.endsWith('/change_task_status'))
  assert.ok(change && JSON.stringify(change.body).includes('Fabric from the client'), JSON.stringify(posted))
})

test('a number in the menu is what needs me: a reply owed, or work to approve', () => {
  const t = open()
  const numbers = t.ui.all('nav button').slice(0, 2).map(b => b.querySelector('em')?.textContent)
  assert.deepEqual(numbers, ['1', '1'])
})
