/**
 * Approve and Reject on a phone alert: the real public/sw.js, run with a stand-in for the browser.
 *
 * Run: npm run test:file -- src/lib/push/alertButtons.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { buildPushPayload, type PushSourceRow } from '@/lib/push/pushPolicy'

const REQUEST = '33333333-3333-4333-8333-333333333333'
const source = (type: string) => ({
  id: '11111111-1111-4111-8111-111111111111', user_id: '22222222-2222-4222-8222-222222222222', task_id: null, entity_id: REQUEST,
  type, title: 'Ravi wants to leave early', body: 'Wed 30 Dec at 2:00 pm · Uninformed', is_digest: false,
}) as PushSourceRow

type Shown = { title: string; body: string; tag: string; data: { url: string; request?: string | null }; actions?: { action: string }[] }

function worker(answer: () => Promise<Response>) {
  const handlers: Record<string, (e: unknown) => void> = {}
  const shown: Shown[] = [], opened: string[] = [], asked: [string, RequestInit][] = []
  const self = {
    location: { origin: 'https://boe.test' },
    addEventListener: (name: string, fn: (e: unknown) => void) => { handlers[name] = fn },
    skipWaiting: () => {},
    registration: { showNotification: async (title: string, o: Omit<Shown, 'title'>) => { shown.push({ title, ...o }) } },
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async (url: string) => { opened.push(url) } },
  }
  vm.runInNewContext(readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8'), {
    self, URL, AbortSignal, fetch: (url: string, init: RequestInit) => { asked.push([url, init]); return answer() },
  })
  const fire = async (name: string, event: object) => { let work: unknown; handlers[name]({ ...event, waitUntil: (p: unknown) => { work = p } }); await work }
  return {
    shown, opened, asked,
    push: (payload: unknown) => fire('push', { data: { json: () => payload } }),
    tap: (action: string) => { const n = shown.at(-1)!; return fire('notificationclick', { action, notification: { ...n, close: () => {} } }) },
  }
}
const ok = async () => new Response('{"ok":true}', { status: 200 })

test('an attendance request alert has Approve and Reject; no other alert does', async () => {
  const w = worker(ok)
  await w.push(buildPushPayload(source('attendance_request_submitted')))
  assert.deepEqual([...w.shown[0].actions!].map(a => a.action), ['approve', 'reject'])
  await w.push(buildPushPayload(source('attendance_request_decided')))
  await w.push(buildPushPayload(source('finance_handover_requested')))
  assert.deepEqual(w.shown.slice(1).map(n => n.actions!.length), [0, 0])
})

test('Approve asks the server once, opens nothing, and says it is approved', async () => {
  const w = worker(ok)
  await w.push(buildPushPayload(source('attendance_request_submitted')))
  await w.tap('approve')
  assert.equal(w.asked.length, 1)
  assert.equal(w.asked[0][0], `/api/attendance-requests/${REQUEST}/approve-from-alert`)
  assert.equal((w.asked[0][1].headers as Record<string, string>)['x-boe-alert'], '1')
  assert.deepEqual(w.opened, [])
  assert.deepEqual([w.shown[1].title, w.shown[1].body, w.shown[1].tag], ['Approved', 'Ravi wants to leave early', w.shown[0].tag])
})

test('a refused or failed Approve says so and never says Approved', async () => {
  for (const [answer, words, title = 'Not approved yet'] of [
    [async () => new Response('{"error":"Work is pending."}', { status: 409 }), /Work is pending/],
    [async () => new Response('{}', { status: 401 }), /Sign in/],
    [async () => { throw new Error('offline') }, /did not answer/, 'Please check this request'],
  ] as [() => Promise<Response>, RegExp, string?][]) {
    const w = worker(answer)
    await w.push(buildPushPayload(source('attendance_request_submitted')))
    await w.tap('approve')
    assert.equal(w.shown[1].title, title)
    assert.match(w.shown[1].body, words)
    await w.tap('')
    assert.match(w.opened[0], new RegExp(REQUEST))
  }
})

test('Reject opens the request with the reasons, a tap opens the request', async () => {
  const w = worker(ok)
  await w.push(buildPushPayload(source('attendance_request_submitted')))
  await w.tap('reject')
  await w.tap('')
  assert.deepEqual(w.opened, [`https://boe.test/attendance/requests?request=${REQUEST}&decide=reject`, `https://boe.test/attendance/requests?request=${REQUEST}`])
  assert.equal(w.asked.length, 0)
})

test('an id that is not an id gets no buttons', async () => {
  const w = worker(ok)
  await w.push({ title: 'x', body: 'y', url: '/', tag: 't', request: '../../admin' })
  assert.equal(w.shown[0].actions!.length, 0)
})
