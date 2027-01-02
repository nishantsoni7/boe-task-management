// The simple task screen, run for real in jsdom: typing is kept, a double click is one action, Undo sends nothing,
// Send back needs a reason, and Back closes a task.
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
globalThis.fetch = (async (input: RequestInfo | URL) => { sent.push(String(input instanceof Request ? input.url : input)); return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }) }) as typeof fetch
const writes = () => sent.filter(u => /rpc\/(?!mark_task_read)|rest\/v1\/tasks|notify/.test(u))

const task = (id: string, title: string, over: Partial<WorkTask> = {}): WorkTask => ({
  id, title, note: null, status: 'working', priority: 'medium', is_urgent: false, due_date: istToday(), acknowledged_at: '2027-01-01T05:00:00Z',
  created_at: '2027-01-01T05:00:00Z', last_update_at: null, assigned_to: ME, created_by: OTHER, task_type: 'general', last: [], reads: [], files: [], ...over,
})
const TASKS = [
  task('a', '547-BE0007: send the photo', { last: [{ actor_id: OTHER, note: 'Any update?', created_at: '2027-01-01T06:00:00Z' }] }),
  task('b', 'Call the Jaipur client', { created_by: ME }),
  task('c', 'Chair picture', { created_by: ME, assigned_to: OTHER, status: 'pending_approval' }),
]

let cleanup: (() => void) | null = null
const clients: QueryClient[] = []
afterEach(async () => {
  cleanup?.(); cleanup = null
  // A read that lands after the clear would start a five-minute timer, and the file would wait for it.
  await new Promise(done => setTimeout(done, 50))
  for (const client of clients.splice(0)) client.clear()
  sent.length = 0
})

// The sign-in library renews on a timer, which would keep the file running for ever.
after(() => createClient().auth.stopAutoRefresh())

function open(query = '') {
  window.history.replaceState(null, '', `/tasks/work${query}`)
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false } } })
  client.setQueryData(workTasksKey(ME), TASKS)
  client.setQueryData(['user-names', 'all'], { [ME]: 'Ashok', [OTHER]: 'Mahendra Singh' })
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} }
  const tree = () => createElement(AppRouterContext.Provider, { value: router as never },
    createElement(SearchParamsContext.Provider, { value: new URLSearchParams(window.location.search) as never },
      createElement(QueryClientProvider, { client }, createElement(WorkScreen, { me: ME }))))
  const ui = mount(tree())
  clients.push(client)
  cleanup = () => ui.unmount()
  /** Next gives useSearchParams the new address after pushState; here it is handed over. */
  const follow = async () => { ui.render(tree()); await ui.settle() }
  return { ui, follow, row: (id: string) => ui.one(`#work-row-${id}`), box: () => ui.one<HTMLTextAreaElement>('textarea') }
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
  const form = t.ui.one<HTMLFormElement>('form')
  const { act } = await import('react')
  act(() => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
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
  assert.equal(window.location.search, '?task=a')
  assert.ok(t.ui.one('textarea'))
  window.history.replaceState(null, '', '/tasks/work'); await t.follow()
  assert.equal(t.ui.all('textarea').length, 0)
})
