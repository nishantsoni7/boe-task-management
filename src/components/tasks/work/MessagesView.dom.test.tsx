// Messages, run for real in jsdom: a draft is kept and never lost to a failed send, a second press is one message, opening a
// chat marks it seen, and the admin's reading neither writes nor marks.
// Run: npm run test:file -- src/components/tasks/work/MessagesView.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { after, afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { MessagesView } from './MessagesView'

const ME = '11111111-1111-4111-8111-111111111111', MAH = '22222222-2222-4222-8222-222222222222', SHR = '33333333-3333-4333-8333-333333333333', LEFT = '44444444-4444-4444-8444-444444444444'
globalThis.self ??= window
Reflect.deleteProperty(globalThis, 'BroadcastChannel')
window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://127.0.0.1:9'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'test'

const posted: { to: string; body: Record<string, unknown> }[] = []
let refuse = false
const talk = [{ id: 'm1', sender_id: MAH, recipient_id: ME, body: 'Is this colour ok?', task_id: null, file_path: null, file_name: null, created_at: '2027-01-02T06:00:00Z', read_at: null }]
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
  if (init?.method === 'POST') {
    const body = JSON.parse(String(init.body ?? '{}'))
    if (url.pathname.endsWith('message_conversations')) return json(body.p_person === SHR ? [chat(MAH, 'Mahendra Singh')] : [chat(MAH, 'Mahendra Singh', 1), chat(LEFT, 'Namrata')])
    if (url.pathname.endsWith('message_people')) return json([MAH, SHR])
    posted.push({ to: url.pathname, body })
    return refuse ? json({ message: 'down', code: 'XX000' }, 500) : new Response(null, { status: 201 })
  }
  return json(url.searchParams.get('pair')?.includes(MAH) ? talk : [])
}) as typeof fetch
const chat = (other_id: string, other_name: string, unread = 0) => ({ other_id, other_name, sender_id: other_id, body: 'Is this colour ok?', file_name: null, task_id: null, created_at: '2027-01-02T06:00:00Z', unread })
const sent = () => posted.filter(p => p.to.endsWith('direct_messages'))
const seen = () => posted.filter(p => p.to.endsWith('mark_messages_read'))

let cleanup: (() => void) | null = null
const clients: QueryClient[] = []
afterEach(async () => {
  cleanup?.(); cleanup = null
  await new Promise(done => setTimeout(done, 50))
  for (const client of clients.splice(0)) client.clear()
  posted.length = 0
  refuse = false
})
after(() => createClient().auth.stopAutoRefresh())

async function open(other: string | null, reading: string | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  const went: unknown[] = []
  const tree = (o: string | null) => createElement(QueryClientProvider, { client }, createElement(MessagesView, {
    me: ME, today: '2027-01-02', team: 'sales', names: { [ME]: 'Ashok', [MAH]: 'Mahendra Singh', [SHR]: 'Shravi Mehta' }, supabase: createClient(),
    reading, mayReadAll: reading !== null, other: o, go: next => went.push(next), onOpenTask() {}, onSay() {},
  }))
  const ui = mount(tree(other))
  clients.push(client)
  cleanup = () => ui.unmount()
  const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 10)); await ui.settle() } }
  await settle()
  return { ui, went, settle, to: async (o: string | null) => { ui.render(tree(o)); await settle() }, box: () => ui.one<HTMLTextAreaElement>('textarea') }
}
async function press(form: HTMLFormElement, times = 1) {
  const { act } = await import('react')
  act(() => { for (let i = 0; i < times; i++) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
}

test('opening a chat marks it seen up to the newest message on screen', async () => {
  const t = await open(MAH)
  assert.match(t.ui.text(), /Is this colour ok\?/)
  assert.match(t.ui.text(), /The admin can read messages here\./)
  assert.deepEqual(seen()[0]?.body, { p_from: MAH, p_until: '2027-01-02T06:00:00Z' })
})

test('pressing Send twice sends one message, and the box is empty after', async () => {
  const t = await open(MAH)
  t.ui.type(t.box(), 'Yes, go ahead')
  await press(t.ui.one<HTMLFormElement>('form'), 2)
  await t.settle()
  assert.deepEqual(sent().map(p => [p.body.recipient_id, p.body.body, p.body.task_id]), [[MAH, 'Yes, go ahead', null]])
  assert.equal('sender_id' in sent()[0].body, false, 'the database fills in who wrote it')
  assert.equal(t.box().value, '')
})

test('a message that did not go stays in the box, and goes again under the same id', async () => {
  const t = await open(MAH)
  refuse = true
  t.ui.type(t.box(), 'Please wait')
  await press(t.ui.one<HTMLFormElement>('form')); await t.settle()
  assert.match(t.ui.text(), /not sent/)
  assert.equal(t.box().value, 'Please wait')
  refuse = false
  await press(t.ui.one<HTMLFormElement>('form')); await t.settle()
  assert.equal(sent().length, 2)
  assert.equal(sent()[0].body.id, sent()[1].body.id)
})

test('half-written words wait for their own person', async () => {
  const t = await open(MAH)
  t.ui.type(t.box(), 'half a message')
  await t.to(SHR)
  assert.equal(t.box().value, '')
  await t.to(MAH)
  assert.equal(t.box().value, 'half a message')
  t.ui.type(t.box(), '')
})

test('somebody who left can be read, not written to', async () => {
  const t = await open(LEFT)
  assert.equal(t.ui.all('textarea').length, 0)
  assert.match(t.ui.text(), /Namrata cannot get messages here at the moment/)
})

test('the admin reads another person\'s chat: no box, nothing marked as seen', async () => {
  const t = await open(MAH, SHR)
  assert.match(t.ui.text(), /Shravi Mehta and Mahendra Singh/)
  assert.match(t.ui.text(), /only reading/)
  assert.equal(t.ui.all('textarea').length, 0)
  assert.deepEqual(posted, [])
})
