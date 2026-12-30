/**
 * A sleeping BOE One window must never hold up another one.
 *
 * On a phone, a background window that is asleep keeps the browser's sign-in lock. A page opened from a phone
 * alert then waited for it for ever and never asked for any data (30 Dec 2026). Here the browser's lock is one
 * that is never given: reading the session must still answer.
 *
 * Run: npm run test:file -- src/lib/supabase/client.dom.test.ts
 */
import '@/lib/testing/domHarness' // first: it installs the window and document
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('the session is read even when another window never lets go of the browser lock', async () => {
  let asked = 0
  Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: { request: () => { asked += 1; return new Promise(() => {}) } },
  })
  // An open channel would keep this test run alive for ever.
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined })
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://sample.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sample'
  const { createClient } = await import('./client')
  const client = createClient()

  let timer: NodeJS.Timeout | undefined
  const answer = await Promise.race([
    client.auth.getSession().then(() => 'answered'),
    new Promise(resolve => { timer = setTimeout(() => resolve('still waiting'), 1500) }),
  ])
  clearTimeout(timer)
  await client.auth.stopAutoRefresh()

  assert.equal(answer, 'answered')
  assert.equal(asked, 0)
})

test('a renewal that is never answered is given up and asked again; other requests get no limit', async t => {
  const limits: number[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    limits.push(ms)
    const soon = new AbortController()
    setTimeout(() => soon.abort(), 20)
    return soon.signal
  })
  t.mock.method(console, 'error', () => {}) // the library prints the request it gave up on
  const expires_at = Math.floor(Date.now() / 1000) + 3600
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const session = {
    access_token: `${part({ alg: 'HS256' })}.${part({ sub: 'u1', exp: expires_at })}.c2ln`,
    refresh_token: 'next', token_type: 'bearer', expires_in: 3600, expires_at, user: { id: 'u1' },
  }
  let renewals = 0
  let otherSignal: unknown = 'not asked'
  t.mock.method(globalThis, 'fetch', (url: RequestInfo | URL, init?: RequestInit) => {
    if (!String(url).includes('grant_type=refresh_token')) {
      otherSignal = init?.signal
      return Promise.resolve(Response.json([]))
    }
    renewals += 1
    if (renewals > 1) return Promise.resolve(Response.json(session))
    return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('timed out'))))
  })
  const { createClient } = await import('./client')
  const client = createClient()

  let timer: NodeJS.Timeout | undefined
  const answer = await Promise.race([
    client.auth.refreshSession({ refresh_token: 'old' }).then((r: { data: { user: { id: string } | null } }) => r.data.user?.id),
    new Promise(resolve => { timer = setTimeout(() => resolve('still waiting'), 3000) }),
  ])
  clearTimeout(timer)
  assert.equal(answer, 'u1') // first: without the limit, the requests below would wait for ever too
  await client.from('orders').select('id')
  await client.auth.stopAutoRefresh()

  assert.equal(renewals, 2)
  assert.deepEqual(limits, [8000, 8000])
  assert.ok(!otherSignal, 'an ordinary request must not be cut short')
})
