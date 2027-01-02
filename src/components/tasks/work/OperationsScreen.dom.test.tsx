// The Operations screen, run for real in jsdom: a message starts as a task, somebody without Messages still gets the task,
// the tick takes the typed words along, Send back needs a reason, and nothing is on the menu that the other app does not have.
// Run: npm run test:file -- src/components/tasks/work/OperationsScreen.dom.test.tsx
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
import { OperationsScreen } from './OperationsScreen'

const ME = '11111111-1111-4111-8111-111111111111', ASHOK = '22222222-2222-4222-8222-222222222222', DHRUV = '33333333-3333-4333-8333-333333333333'
globalThis.self ??= window
Reflect.deleteProperty(globalThis, 'BroadcastChannel')
window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://127.0.0.1:9'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'test'

const posted: { to: string; body: Record<string, unknown> }[] = []
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input), 'http://x')
  if (init?.method && init.method !== 'GET' && typeof init.body === 'string') posted.push({ to: url.pathname, body: JSON.parse(init.body) })
  const single = new Headers(init?.headers).get('accept')?.includes('pgrst.object')
  const answer = url.pathname.endsWith('message_people') ? [ASHOK] : url.pathname.endsWith('notify-assignment') ? { status: 'created' } : single ? { id: 'new-id' } : []
  return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
}) as typeof fetch
const made = (table: string) => posted.filter(p => p.to === `/rest/v1/${table}`).map(p => p.body)

const task = (id: string, title: string, over: Partial<WorkTask> = {}): WorkTask => ({
  id, title, note: null, status: 'working', priority: 'medium', is_urgent: false, due_date: null, acknowledged_at: '2027-01-01T05:00:00Z',
  created_at: '2027-01-01T05:00:00Z', last_update_at: null, assigned_to: ME, created_by: ASHOK, task_type: 'general', order_number: null, completed_at: null, cancelled_at: null, waiting_on_text: null, last: [], reads: [], files: [], ...over,
})
const TASKS = [
  task('a', '547-BE0007: send the photo'),
  task('b', 'Table drawing', { created_by: ME, assigned_to: ASHOK, status: 'pending_approval' }),
  task('c', 'Packing photos', { status: 'pending_approval' }),
]

let cleanup: (() => void) | null = null
const clients: QueryClient[] = []
afterEach(async () => {
  cleanup?.(); cleanup = null
  await new Promise(done => setTimeout(done, 50))
  for (const client of clients.splice(0)) client.clear()
  posted.length = 0
})
after(() => createClient().auth.stopAutoRefresh())

async function open(query = '') {
  window.history.replaceState(null, '', `/tasks/work${query}`)
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false } } })
  client.setQueryData(workTasksKey(ME), TASKS)
  client.setQueryData(['user-names', 'all'], { [ME]: 'Mahendra Singh', [ASHOK]: 'Ashok Sharma', [DHRUV]: 'Dhruv Purohit' })
  client.setQueryData(['users', 'active'], [[ME, 'Mahendra Singh', 'operations'], [ASHOK, 'Ashok Sharma', 'sales'], [DHRUV, 'Dhruv Purohit', 'sales']].map(([id, full_name, team]) => ({ id, full_name, team })))
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} }
  const tree = () => createElement(AppRouterContext.Provider, { value: router as never },
    createElement(SearchParamsContext.Provider, { value: new URLSearchParams(window.location.search) as never },
      createElement(QueryClientProvider, { client }, createElement(OperationsScreen, { me: ME }))))
  const ui = mount(tree())
  clients.push(client)
  cleanup = () => ui.unmount()
  const follow = async () => { ui.render(tree()); for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 10)); await ui.settle() } }
  await follow()
  return { ui, follow, box: () => ui.one<HTMLTextAreaElement>('form textarea') }
}
async function submit(form: HTMLFormElement) {
  const { act } = await import('react')
  act(() => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
}

test('the menu is Home, DMs, Tasks, Team, Alerts and Me, and nothing else', async () => {
  const t = await open()
  assert.deepEqual(t.ui.all('nav[aria-label="Menu"] button').map(b => b.textContent?.replace(/^(MS)/, '')), ['Home', 'DMs', 'Tasks', 'Team', 'Alerts', 'Me'])
  assert.match(t.ui.text(), /Your Messages/)
})

test('a message starts as a task without a date; switched off it is only a message, and stays off', async () => {
  const t = await open(`?view=messages&with=${ASHOK}`)
  t.ui.type(t.box(), 'Share the table drawing\nApproved one only')
  await submit(t.ui.one<HTMLFormElement>('form')); await t.follow()
  const { title, note, assigned_to, due_date, priority } = made('tasks')[0]
  assert.deepEqual({ title, note, assigned_to, due_date, priority }, { title: 'Share the table drawing', note: 'Share the table drawing\nApproved one only', assigned_to: ASHOK, due_date: null, priority: 'medium' })
  assert.deepEqual(made('direct_messages').map(m => [m.recipient_id, m.task_id]), [[ASHOK, 'new-id']])

  posted.length = 0
  const toggle = () => t.ui.one('button[title="Make it a task"]')
  assert.equal(toggle().getAttribute('aria-pressed'), 'true')
  t.ui.click(toggle())
  t.ui.type(t.box(), 'Thank you')
  await submit(t.ui.one<HTMLFormElement>('form')); await t.follow()
  assert.equal(made('tasks').length, 0)
  assert.deepEqual(made('direct_messages').map(m => [m.body, m.task_id]), [['Thank you', null]])
  assert.equal(toggle().getAttribute('aria-pressed'), 'false')
})

test('somebody without Messages gets the task, and no message is written', async () => {
  const t = await open(`?view=messages&with=${DHRUV}`)
  assert.match(t.ui.text(), /Dhruv does not have Messages yet/)
  assert.equal(t.ui.one<HTMLButtonElement>('button[title="Make it a task"]').disabled, true)
  t.ui.type(t.box(), 'Send the approved drawing')
  await submit(t.ui.one<HTMLFormElement>('form')); await t.follow()
  assert.deepEqual(made('tasks').map(b => b.assigned_to), [DHRUV])
  assert.deepEqual(made('direct_messages'), [])
  assert.match(t.ui.text(), /Task sent to Dhruv\./)
})

test('what I handed in is under Completed, not lost; my own list shows what is left to do', async () => {
  const t = await open('?view=my')
  const rows = () => t.ui.all('[aria-label="Tasks"] [data-going]').map(r => r.textContent)
  assert.deepEqual(rows(), ['547-BE0007: send the photoAshok Sharma'])
  t.ui.click(t.ui.button('Completed')); await t.follow()
  assert.deepEqual(rows(), ['Packing photosAshok Sharma, waiting for approval'])
})

test('the tick in the list takes along what is typed in that task, after Undo has passed', async () => {
  const t = await open('?view=my&task=a')
  t.ui.type(t.box(), 'Photo sent on the order')
  t.ui.click(t.ui.one('[aria-label="Tasks"] button[aria-label^="Mark done"]')); await t.follow()
  assert.match(t.ui.text(), /Done\. Ashok will check it\.Undo/)
  assert.deepEqual(made('task_activity_log'), [])
  cleanup?.(); cleanup = null
  await new Promise(r => setTimeout(r, 30))
  assert.deepEqual(made('task_activity_log').map(b => b.note), ['Photo sent on the order'])
})

test('Send back asks for the reason; the tick approves', async () => {
  const t = await open('?view=by&task=b')
  t.ui.click(t.ui.button('Send back'))
  assert.match(t.ui.text(), /What should Ashok Sharma change\?/)
  await submit(t.ui.one<HTMLFormElement>('form'))
  assert.doesNotMatch(t.ui.text(), /Sent back/)
  t.ui.type(t.box(), 'Wrong leg shape')
  await submit(t.ui.one<HTMLFormElement>('form')); await t.follow()
  assert.match(t.ui.text(), /Sent back to Ashok\.Undo/)
  t.ui.click(t.ui.button('Undo')); await t.follow()
  assert.equal(t.ui.all('button[aria-label^="Approve"]').length, 0, 'back on In progress, which has no tick for work I gave')
  assert.deepEqual(posted.filter(p => !/mark_task_read|message_|resolve_/.test(p.to)), [])
})
