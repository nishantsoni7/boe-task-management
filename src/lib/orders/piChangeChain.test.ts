// THE PI CHANGE CHAIN (20271039000000, owner 19 Dec 2026).
//
// V2 went to Operations; V3 followed within hours, before V2 was answered. These pin
// the page half (what each version's card says, the approver's warning, the note on
// the Operations change card) and audit the migration's text. The database behaviour
// is proven on PGlite by supabase/tests/pi_change_chain_pglite.mjs.
//
// Run with: npm run test:file -- "src/lib/orders/piChangeChain.test.ts"

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { operationsOutcomeByVersion, unansweredVersionWarning } from './operationsHandoff'
import { parseOperationsRead, unansweredVersionsNote } from './operationsDashboard'

const ROOT = join(__dirname, '..', '..', '..')
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const when = (iso: string | null) => (iso ? `@${iso.slice(0, 10)}` : '?')

const h = (n: number, status: 'awaiting' | 'accepted' | 'clarification_needed', replacedBy: number | null) => ({
  pi_version_id: `v${n}`, version_number: n, status,
  approved_at: `2026-12-1${n}T10:00:00Z`, accepted_at: status === 'accepted' ? `2026-12-1${n}T12:00:00Z` : null,
  clarification_at: status === 'clarification_needed' ? `2026-12-1${n}T13:00:00Z` : null,
  superseded_at: replacedBy ? '2026-12-19T00:00:00Z' : null, superseded_by_version_id: replacedBy ? `v${replacedBy}` : null,
})
const versionNumberOf = (id: string) => Number(id.slice(1)) || null

describe('what Operations said, per version', () => {
  test('the owner’s case: V1 accepted, V2 replaced unanswered, V3 waiting', () => {
    assert.deepEqual(
      operationsOutcomeByVersion({ handoffs: [h(1, 'accepted', 2), h(2, 'awaiting', 3), h(3, 'awaiting', null)], versionNumberOf, formatWhen: when }),
      { v1: 'Accepted · @2026-12-11', v2: 'Replaced by V3 before Operations answered', v3: 'Waiting for an answer since @2026-12-13' })
  })
  test('a flagged version says so, and that it was replaced', () => {
    const out = operationsOutcomeByVersion({ handoffs: [h(2, 'clarification_needed', 3), h(3, 'clarification_needed', null)], versionNumberOf, formatWhen: when })
    assert.equal(out.v2, 'Flagged · @2026-12-12 · then replaced by V3')
    assert.equal(out.v3, 'Flagged · @2026-12-13')
  })
  test('a version with no handoff has no line', () => {
    assert.deepEqual(operationsOutcomeByVersion({ handoffs: [], versionNumberOf, formatWhen: when }), {})
  })
})

describe('the approver’s warning before passing a version on', () => {
  test('Operations has not answered the version in force', () => {
    assert.equal(unansweredVersionWarning({ version_number: 2, status: 'awaiting' }, 3),
      'Operations has not answered V2 yet. Passing V3 closes V2: Operations then reviews V3 only, with the changes of V2 included.')
  })
  test('Operations flagged it', () => {
    assert.match(unansweredVersionWarning({ version_number: 2, status: 'clarification_needed' }, 3) ?? '', /^Operations flagged V2\. Passing V3 closes V2/)
  })
  test('nothing to say when it was accepted, or there is no handoff', () => {
    assert.equal(unansweredVersionWarning({ version_number: 2, status: 'accepted' }, 3), null)
    assert.equal(unansweredVersionWarning(null, 2), null)
    assert.equal(unansweredVersionWarning(undefined, 2), null)
  })
})

describe('the Operations change card', () => {
  const answer = (changes: Record<string, unknown>) => ({
    today: '2026-12-19', viewer: { is_reviewer: true, is_approver: false },
    pending_changes: [{ handoff_id: 'h3', order_id: 'o1', display_number: '560', client_name: 'Acme', version_number: 3,
      approved_at: '2026-12-19T10:00:00Z', approved_by_name: 'Owner', revision_reason: null, changes }],
    responses: [],
    periods: {
      last_month: { from: '2026-11-01', to: '2026-11-30', orders: { count: 0, value: 0 }, dispatches: { count: 0, value: 0 } },
      last_six_months: { from: '2026-06-01', to: '2026-11-30', orders: { count: 0, value: 0 }, dispatches: { count: 0, value: 0 } },
      gaps: { dispatched_without_date: 0, orders_without_value: 0, no_confirm_date: 0 },
    },
  })
  test('reads the unanswered versions, oldest first; absent means none (before the migration)', () => {
    const after = parseOperationsRead(answer({ available: true, lines: [], since_version: 1, unanswered_versions: [3, 2] }))
    assert.ok(after.ok)
    if (after.ok) assert.deepEqual(after.read.pending[0].unansweredVersions, [2, 3])
    const before = parseOperationsRead(answer({ available: true, lines: [] }))
    assert.ok(before.ok)
    if (before.ok) assert.deepEqual(before.read.pending[0].unansweredVersions, [])
  })
  test('the note', () => {
    assert.equal(unansweredVersionsNote([]), null)
    assert.equal(unansweredVersionsNote([2]), 'V2 was replaced before you answered. Its changes are in this list too.')
    assert.equal(unansweredVersionsNote([2, 3]), 'V2 and V3 were replaced before you answered. Their changes are in this list too.')
  })
})

describe('the migration (20271039000000)', () => {
  const sql = read('supabase/migrations/20271039000000_order_pi_change_chain.sql')
  const old = read('supabase/migrations/20270401000000_operations_dashboard.sql')
  const START = 'create or replace function public.order_pi_versions_record_operations_handoff()'
  const END = 'revoke execute on function public.order_pi_versions_record_operations_handoff() from public, anon, authenticated;'
  const fnOf = (text: string) => text.slice(text.indexOf(START), text.indexOf(END) + END.length)

  test('the trigger function is its predecessor plus the one notice sentence', () => {
    const added = `      -- (20271039000000) The version just replaced was never accepted: say it is closed.
      case
        when v_prior.status = 'awaiting' then
          format('PI V%s was replaced before you answered it. Ignore V%s: V%s includes its changes. ',
                 v_prior.version_number, v_prior.version_number, new.version_number)
        when v_prior.status = 'clarification_needed' then
          format('PI V%s replaces V%s, which you flagged. ', new.version_number, v_prior.version_number)
        else ''
      end ||
`
    const now = fnOf(sql)
    assert.ok(now.includes(added))
    assert.equal(
      now.replace(added, '').replace(' The notice says so when the version just replaced was never accepted (20271039000000).', ''),
      fnOf(old))
  })
  test('the change list walks back only over handoffs that were never accepted, and stays closed to clients', () => {
    assert.match(sql, /p\.pi_version_id = v_prior and p\.status <> 'accepted'/)
    assert.match(sql, /and v\.version_number < v_since/, 'the walk must move to an older version every step')
    assert.match(sql, /revoke execute on function public\.order_handoff_change_lines\(uuid\) from public, anon, authenticated/)
    assert.equal(/\b(create|alter|drop)\s+(table|trigger|policy)\b/i.test(sql), false, 'functions only')
    assert.equal(/\bgrant\b/i.test(sql.replace(/--.*$/gm, '')), false)
  })
})
