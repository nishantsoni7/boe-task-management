// What a salesperson's screen is built from, proven on the FICTIONAL example rules (never the real scheme).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLE_RULES } from './exampleRules'
import type { IncentiveOrderFact } from './orderFacts'
import {
  buildMonthView, humaniseKind, kindsFromRules, UNPRICED_TYPE,
  type ConfigProfile, type IncentiveConfig, type MonthView, type MonthViewOk, type RulesPayload,
} from './monthView'

const R = (rupees: number) => rupees * 100

const RULES: RulesPayload = { ...EXAMPLE_RULES, clientKinds: { alpha: { label: 'Alpha', description: 'The alpha kind' } } }

// Joined 15 Jun 2025: structure S2, Year 2 in Dec 2026, so the (fictional) target is 4,50,000.
const profile = (over: Partial<ConfigProfile> = {}): ConfigProfile => ({
  user_id: 'u1', full_name: 'Test Person', employee_code: null, role: 'junior', joining_date: '2025-06-15',
  exit_date: null, structure_override: null, is_active: true, ...over,
})

const config = (over: Partial<IncentiveConfig> = {}): IncentiveConfig => ({
  month: '2026-12', all_people: false, rules_complete: false,
  rules: { id: 'r1', effective_from: '2026-12', payload: RULES },
  profiles: [profile()], custom_targets: [], pods: [], ...over,
})

const fact = (id: string, over: Partial<IncentiveOrderFact> = {}): IncentiveOrderFact => ({
  order_id: id, order_number: id, client_name: `Client ${id}`, salesperson_id: 'u1', salesperson_name: 'Test Person',
  status: 'running', order_value_paise: R(5_00_000), value_basis: 'pi_subtotal', value_flag: null,
  product_value_paise: R(5_00_000), commission_paise: 0, commission_state: 'none', short_payment_paise: 0,
  first_advance_date: '2026-12-05', advance_source: 'payment', confirm_date: '2026-12-01',
  sales_month: '2026-12', live_sales_month: '2026-12', month_fixed: false, month_drift: false,
  lead_source: null, is_repeat: false, client_kind: null, client_repeat: null, note_status: null,
  assisted_by: null, assist_requested_at: null, assist_response: null, assist_responded_at: null, decision_note: null, dispatched_on: null,
  order_created_at: '2026-12-05T10:00:00+05:30', ...over,
})

const approved = (kind: string, repeat: 'new' | 'repeat') => ({ client_kind: kind, client_repeat: repeat, is_repeat: repeat === 'repeat', note_status: 'approved' as const, month_fixed: true })

function ok(view: MonthView): MonthViewOk {
  assert.equal(view.kind, 'ok', `expected an ok view, got ${view.kind}`)
  return view as MonthViewOk
}

const build = (facts: IncentiveOrderFact[], cfg = config(), subjectId = 'u1') => buildMonthView({ subjectId, month: '2026-12', config: cfg, facts })

describe('the states a month can be in', () => {
  test('no rules in force for the month: not live', () => {
    assert.equal(build([], config({ rules: null })).kind, 'not_live')
  })
  test('not on the scheme (no active profile)', () => {
    assert.equal(build([], config({ profiles: [] })).kind, 'not_on_scheme')
    assert.equal(build([], config({ profiles: [profile({ is_active: false })] })).kind, 'not_on_scheme')
  })
  test('no joining date: said in words, not an error', () => {
    const v = build([], config({ profiles: [profile({ joining_date: null })] }))
    assert.equal(v.kind, 'cannot_work_out')
    assert.equal(v.kind === 'cannot_work_out' && v.reason, 'no_joining_date')
  })
  test('a gap in the rules is "cannot work out", never a crash', () => {
    const broken: RulesPayload = { ...RULES, caps: {} }
    const v = build([fact('A', approved('alpha', 'new'))], config({ rules: { id: 'r', effective_from: '2026-12', payload: broken } }))
    assert.equal(v.kind, 'cannot_work_out')
    assert.equal(v.kind === 'cannot_work_out' && v.reason, 'engine')
  })
  test('an empty month is a valid month', () => {
    const v = ok(build([]))
    assert.equal(v.orders.length, 0)
    assert.deepEqual(v.totals, { readyPaise: 0, comingPaise: 0, notFinalPaise: 0 })
  })
})

describe('what each order is, and what it earns', () => {
  // Band A (total 9,50,000): cap = (7,100 + 3,000 x 2 + 0) rupees. Target 4,50,000 is used up by the FIRST order by first-advance date.
  const orders = [
    fact('A', { status: 'dispatched', first_advance_date: '2026-12-05', ...approved('alpha', 'new') }), //   5,00,000 approved, shipped
    fact('B', { status: 'running', first_advance_date: '2026-12-10', client_kind: 'alpha', client_repeat: 'repeat', is_repeat: true, note_status: 'submitted', order_value_paise: R(3_00_000) }),
    fact('C', { status: 'running', first_advance_date: '2026-12-12', order_value_paise: R(1_50_000) }), //   no details yet
  ]
  const v = ok(build(orders))
  const by = (id: string) => v.orders.find(o => o.orderId === id)!

  test('approved and shipped = ready; its figure is the engine\'s (target used first, then 2%)', () => {
    assert.equal(by('A').state, 'ready')
    assert.equal(by('A').amountPaise, R(1_000)) // (5,00,000 - 4,50,000 target) x 2%
  })
  test('submitted = priced but not final', () => {
    assert.equal(by('B').state, 'not_final')
    assert.equal(by('B').amountPaise, R(3_600)) // 3,00,000 x 1.2%, the target already used
  })
  test('no details = counts for band and target, earns nothing (no figure shown)', () => {
    assert.equal(by('C').state, 'details_needed')
    assert.equal(by('C').amountPaise, null)
    assert.equal(v.salesPaise, R(9_50_000)) // all three count towards the band
    assert.equal(v.band.id, 'A')
  })
  test('the totals are the sums of what each order shows', () => {
    assert.deepEqual(v.totals, { readyPaise: R(1_000), comingPaise: 0, notFinalPaise: R(3_600) })
  })
  test('the "needs you" list is exactly the orders with no details or returned', () => {
    assert.deepEqual(v.needsYou.map(n => n.orderId), ['C'])
  })
  test('a returned order counts but earns nothing, and carries the approver\'s words', () => {
    const r = ok(build([fact('D', { client_kind: 'alpha', client_repeat: 'new', note_status: 'returned', decision_note: 'Reseller, not retail' })]))
    assert.equal(r.orders[0].state, 'returned')
    assert.equal(r.orders[0].amountPaise, null)
    assert.equal(r.needsYou[0].reason, 'returned')
    assert.equal(r.needsYou[0].note, 'Reseller, not retail')
    assert.equal(r.salesPaise, R(5_00_000))
  })
  test('approved, not shipped = coming', () => {
    const r = ok(build([fact('E', approved('alpha', 'new'))]))
    assert.equal(r.orders[0].state, 'coming')
  })
  test('a cancelled order is not counted at all', () => {
    const r = ok(build([fact('A', { status: 'cancelled', ...approved('alpha', 'new') }), fact('B', { ...approved('alpha', 'new') })]))
    assert.equal(r.orders.find(o => o.orderId === 'A')!.state, 'cancelled')
    assert.equal(r.salesPaise, R(5_00_000))
  })
  test('a kind the rules do not know is treated as not priced, never guessed', () => {
    const r = ok(build([fact('F', { client_kind: 'nokind', client_repeat: 'new', is_repeat: false, note_status: 'submitted' })]))
    assert.equal(r.orders[0].state, 'details_needed')
    assert.equal(r.orders[0].amountPaise, null)
  })
  test('the stand-in client type never reaches the rules the caller owns', () => {
    assert.equal(RULES.clientTypePctBp[UNPRICED_TYPE], undefined)
    ok(build([fact('C')]))
    assert.equal(RULES.clientTypePctBp[UNPRICED_TYPE], undefined)
  })
})

describe('an order the month cannot take is left out and said so', () => {
  test('no value', () => {
    const r = ok(build([fact('X', { order_value_paise: null, value_flag: 'no_value' }), fact('Y', approved('alpha', 'new'))]))
    const x = r.orders.find(o => o.orderId === 'X')!
    assert.equal(x.state, 'needs_checking')
    assert.equal(x.problem, 'no_value')
    assert.equal(r.salesPaise, R(5_00_000))
  })
  test('a commission answered yes without a figure', () => {
    const r = ok(build([fact('X', { order_value_paise: null, value_flag: 'commission_incomplete' })]))
    assert.equal(r.orders[0].problem, 'commission_incomplete')
  })
  test('a stage the rules do not know', () => {
    const r = ok(build([fact('X', { status: 'ready_for_dispatch', ...approved('alpha', 'new') })]))
    assert.equal(r.orders[0].problem, 'stage_unknown')
    assert.equal(r.salesPaise, 0)
  })
})

describe('the month an approved order counts in is its fixed month', () => {
  test('a moved live date does not move it out of December', () => {
    const r = ok(build([fact('M', { first_advance_date: '2027-01-03', month_drift: true, live_sales_month: '2027-01', ...approved('alpha', 'new') })]))
    assert.equal(r.orders[0].monthDrift, true)
    assert.equal(r.salesPaise, R(5_00_000))
  })
})

describe('a senior sees the credit for the orders they helped with', () => {
  const senior = profile({ user_id: 's1', full_name: 'Senior Person', role: 'senior', joining_date: '2023-01-10' })
  const cfg = config({ profiles: [senior] })
  test('the credit is the fictional 40% of the parent, counted for target and band, with no percentage earned', () => {
    const v = ok(build([fact('P', { salesperson_id: 'u1', salesperson_name: 'Test Person', status: 'dispatched', assisted_by: 's1', assist_response: 'confirmed', ...approved('alpha', 'new') })], cfg, 's1'))
    assert.equal(v.credits.length, 1)
    assert.equal(v.credits[0].creditPaise, R(2_00_000))
    assert.equal(v.credits[0].noteFinal, true)
    assert.equal(v.salesPaise, R(2_00_000))
    assert.equal(v.orders.length, 0)
    assert.equal(v.totals.readyPaise, 0)
  })
  test('help that is waiting for an answer, or was declined, gives no credit', () => {
    for (const response of [null, 'declined'] as const) {
      const v = ok(build([fact('P', { status: 'dispatched', assisted_by: 's1', assist_response: response, ...approved('alpha', 'new') })], cfg, 's1'))
      assert.equal(v.credits.length, 0, String(response))
    }
  })
  test('only orders that name this person count as credits', () => {
    const v = ok(build([fact('P', { status: 'dispatched', assisted_by: 'someone-else', ...approved('alpha', 'new') })], cfg, 's1'))
    assert.equal(v.credits.length, 0)
  })
})

describe("the junior's share is reduced only when the senior CONFIRMED", () => {
  const base = { status: 'dispatched', first_advance_date: '2026-12-05', order_value_paise: R(8_00_000), ...approved('alpha', 'new') } as const
  test('waiting or declined: the order earns as if nobody helped; confirmed: the reduced share', () => {
    const earn = (over: Partial<IncentiveOrderFact>) => ok(build([fact('H', { ...base, assisted_by: 's1', ...over })])).orders[0].amountPaise
    const none = ok(build([fact('H', base)])).orders[0].amountPaise
    assert.ok(none && none > 0)
    assert.equal(earn({ assist_response: null }), none)
    assert.equal(earn({ assist_response: 'declined' }), none)
    assert.ok((earn({ assist_response: 'confirmed' }) as number) < (none as number))
  })
  test('the order says where the help stands', () => {
    const status = (over: Partial<IncentiveOrderFact>) => ok(build([fact('H', { ...base, ...over })])).orders[0].helpStatus
    assert.equal(status({}), 'none')
    assert.equal(status({ assisted_by: 's1' }), 'waiting')
    assert.equal(status({ assisted_by: 's1', assist_response: 'confirmed' }), 'confirmed')
    assert.equal(status({ assisted_by: 's1', assist_response: 'declined' }), 'declined')
  })
})

describe('the wording and the band', () => {
  test('client kinds come from the rules, with their words or a tidy fallback', () => {
    assert.deepEqual(kindsFromRules(RULES), [
      { id: 'alpha', label: 'Alpha', description: 'The alpha kind' },
      { id: 'beta', label: 'Beta', description: null },
    ])
    assert.equal(humaniseKind('big_buyer'), 'Big buyer')
  })
  test('the next band says how much more it takes and what the cap becomes', () => {
    const v = ok(build([fact('A', approved('alpha', 'new'))]))
    assert.equal(v.band.id, 'A')
    assert.ok(v.band.next)
    assert.equal(v.band.next.id, 'B')
    assert.equal(v.band.next.morePaise, R(5_00_000)) // 10,00,000 - 5,00,000
    assert.equal(v.band.next.capPaise, R(7_100 + 6_000 + 5_000)) // S2, Year 2, band B (fictional)
    assert.equal(v.capPaise, R(7_100 + 6_000))
  })
  test('the top band has no next band', () => {
    const v = ok(build([fact('A', { order_value_paise: R(90_00_000), ...approved('alpha', 'new') })]))
    assert.equal(v.band.id, 'E')
    assert.equal(v.band.next, null)
  })
  test('the person\'s pod senior is offered for the "senior helped" choice', () => {
    const v = ok(build([], config({ pods: [{ id: 'p', name: 'Pod', senior_id: 's9', effective_from: '2026-01', effective_to: null, juniors: ['u1'] }] })))
    assert.deepEqual(v.podSenior, { userId: 's9', name: null })
    assert.equal(ok(build([])).podSenior, null)
  })
})
