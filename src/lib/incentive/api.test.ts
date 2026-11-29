// The server side of the Incentives screens: who is the subject, how a refusal is worded, what the preview does.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXAMPLE_RULES } from './exampleRules'
import { loadMonthView, mapIncentiveError, previewChoice, readMonth, toFact, type RpcClient } from './api'
import { formatLakh, formatPaise, formatPct, monthLabel, shiftMonth } from './format'
import type { IncentiveConfig, RulesPayload } from './monthView'

const R = (rupees: number) => rupees * 100
const RULES: RulesPayload = { ...EXAMPLE_RULES }
const CONFIG: IncentiveConfig = {
  month: '2026-12', all_people: false, rules_complete: false,
  rules: { id: 'r1', effective_from: '2026-12', payload: RULES },
  profiles: [{ user_id: 'u1', full_name: 'Test Person', employee_code: null, role: 'junior', joining_date: '2025-06-15', exit_date: null, structure_override: null, is_active: true }],
  custom_targets: [], pods: [{ id: 'p', name: 'Pod', senior_id: 's1', effective_from: '2026-01', effective_to: null, juniors: ['u1'] }],
}

const row = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  order_id: id, order_number: id, client_name: `Client ${id}`, salesperson_id: 'u1', salesperson_name: 'Test Person', status: 'running',
  order_value_paise: String(R(5_00_000)), value_basis: 'pi_subtotal', value_flag: null, product_value_paise: null, commission_paise: null,
  commission_state: null, short_payment_paise: '0', first_advance_date: '2026-12-05', advance_source: 'payment', confirm_date: null,
  sales_month: '2026-12', live_sales_month: '2026-12', month_fixed: false, month_drift: false, lead_source: null, is_repeat: false,
  client_kind: null, client_repeat: null, note_status: null, assisted_by: null, assist_requested_at: null, assist_response: null, assist_responded_at: null, decision_note: null,
  dispatched_on: null, order_created_at: '2026-12-05T10:00:00+05:30', ...over,
})

function fakeClient(replies: Record<string, { data?: unknown; error?: { message: string; code?: string } }>, calls: { fn: string; args?: Record<string, unknown> }[] = []): RpcClient {
  return {
    rpc: async (fn, args) => {
      calls.push({ fn, args })
      const r = replies[fn] ?? { data: null }
      return { data: r.data ?? null, error: r.error ?? null }
    },
  }
}

describe('a refusal in words', () => {
  test('not signed in', () => {
    assert.equal(mapIncentiveError({ message: 'INCENTIVE_UNAUTHENTICATED: sign in first', code: '28000' }).status, 401)
  })
  test('no access is said in plain words, not as a permission name', () => {
    const f = mapIncentiveError({ message: 'INCENTIVE_FORBIDDEN: incentives.view is required', code: '42501' })
    assert.equal(f.status, 403)
    assert.ok(!/incentives\./.test(f.message), 'the permission key stays out of the message')
  })
  test('another refusal keeps the database\'s own sentence', () => {
    const f = mapIncentiveError({ message: 'INCENTIVE_NOTE_LOCKED: this is already with the approver; ask for it to be returned to change it', code: '42501' })
    assert.equal(f.status, 403)
    assert.match(f.message, /already with the approver/)
    const g = mapIncentiveError({ message: 'INCENTIVE_ASSIST_NOT_IN_POD: the helping senior must lead the pod this junior belongs to in 2026-12', code: '22023' })
    assert.equal(g.status, 422)
    assert.match(g.message, /must lead the pod/)
  })
  test('not found', () => {
    assert.equal(mapIncentiveError({ message: 'INCENTIVE_ORDER_NOT_FOUND: no such Order', code: 'P0002' }).status, 404)
  })
  test('anything else leaks nothing', () => {
    const f = mapIncentiveError({ message: 'relation "x" does not exist: secret detail' })
    assert.equal(f.status, 500)
    assert.ok(!/secret|relation/.test(f.message))
  })
})

describe('reading a month', () => {
  test('bigints that arrive as strings become numbers', () => {
    const f = toFact(row('A', { commission_paise: '50000' }))
    assert.equal(f.order_value_paise, R(5_00_000))
    assert.equal(f.commission_paise, 50000)
    assert.equal(f.short_payment_paise, 0)
  })
  test('both reads ask for the month, as the signed-in person (no user parameter at all)', async () => {
    const calls: { fn: string; args?: Record<string, unknown> }[] = []
    const read = await readMonth(fakeClient({ incentive_config_read: { data: CONFIG }, incentive_order_facts: { data: [row('A')] } }, calls), '2026-12')
    assert.equal(read.ok, true)
    assert.deepEqual(calls.map(c => c.fn).sort(), ['incentive_config_read', 'incentive_order_facts'])
    for (const c of calls) assert.deepEqual(c.args, { p_month: '2026-12' })
  })
  test('a refusal from either read is returned as a failure, not an exception', async () => {
    const read = await readMonth(fakeClient({ incentive_config_read: { error: { message: 'INCENTIVE_FORBIDDEN: incentives.view is required', code: '42501' } }, incentive_order_facts: { data: [] } }), '2026-12')
    assert.equal(read.ok, false)
    assert.equal(!read.ok && read.failure.status, 403)
  })
  test('the subject is the person given, and nobody else\'s orders appear in their month', async () => {
    const client = fakeClient({ incentive_config_read: { data: CONFIG }, incentive_order_facts: { data: [row('A'), row('B', { salesperson_id: 'u2' })] } })
    const a = await loadMonthView(client, 'u1', '2026-12')
    assert.ok(a.ok && a.view.kind === 'ok')
    assert.deepEqual(a.ok && a.view.kind === 'ok' ? a.view.orders.map(o => o.orderId) : [], ['A'])
    const b = await loadMonthView(client, 'u2', '2026-12')
    assert.ok(b.ok && b.view.kind === 'not_on_scheme')
  })
})

describe('what would I earn?', () => {
  const facts = [toFact(row('A', { status: 'dispatched', client_kind: 'alpha', client_repeat: 'new', note_status: 'approved' })), toFact(row('C', { order_value_paise: String(R(1_50_000)), first_advance_date: '2026-12-12' }))]
  const preview = (seniorId: string | null) => previewChoice({
    subjectId: 'u1', month: '2026-12', config: CONFIG, facts, orderId: 'C', choice: { clientKind: 'alpha', clientRepeat: 'repeat', helpedBySenior: false }, seniorId,
  })
  test('with and without the senior\'s help (the fictional reduction, after the cap)', () => {
    const p = preview('s1')
    assert.equal(p.withoutHelpPaise, R(1_800)) // 1,50,000 x 1.2%, the target already used by order A
    assert.equal(p.withHelpPaise, R(1_440)) // 80% of it
  })
  test('no pod senior: only the "without" figure', () => {
    const p = preview(null)
    assert.equal(p.withHelpPaise, null)
    assert.equal(p.withoutHelpPaise, R(1_800))
  })
  test('nothing is saved: the facts it was given are unchanged', () => {
    preview('s1')
    assert.equal(facts[1].client_kind, null)
  })
})

describe('the words and figures on screen', () => {
  test('money in Indian grouping, paise only when not a whole rupee', () => {
    assert.equal(formatPaise(R(37_50_000)), '₹37,50,000')
    assert.equal(formatPaise(1050), '₹10.5')
    assert.equal(formatPaise(null), '—')
  })
  test('lakhs, percentages, months', () => {
    assert.equal(formatLakh(R(20_00_000)), '20 L')
    assert.equal(formatLakh(0), '₹0')
    assert.equal(formatPct(200), '2%')
    assert.equal(formatPct(120), '1.2%')
    assert.equal(formatPct(8000), '80%')
    assert.equal(monthLabel('2026-12'), 'December 2026')
    assert.equal(shiftMonth('2026-12', 1), '2027-01')
    assert.equal(shiftMonth('2026-01', -1), '2025-12')
  })
})

describe('the routes, pinned in the source', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
  const month = read('src/app/api/incentives/month/route.ts')
  const note = read('src/app/api/incentives/orders/[orderId]/note/route.ts')
  const preview = read('src/app/api/incentives/orders/[orderId]/preview/route.ts')

  test('every route works as the signed-in person: the cookie session client, never the service role', () => {
    for (const [name, src] of [['month', month], ['note', note], ['preview', preview]] as const) {
      assert.match(src, /createClient\(\) ?\n?|from '@\/lib\/supabase\/server'/, `${name}: the session client`)
      assert.ok(!/service|admin'/.test(src.replace(/\/\/.*$/gm, '')), `${name}: no service-role client`)
      assert.match(src, /auth\.getUser\(\)/, `${name}: asks who is signed in`)
      assert.match(src, /'Cache-Control': 'no-store'/, `${name}: pay information is never cached`)
    }
  })
  test('there is no way to ask for somebody else\'s month', () => {
    assert.ok(!/searchParams\.get\('(user|userId|person|employee)/.test(month))
    assert.match(month, /loadMonthView\(supabase, user\.id, month\)/)
    assert.match(preview, /f\.salesperson_id === user\.id/)
  })
  test('a salesperson cannot send short payment, even by a hand-made request', () => {
    assert.match(note, /p_short_payment_paise: 0/)
    assert.ok(!/body\.shortPayment|short_payment_paise: body/.test(note))
  })
  test('the browser never gets the rules: no screen imports the engine or the month builder as code', () => {
    for (const f of ['MyIncentiveScreen', 'OrderBreakdownScreen', 'DetailsFormScreen', 'HowItWorksScreen', 'ApprovalsScreen', 'HelpRequestsScreen', 'incentiveClient']) {
      const src = read(`src/components/incentive/${f}.${f === 'incentiveClient' ? 'ts' : 'tsx'}`)
      for (const m of src.matchAll(/^import (?!type\b)[^\n]*from '(@\/lib\/incentive\/[a-zA-Z]+)'/gm)) {
        assert.ok(['@/lib/incentive/format', '@/lib/incentive/glossary'].includes(m[1]), `${f} imports ${m[1]} as code`)
      }
    }
  })
})
