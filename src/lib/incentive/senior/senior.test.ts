// The senior-structure calculator on a FICTIONAL rule set (exampleSeniorRules.ts). Every expected value below is
// worked out by hand from that invented set; none is the owner's scheme. The real rule values are proven privately
// (see the dossier, section "Owner tools"), never here.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseSeniorRules, SeniorRulesError, type SeniorRules } from './rules'
import {
  calculateSenior, defaultSettings, lakhToRupees, percentToBp, SeniorInputError,
  type SeniorInput, type SeniorSettings,
} from './calculate'
import { EXAMPLE_SENIOR_RULES } from './exampleSeniorRules'

const RULES: SeniorRules = parseSeniorRules(EXAMPLE_SENIOR_RULES)
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

// A junior is a name and either one order's value or the list of that junior's orders (rupees).
function run(orders: [string, number][], over: Partial<SeniorSettings> = {}, juniors: [string, number | number[]][] = [], yearId = 1) {
  const input: SeniorInput = {
    yearId,
    orders: orders.map(([typeId, rupees]) => ({ typeId, rupees })),
    juniors: juniors.map(([name, o]) => ({ name, orders: Array.isArray(o) ? o : [o] })),
    settings: { ...defaultSettings(RULES), teamOn: false, ...over },
  }
  return calculateSenior(RULES, input)
}

describe('the rule set', () => {
  test('the fictional set parses, and its optional parts come through', () => {
    assert.equal(RULES.bands.length, 4)
    assert.equal(RULES.years[1].caps[3], 6800)
    assert.equal(RULES.samples.length, 2)
    assert.equal(RULES.start?.orders.length, 3)
  })

  test('start and samples are optional', () => {
    const p = clone(EXAMPLE_SENIOR_RULES) as Record<string, unknown>
    delete p.start
    delete p.samples
    const r = parseSeniorRules(p)
    assert.equal(r.start, null)
    assert.deepEqual(r.samples, [])
  })

  const refused = (mutate: (p: Record<string, any>) => void, why: RegExp) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const p = clone(EXAMPLE_SENIOR_RULES) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    mutate(p)
    assert.throws(() => parseSeniorRules(p), (e: unknown) => e instanceof SeniorRulesError && why.test(e.message))
  }

  test('a set that does not fit is refused in words, never patched with a default', () => {
    assert.throws(() => parseSeniorRules(null), SeniorRulesError)
    assert.throws(() => parseSeniorRules('x'), SeniorRulesError)
    refused(p => { p.bands[0].from = 5 }, /first band must start at 0/)
    refused(p => { p.bands[2].from = 100 }, /must go up/)
    refused(p => { p.years[0].caps.pop() }, /caps/)
    refused(p => { p.years[1].id = 1 }, /appears twice/)
    refused(p => { p.orderTypes[1].id = 'alpha_new' }, /appears twice/)
    refused(p => { p.orderTypes[0].id = 'Has Space' }, /lowercase/)
    refused(p => { p.orderTypes[0].oldRateBp = 90.5 }, /whole number/)
    refused(p => { p.newScheme.flatBp = 10001 }, /whole number/)
    refused(p => { p.newScheme.target = -1 }, /whole number/)
    refused(p => { p.start.yearId = 9 }, /not one of the years/)
    refused(p => { p.samples[0].orders[0].typeId = 'nope' }, /do not have/)
  })
})

describe('one month, worked out by hand on the fictional rules', () => {
  // Orders in date order: 4 L alpha_new, 5 L alpha_repeat, 6 L beta. Total 15 L: band Y (index 2), cap 5,200 in Year 1.
  const ORDERS: [string, number][] = [['alpha_new', 400000], ['alpha_repeat', 500000], ['beta', 600000]]

  test('the old scheme: the target (3 L) is filled first, the rest earns at each type\'s rate, held to the cap', () => {
    const { old } = run(ORDERS)
    assert.equal(old.total, 1500000)
    assert.equal(old.bandIndex, 2)
    assert.equal(old.cap, 5200)
    assert.deepEqual(old.lines.map(l => l.absorbed), [300000, 0, 0])
    assert.deepEqual(old.lines.map(l => l.eligible), [100000, 500000, 600000])
    assert.deepEqual(old.lines.map(l => l.paid), [900, 2250, 4200])
    assert.equal(old.incentive, 7350)
    assert.equal(old.metAt, 1)
    assert.equal(old.stepApplies, false)
  })

  test('the new structure: a bigger target, one flat rate, and the step-up rate on EVERY order because the month is above the level', () => {
    const { next } = run(ORDERS)
    assert.equal(next.stepApplies, true)
    assert.deepEqual(next.lines.map(l => l.absorbed), [400000, 150000, 0])
    assert.deepEqual(next.lines.map(l => l.eligible), [0, 350000, 600000])
    assert.deepEqual(next.lines.map(l => l.rateBp), [130, 130, 130])
    assert.deepEqual(next.lines.map(l => l.due), [0, 4550, 7800])
    assert.deepEqual(next.lines.map(l => l.paid), [0, 4550, 5200])
    assert.deepEqual(next.lines.map(l => l.capped), [false, false, true])
    assert.equal(next.incentive, 9750)
    assert.equal(next.metAt, 2)
  })

  test('team reward and the side-by-side pay', () => {
    const r = run(ORDERS, { teamOn: true }, [['J1', 450000], ['J2', 399999]])
    // J1 reaches the 4 L minimum: 0.30% of 4.5 L = 1,350. J2 is a rupee short: nothing.
    assert.deepEqual(r.team.juniors.map(j => [j.ok, j.amount]), [[true, 1350], [false, 0]])
    assert.equal(r.team.amount, 1350)
    assert.equal(r.pay.newIncentive, 9750 + 1350)
    assert.equal(r.pay.oldIncentive, 7350)
    assert.equal(r.pay.oldInHand, 21000 + 7350)
    assert.equal(r.pay.newFixed, 26000 - 1500)
    assert.equal(r.pay.newInHand, 24500 + 11100)
    assert.deepEqual([r.pay.fixedDiff, r.pay.incentiveDiff, r.pay.totalDiff], [3500, 3750, 7250])
  })

  test('the old column never changes with the new offer\'s extras', () => {
    const plain = run(ORDERS)
    const extras = run(ORDERS, { teamOn: true }, [['J1', 450000], ['J2', 450000]])
    assert.deepEqual(extras.old, plain.old)
    assert.equal(extras.pay.oldInHand, plain.pay.oldInHand)
  })

  test('invariants: the lines add up and no order pays more than its cap', () => {
    for (const orders of [ORDERS, [['beta', 100000]], [['alpha_new', 2500000], ['beta', 50000]]] as [string, number][][]) {
      for (const year of [1, 2]) {
        const r = run(orders, {}, [], year)
        for (const s of [r.old, r.next]) {
          assert.equal(s.lines.reduce((x, l) => x + l.paid, 0), s.incentive)
          assert.equal(s.lines.reduce((x, l) => x + l.value, 0), s.total)
          for (const l of s.lines) {
            assert.ok(l.paid <= l.cap, 'paid never above the cap')
            assert.equal(l.absorbed + l.eligible, l.value)
          }
        }
      }
    }
  })
})

describe('edges', () => {
  test('the step-up level: exactly on it is NOT above it; a rupee over is', () => {
    assert.equal(run([['beta', 1100000]]).next.lines[0].rateBp, 80)
    assert.equal(run([['beta', 1100001]]).next.lines[0].rateBp, 130)
  })

  test('band edges: the lower edge belongs to the band above', () => {
    assert.equal(run([['beta', 600000]]).old.bandIndex, 1)
    assert.equal(run([['beta', 599999]]).old.bandIndex, 0)
    assert.equal(run([['beta', 2100000]]).old.bandIndex, 3)
    assert.equal(run([]).old.bandIndex, 0)
  })

  test('the year changes the old target and the caps', () => {
    assert.equal(run([['beta', 1000000]], {}, [], 1).old.target, 300000)
    assert.equal(run([['beta', 1000000]], {}, [], 2).old.target, 450000)
    assert.equal(run([['beta', 1000000]], {}, [], 2).old.cap, 4600)
  })

  test('a target that is not reached: nothing earns, the shortfall is said', () => {
    const r = run([['alpha_new', 200000]])
    assert.equal(r.old.metAt, null)
    assert.equal(r.old.shortfall, 100000)
    assert.equal(r.next.metAt, null)
    assert.equal(r.next.shortfall, 350000)
    assert.equal(r.next.incentive, 0)
  })

  test('no target at all is met before the first order', () => {
    assert.equal(run([['beta', 100000]], { newTarget: 0 }).next.metAt, 0)
  })

  test('rounding is half-up to the whole rupee, once per figure', () => {
    // 0.50% of 10,100 is 50.5: rounds up to 51; of 10,099 is 50.495: rounds down to 50.
    const s = { teamOn: true, teamRateBp: 50, teamJuniorMin: 0 }
    assert.equal(run([], s, [['a', 10100]]).team.amount, 51)
    assert.equal(run([], s, [['a', 10099]]).team.amount, 50)
  })

  test('a junior exactly at the team minimum counts', () => {
    assert.equal(run([], { teamOn: true }, [['a', 400000]]).team.juniors[0].ok, true)
    assert.equal(run([], { teamOn: true }, [['a', 399999]]).team.juniors[0].ok, false)
  })
})

describe('refusals and conversions', () => {
  test('a year, a type or an amount the rules cannot take is refused, never guessed', () => {
    assert.throws(() => run([['beta', 1]], {}, [], 9), SeniorInputError)
    assert.throws(() => run([['nope', 1]]), SeniorInputError)
    assert.throws(() => run([['beta', 1.5]]), SeniorInputError)
    assert.throws(() => run([['beta', -1]]), SeniorInputError)
    assert.throws(() => run([['beta', 1e13]]), SeniorInputError)
    assert.throws(() => run([], {}, [['a', 0.5]]), SeniorInputError)
  })

  test('lakh and percent as typed', () => {
    assert.equal(lakhToRupees(12.5), 1250000)
    assert.equal(lakhToRupees(24.99999), 2499999)
    assert.equal(lakhToRupees(-3), 0)
    assert.equal(lakhToRupees(Number.NaN), 0)
    assert.equal(percentToBp(0.25), 25)
    assert.equal(percentToBp(1.5), 150)
    assert.equal(percentToBp(-1), 0)
  })
})

describe('no scheme value in the code (the repository is public)', () => {
  const dir = path.join(process.cwd(), 'src', 'lib', 'incentive', 'senior')
  const sources = readdirSync(dir).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !['exampleSeniorRules.ts', 'ownerApi.ts', 'frame.ts'].includes(f))

  test('the engine and the parser hold no figure beyond the unit conversions, and sanity limits', () => {
    const allowed = new Set(['100', '10000', '20000', '100000', '10000000'])
    for (const f of sources) {
      const code = readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
      const numbers = [...code.matchAll(/(?<![\w.])\d{3,}(?![\w.])/g)].map(m => m[0])
      for (const n of numbers) assert.ok(allowed.has(n), `${f} holds the number ${n}: rule values belong in the database`)
    }
  })
})

describe('the team reward: on each junior order, a cap on any single order, the minimum on the month', () => {
  // The fictional rule set: 0.30%, the junior's month must reach 4 L, and one order can pay at most 2,000.
  const team = (juniors: [string, number | number[]][], over: Partial<SeniorSettings> = {}) => run([], { teamOn: true, ...over }, juniors).team

  test('an order that stays under the cap pays its share', () => {
    const t = team([['a', 450000]])
    assert.equal(t.amount, 1350)
    assert.deepEqual(t.juniors[0].orders, [{ rupees: 450000, counts: true, raw: 1350, capped: false, paid: 1350 }])
  })
  test('the cap is on each order, and an order exactly at it is not "capped"', () => {
    // 0.30% of 6,66,667 is 2,000.001 -> 2,000: exactly at the cap
    const at = team([['a', 666667]]).juniors[0].orders[0]
    assert.deepEqual([at.raw, at.capped, at.paid], [2000, false, 2000])
    // 0.30% of 10 L is 3,000: held to 2,000, the order is flagged
    const over = team([['a', 1000000]]).juniors[0].orders[0]
    assert.deepEqual([over.raw, over.capped, over.paid], [3000, true, 2000])
    // two such orders are held one by one, not 2,000 for the pair
    assert.equal(team([['a', [1000000, 1000000]]]).amount, 4000)
    // a small order and a big one: 2 L is under the month minimum on its own, but the month adds up to 12 L
    assert.equal(team([['a', [200000, 1000000]]]).amount, 600 + 2000)
  })
  test('the minimum is on the junior\'s month total, not on one order', () => {
    assert.equal(team([['a', [150000, 249999]]]).amount, 0) // 3,99,999 in the month
    assert.equal(team([['a', [150000, 250000]]]).amount, 450 + 750) // exactly 4 L in the month
    const t = team([['a', [150000, 249999]]]).juniors[0]
    assert.equal(t.ok, false)
    assert.deepEqual(t.orders.map(o => o.paid), [0, 0])
    assert.equal(t.orders[0].raw, 450) // what it would have paid is still shown
  })
  test('each order is rounded on its own to the rupee, half up', () => {
    // 3,00,150 -> 900.45 -> 900 and 1,00,150 -> 300.45 -> 300; the month's 4,00,300 would round to 1,201 as one figure
    assert.equal(team([['a', [300150, 100150]]]).amount, 900 + 300)
  })
  test('cap 0 means no cap; a cap typed on the screen replaces the rule set\'s', () => {
    assert.equal(team([['a', 1000000]], { teamCapPerOrder: 0 }).amount, 3000)
    assert.equal(team([['a', 1000000]], { teamCapPerOrder: 500 }).amount, 500)
  })
  test('only a junior order ABOVE the order size earns the reward; the month minimum still counts every order', () => {
    // a 2 L line: 1.5 L earns nothing, exactly 2 L earns nothing ("above"), 3 L earns 900; the month (6.5 L) passes 4 L
    const t = team([['a', [150000, 200000, 300000]]], { teamOrderMin: 200000 }).juniors[0]
    assert.equal(t.ok, true)
    assert.deepEqual(t.orders.map(o => o.counts), [false, false, true])
    assert.deepEqual(t.orders.map(o => o.paid), [0, 0, 900])
    assert.equal(t.amount, 900)
    // small orders still build the month: 3.5 L + 1 L = 4.5 L passes the 4 L minimum, and only the 3.5 L order earns (1,050)
    assert.equal(team([['a', [350000, 100000]]], { teamOrderMin: 200000 }).amount, 1050)
    // the top amount per order still applies to a counted order: 10 L at 0.30% = 3,000, up to 2,000
    assert.equal(team([['a', [1000000]]], { teamOrderMin: 200000 }).amount, 2000)
  })
  test('order size 0, or a rule set without one, means every order earns (as before)', () => {
    assert.equal(defaultSettings(RULES).teamOrderMin, 0)
    assert.equal(team([['a', [150000, 250000]]], { teamOrderMin: 0 }).amount, 450 + 750)
    const p = clone(EXAMPLE_SENIOR_RULES) as { team: Record<string, unknown> }
    p.team.orderMin = 500000
    assert.equal(parseSeniorRules(p).team.orderMin, 500000)
  })
  test('a cap from the rule set is the starting figure; a rule set without one has no cap', () => {
    assert.equal(defaultSettings(RULES).teamCapPerOrder, 2000)
    const p = clone(EXAMPLE_SENIOR_RULES) as { team: Record<string, unknown> }
    delete p.team.capPerOrder
    assert.equal(parseSeniorRules(p).team.capPerOrder, 0)
  })
  test('a junior with no orders, and the team switched off, pay nothing', () => {
    assert.equal(team([['a', []]]).amount, 0)
    assert.equal(run([], { teamOn: false }, [['a', 450000]]).team.amount, 0)
  })
})

describe('an order converted by management earns the senior nothing and counts for nothing', () => {
  const conv = (orders: [string, number, boolean?][], over: Partial<SeniorSettings> = {}, yearId = 1) =>
    calculateSenior(RULES, {
      yearId,
      orders: orders.map(([typeId, rupees, converted]) => ({ typeId, rupees, converted: converted === true })),
      juniors: [],
      settings: { ...defaultSettings(RULES), teamOn: false, ...over },
    })
  // 4 L, then a 5 L order converted by management, then 6 L: the total is 10 L (not 15 L), so band X (cap 4,100), not band Y.
  const MIXED: [string, number, boolean?][] = [['beta', 400000], ['alpha_new', 500000, true], ['beta', 600000]]

  test('the converted order pays nothing in either column and is out of the total, the band and the target', () => {
    const r = conv(MIXED)
    for (const sc of [r.old, r.next]) {
      assert.equal(sc.total, 1000000)
      assert.equal(sc.convertedTotal, 500000)
      assert.equal(sc.bandIndex, 1)
      assert.equal(sc.cap, 4100)
      const m = sc.lines[1]
      assert.deepEqual([m.converted, m.paid, m.absorbed, m.eligible, m.due], [true, 0, 0, 0, 0])
    }
    // old: the target (3 L) takes the first order's first 3 L; 1 L earns 0.70% = 700; the 6 L order earns 4,200, held to 4,100
    assert.deepEqual(r.old.lines.map(l => l.paid), [700, 0, 4100])
    assert.equal(r.old.incentive, 4800)
    // new: the target (5.5 L) is filled by the first order and 1.5 L of the third; 4.5 L earns 0.80% = 3,600; 10 L is not above the step-up level
    assert.equal(r.next.stepApplies, false)
    assert.deepEqual(r.next.lines.map(l => l.paid), [0, 0, 3600])
    assert.equal(r.next.incentive, 3600)
    assert.equal(r.next.metAt, 3) // the position in the owner's list, the converted order included
  })

  test('it is exactly as if the order were not in the list', () => {
    const without = conv([['beta', 400000], ['beta', 600000]])
    const withIt = conv(MIXED)
    assert.equal(withIt.old.incentive, without.old.incentive)
    assert.equal(withIt.next.incentive, without.next.incentive)
    assert.equal(withIt.old.total, without.old.total)
    assert.equal(withIt.next.bandIndex, without.next.bandIndex)
  })

  test('it cannot lift the month into a higher band or over the step-up level', () => {
    const counted = conv([['beta', 600000], ['alpha_new', 600000]])
    assert.equal(counted.next.stepApplies, true) // 12 L is above the level
    const left = conv([['beta', 600000], ['alpha_new', 600000, true]])
    assert.equal(left.next.stepApplies, false)
    assert.equal(left.next.lines[0].rateBp, 80)
    assert.equal(left.next.bandIndex, 1) // 6 L, not 12 L
  })

  test('it cannot fill the target either: the next order still has to fill it', () => {
    const r = conv([['beta', 600000, true], ['beta', 300000]])
    assert.equal(r.old.lines[1].absorbed, 300000) // the whole 3 L target is still unfilled when this order arrives
    assert.equal(r.old.incentive, 0)
    assert.equal(r.old.metAt, 2)
  })

  test('every order converted: nothing counts, nothing is paid, no shortfall surprise', () => {
    const r = conv([['beta', 900000, true]])
    assert.deepEqual([r.old.total, r.old.incentive, r.next.incentive, r.old.bandIndex], [0, 0, 0, 0])
    assert.equal(r.old.convertedTotal, 900000)
  })

  test('not ticked means counted, as before', () => {
    assert.deepEqual(run([['beta', 600000]]).old, conv([['beta', 600000, false]]).old)
  })
})

describe('no credits in any form: the juniors\' sales never reach the senior\'s own figures', () => {
  test('a huge junior month changes the team reward and nothing about the senior\'s target, band, step-up or incentive', () => {
    const alone = run([['beta', 800000]], { teamOn: true })
    const withJunior = run([['beta', 800000]], { teamOn: true }, [['J', [5000000, 6000000]]])
    for (const k of ['old', 'next'] as const) {
      assert.equal(withJunior[k].total, alone[k].total)
      assert.equal(withJunior[k].bandIndex, alone[k].bandIndex)
      assert.equal(withJunior[k].incentive, alone[k].incentive)
    }
    assert.equal(withJunior.next.stepApplies, false)
    assert.equal(withJunior.team.amount, 2000 + 2000) // each junior order is held to the cap
  })

  test('the result carries no pod and no credit: the owner took the pod bonus out', () => {
    const r = run([['beta', 800000]]) as unknown as Record<string, unknown>
    assert.equal('pod' in r, false)
    assert.deepEqual(Object.keys(r).sort(), ['next', 'old', 'pay', 'team'])
    assert.equal('pod' in (RULES as unknown as Record<string, unknown>), false)
    assert.equal('podOn' in defaultSettings(RULES), false)
  })

  test('a rule set that still carries a pod section is read, and the section is left alone', () => {
    const p = clone(EXAMPLE_SENIOR_RULES) as Record<string, unknown>
    p.pod = { anything: 1 }
    p.laterRule = { x: 2 }
    const r = parseSeniorRules(p)
    assert.equal('pod' in (r as unknown as Record<string, unknown>), false)
    assert.equal('laterRule' in (r as unknown as Record<string, unknown>), false)
  })
})

describe('the team reward cap binds exactly at the cap and not below it', () => {
  // The fictional set: 0.30% of a junior order, one order can pay at most 2,000, the junior's month must reach 4 L.
  const order = (rupees: number) => run([], { teamOn: true }, [['J', [rupees]]]).team.juniors[0].orders[0]

  test('a rupee below the cap pays its own figure', () => {
    assert.deepEqual(pick(order(666499)), { raw: 1999, capped: false, paid: 1999 })
  })
  test('the order whose reward equals the cap is paid in full and is not flagged', () => {
    assert.deepEqual(pick(order(666833)), { raw: 2000, capped: false, paid: 2000 })
  })
  test('the first rupee of reward above the cap is held to the cap and flagged', () => {
    assert.deepEqual(pick(order(666834)), { raw: 2001, capped: true, paid: 2000 })
    assert.deepEqual(pick(order(5000000)), { raw: 15000, capped: true, paid: 2000 })
  })
  test('a cap of one rupee less pays one rupee less at that same order', () => {
    const o = run([], { teamOn: true, teamCapPerOrder: 1999 }, [['J', [666833]]]).team.juniors[0].orders[0]
    assert.deepEqual(pick(o), { raw: 2000, capped: true, paid: 1999 })
  })
  function pick(o: { raw: number; capped: boolean; paid: number }) { return { raw: o.raw, capped: o.capped, paid: o.paid } }
})
