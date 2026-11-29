/**
 * Sales incentive engine: ten scenarios that mirror the owner's ten test cases
 * (target crossing, caps, target not met, custom target and top band, assisted
 * orders with the senior's credit, band edges, later dispatch, cancellation
 * after payment, tenure and structure, net value), then the edge cases around
 * each configurable rule.
 *
 *   npx tsx --test src/lib/incentive/engine.test.ts
 *
 * THE NUMBERS HERE ARE FICTIONAL (./exampleRules.ts). The owner's real scheme is
 * not in this public repository; a private copy of the same ten cases runs the
 * real numbers through this engine from outside git. Each expected value below
 * was worked out by hand from the example rules, shown in a comment where it is
 * not obvious. Indian digit grouping is used (4_50_000 = 4.5 lakh); R() turns
 * rupees into the engine's paise.
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

import {
  IncentiveInputError,
  bandFor,
  calculateMonth,
  completedMonths,
  creditNetValue,
  netOrderValue,
  salesMonthOf,
  structureFor,
  targetFor,
  tenureYearFor,
} from './engine'
import { EXAMPLE_RULES } from './exampleRules'
import type { EngineCredit, EngineEmployee, EngineOrder, IncentiveRules, LineResult, MonthResult } from './types'

const R = (rupees: number) => rupees * 100

function order(
  id: string,
  clientTypeId: string,
  netRupees: number,
  firstAdvanceDate: string,
  stage: string,
  extra: Partial<EngineOrder> = {},
): EngineOrder {
  return {
    id,
    clientTypeId,
    netValue: R(netRupees),
    firstAdvanceDate,
    createdAt: `${firstAdvanceDate}T10:00:00+05:30`,
    stage,
    ...extra,
  }
}

function credit(id: string, parent: { net: number; clientTypeId: string; stage: string; date: string }): EngineCredit {
  return {
    id,
    parentOrderId: `parent-of-${id}`,
    parentNetValue: R(parent.net),
    parentClientTypeId: parent.clientTypeId,
    parentStage: parent.stage,
    firstAdvanceDate: parent.date,
    createdAt: `${parent.date}T10:00:00+05:30`,
  }
}

function line(result: MonthResult, id: string): LineResult {
  const found = result.lines.find(l => l.id === id)
  assert.ok(found, `no line "${id}" in the result`)
  return found
}

/** Facts that must hold for ANY result, whatever the rules: every scenario runs through this. */
function assertInvariants(result: MonthResult) {
  let incentive = 0
  let absorbed = 0
  for (const l of result.lines) {
    assert.ok(Number.isSafeInteger(l.incentive) && l.incentive >= 0, `${l.id}: incentive is a whole number of paise`)
    assert.equal(l.incentive % 100, 0, `${l.id}: incentive is a whole rupee`)
    if (l.included) assert.equal(l.absorbed + l.eligible, l.netValue, `${l.id}: absorbed + eligible = net`)
    else assert.deepEqual([l.absorbed, l.eligible, l.incentive], [0, 0, 0], `${l.id}: an excluded line takes no part`)
    if (l.multiplierBp <= 10_000) assert.ok(l.incentive <= result.cap, `${l.id}: never above the per-order cap`)
    incentive += l.incentive
    absorbed += l.absorbed
  }
  assert.equal(result.realised + result.unrealised, incentive, 'realised + unrealised = sum of the lines')
  assert.equal(result.targetAchieved, absorbed, 'target achieved = what the lines absorbed')
  assert.equal(result.targetAchieved + result.targetShortfall, result.target)
  assert.ok(result.targetAchieved <= result.target)
}

function calc(
  employee: EngineEmployee,
  salesMonth: string,
  orders: EngineOrder[],
  credits: EngineCredit[] = [],
  rules: IncentiveRules = EXAMPLE_RULES,
): MonthResult {
  const result = calculateMonth({ employee, salesMonth, orders, credits, rules })
  assertInvariants(result)
  return result
}

// Example caps (rupees) = base (S1 9,400; S2 7,100) + 3,000 x tenure year + 5,000 x band step (A = 0).
// Example bands: A < 10 L, B < 20 L, C < 40 L, D < 80 L, E above. Defaults: Year 2 target 4.5 L, Year 3 target 6 L.
const S2_YEAR_2: EngineEmployee = { joiningDate: '2025-09-10' } // Feb 2027: 16 months -> Year 2; after the cut-off -> S2
const S1_YEAR_2: EngineEmployee = { joiningDate: '2025-09-10', structureOverride: 'S1' } // same person, other structure
const S1_YEAR_3: EngineEmployee = { joiningDate: '2024-06-05' } // Mar 2027: 32 months -> Year 3; before the cut-off -> S1

const CASE1_ORDERS = (): EngineOrder[] => [
  order('O1', 'alpha_new', 3_00_000, '2027-02-03', 'dispatched'),
  order('O2', 'alpha_repeat', 6_00_000, '2027-02-10', 'dispatched'),
  order('O3', 'alpha_new', 14_00_000, '2027-02-18', 'on_hold'),
  order('O4', 'alpha_new', 9_00_000, '2027-02-20', 'cancelled'),
]

describe('case 1: target crossing, cap, on hold, cancelled (S2, Year 2)', () => {
  const r = calc(S2_YEAR_2, '2027-02', CASE1_ORDERS())

  test('month facts: structure, tenure, target, total, band, cap', () => {
    assert.equal(r.structureId, 'S2')
    assert.equal(r.tenureYear, 2)
    assert.equal(r.target, R(4_50_000))
    assert.equal(r.totalNet, R(23_00_000)) // 3 + 6 + 14 lakh; the cancelled order is not in it
    assert.equal(r.bandId, 'C')
    assert.equal(r.cap, R(23_100)) // 7,100 + 3,000 x 2 + 5,000 x 2
    assert.equal(r.targetMet, true)
  })

  test('O1 is swallowed by the target and earns nothing', () => {
    const o1 = line(r, 'O1')
    assert.equal(o1.absorbed, R(3_00_000))
    assert.equal(o1.eligible, 0)
    assert.equal(o1.incentive, 0)
  })

  test('O2 crosses the target: earns only above it, under the cap, realised', () => {
    const o2 = line(r, 'O2')
    assert.equal(o2.absorbed, R(1_50_000))
    assert.equal(o2.eligible, R(4_50_000))
    assert.equal(o2.pctBp, 120)
    assert.equal(o2.uncapped, R(5_400)) // 4.5 lakh x 1.2 %
    assert.equal(o2.capApplied, false)
    assert.equal(o2.incentive, R(5_400))
    assert.equal(o2.status, 'realised')
  })

  test('O3 is capped and unrealised (on hold)', () => {
    const o3 = line(r, 'O3')
    assert.equal(o3.absorbed, 0)
    assert.equal(o3.eligible, R(14_00_000))
    assert.equal(o3.uncapped, R(28_000)) // 14 lakh x 2 %
    assert.equal(o3.capApplied, true)
    assert.equal(o3.incentive, R(23_100))
    assert.equal(o3.status, 'unrealised')
  })

  test('O4 (cancelled) is excluded completely', () => {
    const o4 = line(r, 'O4')
    assert.equal(o4.included, false)
    assert.equal(o4.incentive, 0)
  })

  test('result: realised 5,400, unrealised 23,100', () => {
    assert.equal(r.realised, R(5_400))
    assert.equal(r.unrealised, R(23_100))
  })

  test('the order the rows arrive in does not matter', () => {
    const shuffled = calc(S2_YEAR_2, '2027-02', CASE1_ORDERS().reverse())
    assert.deepEqual(shuffled, r)
  })
})

describe('case 2: same orders, the other structure (S1, Year 2)', () => {
  const r = calc(S1_YEAR_2, '2027-02', CASE1_ORDERS())
  test('cap is 25,400 (9,400 + 6,000 + 10,000); O2 unchanged; O3 capped at the new cap', () => {
    // By joining date nobody is S1 AND Year 2 in Feb 2027 (everyone S1 has served 2+ years by then),
    // so this is the case-1 employee with the admin's structure override, which is what an override is for.
    assert.equal(r.structureId, 'S1')
    assert.equal(r.tenureYear, 2)
    assert.equal(r.bandId, 'C')
    assert.equal(r.cap, R(25_400))
    assert.equal(line(r, 'O2').incentive, R(5_400))
    assert.equal(line(r, 'O3').incentive, R(25_400))
  })
})

describe('case 3: target not met (S1, Year 3, target 6 lakh)', () => {
  const orders = [
    order('O1', 'alpha_new', 2_00_000, '2027-03-05', 'dispatched'),
    order('O2', 'alpha_new', 3_00_000, '2027-03-12', 'dispatched'),
  ]
  const r = calc(S1_YEAR_3, '2027-03', orders)

  test('both orders fully absorbed, nothing earned, shortfall 1 lakh', () => {
    assert.equal(r.structureId, 'S1')
    assert.equal(r.tenureYear, 3)
    assert.equal(r.target, R(6_00_000))
    assert.equal(r.totalNet, R(5_00_000))
    assert.equal(r.bandId, 'A')
    assert.equal(r.realised, 0)
    assert.equal(r.targetMet, false)
    assert.equal(r.targetShortfall, R(1_00_000))
  })

  test('no carry-forward: next month starts from the full target again', () => {
    const april = calc(S1_YEAR_3, '2027-04', [order('A1', 'alpha_new', 8_00_000, '2027-04-06', 'dispatched')])
    assert.equal(april.target, R(6_00_000))
    assert.equal(line(april, 'A1').absorbed, R(6_00_000)) // not 7 lakh
    assert.equal(line(april, 'A1').incentive, R(4_000)) // 2 lakh x 2 %
  })
})

describe('case 4: custom target and the top band (S1, Year 5+, custom target 20 lakh)', () => {
  const employee: EngineEmployee = {
    joiningDate: '2020-01-10',
    customTargets: [{ amountPaise: R(20_00_000), fromMonth: '2026-12' }],
  }
  const r = calc(employee, '2026-12', [
    order('O1', 'alpha_new', 15_00_000, '2026-12-02', 'dispatched'),
    order('O2', 'alpha_repeat', 40_00_000, '2026-12-15', 'dispatched'),
    order('O3', 'beta_repeat', 30_00_000, '2026-12-22', 'running'),
  ])

  test('month facts', () => {
    assert.equal(r.structureId, 'S1')
    assert.equal(r.tenureYear, 5)
    assert.equal(r.target, R(20_00_000)) // replaces the Year-5 default of 9.5 lakh
    assert.equal(r.totalNet, R(85_00_000))
    assert.equal(r.bandId, 'E')
    assert.equal(r.cap, R(44_400)) // 9,400 + 15,000 + 20,000
  })

  test('O1 absorbed, O2 earns 42,000 realised, O3 earns 24,000 unrealised', () => {
    assert.equal(line(r, 'O1').incentive, 0)
    assert.equal(line(r, 'O2').absorbed, R(5_00_000))
    assert.equal(line(r, 'O2').eligible, R(35_00_000))
    assert.equal(line(r, 'O2').incentive, R(42_000)) // 35 lakh x 1.2 %
    assert.equal(line(r, 'O2').status, 'realised')
    assert.equal(line(r, 'O3').incentive, R(24_000)) // 30 lakh x 0.8 %
    assert.equal(line(r, 'O3').status, 'unrealised')
  })
})

describe('case 5: assisted order (junior and senior pod)', () => {
  const junior: EngineEmployee = { joiningDate: '2026-06-15' } // Dec 2026: 5 months -> Year 1, S2
  const senior: EngineEmployee = {
    joiningDate: '2023-12-20', // Dec 2026: 35 months -> Year 3, S1
    customTargets: [{ amountPaise: R(5_00_000), fromMonth: '2026-12' }],
  }
  const j1 = order('J1', 'alpha_new', 7_00_000, '2026-12-05', 'dispatched', { isAssisted: true })
  const c1 = credit('C1', { net: 7_00_000, clientTypeId: 'alpha_new', stage: 'dispatched', date: '2026-12-05' })
  const s1 = order('S1', 'alpha_new', 8_00_000, '2026-12-12', 'dispatched')

  test('junior: 8,000 under the cap, times the 0.8 multiplier = 6,400 realised', () => {
    const r = calc(junior, '2026-12', [j1])
    assert.equal(r.structureId, 'S2')
    assert.equal(r.tenureYear, 1)
    assert.equal(r.target, R(3_00_000))
    assert.equal(r.bandId, 'A') // his FULL 7 lakh counts for his own band
    assert.equal(r.cap, R(10_100)) // 7,100 + 3,000
    const l = line(r, 'J1')
    assert.equal(l.absorbed, R(3_00_000))
    assert.equal(l.eligible, R(4_00_000))
    assert.equal(l.uncapped, R(8_000))
    assert.equal(l.multiplierBp, 8_000)
    assert.equal(l.incentive, R(6_400))
    assert.equal(l.status, 'realised')
  })

  test("senior: the credit (40 % of 7 lakh = 2.8 lakh) lifts him to band B and uses target; S1 earns 11,600", () => {
    const r = calc(senior, '2026-12', [s1], [c1])
    assert.equal(r.structureId, 'S1')
    assert.equal(r.tenureYear, 3)
    assert.equal(r.totalNet, R(10_80_000))
    assert.equal(r.bandId, 'B')
    assert.equal(r.cap, R(23_400)) // 9,400 + 9,000 + 5,000
    const credited = line(r, 'C1')
    assert.equal(credited.kind, 'credit')
    assert.equal(credited.netValue, R(2_80_000))
    assert.equal(credited.absorbed, R(2_80_000))
    assert.equal(credited.incentive, 0) // the credit earns no percentage
    assert.equal(line(r, 'S1').absorbed, R(2_20_000)) // the rest of his 5 lakh target
    assert.equal(line(r, 'S1').eligible, R(5_80_000))
    assert.equal(line(r, 'S1').incentive, R(11_600))
    assert.equal(r.realised, R(11_600))
  })

  test('without the credit S1 would earn 6,000 in band A: the credit is worth 5,600 to the senior', () => {
    const r = calc(senior, '2026-12', [s1])
    assert.equal(line(r, 'S1').incentive, R(6_000))
    assert.equal(r.bandId, 'A')
    assert.equal(r.cap, R(18_400)) // 9,400 + 9,000
  })
})

describe('case 6: band edges', () => {
  const band = (netPaise: number) =>
    calc(S1_YEAR_3, '2027-03', [{ ...order('B1', 'alpha_new', 0, '2027-03-05', 'running'), netValue: netPaise }]).bandId

  test('exactly 10,00,000 is band B; 9,99,999 is band A; one paisa short is band A', () => {
    assert.equal(band(R(10_00_000)), 'B')
    assert.equal(band(R(9_99_999)), 'A')
    assert.equal(band(R(10_00_000) - 1), 'A')
  })

  test('every other edge is lower-inclusive, upper-exclusive', () => {
    assert.equal(band(R(20_00_000)), 'C')
    assert.equal(band(R(40_00_000)), 'D')
    assert.equal(band(R(80_00_000)), 'E')
    assert.equal(band(R(80_00_000) - 1), 'D')
    assert.equal(band(0), 'A')
  })
})

describe('case 7: dispatch in a later month changes nothing about the sales month', () => {
  const employee = S1_YEAR_3
  const february = [
    order('F1', 'alpha_new', 10_00_000, '2027-02-04', 'dispatched'), // booked Feb, dispatched later
    order('F2', 'alpha_new', 22_00_000, '2027-02-11', 'dispatched'),
  ]
  const before = calc(employee, '2027-02', february)

  test("Feb's band, cap, target and tenure fix the order's incentive", () => {
    assert.equal(before.bandId, 'C') // 32 lakh
    assert.equal(before.tenureYear, 3)
    assert.equal(before.cap, R(28_400)) // 9,400 + 9,000 + 10,000
    assert.equal(line(before, 'F1').absorbed, R(6_00_000))
  })

  test("a later month's sales, however large (top band), do not change February", () => {
    const later = [order('M1', 'alpha_new', 2_00_00_000, '2027-05-03', 'dispatched')]
    const withLater = calc(employee, '2027-02', [...february, ...later])
    assert.deepEqual(withLater, before)
    assert.equal(calc(employee, '2027-05', later).bandId, 'E')
  })

  test('an order belongs to the month of its first advance, whatever its stage later becomes', () => {
    assert.equal(salesMonthOf('2027-02-28'), '2027-02')
    assert.equal(salesMonthOf('2027-03-01'), '2027-03')
  })
})

describe('case 8: cancellation after payment, recalculated (case 1 with O2 cancelled)', () => {
  const paidBefore = calc(S2_YEAR_2, '2027-02', CASE1_ORDERS())
  const orders = CASE1_ORDERS().map(o => (o.id === 'O2' ? { ...o, stage: 'cancelled' } : o))
  const after = calc(S2_YEAR_2, '2027-02', orders)

  test('total falls to 17 lakh: band B, cap 18,100', () => {
    assert.equal(after.totalNet, R(17_00_000))
    assert.equal(after.bandId, 'B')
    assert.equal(after.cap, R(18_100)) // 7,100 + 6,000 + 5,000
  })

  test('O1 and O3 use the target; O3 is 12,50,000 x 2 % = 25,000, capped to 18,100, unrealised', () => {
    assert.equal(line(after, 'O1').absorbed, R(3_00_000))
    assert.equal(line(after, 'O3').absorbed, R(1_50_000))
    assert.equal(line(after, 'O3').eligible, R(12_50_000))
    assert.equal(line(after, 'O3').uncapped, R(25_000))
    assert.equal(line(after, 'O3').incentive, R(18_100))
    assert.equal(line(after, 'O3').status, 'unrealised')
    assert.equal(line(after, 'O2').incentive, 0)
  })

  test('the correction against what was paid is -5,400; O3 unrealised drops 23,100 -> 18,100', () => {
    assert.equal(after.realised - paidBefore.realised, -R(5_400))
    assert.equal(paidBefore.unrealised, R(23_100))
    assert.equal(after.unrealised, R(18_100))
  })
})

describe('case 9: tenure year and structure', () => {
  const rules = EXAMPLE_RULES

  test('joined 15 Mar 2024: 32 completed months on 1 Dec 2026 -> Year 3', () => {
    assert.equal(completedMonths('2024-03-15', '2026-12-01'), 32)
    assert.equal(tenureYearFor({ joiningDate: '2024-03-15' }, '2026-12', rules), 3)
  })

  test('joined on the cut-off date is the newer structure; the day before is the older one', () => {
    assert.equal(structureFor({ joiningDate: '2024-07-01' }, rules), 'S2')
    assert.equal(structureFor({ joiningDate: '2024-06-30' }, rules), 'S1')
  })

  test("an admin's override beats the joining date", () => {
    assert.equal(structureFor({ joiningDate: '2024-06-30', structureOverride: 'S2' }, rules), 'S2')
  })

  test('tenure is capped at the last year, and never below Year 1', () => {
    assert.equal(tenureYearFor({ joiningDate: '2010-01-01' }, '2026-12', rules), 5)
    assert.equal(tenureYearFor({ joiningDate: '2026-12-15' }, '2026-12', rules), 1) // joins mid-month: 0 months at the 1st
  })

  test('a month completes on the last day when the joining day does not exist', () => {
    assert.equal(completedMonths('2025-01-31', '2025-02-28'), 1)
    assert.equal(completedMonths('2025-01-31', '2025-02-27'), 0)
  })

  test('counting tenure at month end is a setting', () => {
    const joined: EngineEmployee = { joiningDate: '2025-12-20' }
    assert.equal(tenureYearFor(joined, '2026-12', rules), 1) // 11 months on 1 Dec
    assert.equal(tenureYearFor(joined, '2026-12', { ...rules, tenureAsOf: 'month_end' }), 2) // 12 months on 31 Dec
  })
})

describe('case 10: net order value', () => {
  test('8,00,000 less discount, commission, fabric and packing = 6,70,000', () => {
    assert.equal(netOrderValue(R(8_00_000), [R(20_000), R(35_000), R(60_000), R(15_000)]), R(6_70_000))
  })

  test('deductions can never take the net below zero', () => {
    assert.equal(netOrderValue(R(1_000), [R(900), R(900)]), 0)
  })

  test('money must be whole paise: a float is refused, not rounded', () => {
    assert.throws(() => netOrderValue(1000.5, []), IncentiveInputError)
    assert.throws(() => netOrderValue(R(1_000), [-1]), IncentiveInputError)
  })
})

describe('rounding: half-up to the whole rupee, once per order', () => {
  const noTarget: EngineEmployee = {
    ...S1_YEAR_3,
    customTargets: [{ amountPaise: 0, fromMonth: '2027-01' }],
  }
  // alpha_new pays 2 %, so a net of Rs 25.00 earns exactly 50 paise.
  const earned = (netRupees: number) =>
    calc(noTarget, '2027-03', [order('X', 'alpha_new', netRupees, '2027-03-05', 'dispatched')]).realised

  test('50 paise rounds up to Rs 1; 49 paise rounds down to 0', () => {
    assert.equal(earned(25), R(1))
    assert.equal(earned(24.5), 0)
  })

  test('Rs 1.50 rounds to Rs 2; Rs 1.495 rounds to Rs 1', () => {
    assert.equal(earned(75), R(2))
    assert.equal(earned(74.75), R(1))
  })

  test('two orders are rounded one by one, not as a sum', () => {
    const two = calc(noTarget, '2027-03', [
      order('X', 'alpha_new', 24.5, '2027-03-05', 'dispatched'),
      order('Y', 'alpha_new', 24.5, '2027-03-06', 'dispatched'),
    ])
    assert.equal(two.realised, 0) // each is 49 paise -> 0; the sum, 98 paise, would have rounded to Rs 1
  })

  test('a 100-crore order stays exact: amount x rate x multiplier is 1.6e17, past 2^53 (9.0e15)', () => {
    const crore = 1_00_00_000
    const huge = order('H', 'alpha_new', 100 * crore, '2027-03-05', 'dispatched', { isAssisted: true })
    const r = calc(noTarget, '2027-03', [huge], [], {
      ...EXAMPLE_RULES,
      pod: { ...EXAMPLE_RULES.pod, multiplierAfterCap: false },
      caps: { ...EXAMPLE_RULES.caps, S1: { 3: { E: R(5 * crore) } } }, // a 5-crore cap, so the cap does not hide the sum
    })
    assert.equal(r.bandId, 'E')
    assert.equal(line(r, 'H').incentive, R(1_60_00_000)) // 100 crore x 2 % x 0.8 = 1.6 crore
  })
})

describe('pod rules are settings', () => {
  const juniorNoTarget: EngineEmployee = {
    joiningDate: '2026-06-15',
    customTargets: [{ amountPaise: 0, fromMonth: '2026-12' }],
  }
  const assisted = order('J', 'alpha_new', 25_00_000, '2026-12-05', 'dispatched', { isAssisted: true })
  const podRules = (pod: Partial<IncentiveRules['pod']>): IncentiveRules => ({ ...EXAMPLE_RULES, pod: { ...EXAMPLE_RULES.pod, ...pod } })
  const senior: EngineEmployee = { joiningDate: '2023-12-20', customTargets: [{ amountPaise: R(5_00_000), fromMonth: '2026-12' }] }
  const s1 = order('S1', 'alpha_new', 8_00_000, '2026-12-12', 'dispatched')
  const parent = { net: 7_00_000, clientTypeId: 'alpha_new', stage: 'dispatched' }

  test('multiplier after the cap: cap 20,100 x 0.8 = 16,080', () => {
    const r = calc(juniorNoTarget, '2026-12', [assisted])
    assert.equal(r.cap, R(20_100)) // S2, Year 1, band C (25 lakh): 7,100 + 3,000 + 10,000
    assert.equal(line(r, 'J').uncapped, R(50_000))
    assert.equal(line(r, 'J').capApplied, true)
    assert.equal(line(r, 'J').incentive, R(16_080))
  })

  test('multiplier before the cap: 50,000 x 0.8 = 40,000, then capped to 20,100', () => {
    const r = calc(juniorNoTarget, '2026-12', [assisted], [], podRules({ multiplierAfterCap: false }))
    assert.equal(line(r, 'J').incentive, R(20_100))
    assert.equal(line(r, 'J').capApplied, true)
  })

  test('pod scheme off: an assisted order earns in full and credits do not exist', () => {
    const off = podRules({ enabled: false })
    assert.equal(calc(juniorNoTarget, '2026-12', [assisted], [], off).realised, R(20_100)) // capped, no multiplier
    const c = credit('C1', { ...parent, date: '2026-12-05' })
    const r = calc(senior, '2026-12', [s1], [c], off)
    assert.deepEqual(r.lines.map(l => l.id), ['S1'])
    assert.equal(r.totalNet, R(8_00_000))
  })

  test('senior earning on the credit (setting on): the credit, after the target, earns its parent type %', () => {
    const late = credit('C1', { ...parent, date: '2026-12-20' })
    const r = calc(senior, '2026-12', [s1], [late], podRules({ seniorEarnsOnCredit: true }))
    assert.equal(line(r, 'S1').incentive, R(6_000)) // S1 used the whole 5 lakh target first
    assert.equal(line(r, 'C1').eligible, R(2_80_000))
    assert.equal(line(r, 'C1').incentive, R(5_600)) // 2.8 lakh x 2 %
    assert.equal(line(r, 'C1').status, 'realised')
  })

  test('by default a credit never earns a percentage, even when the target is already used up', () => {
    const late = credit('C1', { ...parent, date: '2026-12-20' })
    const r = calc(senior, '2026-12', [s1], [late])
    assert.equal(line(r, 'C1').eligible, R(2_80_000)) // nothing of it is absorbed...
    assert.equal(line(r, 'C1').incentive, 0) // ...yet it still earns nothing
    assert.equal(line(r, 'C1').status, 'none')
    assert.equal(r.realised, R(6_000)) // S1 alone
  })

  test('credit not counting for band: the senior stays in band A, the credit still uses the target', () => {
    const c1 = credit('C1', { ...parent, date: '2026-12-05' })
    const r = calc(senior, '2026-12', [s1], [c1], podRules({ creditCountsForBand: false }))
    assert.equal(r.bandId, 'A')
    assert.equal(line(r, 'C1').absorbed, R(2_80_000))
    assert.equal(line(r, 'S1').incentive, R(11_600))
  })

  test('a cancelled parent takes its credit away', () => {
    const gone = credit('C1', { ...parent, stage: 'cancelled', date: '2026-12-05' })
    const r = calc(senior, '2026-12', [s1], [gone])
    assert.equal(line(r, 'C1').included, false)
    assert.equal(r.totalNet, R(8_00_000))
    assert.equal(line(r, 'S1').absorbed, R(5_00_000))
  })

  test('the credit is the configured share of the parent, half-up to the paisa', () => {
    assert.equal(creditNetValue(R(7_00_000), EXAMPLE_RULES), R(2_80_000))
    assert.equal(creditNetValue(2, podRules({ creditShareBp: 2_500 })), 1) // 0.5 paisa rounds up
    assert.equal(creditNetValue(1, podRules({ creditShareBp: 2_500 })), 0) // 0.25 paisa rounds down
  })
})

describe('who uses the target first', () => {
  const noEarly: EngineEmployee = { ...S1_YEAR_3, customTargets: [{ amountPaise: R(4_00_000), fromMonth: '2027-01' }] }

  test('same day: the order created first uses the target first, whatever order the rows arrive in', () => {
    const early = order('b', 'alpha_new', 4_00_000, '2027-03-05', 'dispatched', { createdAt: '2027-03-05T09:00:00+05:30' })
    const late = order('a', 'alpha_new', 4_00_000, '2027-03-05', 'dispatched', { createdAt: '2027-03-05T10:00:00+05:30' })
    const r = calc(noEarly, '2027-03', [late, early])
    assert.deepEqual(r.lines.map(l => l.id), ['b', 'a'])
    assert.equal(line(r, 'b').absorbed, R(4_00_000))
    assert.equal(line(r, 'a').absorbed, 0)
    assert.equal(line(r, 'a').incentive, R(8_000))
  })

  test('same day, same instant: id decides, so the answer never depends on input order', () => {
    const a = order('a', 'alpha_new', 1_00_000, '2027-03-05', 'dispatched')
    const b = order('b', 'alpha_new', 1_00_000, '2027-03-05', 'dispatched')
    assert.deepEqual(calc(noEarly, '2027-03', [b, a]), calc(noEarly, '2027-03', [a, b]))
  })

  test('orders of other months take no part', () => {
    const r = calc(noEarly, '2027-03', [
      order('feb', 'alpha_new', 9_00_00_000, '2027-02-28', 'dispatched'),
      order('mar', 'alpha_new', 1_00_000, '2027-03-01', 'dispatched'),
      order('apr', 'alpha_new', 9_00_00_000, '2027-04-01', 'dispatched'),
    ])
    assert.deepEqual(r.lines.map(l => l.id), ['mar'])
  })
})

describe('stage flags are independent settings', () => {
  test('a stage that earns but counts for neither band nor target: full value earns, band ignores it', () => {
    const rules: IncentiveRules = {
      ...EXAMPLE_RULES,
      stages: { ...EXAMPLE_RULES.stages, running: { countsForBand: false, countsForTarget: false, incentive: 'unrealised' } },
    }
    const r = calc(S1_YEAR_3, '2027-03', [order('R', 'alpha_new', 40_00_000, '2027-03-05', 'running')], [], rules)
    assert.equal(r.totalNet, 0)
    assert.equal(r.bandId, 'A')
    assert.equal(line(r, 'R').absorbed, 0)
    assert.equal(line(r, 'R').eligible, R(40_00_000))
    assert.equal(line(r, 'R').incentive, R(18_400)) // 80,000 capped to the band-A cap, 9,400 + 9,000
  })
})

describe('custom targets', () => {
  const employee: EngineEmployee = {
    joiningDate: '2024-06-05',
    customTargets: [
      { amountPaise: R(12_00_000), fromMonth: '2026-12', toMonth: '2027-02' },
      { amountPaise: R(15_00_000), fromMonth: '2027-01' },
    ],
  }
  const target = (month: string) => targetFor(employee, month, tenureYearFor(employee, month, EXAMPLE_RULES), EXAMPLE_RULES)

  test('before any custom target the Year default applies; inside, the custom one replaces it', () => {
    assert.equal(target('2026-11'), R(6_00_000))
    assert.equal(target('2026-12'), R(12_00_000))
  })

  test('where two overlap the later start wins; a closed window stops applying', () => {
    assert.equal(target('2027-01'), R(15_00_000))
    assert.equal(target('2027-02'), R(15_00_000))
    assert.equal(target('2027-03'), R(15_00_000)) // the open-ended one
  })

  test('a window that has ended falls back to the default', () => {
    const e: EngineEmployee = { joiningDate: '2024-06-05', customTargets: [{ amountPaise: R(99), fromMonth: '2026-12', toMonth: '2027-01' }] }
    assert.equal(targetFor(e, '2027-02', 3, EXAMPLE_RULES), R(6_00_000))
  })
})

describe('bad input fails loudly instead of paying the wrong amount', () => {
  const good = () => [order('O1', 'alpha_new', 5_00_000, '2027-03-05', 'dispatched')]
  const run = (orders: EngineOrder[], rules: IncentiveRules = EXAMPLE_RULES, employee: EngineEmployee = S1_YEAR_3) =>
    () => calculateMonth({ employee, salesMonth: '2027-03', orders, rules })

  test('unknown stage, unknown client type, float money, duplicate ids, bad dates', () => {
    assert.throws(run([order('O1', 'alpha_new', 1, '2027-03-05', 'shipped')]), IncentiveInputError)
    assert.throws(run([order('O1', 'gamma_new', 1, '2027-03-05', 'dispatched')]), IncentiveInputError)
    assert.throws(run([{ ...good()[0], netValue: 100.5 }]), IncentiveInputError)
    assert.throws(run([{ ...good()[0], netValue: -100 }]), IncentiveInputError)
    assert.throws(run([...good(), ...good()]), IncentiveInputError)
    assert.throws(run([{ ...good()[0], firstAdvanceDate: '2027-02-30' }]), IncentiveInputError)
    assert.throws(run([{ ...good()[0], createdAt: 'yesterday' }]), IncentiveInputError)
    assert.throws(() => calculateMonth({ employee: S1_YEAR_3, salesMonth: '2027-13', orders: [], rules: EXAMPLE_RULES }), IncentiveInputError)
  })

  test('a rule set with a hole says so: no band, no cap, no target, no structure', () => {
    assert.throws(() => bandFor(R(1), [{ id: 'A', minPaise: R(10), maxPaise: null }]), IncentiveInputError)
    assert.throws(run(good(), { ...EXAMPLE_RULES, caps: { S1: {}, S2: {} } }), IncentiveInputError)
    assert.throws(run(good(), { ...EXAMPLE_RULES, defaultTargets: {} }), IncentiveInputError)
    assert.throws(run(good(), { ...EXAMPLE_RULES, structures: [{ joinedOnOrAfter: '2030-01-01', structureId: 'X' }] }), IncentiveInputError)
    assert.throws(run(good(), { ...EXAMPLE_RULES, roundToPaise: 0 }), IncentiveInputError)
  })

  test('the inputs are never modified', () => {
    const orders = CASE1_ORDERS()
    const before = JSON.stringify([S2_YEAR_2, orders, EXAMPLE_RULES])
    calc(S2_YEAR_2, '2027-02', orders)
    assert.equal(JSON.stringify([S2_YEAR_2, orders, EXAMPLE_RULES]), before)
  })
})
