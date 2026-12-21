// A person's structure page, on the FICTIONAL rule set and the FICTIONAL page (exampleSeniorRules.ts). Every expected
// figure is worked by hand from the invented numbers. The real pages are checked privately against the owner's own
// documents (see the dossier, "Owner tools"), never here.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseSeniorRules, SeniorRulesError } from './rules'
import { defaultSettings } from './calculate'
import { parseStructureDoc, structureMonth, structureSettings, teamCapBindsAbove } from './structure'
import { EXAMPLE_SENIOR_RULES, EXAMPLE_STRUCTURE } from './exampleSeniorRules'

const RULES = parseSeniorRules(EXAMPLE_SENIOR_RULES)
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const DOC = parseStructureDoc(EXAMPLE_STRUCTURE, RULES)

describe('parsing a structure page', () => {
  test('the fictional page parses; the months, the overrides and the comparison flag come through', () => {
    assert.equal(DOC.yearId, 1)
    assert.deepEqual(DOC.overrides, { newTarget: 650000 })
    assert.equal(DOC.compareToday, true)
    assert.equal(DOC.months.length, 3)
    assert.equal(DOC.months[1].orders[2].converted, true)
    assert.equal(DOC.months[0].orders[0].converted, false)
  })

  test('overrides, the comparison flag and the juniors are optional', () => {
    const doc = parseStructureDoc({ yearId: 2, months: [{ label: 'A month', orders: [] }] }, RULES)
    assert.deepEqual(doc.overrides, {})
    assert.equal(doc.compareToday, false)
    assert.deepEqual(doc.months[0].juniors, [])
  })

  const refused = (mutate: (p: Record<string, any>) => void, why: RegExp) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const p = clone(EXAMPLE_STRUCTURE) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    mutate(p)
    assert.throws(() => parseStructureDoc(p, RULES), (e: unknown) => e instanceof SeniorRulesError && why.test(e.message))
  }

  test('a page that does not fit is refused in words, never patched', () => {
    assert.throws(() => parseStructureDoc(null, RULES), SeniorRulesError)
    refused(p => { p.yearId = 9 }, /year the rules do not have/)
    refused(p => { p.overrides.newTarget = -1 }, /whole number/)
    refused(p => { p.overrides.flatBp = 20000 }, /whole number/)
    refused(p => { p.months = [] }, /list of 1 to/)
    refused(p => { p.months[0].label = '' }, /label/)
    refused(p => { p.months[0].orders[0].typeId = 'nope' }, /order type the rules do not have/)
    refused(p => { p.months[0].orders[0].lakh = 'ten' }, /number of lakh/)
    refused(p => { p.months[0].juniors[0].orders = [-1] }, /number of lakh/)
  })

  test('keys it does not know are left alone, so a later rule can be stored before the code reads it', () => {
    const p = clone(EXAMPLE_STRUCTURE) as Record<string, unknown>
    p.somethingLater = { x: 1 }
    assert.equal(parseStructureDoc(p, RULES).months.length, 3)
  })
})

describe('the settings a page is drawn with', () => {
  test('the page\'s own figures sit over the shared rule set, and the team reward is always on', () => {
    const s = structureSettings(RULES, DOC)
    const d = defaultSettings(RULES)
    assert.equal(s.newTarget, 650000) // the page's own
    assert.equal(d.newTarget, 550000) // the shared rule set's
    assert.equal(s.flatBp, d.flatBp)
    assert.equal(s.teamOn, true)
    assert.equal(s.teamCapPerOrder, 2000)
  })

  test('a page can carry its own team reward figures', () => {
    const doc = parseStructureDoc({ ...clone(EXAMPLE_STRUCTURE), overrides: { teamCapPerOrder: 1500, teamRateBp: 25, teamJuniorMin: 300000 } }, RULES)
    const s = structureSettings(RULES, doc)
    assert.deepEqual([s.teamCapPerOrder, s.teamRateBp, s.teamJuniorMin], [1500, 25, 300000])
  })
})

describe('worked months, by hand on the fictional figures (Year 1: old target 3 L; caps 3,000 / 4,100 / 5,200 / 6,300)', () => {
  test('month one: 8 L, band X; the new target (6.5 L) is filled only by the second order', () => {
    const r = structureMonth(RULES, DOC, DOC.months[0])
    // old: target 3 L; beta 4 L earns on 1 L at 0.70% = 700; alpha_repeat 4 L earns 0.45% = 1,800
    assert.deepEqual(r.old.lines.map(l => l.paid), [700, 1800])
    assert.equal(r.pay.oldIncentive, 2500)
    // new: target 6.5 L; 4 L inside; 2.5 L of the second order inside, 1.5 L earns 0.80% = 1,200; 8 L is not above the 11 L level
    assert.deepEqual(r.next.lines.map(l => [l.absorbed, l.eligible, l.paid]), [[400000, 0, 0], [250000, 150000, 1200]])
    assert.equal(r.next.stepApplies, false)
    assert.equal(r.next.metAt, 2)
    // team: Junior A's 4.5 L month is half a lakh above the 4 L line -> 150; Junior B 3 L is below it -> 0
    assert.deepEqual(r.team.juniors.map(j => [j.ok, j.amount]), [[true, 150], [false, 0]])
    assert.equal(r.pay.newIncentive, 1200 + 150)
    assert.equal(r.pay.incentiveDiff, 1350 - 2500)
  })

  test('month two: the converted order is left out, so 13 L is the month, band Y', () => {
    const r = structureMonth(RULES, DOC, DOC.months[1])
    assert.equal(r.next.total, 1300000)
    assert.equal(r.next.convertedTotal, 300000)
    assert.equal(r.next.bandIndex, 2) // 13 L is exactly on the band edge: the higher band
    assert.equal(r.next.lines[2].paid, 0)
    assert.equal(r.old.lines[2].paid, 0)
    assert.equal(r.next.stepApplies, true) // 13 L is above the 11 L level
    // new: target 6.5 L; the 6 L order is inside; 0.5 L of the 7 L order is inside, 6.5 L earns 1.30% = 8,450 -> held to the cap 5,200
    assert.deepEqual(r.next.lines.map(l => l.paid), [0, 5200, 0])
    assert.equal(r.next.lines[1].capped, true)
    assert.equal(r.team.amount, 300) // Junior A, 1 L above the line at 0.30%
  })

  test('month three: a junior\'s big order is held to the team cap on its own; the line is on the month', () => {
    const r = structureMonth(RULES, DOC, DOC.months[2])
    // Junior A: 10 L -> 3,000 raw, held to 2,000 (capped); 22 L -> 6,600 raw, held to 2,000; the month is 32 L, above the minimum
    assert.deepEqual(r.team.juniors[0].orders.map(o => [o.raw, o.capped, o.paid]), [[1800, false, 1800], [6600, true, 2000]])
    assert.equal(r.team.amount, 3800)
    // the senior: 28 L is band Z (21 L and above), above the level, so 1.30% on what is above the 6.5 L target
    assert.equal(r.next.bandIndex, 3)
    assert.equal(r.next.stepApplies, true)
  })

  test('a structure page draws fixed and in-hand pay only when the page model says both salaries are known', () => {
    // behaviour: page.test.ts ("clearing a salary turns the page into incentive only"); here, that the screen asks the model
    const body = readFileSync(path.join(process.cwd(), 'src', 'components', 'incentive', 'StructureBody.tsx'), 'utf8')
    // the order tables draw the fixed and in-hand rows only when given a fixed salary, and are given one only behind showPay
    assert.match(body, /\{fixed !== null && <tr className=\{`\$\{p\.grand\}/)
    const given = [...body.matchAll(/ fixed=\{([^}]*)\}/g)].map(m => m[1])
    assert.ok(given.length >= 2)
    for (const g of given) assert.match(g, /^m\.showPay \? .+ : null$/, `fixed={${g}}`)
    for (const at of [...body.matchAll(/>Fixed/g)].map(m => m.index ?? 0)) {
      assert.match(body.slice(Math.max(0, at - 300), at), /showPay/, 'a "Fixed" label is drawn only behind showPay')
    }
    // a page with fixed pay but no today column calls its month figures "In hand", never "Your incentive"
    assert.match(body, /const oneLabel = \(m: PageModel\) => m\.showPay \? \{ next: 'In hand', withTeam: 'In hand with team' \} : \{ next: 'Your incentive'/)
    assert.equal(body.includes("one ? 'Your incentive'"), false)
    const screen = readFileSync(path.join(process.cwd(), 'src', 'components', 'incentive', 'OwnerStructureScreen.tsx'), 'utf8')
    for (const word of ['oldInHand', 'newInHand', 'newGross']) assert.equal(screen.includes(word), false, `the screen never reads ${word} itself`)
  })
})

describe('where the team reward cap starts to matter', () => {
  test('the order value at which the reward equals the cap', () => {
    assert.equal(teamCapBindsAbove(structureSettings(RULES, DOC)), 666667) // 2,000 at 0.30%
  })
  test('no cap, or no rate, means no such value', () => {
    assert.equal(teamCapBindsAbove({ ...structureSettings(RULES, DOC), teamCapPerOrder: 0 }), 0)
    assert.equal(teamCapBindsAbove({ ...structureSettings(RULES, DOC), teamRateBp: 0 }), 0)
  })
})
