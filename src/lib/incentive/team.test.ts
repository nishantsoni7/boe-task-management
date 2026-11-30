// Piece 3d on the FICTIONAL example rules: what the Team and pods screen shows, how its requests are checked before they
// reach the database doors, and the migration and routes pinned in the source.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXAMPLE_RULES } from './exampleRules'
import { toFact, type RpcClient } from './api'
import type { ConfigProfile, IncentiveConfig, RulesPayload } from './monthView'
import { buildTeamView, startMonths, targetCollides, type TeamPersonRow } from './team'
import { addTarget, checkPod, checkProfile, endPod, endTarget, loadTeam, savePod, saveProfile } from './teamApi'
import { shiftMonth } from './format'

const R = (rupees: number) => rupees * 100
const RULES: RulesPayload = { ...EXAMPLE_RULES, clientKinds: { alpha: { label: 'Alpha' } } }
const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\r/g, '')

const S = '11111111-1111-4111-8111-111111111111'
const A = '22222222-2222-4222-8222-222222222222'
const B = '33333333-3333-4333-8333-333333333333'
const N = '44444444-4444-4444-8444-444444444444' // an employee who is not on the scheme
const POD = '55555555-5555-4555-8555-555555555555'
const TGT = '66666666-6666-4666-8666-666666666666'

const profile = (over: Partial<ConfigProfile>): ConfigProfile => ({
  user_id: A, full_name: 'Aarav Sharma', employee_code: null, role: 'junior', joining_date: '2025-06-15', exit_date: null,
  structure_override: null, is_active: true, ...over,
})

const config = (over: Partial<IncentiveConfig> = {}): IncentiveConfig => ({
  month: '2026-12', all_people: true, rules_complete: true,
  rules: { id: 'r1', effective_from: '2026-11', payload: RULES },
  profiles: [profile({ user_id: S, full_name: 'Neha Kapoor', role: 'senior', joining_date: '2023-01-10' }), profile({}), profile({ user_id: B, full_name: 'Meera Joshi', joining_date: null })],
  custom_targets: [{ id: TGT, user_id: A, amount_paise: R(7_25_000), from_month: '2026-12', to_month: null }],
  pods: [{ id: POD, name: 'Pod A', senior_id: S, effective_from: '2026-01', effective_to: null, juniors: [A] }],
  ...over,
})

const person = (id: string, name: string, over: Partial<TeamPersonRow> = {}): TeamPersonRow => ({
  user_id: id, full_name: name, employee_code: null, joining_date: '2025-06-15', exit_date: null, is_active: true,
  on_scheme: true, scheme_role: 'junior', scheme_active: true, ...over,
})
const PEOPLE: TeamPersonRow[] = [
  person(S, 'Neha Kapoor', { scheme_role: 'senior', joining_date: '2023-01-10' }),
  person(A, 'Aarav Sharma'),
  person(B, 'Meera Joshi', { joining_date: null }),
  person(N, 'Nikhil New', { on_scheme: false, scheme_role: null, scheme_active: null }),
]

const raw = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  order_id: id, order_number: id, client_name: `Client ${id}`, salesperson_id: A, salesperson_name: 'Aarav Sharma', status: 'running',
  order_value_paise: String(R(5_00_000)), value_basis: 'pi_subtotal', value_flag: null, product_value_paise: null, commission_paise: null,
  commission_state: null, short_payment_paise: '0', first_advance_date: '2026-12-05', advance_source: 'payment', confirm_date: null,
  sales_month: '2026-12', live_sales_month: '2026-12', month_fixed: false, month_drift: false, lead_source: null, is_repeat: false,
  client_kind: null, client_repeat: null, note_status: null, assisted_by: null, assist_requested_at: null, assist_response: null,
  assist_responded_at: null, decision_note: null, dispatched_on: null, order_created_at: '2026-12-05T10:00:00+05:30', ...over,
})
const FACTS = [raw('A1'), raw('A2', { client_kind: 'alpha', client_repeat: 'new', note_status: 'submitted' })].map(toFact)

type Reply = { data?: unknown; error?: { message: string; code?: string } }
function client(reply: (fn: string, args: Record<string, unknown>) => Reply, calls: { fn: string; args: Record<string, unknown> }[] = []): RpcClient {
  return { rpc: async (fn, args) => { calls.push({ fn, args: args ?? {} }); const r = reply(fn, args ?? {}); return { data: r.data ?? null, error: r.error ?? null } } }
}
const forbidden = { error: { message: 'INCENTIVE_FORBIDDEN: incentives.manage is required', code: '42501' } }

// ── what the screen shows ────────────────────────────────────────────────────────────────────────
describe('the team view', () => {
  const view = () => buildTeamView({ month: '2026-12', nextMonth: '2027-01', config: config(), nextConfig: null, people: PEOPLE, facts: FACTS })

  test('everybody is listed, on or off the scheme, with their role', () => {
    const v = view()
    assert.equal(v.people.length, 4)
    assert.equal(v.people.find(p => p.userId === N)?.onScheme, false)
    assert.equal(v.people.find(p => p.userId === N)?.role, null)
    assert.equal(v.people.find(p => p.userId === S)?.role, 'senior')
  })

  test('a person on the scheme gets their month worked out: target, counted sales, band, order counts, year', () => {
    const a = view().people.find(p => p.userId === A)!
    assert.equal(a.month.kind, 'worked_out')
    if (a.month.kind === 'worked_out') {
      assert.equal(a.month.salesPaise, R(10_00_000))
      assert.deepEqual(a.month.orders, { total: 2, needDetails: 1, withApprover: 1 })
    }
    assert.ok(a.tenureYear && a.tenureYear >= 1)
  })

  test('no joining date: cannot be worked out, and it is listed as a problem with the person named', () => {
    const v = view()
    const b = v.people.find(p => p.userId === B)!
    assert.deepEqual(b.month, { kind: 'cannot', reason: 'no_joining_date' })
    assert.deepEqual(v.problems, [{ userId: B, name: 'Meera Joshi', reason: 'no_joining_date' }])
  })

  test('without view_all there are no sales: the rows say so instead of showing zero', () => {
    const v = buildTeamView({ month: '2026-12', nextMonth: '2027-01', config: config(), nextConfig: null, people: PEOPLE, facts: null })
    assert.equal(v.canSeeSales, false)
    assert.deepEqual(v.people.find(p => p.userId === A)?.month, { kind: 'not_shown' })
    // ...but a missing joining date is still a problem: it does not need any orders
    assert.equal(v.problems.length, 1)
  })

  test('rules not loaded for the month: nothing is worked out, and the view says so', () => {
    const v = buildTeamView({ month: '2026-12', nextMonth: '2027-01', config: config({ rules: null }), nextConfig: null, people: PEOPLE, facts: FACTS })
    assert.equal(v.rulesLoaded, false)
    assert.deepEqual(v.people.find(p => p.userId === A)?.month, { kind: 'not_shown' })
  })

  test('pods: running ones, and ones that start next month, each once, with names', () => {
    const next = config({ pods: [
      { id: POD, name: 'Pod A', senior_id: S, effective_from: '2026-01', effective_to: null, juniors: [A] },
      { id: 'a0a0a0a0-a0a0-40a0-80a0-a0a0a0a0a0a0', name: 'Pod B', senior_id: S, effective_from: '2027-01', effective_to: null, juniors: [B] },
    ] })
    const v = buildTeamView({ month: '2026-12', nextMonth: '2027-01', config: config(), nextConfig: next, people: PEOPLE, facts: FACTS })
    assert.deepEqual(v.pods.map(p => [p.name, p.status]), [['Pod A', 'running'], ['Pod B', 'starts']])
    assert.equal(v.pods[0].seniorName, 'Neha Kapoor')
    assert.deepEqual(v.pods[0].juniors, [{ userId: A, name: 'Aarav Sharma' }])
  })

  test('anybody in a running or starting pod, as senior or junior, is marked in a pod (their role is then fixed)', () => {
    const v = view()
    assert.equal(v.people.find(p => p.userId === S)?.inPod, true)
    assert.equal(v.people.find(p => p.userId === A)?.inPod, true)
    assert.equal(v.people.find(p => p.userId === B)?.inPod, false)
  })

  test('custom targets are attached to their person', () => {
    assert.deepEqual(view().people.find(p => p.userId === A)?.targets, [{ id: TGT, amountPaise: R(7_25_000), fromMonth: '2026-12', toMonth: null }])
  })

  test('the months a change may start in begin this month, never earlier', () => {
    assert.deepEqual(startMonths('2026-11', shiftMonth, 3), ['2026-11', '2026-12', '2027-01'])
  })

  test('a new open-ended target collides with any window that runs into it, but not with one that has ended', () => {
    const w = (from: string, to: string | null) => ({ id: 'x', amountPaise: 1, fromMonth: from, toMonth: to })
    assert.ok(targetCollides([w('2026-06', null)], '2026-12'))
    assert.ok(targetCollides([w('2026-06', '2026-12')], '2026-12'))
    assert.equal(targetCollides([w('2026-06', '2026-11')], '2026-12'), null)
    assert.ok(targetCollides([w('2027-03', null)], '2026-12'), 'a window that starts later still collides with an open-ended one')
  })
})

// ── the screen's read ────────────────────────────────────────────────────────────────────────────
describe('reading the team', () => {
  const ok = (fn: string): Reply => {
    if (fn === 'incentive_team_people') return { data: PEOPLE }
    if (fn === 'incentive_config_read') return { data: config() }
    if (fn === 'incentive_order_facts') return { data: [raw('A1')] }
    return {}
  }

  test('a person without the manage grant is refused by the people door, and gets nothing', async () => {
    const a = await loadTeam(client(fn => (fn === 'incentive_team_people' ? forbidden : ok(fn))), '2026-12-10')
    assert.equal(a.ok, false)
    assert.equal(!a.ok && a.failure.status, 403)
  })

  test('a manager who cannot read everybody\'s orders still gets the screen, without sales', async () => {
    const a = await loadTeam(client(fn => (fn === 'incentive_order_facts' ? forbidden : ok(fn))), '2026-12-10')
    assert.ok(a.ok)
    assert.equal(a.ok && a.view.canSeeSales, false)
  })

  test('a real failure of the orders read is a failure, not a quiet blank', async () => {
    const a = await loadTeam(client(fn => (fn === 'incentive_order_facts' ? { error: { message: 'connection reset' } } : ok(fn))), '2026-12-10')
    assert.equal(a.ok, false)
  })

  test('this month and the next are read, from today\'s date', async () => {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    await loadTeam(client(ok, calls), '2026-12-31')
    assert.deepEqual(calls.filter(c => c.fn === 'incentive_config_read').map(c => c.args.p_month).sort(), ['2026-12', '2027-01'])
  })
})

// ── what is checked before a request reaches a door ──────────────────────────────────────────────
describe('a person\'s place on the scheme', () => {
  const base = { userId: A, role: 'junior' as const, active: true, structureOverride: null, overrideReason: null }
  test('the checks, in words', () => {
    assert.equal(checkProfile(base), null)
    assert.match(checkProfile({ ...base, userId: 'nope' }) ?? '', /not a person/)
    assert.match(checkProfile({ ...base, role: 'boss' as never }) ?? '', /senior or junior/)
    assert.match(checkProfile({ ...base, structureOverride: 'S2' }) ?? '', /needs a reason/)
    assert.match(checkProfile({ ...base, overrideReason: 'because' }) ?? '', /needs an override/)
    assert.match(checkProfile({ ...base, structureOverride: 'bad name!', overrideReason: 'because' }) ?? '', /letters, digits/)
    assert.match(checkProfile({ ...base, structureOverride: 'S2', overrideReason: 'x' }) ?? '', /few words/)
  })
  test('a good save reaches the door with the right arguments', async () => {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    const r = await saveProfile(client(() => ({}), calls), { ...base, role: 'senior', structureOverride: ' S2 ', overrideReason: ' agreed ' })
    assert.ok(r.ok)
    assert.deepEqual(calls, [{ fn: 'incentive_profile_save', args: { p_user: A, p_role: 'senior', p_structure_override: 'S2', p_override_reason: 'agreed', p_active: true } }])
  })
  test('a refusal from the database keeps its own sentence', async () => {
    const r = await saveProfile(client(() => ({ error: { message: 'INCENTIVE_PROFILE_IN_POD: take this person out of their pod first, from this month or later, then change their role or switch them off', code: '22023' } })), base)
    assert.equal(!r.ok && r.failure.status, 422)
    assert.match(!r.ok ? r.failure.message : '', /take this person out of their pod first/)
  })
})

describe('pods', () => {
  const input = { podId: null as string | null, name: 'Pod A', seniorId: S, juniorIds: [A], from: '2026-12' }
  test('the checks, in words, and nothing in the past', () => {
    assert.equal(checkPod(input, '2026-11'), null)
    assert.match(checkPod({ ...input, name: '  ' }, '2026-11') ?? '', /name/)
    assert.match(checkPod({ ...input, name: 'x'.repeat(81) }, '2026-11') ?? '', /name/)
    assert.match(checkPod({ ...input, juniorIds: [] }, '2026-11') ?? '', /at least one junior/)
    assert.match(checkPod({ ...input, juniorIds: [A, A] }, '2026-11') ?? '', /twice/)
    assert.match(checkPod({ ...input, juniorIds: [S] }, '2026-11') ?? '', /own pod/)
    assert.match(checkPod({ ...input, from: '2026-10' }, '2026-11') ?? '', /this month or later/)
    assert.match(checkPod({ ...input, from: '12/2026' }, '2026-11') ?? '', /2026-12/)
    assert.match(checkPod({ ...input, seniorId: 'x' }, '2026-11') ?? '', /senior/)
  })
  test('a good save calls the change-from door, once, and returns the pod it made', async () => {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    const r = await savePod(client(() => ({ data: POD }), calls), { ...input, podId: POD, name: ' Pod A2 ' }, '2026-11')
    assert.ok(r.ok && r.podId === POD)
    assert.deepEqual(calls, [{ fn: 'incentive_pod_change_from', args: { p_id: POD, p_name: 'Pod A2', p_senior: S, p_juniors: [A], p_from: '2026-12' } }])
  })
  test('a request in the past never reaches the door', async () => {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    const r = await savePod(client(() => ({}), calls), { ...input, from: '2026-10' }, '2026-11')
    assert.equal(r.ok, false)
    assert.equal(calls.length, 0)
  })
  test('ending a pod checks the month, and asks the end door', async () => {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    assert.equal((await endPod(client(() => ({}), calls), POD, '2026-10', '2026-11')).ok, false)
    assert.equal((await endPod(client(() => ({}), calls), 'nope', '2026-12', '2026-11')).ok, false)
    assert.equal(calls.length, 0)
    assert.ok((await endPod(client(() => ({}), calls), POD, '2026-12', '2026-11')).ok)
    assert.deepEqual(calls, [{ fn: 'incentive_pod_end', args: { p_id: POD, p_from: '2026-12' } }])
  })
})

describe('custom targets', () => {
  const windows = (extra: Partial<IncentiveConfig['custom_targets'][number]>[] = []) => client(fn =>
    (fn === 'incentive_config_read' ? { data: config({ custom_targets: extra.map((e, i) => ({ id: TGT, user_id: A, amount_paise: R(7_25_000), from_month: '2026-06', to_month: null, ...e, ...(i ? { id: `66666666-6666-4666-8666-66666666666${i}` } : {}) })) }) } : {}))

  test('a new target starts this month or later, with an amount and a reason', async () => {
    const add = { userId: A, amountPaise: R(5_00_000), from: '2026-12', reason: 'Joined mid-year' }
    assert.equal((await addTarget(windows(), { ...add, from: '2026-10' }, '2026-11')).ok, false)
    assert.equal((await addTarget(windows(), { ...add, amountPaise: -1 }, '2026-11')).ok, false)
    assert.equal((await addTarget(windows(), { ...add, amountPaise: 1.5 }, '2026-11')).ok, false)
    assert.equal((await addTarget(windows(), { ...add, reason: 'x' }, '2026-11')).ok, false)
    assert.ok((await addTarget(windows(), add, '2026-11')).ok)
  })
  test('it reaches the door as an open-ended window and never over one that is still running', async () => {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    const reads = (extra: Partial<IncentiveConfig['custom_targets'][number]>[]) => client((fn, args) => { calls.push({ fn, args }); return fn === 'incentive_config_read' ? { data: config({ custom_targets: extra.map(e => ({ id: TGT, user_id: A, amount_paise: R(7_25_000), from_month: '2026-06', to_month: null, ...e })) }) } : {} })
    const add = { userId: A, amountPaise: R(5_00_000), from: '2026-12', reason: 'Joined mid-year' }
    assert.ok((await addTarget(reads([{ to_month: '2026-11' }]), add, '2026-11')).ok)
    assert.deepEqual(calls.at(-1), { fn: 'incentive_custom_target_save', args: { p_id: null, p_user: A, p_amount_paise: R(5_00_000), p_from: '2026-12', p_to: null, p_reason: 'Joined mid-year' } })
    const before = calls.length
    const clash = await addTarget(reads([{ to_month: null }]), add, '2026-11')
    assert.equal(clash.ok, false)
    assert.match(!clash.ok ? clash.failure.message : '', /End it first/)
    assert.equal(calls.slice(before).filter(c => c.fn === 'incentive_custom_target_save').length, 0)
  })
  test('ending a target keeps its amount and start, stops it the month before, and says so in the reason', async () => {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    const c = client((fn, args) => { calls.push({ fn, args }); return fn === 'incentive_config_read' ? { data: config() } : {} })
    const r = await endTarget(c, { userId: A, targetId: TGT, from: '2027-02' }, '2026-12')
    assert.ok(r.ok)
    assert.deepEqual(calls.at(-1), { fn: 'incentive_custom_target_save', args: { p_id: TGT, p_user: A, p_amount_paise: R(7_25_000), p_from: '2026-12', p_to: '2027-01', p_reason: 'Ended from 2027-02' } })
  })
  test('a target that is not there, has not started, or is in the past cannot be ended', async () => {
    const c = client(fn => (fn === 'incentive_config_read' ? { data: config() } : {}))
    assert.equal(!(await endTarget(c, { userId: A, targetId: '77777777-7777-4777-8777-777777777777', from: '2027-02' }, '2026-12')).ok, true)
    assert.equal((await endTarget(c, { userId: A, targetId: TGT, from: '2026-12' }, '2026-12')).ok, false, 'a window that starts this month cannot end before it begins')
    assert.equal((await endTarget(c, { userId: A, targetId: TGT, from: '2026-10' }, '2026-12')).ok, false)
  })
})

// ── the migration and the routes, pinned in the source ───────────────────────────────────────────
describe('the migration and the routes', () => {
  const sql = read('supabase/migrations/20270902000000_incentives_team_doors.sql')

  test('the migration creates functions only: no table, column, policy, grant to the signed-out role or data of its own', () => {
    assert.ok(!/create\s+table|alter\s+table|create\s+policy|drop\s+(table|column)|truncate/i.test(sql))
    assert.ok(!/grant\s+[^;]*\bto\b[^;]*\banon\b/i.test(sql))
    assert.ok(!/insert\s+into\s+public\.(incentive_pods|incentive_pod_members|incentive_rule_versions|app_modules|permission)/i.test(sql))
  })
  test('every definer function pins its search path, and each door re-checks the manage grant', () => {
    const defs = sql.split(/create or replace function /).slice(1)
    assert.equal(defs.length, 6)
    for (const d of defs.filter(x => /security definer/i.test(x))) assert.match(d, /set search_path = public, pg_temp/, d.slice(0, 50))
    for (const door of ['incentive_team_people', 'incentive_profile_save', 'incentive_pod_change_from', 'incentive_pod_end']) {
      const body = defs.find(d => d.startsWith(`public.${door}(`)) ?? ''
      assert.match(body, /incentive_assert_action\('manage'\)/, door)
    }
  })
  test('both pod doors refuse a month in the past, and the profile guard names the pods it protects', () => {
    assert.equal((sql.match(/p_from < public\.incentive_this_month\(\)/g) ?? []).length, 2)
    assert.match(sql, /INCENTIVE_PROFILE_IN_POD/)
    assert.match(sql, /INCENTIVE_PAST_MONTH/)
  })
  test('the internal helpers are closed to every client role; the doors to the signed-out role', () => {
    assert.match(sql, /revoke all on function public\.incentive_this_month\(\)\s+from public, anon, authenticated/)
    assert.match(sql, /revoke all on function public\.incentive_month_add\(text, int\)\s+from public, anon, authenticated/)
    assert.match(sql, /revoke all on function public\.incentive_team_people\(\)\s+from public, anon/)
  })
  test('the migration is in both migration ledgers of the security test', () => {
    const src = read('src/lib/finance/participantAndOrderTotalSecurity.test.ts')
    assert.equal((src.match(/20270902000000_incentives_team_doors\.sql/g) ?? []).length, 2)
  })

  const routes = ['team/route.ts', 'team/profile/route.ts', 'team/pod/route.ts', 'team/pod/end/route.ts', 'team/target/route.ts']
  test('every route runs as the signed-in person: the cookie session, never the service role', () => {
    for (const r of routes) {
      const path = `src/app/api/incentives/${r}`
      assert.ok(existsSync(join(root, path)), path)
      const src = read(path)
      assert.match(src, /signedIn\(\)/, path)
      assert.ok(!/service.?role|createAdminClient|SUPABASE_SERVICE/i.test(src), `${path} must not use the service role`)
    }
  })
  test('the page sits under the guarded layout and the menu offers it to people who hold manage', () => {
    assert.ok(existsSync(join(root, 'src/app/my-incentive/team/page.tsx')))
    assert.match(read('src/components/layout/IncentivesLayout.tsx'), /holdsManage \? \[\{ href: `\$\{INCENTIVES_BASE\}\/team`/)
  })
})
