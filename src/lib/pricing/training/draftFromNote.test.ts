import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftFromNote } from './api'
import { parseDraft } from './draft'

// "In your words": the route has already run parseDraft; the browser must keep what it sends. Made-up rupees (public repository).
test('the route’s draft reaches the screen with its written total, size and set count', async (t) => {
  const sent = parseDraft({ rows: [{ element: 'Frame', way: 'amount', amount: 900 }], stated_total: 950, width_in: 30, depth_in: 20, height_in: 18, per_set: 2, missing: [] })
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, draft: sent }))
  const supabase = { auth: { getSession: async () => ({ data: { session: { access_token: 'test' } } }) } }
  assert.deepEqual(await draftFromNote(supabase as unknown as Parameters<typeof draftFromNote>[0], 'a made-up note'), sent)
})
