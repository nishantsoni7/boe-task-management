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
