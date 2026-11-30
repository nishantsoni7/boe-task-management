// Piece 3c-A on the FICTIONAL example rules: what waits for a person (the For you cards), the senior's pod overview
// and a junior's month for their senior, and the wiring pinned in the source.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXAMPLE_RULES } from './exampleRules'
import type { RpcClient } from './api'
import { toFact } from './api'
import type { ConfigProfile, IncentiveConfig, RulesPayload } from './monthView'
import { buildMonthView } from './monthView'
import { buildMemberMonth, buildPodOverview, countOrders } from './podView'
import { loadWaiting, readParts, WAITING_ITEMS } from './waiting'
import { FOR_YOU_ITEMS, itemApplies, modeOf, NO_FOR_YOU_ACCESS } from '../modules/forYouCatalogue'
import { incentiveApprovalsCard, incentiveDetailsCard, incentiveHelpCard } from '../modules/forYouWork'

const R = (rupees: number) => rupees * 100
const RULES: RulesPayload = { ...EXAMPLE_RULES, clientKinds: { alpha: { label: 'Alpha' } } }
const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\r/g, '')

const profile = (over: Partial<ConfigProfile> = {}): ConfigProfile => ({
  user_id: 'j1', full_name: 'Aarav Sharma', employee_code: null, role: 'junior', joining_date: '2025-06-15',
  exit_date: null, structure_override: null, is_active: true, ...over,
})

const config = (over: Partial<IncentiveConfig> = {}): IncentiveConfig => ({
  month: '2026-12', all_people: false, rules_complete: false,
  rules: { id: 'r1', effective_from: '2026-11', payload: RULES },
  profiles: [
    profile({ user_id: 's1', full_name: 'Neha Kapoor', role: 'senior', joining_date: '2023-01-10' }),
    profile({ user_id: 'j1', full_name: 'Aarav Sharma' }),
    profile({ user_id: 'j2', full_name: 'Meera Joshi', joining_date: '2025-09-01' }),
  ],
  custom_targets: [],
  pods: [{ id: 'p1', name: 'Pod A', senior_id: 's1', effective_from: '2026-01', effective_to: null, juniors: ['j1', 'j2'] }],
  ...over,
})

const raw = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  order_id: id, order_number: id, client_name: `Client ${id}`, salesperson_id: 'j1', salesperson_name: 'Aarav Sharma', status: 'running',
  order_value_paise: String(R(5_00_000)), value_basis: 'pi_subtotal', value_flag: null, product_value_paise: null, commission_paise: null,
  commission_state: null, short_payment_paise: '0', first_advance_date: '2026-12-05', advance_source: 'payment', confirm_date: null,
  sales_month: '2026-12', live_sales_month: '2026-12', month_fixed: false, month_drift: false, lead_source: null, is_repeat: false,
  client_kind: null, client_repeat: null, note_status: null, assisted_by: null, assist_requested_at: null, assist_response: null,
  assist_responded_at: null, decision_note: null, dispatched_on: null, order_created_at: '2026-12-05T10:00:00+05:30', ...over,
})
const approvedNote = { client_kind: 'alpha', client_repeat: 'new', is_repeat: false, note_status: 'approved', month_fixed: true }

type Reply = { data?: unknown; error?: { message: string; code?: string } }
function client(reply: (fn: string, args: Record<string, unknown>) => Reply, calls: string[] = []): RpcClient {
  return { rpc: async (fn, args) => { calls.push(fn); const r = reply(fn, args ?? {}); return { data: r.data ?? null, error: r.error ?? null } } }
}

// ── what is waiting ──────────────────────────────────────────────────────────────────────────────
describe("what waits for a person (the For you cards' read)", () => {
  const own = (cfg = config()) => (fn: string, args: Record<string, unknown>): Reply => {
    if (fn === 'incentive_config_read') return { data: cfg }
    if (fn === 'incentive_order_facts') {
      return { data: args.p_month === '2026-12'
        ? [raw('0577')]
        : [raw('0501', { sales_month: '2026-11', live_sales_month: '2026-11', first_advance_date: '2026-11-05', client_kind: 'alpha', client_repeat: 'new', note_status: 'returned', decision_note: 'Check the client kind' })] }
    }
    return {}
  }

  test('orders needing details, this month and last, with the sent-back one first', async () => {
    const a = await loadWaiting(client(own()), 'j1', '2026-12', ['details'])
    assert.ok(a.details?.ok)
    const w = a.details.ok ? a.details.waiting : null
    assert.equal(w?.count, 2)
    assert.equal(w?.returned, 1)
    assert.deepEqual(w?.items.map(i => [i.orderId, i.month, i.returned]), [['0501', '2026-11', true], ['0577', '2026-12', false]])
  })

  test('no grant is "nothing waiting", never an error card', async () => {
    const a = await loadWaiting(client(() => ({ error: { message: 'INCENTIVE_FORBIDDEN: incentives.view is required', code: '42501' } })), 'j1', '2026-12', ['details', 'approvals', 'help'])
    for (const part of ['details', 'approvals', 'help'] as const) {
      const r = a[part]
      assert.ok(r?.ok && r.waiting.count === 0, part)
    }
  })

  test('a real failure is reported as a failed read', async () => {
    const a = await loadWaiting(client(() => ({ error: { message: 'connection reset' } })), 'j1', '2026-12', ['details', 'approvals', 'help'])
    for (const part of ['details', 'approvals', 'help'] as const) assert.equal(a[part]?.ok, false, part)
  })

  test('rules not loaded (not live) means nothing waiting', async () => {
    const a = await loadWaiting(client(own(config({ rules: null }))), 'j1', '2026-12', ['details'])
    assert.ok(a.details?.ok && a.details.waiting.count === 0)
  })

  test('the approver\'s queue: longest waiting first, with the oldest time', async () => {
    const q = (id: string, submitted: string) => ({
      order_id: id, order_number: id, client_name: `Client ${id}`, salesperson_id: 'j1', salesperson_name: 'Aarav Sharma', order_status: 'running',
      order_value_paise: R(5_00_000), value_basis: 'pi_subtotal', value_flag: null, product_value_paise: null, commission_paise: null,
      commission_state: null, short_payment_paise: 0, short_payment_note: null, client_kind: 'alpha', client_repeat: 'new', resolved_repeat: 'new',
      lead_source: null, kind_known: true, assisted_by: null, assisted_by_name: null, assist_response: null, submitted_at: submitted,
      first_advance_date: '2026-12-05', advance_source: 'payment', live_sales_month: '2026-12', earlier_orders_same_client: 0, source_submission_id: null,
    })
    const a = await loadWaiting(client(fn => (fn === 'incentive_approval_queue' ? { data: [q('B', '2026-12-24T10:00:00Z'), q('A', '2026-12-20T09:00:00Z'), q('C', '2026-12-26T09:00:00Z'), q('D', '2026-12-27T09:00:00Z')] } : {})), 's9', '2026-12', ['approvals'])
    assert.ok(a.approvals?.ok)
    const w = a.approvals.ok ? a.approvals.waiting : null
    assert.equal(w?.count, 4)
    assert.equal(w?.since, '2026-12-20T09:00:00Z')
    assert.deepEqual(w?.items.map(i => i.orderId), ['A', 'B', 'C'])
    assert.equal(w?.items.length, WAITING_ITEMS)
  })

  test('a senior\'s help requests; anybody else has none', async () => {
    const request = (id: string, at: string) => ({ order_id: id, order_number: id, client_name: 'Client', salesperson_name: 'Meera Joshi', note_status: 'submitted', order_value_paise: R(3_20_000), requested_at: at, submitted_at: at })
    const senior = await loadWaiting(client(fn => (fn === 'incentive_help_requests' ? { data: { is_senior: true, requests: [request('B', '2026-12-24T10:00:00Z'), request('A', '2026-12-23T10:00:00Z')], answered: [] } } : {})), 's1', '2026-12', ['help'])
    assert.ok(senior.help?.ok && senior.help.waiting.count === 2 && senior.help.waiting.since === '2026-12-23T10:00:00Z')
    const other = await loadWaiting(client(fn => (fn === 'incentive_help_requests' ? { data: { is_senior: false, requests: [], answered: [] } } : {})), 'j1', '2026-12', ['help'])
    assert.ok(other.help?.ok && other.help.waiting.count === 0)
  })

  test('only the parts asked for are read, so a card that is off costs nothing', async () => {
    const calls: string[] = []
    await loadWaiting(client(() => ({ data: [] }), calls), 'j1', '2026-12', ['help'])
    assert.deepEqual(calls, ['incentive_help_requests'])
  })

  test('?parts= keeps the known parts once each and refuses an empty ask', () => {
    assert.deepEqual(readParts('details, help,help,nonsense'), ['details', 'help'])
    assert.equal(readParts(null), null)
    assert.equal(readParts('x,y'), null)
  })
})

// ── the cards ────────────────────────────────────────────────────────────────────────────────────
describe('the cards', () => {
  const item = (id: string, over: Partial<{ who: string | null; month: string | null; returned: boolean }> = {}) =>
    ({ orderId: id, number: id, client: `Client ${id}`, who: null, month: '2026-12', returned: false, ...over })
  const waiting = (n: number, extra: Partial<{ returned: number; since: string | null }> = {}) =>
    ({ count: n, returned: 0, since: '2026-12-20T09:00:00Z', items: Array.from({ length: Math.min(n, 3) }, (_, i) => item(`05${70 + i}`, { who: 'Meera Joshi' })), ...extra })

  test('nothing waiting means no card', () => {
    for (const build of [incentiveDetailsCard, incentiveHelpCard, incentiveApprovalsCard]) {
      assert.deepEqual(build({ count: 0, returned: 0, since: null, items: [] }), [])
    }
  })

  test('the details card names the first three and opens the first one\'s form in its own month', () => {
    const [card] = incentiveDetailsCard({ ...waiting(5, { returned: 2 }), items: [item('0570', { month: '2026-11', returned: true }), item('0571'), item('0572')] })
    assert.match(card.label, /^Incentive details needed · 5$/)
    assert.match(card.brief, /, and 2 more$/)
    assert.match(card.detail, /2 sent back by the approver/)
    assert.equal(card.href, '/my-incentive/orders/0570/details?month=2026-11')
  })

  test('the help and approvals cards open their own pages and name who asked', () => {
    const [help] = incentiveHelpCard(waiting(2))
    assert.equal(help.href, '/my-incentive/help')
    assert.match(help.brief, /Meera Joshi/)
    const [approvals] = incentiveApprovalsCard(waiting(2))
    assert.equal(approvals.href, '/my-incentive/approvals')
    assert.match(approvals.label, /Incentive notes waiting · 2/)
  })

  test('clearing all is keyed to the list: a new order changes the key, the same list does not', () => {
    const a = incentiveHelpCard(waiting(2))[0].key
    assert.equal(incentiveHelpCard(waiting(2))[0].key, a)
    assert.notEqual(incentiveHelpCard(waiting(3))[0].key, a)
  })

  test('no card carries a rupee figure: a card says who and what, never what it pays', () => {
    const all = [...incentiveDetailsCard(waiting(2, { returned: 1 })), ...incentiveHelpCard(waiting(2)), ...incentiveApprovalsCard(waiting(2))]
    for (const c of all) assert.ok(!/₹|Rs\.?\s?\d|lakh/i.test(`${c.label} ${c.brief} ${c.detail}`), c.label)
  })
})

describe('the three items in the For you list', () => {
  test('each opens only for the people the module already lets in', () => {
    assert.equal(itemApplies('incentive_details_needed', NO_FOR_YOU_ACCESS), false)
    assert.equal(itemApplies('incentive_help_asked', NO_FOR_YOU_ACCESS), false)
    assert.equal(itemApplies('incentive_approvals_waiting', NO_FOR_YOU_ACCESS), false)
    assert.equal(itemApplies('incentive_details_needed', { ...NO_FOR_YOU_ACCESS, incentives: true }), true)
    assert.equal(itemApplies('incentive_help_asked', { ...NO_FOR_YOU_ACCESS, incentives: true }), true)
    assert.equal(itemApplies('incentive_approvals_waiting', { ...NO_FOR_YOU_ACCESS, incentives: true }), false)
    assert.equal(itemApplies('incentive_approvals_waiting', { ...NO_FOR_YOU_ACCESS, approvesIncentives: true }), true)
    // The administrator role alone opens nothing here: the doors read the module's own grants.
    assert.equal(itemApplies('incentive_details_needed', { ...NO_FOR_YOU_ACCESS, admin: true }), false)
  })
  test('they start Optional, so nobody is forced to see them', () => {
    for (const key of ['incentive_details_needed', 'incentive_help_asked', 'incentive_approvals_waiting'] as const) {
      assert.equal(modeOf({}, key), 'optional', key)
      assert.ok(FOR_YOU_ITEMS.some(i => i.key === key))
    }
  })
  test('the column reads them in ONE call, keyed so the module\'s own saves refresh it, and the panel has their icons', () => {
    const hook = read('src/hooks/queries/useForYouWork.ts')
    assert.match(hook, /\/api\/incentives\/waiting\?parts=/)
    assert.match(hook, /queryKey: \['incentive', 'for-you', userId \?\? null, incentiveParts\.join\(','\)\]/)
    assert.match(hook, /enabled: incentiveParts\.length > 0/)
    const panel = read('src/app/modules/AttentionPanel.tsx')
    for (const key of ['incentive_details_needed: Coins', 'incentive_help_asked: HandHelping', 'incentive_approvals_waiting: CheckCheck']) assert.ok(panel.includes(key), key)
  })
  test('access comes from the module\'s own grants, never from the administrator role', () => {
    const src = read('src/hooks/queries/useForYouSettings.ts')
    assert.match(src, /incentives: holds\('view'\) \|\| holds\('view_all'\)/)
    assert.match(src, /approvesIncentives: holds\('approve_incentives'\)/)
    for (const line of src.split('\n').filter(l => /incentives|approvesIncentives|holds\(/.test(l))) assert.ok(!/isAdminRole/.test(line), line)
  })
})

// ── the senior's pod ─────────────────────────────────────────────────────────────────────────────
describe("a senior's pod", () => {
  const facts = [
    raw('A', approvedNote),
    raw('B'),
    raw('C', { client_kind: 'alpha', client_repeat: 'new', note_status: 'submitted' }),
    raw('D', { salesperson_id: 'j2', salesperson_name: 'Meera Joshi', status: 'dispatched', assisted_by: 's1', assist_response: 'confirmed', ...approvedNote }),
    raw('X', { salesperson_id: 'j1', status: 'cancelled', ...approvedNote }),
  ].map(toFact)
  const overview = () => buildPodOverview({ me: 's1', month: '2026-12', config: config(), facts })

  test('one block per pod, one row per junior, and the totals add up', () => {
    const v = overview()
    assert.equal(v.kind, 'ok')
    if (v.kind !== 'ok') return
    assert.equal(v.pods.length, 1)
    assert.deepEqual(v.pods[0].members.map(m => m.userId), ['j1', 'j2'])
    const sum = v.pods[0].members.reduce((s, m) => s + (m.kind === 'ok' ? m.salesPaise : 0), 0)
    assert.equal(v.salesPaise, sum)
    assert.ok(sum > 0)
  })

  test('order counts: cancelled ones are not counted, details and approver are', () => {
    const v = overview()
    if (v.kind !== 'ok') throw new Error('expected ok')
    const j1 = v.pods[0].members[0]
    assert.ok(j1.kind === 'ok')
    if (j1.kind === 'ok') assert.deepEqual(j1.orders, { total: 3, needDetails: 1, withApprover: 1 })
  })

  test("the senior's own credit comes from help they confirmed", () => {
    const v = overview()
    assert.ok(v.kind === 'ok' && v.creditsPaise === R(2_00_000))
  })

  test('a junior whose month cannot be worked out is listed, with a reason, and adds nothing', () => {
    const cfg = config({ profiles: config().profiles.map(p => (p.user_id === 'j2' ? { ...p, joining_date: null } : p)) })
    const v = buildPodOverview({ me: 's1', month: '2026-12', config: cfg, facts })
    if (v.kind !== 'ok') throw new Error('expected ok')
    const j2 = v.pods[0].members[1]
    assert.equal(j2.kind, 'unavailable')
    assert.equal(j2.kind === 'unavailable' && j2.reason, 'no_joining_date')
    const j1 = v.pods[0].members[0]
    assert.equal(v.salesPaise, j1.kind === 'ok' ? j1.salesPaise : -1)
  })

  test('not leading a pod, and rules not loaded, are said as such', () => {
    assert.equal(buildPodOverview({ me: 'owner', month: '2026-12', config: config(), facts }).kind, 'no_pod')
    assert.equal(buildPodOverview({ me: 's1', month: '2026-12', config: config({ rules: null }), facts }).kind, 'not_live')
    assert.equal(buildPodOverview({ me: 'j1', month: '2026-12', config: config(), facts }).kind, 'no_pod')
  })

  test("a junior's month: only for the senior who leads their pod this month", () => {
    const input = { month: '2026-12', config: config(), facts }
    assert.ok(buildMemberMonth({ ...input, me: 's1', memberId: 'j1' }))
    assert.equal(buildMemberMonth({ ...input, me: 's1', memberId: 's1' }), null, 'not yourself')
    assert.equal(buildMemberMonth({ ...input, me: 's1', memberId: 'nobody' }), null)
    assert.equal(buildMemberMonth({ ...input, me: 'j1', memberId: 'j2' }), null, 'a junior sees no one else')
    assert.equal(buildMemberMonth({ ...input, me: 'owner', memberId: 'j1' }), null, 'a person who can see every pod is still not their senior')
    const other = config({ pods: [{ id: 'p2', name: 'Pod B', senior_id: 's2', effective_from: '2026-01', effective_to: null, juniors: ['j9'] }] })
    assert.equal(buildMemberMonth({ ...input, config: other, me: 's1', memberId: 'j9' }), null, "another senior's junior")
  })

  test("a senior never receives a junior's rupee incentive: the answer is whitelisted field by field", () => {
    const full = buildMonthView({ subjectId: 'j1', month: '2026-12', config: config(), facts })
    assert.equal(full.kind, 'ok')
    const member = buildMemberMonth({ me: 's1', memberId: 'j1', month: '2026-12', config: config(), facts })
    const v = overview()
    const keys = new Set<string>()
    const walk = (x: unknown) => {
      if (Array.isArray(x)) x.forEach(walk)
      else if (x && typeof x === 'object') for (const [k, val] of Object.entries(x)) { keys.add(k); walk(val) }
    }
    walk(member); walk(v)
    for (const forbidden of ['incentivePaise', 'amountPaise', 'readyPaise', 'comingPaise', 'notFinalPaise', 'totals', 'capPaise', 'uncappedPaise', 'working', 'commissionPaise', 'productValuePaise', 'decisionNote', 'clientKind', 'shortPaymentPaise', 'multiplierBp', 'pctBp']) {
      if (forbidden === 'amountPaise') continue // the target's own amount is allowed: member.target.amountPaise
      assert.ok(!keys.has(forbidden), `${forbidden} must not reach a senior`)
    }
    assert.ok(member && member.kind === 'ok' && !('totals' in member))
    assert.ok(member?.kind === 'ok' && member.orders.every(o => !('amountPaise' in o)))
  })

  test('the order list leaves cancelled orders out and keeps the value a senior already sees on a help request', () => {
    const m = buildMemberMonth({ me: 's1', memberId: 'j1', month: '2026-12', config: config(), facts })
    assert.ok(m?.kind === 'ok')
    if (m?.kind === 'ok') {
      assert.deepEqual(m.orders.map(o => o.orderId).sort(), ['A', 'B', 'C'])
      assert.equal(m.orders.find(o => o.orderId === 'A')?.valuePaise, R(5_00_000))
    }
  })

  test('counting orders is exported for the screens and agrees with the month', () => {
    const view = buildMonthView({ subjectId: 'j1', month: '2026-12', config: config(), facts })
    assert.ok(view.kind === 'ok')
    if (view.kind === 'ok') assert.equal(countOrders(view).total, 3)
  })
})

describe('the pod routes and pages', () => {
  const routeFiles = ['src/app/api/incentives/waiting/route.ts', 'src/app/api/incentives/pod/route.ts', 'src/app/api/incentives/pod/[userId]/route.ts']
  test('each runs as the signed-in person: the cookie session, never the service role', () => {
    for (const f of routeFiles) {
      assert.ok(existsSync(join(root, f)), f)
      const src = read(f)
      assert.match(src, /signedIn\(\)/, f)
      assert.ok(!/service.?role|createAdminClient|SUPABASE_SERVICE/i.test(src), `${f} must not use the service role`)
    }
  })
  test("a junior's route checks the id is a uuid and answers not found for anybody outside the pod", () => {
    const src = read('src/app/api/incentives/pod/[userId]/route.ts')
    assert.match(src, /UUID_RE\.test\(userId\)/)
    assert.match(src, /if \(!member\) return json\(\{ error: 'NOT_FOUND'/)
  })
  test("the waiting route reads only what was asked and refuses an empty ask", () => {
    const src = read('src/app/api/incentives/waiting/route.ts')
    assert.match(src, /readParts\(request\.nextUrl\.searchParams\.get\('parts'\)\)/)
    assert.match(src, /if \(!parts\) return refused\('PARTS'/)
  })
  test('the pages sit under the guarded layout, the record page is prepared once, and the menu offers My pod to seniors only', () => {
    for (const p of ['src/app/my-incentive/pod/page.tsx', 'src/app/my-incentive/pod/[userId]/page.tsx']) assert.ok(existsSync(join(root, p)), p)
    assert.match(read('src/app/my-incentive/pod/[userId]/layout.tsx'), /export function generateStaticParams\(\)/)
    assert.match(read('src/components/layout/IncentivesLayout.tsx'), /me\.data\?\.isSenior \? \[\{ href: `\$\{INCENTIVES_BASE\}\/pod`/)
  })
  test("the pod screens never show a junior's earnings: no incentive word, no rupee amount except the target, sales and order values", () => {
    for (const f of ['src/components/incentive/PodScreen.tsx', 'src/components/incentive/PodMemberScreen.tsx', 'src/components/incentive/podText.ts']) {
      const src = read(f)
      assert.ok(!/incentivePaise|readyPaise|comingPaise|notFinalPaise|capPaise|Ready to be paid|Coming, not final/.test(src), f)
    }
  })
})
