// Piece 3b on the FICTIONAL example rules: what the approver sees (flags, clean, effect), how a decision and a
// "clean" approval are carried, the helping senior's answer, and the migration and routes pinned in the source.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXAMPLE_RULES } from './exampleRules'
import { approveClean, answerHelp, cleanAdjust, decideOrder, loadApprovals, readHelp, readQueue } from './approvalsApi'
import { buildApprovalRow, effectFor, flagsFor, toQueueRow, type QueueRow } from './approvalsView'
import { toFact, type RpcClient } from './api'
import { rupeesToPaise } from './format'
import type { IncentiveConfig, RulesPayload } from './monthView'

const R = (rupees: number) => rupees * 100
const RULES: RulesPayload = { ...EXAMPLE_RULES, clientKinds: { alpha: { label: 'Alpha' } } }

const row = (over: Partial<QueueRow> = {}): QueueRow => ({
  order_id: 'o1', order_number: '0573', client_name: 'Client', salesperson_id: 'u1', salesperson_name: 'Aarav', order_status: 'running',
  order_value_paise: R(5_00_000), value_basis: 'pi_subtotal', value_flag: null, product_value_paise: R(5_00_000), commission_paise: 0,
  commission_state: 'none', short_payment_paise: 0, short_payment_note: null, client_kind: 'alpha', client_repeat: 'new', resolved_repeat: 'new',
  lead_source: null, kind_known: true, assisted_by: null, assisted_by_name: null, assist_response: null, submitted_at: '2026-12-24T10:00:00Z',
  first_advance_date: '2026-12-05', advance_source: 'payment', live_sales_month: '2026-12', earlier_orders_same_client: 0, source_submission_id: 's1', ...over,
})

describe('what to look at on a note', () => {
  test('a note with nothing to check is clean', () => {
    assert.deepEqual(flagsFor(row()), [])
    assert.equal(buildApprovalRow(row(), null, []).clean, true)
  })
  test('the things the database would refuse are "block" flags and make the row blocked', () => {
    for (const [over, code] of [
      [{ value_flag: 'no_value' }, 'no_value'], [{ value_flag: 'commission_incomplete' }, 'commission_incomplete'],
      [{ kind_known: false }, 'kind_unknown'], [{ kind_known: null }, 'no_rules'], [{ live_sales_month: null }, 'no_month'],
      [{ assisted_by: 's1', assisted_by_name: 'Neha', assist_response: null }, 'help_waiting'],
    ] as [Partial<QueueRow>, string][]) {
      const flags = flagsFor(row(over))
      assert.ok(flags.some(f => f.code === code && f.level === 'block'), code)
      assert.equal(buildApprovalRow(row(over), null, []).blocked, true, code)
    }
  })
  test('things worth a second look are "look" flags: the row is neither clean nor blocked', () => {
    for (const [over, code] of [
      [{ value_flag: 'commission_unknown' }, 'commission_unknown'], [{ value_basis: 'order_product_value' }, 'value_before_discount'],
      [{ client_repeat: 'new', earlier_orders_same_client: 2 }, 'repeat_mismatch'], [{ client_repeat: 'repeat', earlier_orders_same_client: 0 }, 'repeat_mismatch'],
      [{ assisted_by: 's1', assisted_by_name: 'Neha', assist_response: 'declined' }, 'help_declined'], [{ advance_source: 'confirm_date' }, 'no_payment'],
    ] as [Partial<QueueRow>, string][]) {
      const built = buildApprovalRow(row(over), null, [])
      assert.ok(built.flags.some(f => f.code === code && f.level === 'look'), code)
      assert.equal(built.clean, false, code)
      assert.equal(built.blocked, false, code)
    }
  })
  test('help the senior confirmed is clean', () => {
    assert.equal(buildApprovalRow(row({ assisted_by: 's1', assisted_by_name: 'Neha', assist_response: 'confirmed' }), null, []).clean, true)
  })
  test('numbers that arrive as strings become numbers', () => {
    const r = toQueueRow({ ...row(), order_value_paise: '50000000', short_payment_paise: '0', earlier_orders_same_client: '3' })
    assert.equal(r.order_value_paise, 50000000)
    assert.equal(r.earlier_orders_same_client, 3)
  })
})

describe('what approving does', () => {
  const profile = (id: string, role: 'senior' | 'junior', joined: string) => ({ user_id: id, full_name: id, employee_code: null, role, joining_date: joined, exit_date: null, structure_override: null, is_active: true })
  const config: IncentiveConfig = {
    month: '2026-12', all_people: true, rules_complete: true, rules: { id: 'r', effective_from: '2026-12', payload: RULES },
    profiles: [profile('u1', 'junior', '2025-06-15'), profile('s1', 'senior', '2023-01-10')], custom_targets: [],
    pods: [{ id: 'p', name: 'Pod', senior_id: 's1', effective_from: '2026-01', effective_to: null, juniors: ['u1'] }],
  }
  const fact = (over: Record<string, unknown>) => toFact({
    order_id: 'o1', order_number: '0573', client_name: 'Client', salesperson_id: 'u1', salesperson_name: 'Aarav', status: 'running',
    order_value_paise: R(5_00_000), value_basis: 'pi_subtotal', value_flag: null, product_value_paise: null, commission_paise: null,
    commission_state: null, short_payment_paise: 0, first_advance_date: '2026-12-05', advance_source: 'payment', confirm_date: null,
    sales_month: '2026-12', live_sales_month: '2026-12', month_fixed: false, month_drift: false, lead_source: null, is_repeat: false,
    client_kind: 'alpha', client_repeat: 'new', note_status: 'submitted', assisted_by: null, assist_requested_at: null,
    assist_response: null, assist_responded_at: null, decision_note: null, dispatched_on: null, order_created_at: '2026-12-05T10:00:00+05:30', ...over,
  })

  test('the salesperson\'s figure for the order, as it stands (target first, then the rate)', () => {
    const e = effectFor(row(), config, [fact({})])
    assert.equal(e?.salesperson?.amountPaise, R(1_000)) // (5,00,000 - 4,50,000 target) x 2%
    assert.equal(e?.helper, null)
  })
  test('confirmed help: the senior\'s credit, and their band with and without it', () => {
    const r = row({ assisted_by: 's1', assisted_by_name: 'Neha', assist_response: 'confirmed' })
    const e = effectFor(r, config, [fact({ order_value_paise: R(12_00_000), assisted_by: 's1', assist_response: 'confirmed' })])
    assert.ok(e?.helper)
    assert.equal(e.helper.creditPaise, R(4_80_000)) // the fictional 40% of 12,00,000
    assert.equal(e.helper.bandWithout, 'A')
    assert.equal(e.helper.bandWith, 'A') // 4,80,000 stays under the 10,00,000 band edge
  })
  test('a credit that lifts the senior across a band edge is said so', () => {
    const r = row({ assisted_by: 's1', assisted_by_name: 'Neha', assist_response: 'confirmed' })
    const own = fact({ order_id: 'o9', salesperson_id: 's1', client_kind: 'alpha', client_repeat: 'new', note_status: 'approved', order_value_paise: R(7_00_000), first_advance_date: '2026-12-02', assisted_by: null })
    const e = effectFor(r, config, [own, fact({ order_value_paise: R(10_00_000), assisted_by: 's1', assist_response: 'confirmed' })])
    assert.ok(e?.helper)
    assert.equal(e.helper.bandWithout, 'A') // 7,00,000 alone
    assert.equal(e.helper.bandWith, 'B') // 7,00,000 + 4,00,000 credit = 11,00,000
  })
  test('no effect can be worked out without a month or a kind', () => {
    assert.equal(effectFor(row({ live_sales_month: null }), config, []), null)
    assert.equal(effectFor(row({ client_kind: null }), config, []), null)
  })
})

// ── the carrier: fake database doors ─────────────────────────────────────────────────────────────
type Call = { fn: string; args?: Record<string, unknown> }
function fake(replies: Record<string, { data?: unknown; error?: { message: string; code?: string } } | ((args?: Record<string, unknown>) => { data?: unknown; error?: { message: string; code?: string } })>, calls: Call[] = []): RpcClient {
  return {
    rpc: async (fn, args) => {
      calls.push({ fn, args })
      const r = replies[fn]
      const out = typeof r === 'function' ? r(args) : r ?? { data: null }
      return { data: out.data ?? null, error: out.error ?? null }
    },
  }
}

describe('carrying a decision', () => {
  test('approving as it stands is one call to the door, with nothing saved first', async () => {
    const calls: Call[] = []
    const client = fake({ incentive_approval_queue: { data: [row()] }, incentive_order_note_decide: { data: 'approved' } }, calls)
    const out = await decideOrder(client, 'o1', { approve: true })
    assert.equal(out.ok, true)
    assert.deepEqual(calls.map(c => c.fn), ['incentive_approval_queue', 'incentive_order_note_decide'])
  })
  test('a correction is saved first, keeping the named senior, then approved', async () => {
    const calls: Call[] = []
    const client = fake({ incentive_approval_queue: { data: [row({ assisted_by: 's1', assist_response: 'confirmed' })] }, incentive_order_note_save: { data: 'submitted' }, incentive_order_note_decide: { data: 'approved' } }, calls)
    const out = await decideOrder(client, 'o1', { approve: true, adjust: { clientRepeat: 'repeat', shortPaymentPaise: R(2_000) } })
    assert.equal(out.ok, true)
    assert.deepEqual(calls.map(c => c.fn), ['incentive_approval_queue', 'incentive_order_note_save', 'incentive_order_note_decide'])
    const save = calls[1].args!
    assert.equal(save.p_client_repeat, 'repeat')
    assert.equal(save.p_short_payment_paise, R(2_000))
    assert.equal(save.p_assisted_by, 's1')
    assert.equal(save.p_submit, false)
  })
  test('a note that is not waiting for this approver is not found; a refusal from the door comes back in words', async () => {
    const a = await decideOrder(fake({ incentive_approval_queue: { data: [] } }), 'o1', { approve: true })
    assert.equal(!a.ok && a.failure.status, 404)
    const b = await decideOrder(fake({ incentive_approval_queue: { data: [row()] }, incentive_order_note_decide: { error: { message: 'INCENTIVE_ASSIST_PENDING: the helping senior has not said yet whether they helped; wait for their answer', code: '22023' } } }), 'o1', { approve: true })
    assert.equal(!b.ok && b.failure.status, 422)
    assert.match(!b.ok ? b.failure.message : '', /wait for their answer/)
  })
  test('returning needs no queue read and passes the words', async () => {
    const calls: Call[] = []
    await decideOrder(fake({ incentive_order_note_decide: { data: 'returned' } }, calls), 'o1', { approve: false, note: '  Reseller, not retail  ' })
    assert.deepEqual(calls.map(c => c.fn), ['incentive_order_note_decide'])
    assert.equal(calls[0].args!.p_note, 'Reseller, not retail')
    assert.equal(calls[0].args!.p_approve, false)
  })
  test('corrections are validated, and unchanged values are not sent', () => {
    assert.equal(cleanAdjust(row(), { clientKind: 'Bad Kind!' }).error !== null, true)
    assert.equal(cleanAdjust(row(), { shortPaymentPaise: -1 }).error !== null, true)
    assert.equal(cleanAdjust(row(), { shortPaymentPaise: 1.5 }).error !== null, true)
    assert.equal(cleanAdjust(row(), { shortPaymentNote: 'x'.repeat(301) }).error !== null, true)
    assert.equal(cleanAdjust(row(), { clientKind: 'alpha', clientRepeat: 'new', shortPaymentPaise: 0 }).adjust, null)
    assert.deepEqual(cleanAdjust(row(), { clientKind: 'beta' }).adjust, { clientKind: 'beta' })
  })
})

describe('"Approve all clean"', () => {
  test('only the rows the SERVER finds clean are approved; the rest are skipped and said so', async () => {
    const calls: Call[] = []
    const queue = [row({ order_id: 'a' }), row({ order_id: 'b', value_basis: 'order_product_value' }), row({ order_id: 'c', assisted_by: 's1', assist_response: null })]
    const out = await approveClean(fake({ incentive_approval_queue: { data: queue }, incentive_order_note_decide: { data: 'approved' } }, calls), ['a', 'b', 'c', 'gone'])
    assert.ok(out.ok)
    assert.deepEqual(out.results.map(r => [r.orderId, r.ok]), [['a', true], ['b', false], ['c', false], ['gone', false]])
    assert.deepEqual(calls.filter(c => c.fn === 'incentive_order_note_decide').map(c => c.args!.p_order_id), ['a'])
  })
  test('one refusal does not stop the others, and is reported', async () => {
    const out = await approveClean(fake({
      incentive_approval_queue: { data: [row({ order_id: 'a' }), row({ order_id: 'b' })] },
      incentive_order_note_decide: args => (args!.p_order_id === 'a' ? { error: { message: 'INCENTIVE_UNKNOWN_CLIENT_TYPE: no such client type', code: '22023' } } : { data: 'approved' }),
    }), ['a', 'b'])
    assert.ok(out.ok)
    assert.equal(out.results[0].ok, false)
    assert.match(out.results[0].message ?? '', /no such client type/)
    assert.equal(out.results[1].ok, true)
  })
})

describe('reading the queue and the help requests', () => {
  test('the queue refuses a person who does not approve, in words', async () => {
    const out = await readQueue(fake({ incentive_approval_queue: { error: { message: 'INCENTIVE_FORBIDDEN: incentives.approve_incentives is required', code: '42501' } } }))
    assert.equal(!out.ok && out.failure.status, 403)
    assert.ok(!/incentives\./.test(!out.ok ? out.failure.message : ''))
  })
  test('each month present is read once, however many notes it holds', async () => {
    const calls: Call[] = []
    const q = [row({ order_id: 'a' }), row({ order_id: 'b' }), row({ order_id: 'c', live_sales_month: '2026-11' })]
    await loadApprovals(fake({ incentive_approval_queue: { data: q }, incentive_config_read: { data: null }, incentive_order_facts: { data: [] } }, calls))
    assert.equal(calls.filter(c => c.fn === 'incentive_config_read').length, 2)
  })
  test('a senior\'s answer is carried, and a person who is not a senior gets nothing', async () => {
    const calls: Call[] = []
    assert.deepEqual(await answerHelp(fake({ incentive_assist_respond: { data: 'confirmed' } }, calls), 'o1', true), { ok: true, response: 'confirmed' })
    assert.deepEqual(calls[0].args, { p_order_id: 'o1', p_confirm: true })
    const help = await readHelp(fake({ incentive_help_requests: { data: { is_senior: false, requests: [], answered: [] } } }))
    assert.ok(help.ok && !help.help.is_senior && help.help.requests.length === 0)
    const refused = await answerHelp(fake({ incentive_assist_respond: { error: { message: 'INCENTIVE_HELP_REQUEST_NOT_FOUND: there is no help request for you on this Order', code: 'P0002' } } }), 'o1', true)
    assert.equal(!refused.ok && refused.failure.status, 404)
  })
  test('rupees to paise, exactly', () => {
    assert.equal(rupeesToPaise('2,000'), 200000)
    assert.equal(rupeesToPaise('₹1,234.5'), 123450)
    assert.equal(rupeesToPaise('0'), 0)
    assert.equal(rupeesToPaise('12.345'), null)
    assert.equal(rupeesToPaise('-5'), null)
    assert.equal(rupeesToPaise('abc'), null)
  })
})

describe('the migration and the routes, pinned in the source', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
  const MIG = '20270901000000_incentives_approvals_and_help.sql'
  const sql = read(`supabase/migrations/${MIG}`)
  const block = (name: string) => {
    const at = sql.indexOf(`create or replace function public.${name}(`)
    assert.ok(at > -1, name)
    return sql.slice(at, sql.indexOf('\n$fn$;\n', at))
  }

  test('it comes right after the two applied migrations, which are not touched', () => {
    const all = readdirSync(join(process.cwd(), 'supabase/migrations')).sort()
    const at = all.indexOf(MIG)
    assert.equal(all[at - 1], '20270831000100_incentives_orders_and_facts.sql')
  })
  test('the senior\'s answer: only the named senior, only a sent and unapproved note, one answer for "not found" and "not yours"', () => {
    const b = block('incentive_assist_respond')
    assert.match(b, /incentive_assert_action\('view'\)/)
    assert.match(b, /v_n\.assisted_by is distinct from v_actor/)
    assert.match(b, /INCENTIVE_HELP_REQUEST_NOT_FOUND/)
    assert.match(b, /v_n\.status = 'approved'/)
    assert.match(b, /v_n\.status = 'draft'/)
    assert.match(b, /incentive_assert_assist\(v_o\.assigned_to, v_actor, v_month\)/)
    assert.match(b, /pg_advisory_xact_lock/)
  })
  test('approval is refused while the help has not been answered; a declined help is ignored', () => {
    const b = block('incentive_order_note_decide')
    assert.match(b, /INCENTIVE_ASSIST_PENDING/)
    assert.match(b, /v_n\.assist_response is null/)
    assert.match(b, /if v_n\.assist_response = 'confirmed' then\s+perform public\.incentive_assert_assist/)
    assert.ok(b.indexOf('INCENTIVE_ASSIST_OWN') < b.indexOf('INCENTIVE_ASSIST_PENDING'), 'the named senior is refused as an approver before anything else')
  })
  test('the answer stays only while the SAME senior is named', () => {
    const b = block('incentive_order_note_save')
    assert.match(b, /v_resp := case when p_assisted_by is not null and v_exists and v_n\.assisted_by is not distinct from p_assisted_by then v_n\.assist_response end/)
    assert.match(b, /assist_response\s+= excluded\.assist_response/)
  })
  test('the queue is for approvers only, never shows their own sales, and reads commission by the usual rule', () => {
    const b = block('incentive_approval_queue')
    assert.match(b, /incentive_assert_action\('approve_incentives'\)/)
    assert.match(b, /o\.assigned_to is distinct from v_actor/)
    assert.match(b, /v_all or public\.can_read_order_submission_commission\(o\.source_order_submission_id\)/)
    assert.match(b, /n\.status = 'submitted'/)
  })
  test('the senior\'s list reads only what names the caller, and never a commission component', () => {
    const b = block('incentive_help_requests')
    assert.match(b, /incentive_assert_action\('view'\)/)
    assert.match(b, /n\.assisted_by = v_actor/)
    assert.ok(!/commission_paise|product_value_paise/.test(b.replace(/--[^\n]*/g, '')), 'no commission component')
  })
  test('every new door is granted to signed-in users only, and every definer pins its search_path', () => {
    for (const d of ['incentive_assist_respond(uuid, boolean)', 'incentive_approval_queue()', 'incentive_help_requests()', 'incentive_order_facts(text, uuid)']) {
      assert.ok(sql.includes(`grant execute on function public.${d}`.replace(/\s+/g, ' ')) || new RegExp(`grant execute on function public\\.${d.replace(/[()]/g, '\\$&')}\\s+to authenticated`).test(sql), d)
    }
    for (const name of ['incentive_assist_respond', 'incentive_approval_queue', 'incentive_help_requests']) {
      assert.match(block(name).slice(0, block(name).indexOf('as $fn$')), /set search_path = public, pg_temp/, name)
    }
    assert.ok(!/grant\s+execute[^;]*\bto\b[^;]*\banon\b/i.test(sql))
  })
  test('every route works as the signed-in person, through the shared helper that never uses the service role', () => {
    const support = read('src/lib/incentive/routeSupport.ts')
    assert.match(support, /createClient\(\) ?\n?|from '@\/lib\/supabase\/server'/)
    assert.match(support, /auth\.getUser\(\)/)
    assert.match(support, /'Cache-Control': 'no-store'/)
    assert.ok(!/service|admin'/.test(support.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))
    for (const f of [
      'src/app/api/incentives/approvals/route.ts', 'src/app/api/incentives/approvals/approve-clean/route.ts', 'src/app/api/incentives/help/route.ts',
      'src/app/api/incentives/me/route.ts', 'src/app/api/incentives/orders/[orderId]/decision/route.ts', 'src/app/api/incentives/orders/[orderId]/help/route.ts',
    ]) {
      const src = read(f)
      assert.match(src, /signedIn\(\)/, `${f}: asks who is signed in`)
      assert.match(src, /unauthenticated\(\)/, `${f}: refuses nobody-signed-in`)
      assert.ok(!/@\/lib\/supabase\/admin|service/i.test(src.replace(/\/\/.*$/gm, '')), `${f}: no service role`)
    }
  })
  test('approve-clean carries only ids: the server, not the browser, decides what is clean', () => {
    const route = read('src/app/api/incentives/approvals/approve-clean/route.ts')
    assert.match(route, /approveClean\(supabase, ids\)/)
    assert.ok(!/clean\s*[:=]\s*(true|body)/i.test(route))
  })
})
