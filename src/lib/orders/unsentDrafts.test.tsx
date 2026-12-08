/**
 * PI DRAFTS TO FINISH (owner, 2026-12-08: "nobody forgets"): the one read, the For you card and the Orders
 * dashboard strip, drawn from real components.
 *
 * Run:
 *   npm run test:file -- src/lib/orders/unsentDrafts.test.tsx
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { UnsentDraftsStrip, UnsentDraftsStripView } from '@/components/orders/dashboard/UnsentDraftsStrip'
import { isItemOn, itemApplies, NO_FOR_YOU_ACCESS } from '@/lib/modules/forYouCatalogue'
import { piDraftCard } from '@/lib/modules/forYouWork'
import {
  UNSENT_DRAFTS_LOAD_FAILED, draftAgeSeconds, draftAgeText, isDraftOverdue, unsentDraftsQuery, unsentDraftsTitle,
  type UnsentDraftRow,
} from './unsentDrafts'

const NOW = Date.parse('2026-12-08T12:00:00Z')
const HOUR = 3600_000
const row = (n: number, hoursAgo: number, o: Partial<UnsentDraftRow> = {}): UnsentDraftRow => ({
  id: `d${n}`, client_name: `Hotel ${n}`, bill_to_name: null, draft_reference: `PID-0030${n}`,
  created_at: new Date(NOW - hoursAgo * HOUR).toISOString(), ...o,
})
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const src = (path: string) => readFileSync(path, 'utf8')

describe('the one read', () => {
  test('the reader’s own drafts only, never one reserved for deletion, oldest first, counted', () => {
    const calls: unknown[][] = []
    const chain: Record<string, (...a: unknown[]) => unknown> = {}
    for (const m of ['from', 'select', 'eq', 'is', 'order', 'limit']) chain[m] = (...a) => { calls.push([m, ...a]); return chain }
    unsentDraftsQuery(chain as unknown as SupabaseClient, 'me', 5)
    assert.deepEqual(calls, [
      ['from', 'order_submissions'],
      ['select', 'id, client_name, bill_to_name, draft_reference, created_at', { count: 'exact' }],
      ['eq', 'status', 'draft'],
      ['eq', 'created_by', 'me'],
      ['is', 'deletion_claim_token', null],
      ['order', 'created_at', { ascending: true }],
      ['limit', 5],
    ])
  })

  test('both places read it, so they cannot disagree', () => {
    assert.ok(src('src/hooks/queries/useForYouWork.ts').includes('unsentDraftsQuery(createClient(), userId!, FOR_YOU_READ_LIMIT)'))
    assert.ok(src('src/components/orders/dashboard/UnsentDraftsStrip.tsx').includes('unsentDraftsQuery(supabase, userId, SHOWN)'))
    const page = src('src/app/orders/page.tsx')
    assert.equal((page.match(/<UnsentDraftsStrip /g) ?? []).length, 2, 'the salesperson’s dashboard and the general one')
    assert.ok(!page.includes('<UnsentDraftsStrip supabase={supabase} userId={viewAsUserId'), 'never somebody else’s drafts')
  })
})

describe('how old a draft is', () => {
  test('in words, and red from the third day', () => {
    assert.equal(draftAgeText(draftAgeSeconds(row(1, 0.2), NOW)), 'Made just now')
    assert.equal(draftAgeText(draftAgeSeconds(row(1, 5), NOW)), 'Made 5 h ago')
    assert.equal(draftAgeText(draftAgeSeconds(row(1, 26), NOW)), 'Made 1 day ago')
    assert.equal(draftAgeText(draftAgeSeconds(row(1, 75), NOW)), 'Made 3 days ago')
    assert.equal(isDraftOverdue(draftAgeSeconds(row(1, 47), NOW)), false)
    assert.equal(isDraftOverdue(draftAgeSeconds(row(1, 48), NOW)), true)
    assert.equal(draftAgeSeconds(row(1, 1, { created_at: 'not a date' }), NOW), 0, 'an unreadable date is never overdue')
  })
})

describe('the For you card', () => {
  test('which draft, what to do next, and a button to the draft', () => {
    const card = piDraftCard(row(8, 5), NOW)
    assert.ok(card.label.startsWith('PI draft to finish · '))
    assert.equal(card.brief, 'Hotel 8')
    assert.equal(card.detail, 'PID-00308 · Add the order details and the payment, then submit it for approval.')
    assert.equal(card.action, 'Open PI draft')
    assert.equal(card.href, '/orders/drafts/d8')
    assert.equal(card.urgent, false)
    assert.equal(piDraftCard(row(8, 72), NOW).urgent, true)
    assert.equal(piDraftCard(row(8, 5, { client_name: null, bill_to_name: 'Bill To Ltd' }), NOW).brief, 'Bill To Ltd')
    assert.equal(piDraftCard(row(8, 5, { client_name: null }), NOW).brief, 'Client not recorded')
  })

  test('on by default for people with Order Management, and each person can turn it off', () => {
    assert.equal(isItemOn('pi_draft_unsent', {}, []), true)
    assert.equal(isItemOn('pi_draft_unsent', {}, ['pi_draft_unsent']), false)
    assert.equal(itemApplies('pi_draft_unsent', NO_FOR_YOU_ACCESS), false)
    assert.equal(itemApplies('pi_draft_unsent', { ...NO_FOR_YOU_ACCESS, orders: true }), true)
  })
})

describe('the Orders dashboard strip', () => {
  const draw = (state: Parameters<typeof UnsentDraftsStripView>[0]['state']) => renderToStaticMarkup(<UnsentDraftsStripView state={state} />)

  test('nothing while loading and nothing when there is no draft', () => {
    assert.equal(draw({ kind: 'loading' }), '')
    assert.equal(draw({ kind: 'ready', rows: [], total: 0, now: NOW }), '')
  })

  test('a failed read says so, never "nothing waits"', () => {
    assert.ok(text(draw({ kind: 'failed' })).includes(UNSENT_DRAFTS_LOAD_FAILED))
  })

  test('one line per draft: reference, client, how old, Open PI; the title counts every draft', () => {
    const html = draw({ kind: 'ready', rows: [row(1, 80), row(2, 3)], total: 7, now: NOW })
    const t = text(html)
    assert.ok(t.startsWith(unsentDraftsTitle(7)), t)
    assert.ok(t.includes('PID-00301 Hotel 1 Not submitted yet Made 3 days ago Open PI'))
    assert.ok(t.includes('PID-00302 Hotel 2 Not submitted yet Made 3 h ago Open PI'))
    assert.deepEqual([...html.matchAll(/data-tone="([a-z]+)"/g)].map(m => m[1]), ['alert', 'warn'], 'red from the third day')
    assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(m => m[1].split('?')[0]), ['/orders/drafts/d1', '/orders/drafts/d2', '/orders/drafts'])
    assert.ok(t.endsWith('5 more in PI Drafts →'))
    assert.equal(unsentDraftsTitle(1), '1 PI draft to finish')
  })

  test('nothing is read or drawn while previewing somebody else', () => {
    const noRead = { from: () => { throw new Error('read under View As') } } as unknown as SupabaseClient
    assert.equal(renderToStaticMarkup(<UnsentDraftsStrip supabase={noRead} userId="me" viewingAs reloadKey={0} />), '')
    assert.equal(renderToStaticMarkup(<UnsentDraftsStrip supabase={noRead} userId={null} viewingAs={false} reloadKey={0} />), '')
  })

  test('on a phone it stays above the dashboard: the grid’s own order rule does not reach the strips outside it', () => {
    const css = src('src/app/globals.css')
    assert.ok(css.includes('.spd-grid .spd-returned { order: 1; }'))
    assert.ok(!/^\s*\.spd-returned \{ order: \d; \}/m.test(css), 'an unscoped order would sink the strips below the dashboard')
  })
})
