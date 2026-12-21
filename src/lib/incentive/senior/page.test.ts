// The owner's structure page (model, figures, placeholders), on the FICTIONAL rule set and the FICTIONAL page
// (exampleSeniorRules.ts). Every expected figure is worked by hand from the invented numbers. The real pages are held to
// the owner's own figures privately (see the dossier, "Owner tools"), never here.
//
// Fictional set, year 1: bands W 0, X 6 L, Y 13 L, Z 21 L; caps 3,000 / 4,100 / 5,200 / 6,300; old target 3 L; old
// rates alpha_new 0.90%, alpha_repeat 0.45%, beta 0.70%. The page: target 6.5 L, 0.80%, 1.30% above 11 L, team 0.30%
// for a junior at 4 L, limit 2,000 on one junior order; fixed pay 20,000 today, 24,000 new less 1,000.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { calculateSenior, type SeniorSettings } from './calculate'
import { applyFigures, baseFigures, fieldList, figuresProblem, parseFigures, sameFigures, showsPay, typedNumber, type Figures } from './figures'
import { bandText } from './format'
import { buildPage } from './page'
import { parseSeniorRules, SeniorRulesError } from './rules'
import { monthInput, parseStructureDoc } from './structure'
import { checkedText, fillTokens, TOKEN_NAMES, tokensIn } from './tokens'
import { EXAMPLE_PAGE, EXAMPLE_SENIOR_RULES, EXAMPLE_STRUCTURE } from './exampleSeniorRules'

const RULES = parseSeniorRules(EXAMPLE_SENIOR_RULES)
const DOC = parseStructureDoc(EXAMPLE_PAGE, RULES)
const BASE = baseFigures(RULES, DOC)
const page = (f: Figures = BASE) => buildPage(RULES, DOC, f, 'Fallback title')
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

describe('the figures a page opens with', () => {
  test('the shared rule set, with the page\'s own payload over it', () => {
    assert.equal(BASE.newTarget, 650000) // the page's override
    assert.equal(BASE.flatBp, 80)
    assert.equal(BASE.stepAbove, 1100000)
    assert.deepEqual(BASE.caps, [3000, 4100, 5200, 6300]) // year 1
    assert.deepEqual(BASE.bandFrom, [0, 600000, 1300000, 2100000])
    assert.equal(BASE.oldTarget, 300000)
    assert.deepEqual(BASE.oldRatesBp, { alpha_new: 90, alpha_repeat: 45, beta: 70 })
    assert.deepEqual([BASE.oldFixed, BASE.newFixed, BASE.deduction], [20000, 24000, 1000]) // the page's pay block
  })
  test('a page without a pay block never takes the shared rule set\'s pay: it is incentive only', () => {
    const doc = parseStructureDoc(EXAMPLE_STRUCTURE, RULES)
    const f = baseFigures(RULES, doc)
    assert.deepEqual([f.oldFixed, f.newFixed, f.deduction], [0, 0, 0])
    assert.equal(showsPay(f), false)
  })
  test('fixed pay shows only when both salaries are filled in', () => {
    assert.equal(showsPay({ oldFixed: 1, newFixed: 1 }), true)
    assert.equal(showsPay({ oldFixed: 0, newFixed: 1 }), false)
    assert.equal(showsPay({ oldFixed: 1, newFixed: 0 }), false)
  })
})

describe('the worked months (hand-checked)', () => {
  const m = page()
  test('month one: in hand today 22,500; new 24,200; with the team 24,350; gain 1,850', () => {
    const x = m.months[0]
    // today: 20,000 + (1 L at 0.70% = 700) + (4 L at 0.45% = 1,800); new: 1.5 L above the 6.5 L target at 0.80% = 1,200
    assert.deepEqual([x.r.old.incentive, x.r.next.incentive, x.r.team.amount], [2500, 1200, 150]) // team: 0.30% of the half lakh of the 4.5 L month above the 4 L line
    assert.deepEqual([x.today, x.next, x.withTeam, x.gain], [22500, 24200, 24350, 1850])
    assert.deepEqual(x.split, { fixed: 3000, incentive: -1300, team: 150 })
    assert.equal(x.bandLabel, 'X')
    assert.equal(x.stepApplies, false)
    // in hand = salary (24,000 less 1,000) + incentive + team reward
    assert.equal(x.salary, 23000)
    assert.equal(x.salary + x.r.next.incentive + x.r.team.amount, x.withTeam)
  })
  test('month two: the converted order counts for nothing; 13 L is above the line, and the big order is capped', () => {
    const x = m.months[1]
    assert.equal(x.total, 1300000)
    assert.equal(x.orders[2].converted, true)
    assert.equal(x.r.next.lines[1].capped, true) // 6.5 L at 1.30% = 8,450, held to 5,200
    assert.deepEqual([x.today, x.next, x.withTeam, x.gain], [27600, 28200, 28500, 900])
  })
  test('month three: both caps and the per-order team limit (1,800 on the first 10 L order, the 22 L order held to 2,000)', () => {
    const x = m.months[2]
    assert.deepEqual([x.r.old.incentive, x.r.next.incentive, x.r.team.amount], [10800, 8250, 3800])
    assert.deepEqual([x.today, x.next, x.withTeam, x.gain], [30800, 31250, 35050, 4250])
  })
  test('the typical year (weights 5, 4, 3) adds the months up and splits the gain', () => {
    const t = m.typical!
    assert.deepEqual([t.today, t.next, t.withTeam, t.gain, t.pct], [315300, 327550, 340900, 25600, 8.1])
    assert.deepEqual(t.split, { fixed: 36000, incentive: -23750, team: 13350 })
    assert.equal(t.split.fixed + t.split.incentive + t.split.team, t.gain)
    assert.equal(t.caption, 'Twelve example months, about ₹15 lakh of your own sales a month.')
  })
  test('every month is exactly what the calculator\'s engine gives for the same figures', () => {
    const { rules, settings } = applyFigures(RULES, DOC, BASE)
    DOC.months.forEach((mo, i) => assert.deepEqual(m.months[i].r, calculateSenior(rules, monthInput(DOC, mo, settings))))
  })
})

describe('today on a team scheme (hand-checked, fictional figures)', () => {
  // today paid on the whole team's month: nothing up to 20 L; above it, 0.40% (0.60% once past 30 L) on the part above 20 L;
  // below 10 L, 0.20% of the shortfall comes off. The new structure is the same as in the tests above.
  const TEAM = { line: 2000000, slabs: [{ from: 2000000, bp: 40 }, { from: 3000000, bp: 60 }], shortBelow: 1000000, shortBp: 20 }
  const payload = { ...EXAMPLE_PAGE, todayTeam: TEAM, months: EXAMPLE_PAGE.months.map((mo, i) => ({ ...mo, teamTotalLakh: [8, 25, 34][i] })) }
  const doc = parseStructureDoc(payload, RULES)
  const m = buildPage(RULES, doc, baseFigures(RULES, doc), 'x')
  test('8 L: nothing earned, 2 L short takes 400 off the fixed pay: today 19,600, gain 5,950', () => {
    const x = m.months[0]
    assert.deepEqual(x.todayTeam, { total: 800000, above: 0, rateBp: 0, incentive: 0, short: 200000, deduction: 400, net: -400 })
    assert.deepEqual([x.today, x.next, x.withTeam, x.gain], [19600, 24200, 24350, 4750])
    assert.deepEqual(x.split, { fixed: 3000, incentive: 1600, team: 150 })
    assert.equal(x.orders.some(o => o.reduced), false) // the old per-order rates do not apply
  })
  test('25 L: 5 L above the line at 0.40% = 2,000; 34 L: 14 L at 0.60% = 8,400', () => {
    assert.deepEqual([m.months[1].todayTeam?.net, m.months[1].today, m.months[1].gain], [2000, 22000, 6500])
    assert.deepEqual([m.months[2].todayTeam?.rateBp, m.months[2].todayTeam?.net, m.months[2].today, m.months[2].gain], [60, 8400, 28400, 6650])
  })
  test('the change table describes the team scheme on the today side', () => {
    const today = Object.fromEntries(m.changes.map(c => [c.key, c.today]))
    assert.match(today.rate, /whole sales team's sales above ₹20 lakh/)
    assert.match(today.target, /^₹20 lakh of the whole sales team's sales; below ₹10 lakh, .+ of the shortfall comes off$/)
    assert.match(today.big, /above ₹20 lakh; .+ above ₹30 lakh$/)
    assert.equal(today.caps, '–')
  })
  test('a team scheme needs every month\'s team total, and rates that start at the line and rise', () => {
    assert.throws(() => parseStructureDoc({ ...payload, months: EXAMPLE_PAGE.months }, RULES), SeniorRulesError)
    assert.throws(() => parseStructureDoc({ ...payload, todayTeam: { ...TEAM, slabs: [{ from: 1000000, bp: 40 }] } }, RULES), SeniorRulesError)
    assert.throws(() => parseStructureDoc({ ...payload, todayTeam: { ...TEAM, slabs: [{ from: 3000000, bp: 60 }, { from: 2000000, bp: 40 }] } }, RULES), SeniorRulesError)
  })
  test('without a team scheme, nothing changes', () => assert.equal(page().months.every(x => x.todayTeam === null), true))
})

describe('placeholders and illustrations', () => {
  const t = page().tokens
  test('the scheme as set', () => {
    assert.equal(t.target, '₹6.5 lakh')
    assert.equal(t.flatRate, '0.8%')
    assert.equal(t.stepAbove, '₹11 lakh')
    assert.equal(t.teamCap, '₹2,000')
    assert.equal(t.teamCapAbove, '₹6.667 lakh') // 2,000 at 0.30% = 6,66,667
    assert.equal(t.fixedGain, '₹4,000')
  })
  test('the big-month illustration is worked by the engine: a 10 L month against a 12 L month', () => {
    // 10 L: 3.5 L above the target at 0.80% = 2,800. 12 L (above 11 L): 1.5 L at 1.30% = 1,950 and 4 L at 1.30% = 5,200, held to the band X cap of 4,100
    assert.deepEqual([t.stepLowTotal, t.stepLow, t.stepHighTotal, t.stepHigh], ['₹10 lakh', '₹2,800', '₹12 lakh', '₹6,050'])
  })
  test('the team illustrations: a junior at the line, at twice the line (held to the limit), two juniors at the line', () => {
    assert.deepEqual([t.teamAtLine, t.teamAtDouble, t.teamTwoAtLine], ['₹1,200', '₹2,000', '₹2,400'])
  })
  test('stored words are filled', () => {
    const m = page()
    assert.equal(m.expect!.rows[0].text, 'Minimum ₹6.5 lakh of net sales every month.')
    assert.equal(m.levers[0].figure, '₹2,800 → ₹6,050')
    assert.equal(m.growth!.steps[0].amount, '₹24,000')
    assert.equal(m.changes.find(c => c.key === 'fixed')!.meaning!.text, '₹4,000 more every month')
  })
  test('a placeholder that is not a known figure is refused when the page is read', () => {
    const p = clone(EXAMPLE_PAGE) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    p.expect.rows[0].text = 'Minimum {targit} of sales'
    assert.throws(() => parseStructureDoc(p, RULES), (e: unknown) => e instanceof SeniorRulesError && /\{targit\}/.test(e.message))
    assert.throws(() => checkedText('{nope}', 'x'), SeniorRulesError)
    assert.equal(fillTokens('{nope} stays', page().tokens), '{nope} stays')
    assert.deepEqual(tokensIn('a {target} and {stepRate}'), ['target', 'stepRate'])
  })
  test('every placeholder name gets a value', () => {
    const tk = page().tokens
    for (const n of TOKEN_NAMES) assert.equal(typeof tk[n], 'string', n)
  })
})

describe('changing a figure changes the page, consistently with the engine', () => {
  // Each case changes one figure and compares the page with the engine run on rules and settings built BY HAND
  // (not through applyFigures), so the panel can never drift from the calculator.
  const settingsFor = (f: Figures): SeniorSettings => ({
    newTarget: f.newTarget, flatBp: f.flatBp, stepBp: f.stepBp, stepAbove: f.stepAbove, teamOn: true,
    teamRateBp: f.teamRateBp, teamJuniorMin: f.teamJuniorMin, teamCapPerOrder: f.teamCapPerOrder,
    oldFixed: f.oldFixed, newGross: f.newFixed, deduction: f.deduction,
  })
  const cases: [string, (f: Figures) => Figures, (r: typeof EXAMPLE_SENIOR_RULES) => void][] = [
    ['the target', f => ({ ...f, newTarget: 520000 }), () => {}],
    ['the standard rate', f => ({ ...f, flatBp: 100 }), () => {}],
    ['the higher rate', f => ({ ...f, stepBp: 200 }), () => {}],
    ['the big-month line', f => ({ ...f, stepAbove: 2000000 }), () => {}],
    ['a cap', f => ({ ...f, caps: [3000, 1000, 5200, 6300] }), r => { r.years[0].caps = [3000, 1000, 5200, 6300] }],
    ['a band start', f => ({ ...f, bandFrom: [0, 600000, 700000, 2100000] }), r => { r.bands[2].from = 700000 }],
    ['the team rate', f => ({ ...f, teamRateBp: 50 }), () => {}],
    ['the team limit', f => ({ ...f, teamCapPerOrder: 0 }), () => {}],
    ['the junior line', f => ({ ...f, teamJuniorMin: 480000 }), () => {}],
    ['today\'s target', f => ({ ...f, oldTarget: 100000 }), r => { r.years[0].oldTarget = 100000 }],
    ['today\'s rate', f => ({ ...f, oldRatesBp: { ...f.oldRatesBp, alpha_repeat: 90 } }), r => { r.orderTypes[1].oldRateBp = 90 }],
    ['the fixed salary', f => ({ ...f, newFixed: 31000, deduction: 2000 }), () => {}],
  ]
  for (const [what, change, byHand] of cases) {
    test(what, () => {
      const f = change(BASE)
      const m = buildPage(RULES, DOC, f, 'x')
      const raw = clone(EXAMPLE_SENIOR_RULES)
      byHand(raw)
      const rules = parseSeniorRules(raw)
      DOC.months.forEach((mo, i) => assert.deepEqual(m.months[i].r, calculateSenior(rules, monthInput(DOC, mo, settingsFor(f))), `${what}, month ${i + 1}`))
      assert.notDeepEqual(m.months.map(x => x.r), page().months.map(x => x.r), `${what} changed nothing`)
    })
  }
  test('worked by hand: a 1% standard rate pays 1,500 on month one; a 1,000 cap on band X holds month one to 1,000', () => {
    assert.equal(buildPage(RULES, DOC, { ...BASE, flatBp: 100 }, 'x').months[0].r.next.incentive, 1500)
    assert.equal(buildPage(RULES, DOC, { ...BASE, caps: [3000, 1000, 5200, 6300] }, 'x').months[0].r.next.incentive, 1000)
  })
  test('the words follow: a 7 L target reads 7 L everywhere', () => {
    const m = buildPage(RULES, DOC, { ...BASE, newTarget: 700000 }, 'x')
    assert.equal(m.expect!.rows[0].text, 'Minimum ₹7 lakh of net sales every month.')
    assert.equal(m.changes.find(c => c.key === 'target')!.next, '₹7 lakh (also the minimum sales)')
    assert.match(m.steps[0].text, /₹7 lakh target/)
  })
  test('clearing a salary turns the page into incentive only: no fixed card, no fixed row, incentive columns', () => {
    const m = buildPage(RULES, DOC, { ...BASE, oldFixed: 0 }, 'x')
    assert.equal(m.showPay, false)
    assert.equal(m.stats.some(s => s.key === 'fixed'), false)
    assert.equal(m.changes.some(c => c.key === 'fixed'), false)
    assert.deepEqual([m.months[0].today, m.months[0].withTeam, m.months[0].split.fixed], [2500, 1350, 0])
  })
  test('filling in both salaries on an incentive-only page brings the fixed parts in', () => {
    const doc = parseStructureDoc(EXAMPLE_STRUCTURE, RULES)
    const f = { ...baseFigures(RULES, doc), oldFixed: 10000, newFixed: 12000 }
    const m = buildPage(RULES, doc, f, 'x')
    assert.equal(m.showPay, true)
    assert.equal(m.stats[0].key, 'fixed')
  })
})

describe('blocks the page does not have draw nothing', () => {
  test('a page with only the first-version fields still builds, with no optional block', () => {
    const doc = parseStructureDoc(EXAMPLE_STRUCTURE, RULES)
    const m = buildPage(RULES, doc, baseFigures(RULES, doc), 'The stored title')
    assert.equal(m.header.title, 'The stored title')
    assert.equal(m.typical, null)
    assert.equal(m.sizes, null)
    assert.equal(m.expect, null)
    assert.equal(m.pods, null)
    assert.equal(m.growth, null)
    assert.equal(m.footer, null)
    assert.deepEqual(m.levers, [])
    assert.deepEqual(m.sections.map(s => s.id), ['top', 'changes', 'works', 'earn'])
    assert.equal(m.stats.some(s => s.key === 'role'), false)
  })
  test('the full page lists every section in order', () => {
    assert.deepEqual(page().sections.map(s => s.id), ['top', 'changes', 'works', 'earn', 'expect', 'pods', 'growth'])
  })
  test('without the comparison there is no change table section', () => {
    const doc = parseStructureDoc({ ...EXAMPLE_PAGE, compareToday: false }, RULES)
    assert.equal(buildPage(RULES, doc, baseFigures(RULES, doc), 'x').sections.some(s => s.id === 'changes'), false)
  })
  test('without the comparison nothing about today is drawn: no typical year, no lower-rate-today marks', () => {
    const doc = parseStructureDoc({ ...EXAMPLE_PAGE, compareToday: false }, RULES)
    const m = buildPage(RULES, doc, baseFigures(RULES, doc), 'x')
    assert.equal(m.typical, null)
    assert.equal(m.hasReduced, false)
    assert.ok(m.months.every(x => x.orders.every(o => !o.reduced)))
    assert.equal(page().hasReduced, true) // alpha_repeat earns less today on the full page
  })
})

describe('the owner section and the closing note', () => {
  const L = { title: 'One of the owners', paras: ['First paragraph.', 'Second paragraph.'], sign: 'With thanks' }
  const withLetters = (extra: object) => { const doc = parseStructureDoc({ ...EXAMPLE_PAGE, ...extra }, RULES); return buildPage(RULES, doc, baseFigures(RULES, doc), 'x') }
  test('drawn word for word, the role after the months and the note last', () => {
    const m = withLetters({ owner: L, closing: { ...L, title: 'A note from us', sign: undefined } })
    assert.deepEqual(m.owner, L)
    assert.deepEqual(m.closing, { title: 'A note from us', paras: L.paras, sign: '' })
    assert.deepEqual(m.sections.map(s => s.id), ['top', 'changes', 'works', 'earn', 'owner', 'expect', 'pods', 'growth', 'note'])
  })
  test('a bonus section of its own, after the months, with its figures and rules filled', () => {
    const m = withLetters({ bonus: { title: 'Pod bonus', lede: 'Each quarter.', cards: [{ label: 'Senior', value: 'X' }], rows: [{ k: 'Qualify', text: 'A target of {target}.' }] } })
    assert.deepEqual(m.bonus!.cards, [{ label: 'Senior', value: 'X', sub: '' }])
    assert.equal(m.bonus!.rows[0].text, 'A target of ₹6.5 lakh.')
    assert.deepEqual(m.sections.map(s => s.id).slice(3, 5), ['earn', 'bonus'])
    assert.equal(page().bonus, null)
    assert.throws(() => parseStructureDoc({ ...EXAMPLE_PAGE, bonus: { title: 'x', cards: [] } }, RULES), /bonus figures/)
  })
  test('optional, and refused without paragraphs', () => {
    assert.equal(page().owner, null)
    assert.equal(page().closing, null)
    assert.throws(() => parseStructureDoc({ ...EXAMPLE_PAGE, owner: { title: 'x', paras: [] } }, RULES), /paragraphs/)
  })
})

describe('working together (the pods block)', () => {
  test('drawn in order, with placeholders filled from the current figures, and listed in the menu after the expectations', () => {
    const m = page()
    assert.deepEqual(m.pods!.ladder.map(s => s.who), ['The other junior', 'The senior'])
    assert.equal(m.pods!.rows[0].text, 'A junior who covers for another still aims for ₹4 lakh of their own sales.')
    assert.equal(page({ ...BASE, teamJuniorMin: 480000 }).pods!.rows[0].text, 'A junior who covers for another still aims for ₹4.8 lakh of their own sales.')
    const ids = m.sections.map(s => s.id)
    assert.equal(ids.indexOf('pods'), ids.indexOf('expect') + 1)
  })
  test('optional: a page without it draws nothing and has no menu entry', () => {
    const { pods: _pods, ...rest } = EXAMPLE_PAGE
    const doc = parseStructureDoc(rest, RULES)
    const m = buildPage(RULES, doc, baseFigures(RULES, doc), 'x')
    assert.equal(m.pods, null)
    assert.equal(m.sections.some(s => s.id === 'pods'), false)
  })
  test('an unknown placeholder or an empty step is refused when the page is read', () => {
    assert.throws(() => parseStructureDoc({ ...EXAMPLE_PAGE, pods: { ladder: [{ who: 'X', when: 'at {nope}' }] } }, RULES), /nope/)
    assert.throws(() => parseStructureDoc({ ...EXAMPLE_PAGE, pods: { ladder: [{ who: '', when: 'x' }] } }, RULES))
  })
})

describe('the worked example in "how it works"', () => {
  test('it is the first month that goes past the target: what is absorbed and what earns', () => {
    // month one is 8 L: the 6.5 L target is absorbed, 1.5 L earns 1,200 at 0.80%
    const steps = page().steps
    assert.equal(steps[0].example, 'Orders of 4 + 4: the first ₹6.5 lakh builds your target, and ₹1.5 lakh earns.')
    assert.equal(steps[1].example, '₹1.5 lakh × 0.8% = ₹1,200.')
  })
  test('a month that never reaches the target is skipped, never shown as "nothing earns"', () => {
    // a 9 L target: month one (8 L) never gets there, so the example comes from month two (13 L counted, 4 L earns);
    // its order converted by management counts for nothing and is not listed
    const steps = buildPage(RULES, DOC, { ...BASE, newTarget: 900000 }, 'x').steps
    assert.equal(steps[0].example, 'Orders of 6 + 7: the first ₹9 lakh builds your target, and ₹4 lakh earns.')
  })
})

describe('the tables', () => {
  const m = page()
  test('caps by band', () => {
    assert.deepEqual(m.caps.map(c => [c.band, c.cap]), [['W', 3000], ['X', 4100], ['Y', 5200], ['Z', 6300]])
  })
  test('what one order earns: a column for EVERY band; band X has both rates, as the 11 L line is inside it', () => {
    const s = m.sizes!
    // W (0 to 6 L) 0.80%; X (6 to 13 L) 0.80% and 1.30%; Y (13 to 21 L) 1.30%; Z (21 L up) 1.30%
    assert.deepEqual(s.heads.map(h => h.top), ['In a 0.8% month', 'In a 0.8% month', 'In a 1.3% month', 'In a 1.3% month', 'In a 1.3% month'])
    assert.deepEqual(s.heads.map(h => h.sub), [bandText(RULES, 0), bandText(RULES, 1), bandText(RULES, 1), bandText(RULES, 2), bandText(RULES, 3)])
    // 2 L: 1,600 / 1,600 / 2,600 / 2,600 / 2,600.
    // 5 L: 4,000 to W's 3,000 / 4,000 / 6,500 to X's 4,100 / 6,500 to Y's 5,200 / 6,500 to Z's 6,300.
    // 9 L: too big for a W month / 7,200 to 4,100 / 11,700 to 4,100 / 11,700 to 5,200 / 11,700 to 6,300.
    assert.deepEqual(s.rows.map(r => r.cells), [
      ['₹1,600', '₹1,600', '₹2,600', '₹2,600', '₹2,600'],
      ['₹3,000*', '₹4,000', '₹4,100*', '₹5,200*', '₹6,300*'],
      ['–', '₹4,100*', '₹4,100*', '₹5,200*', '₹6,300*'],
    ])
  })
  test('an order too big for a band shows a dash', () => {
    const doc = parseStructureDoc({ ...EXAMPLE_PAGE, sizesLakh: [15] }, RULES)
    assert.deepEqual(buildPage(RULES, doc, baseFigures(RULES, doc), 'x').sizes!.rows[0].cells, ['–', '–', '–', '₹5,200*', '₹6,300*'])
  })
})

describe('reading saved figures', () => {
  test('a saved set replaces the base; a missing figure keeps the base; an unknown key is ignored', () => {
    const f = parseFigures({ newTarget: 700000, hack: 1 }, BASE, RULES)
    assert.equal(f.newTarget, 700000)
    assert.equal(f.flatBp, BASE.flatBp)
    assert.equal('hack' in f, false)
  })
  test('a saved rate for an order type the rules no longer have is dropped', () => {
    const f = parseFigures({ oldRatesBp: { alpha_new: 10, gone: 5 } }, BASE, RULES)
    assert.deepEqual(f.oldRatesBp, { alpha_new: 10, alpha_repeat: 45, beta: 70 })
  })
  test('a saved set that does not work is refused in words', () => {
    assert.throws(() => parseFigures({ newTarget: -1 }, BASE, RULES), SeniorRulesError)
    assert.throws(() => parseFigures({ flatBp: 10001 }, BASE, RULES), SeniorRulesError)
    assert.throws(() => parseFigures({ caps: [1, 2] }, BASE, RULES), /one cap for each band/)
    assert.throws(() => parseFigures({ bandFrom: [0, 5, 5, 9] }, BASE, RULES), /must start higher/)
    assert.throws(() => parseFigures('x', BASE, RULES), SeniorRulesError)
  })
  test('the checks the panel uses', () => {
    assert.equal(figuresProblem(BASE, RULES), null)
    assert.match(figuresProblem({ ...BASE, bandFrom: [1, 600000, 1300000, 2100000] }, RULES)!, /start at 0/)
    assert.match(figuresProblem({ ...BASE, deduction: 26500 }, RULES)!, /deduction/)
    assert.match(figuresProblem({ ...BASE, stepBp: 20000 }, RULES)!, /100%/)
  })
  test('the same figures, whatever the order of the rates', () => {
    assert.equal(sameFigures(BASE, { ...BASE, oldRatesBp: { beta: 70, alpha_repeat: 45, alpha_new: 90 } }), true)
    assert.equal(sameFigures(BASE, { ...BASE, flatBp: 81 }), false)
  })
})

describe('the panel\'s boxes', () => {
  const fields = fieldList(RULES)
  test('one box per figure: band starts (not the first), a cap per band, a rate per order type', () => {
    assert.equal(fields.filter(f => f.id.startsWith('band-')).length, 3)
    assert.equal(fields.filter(f => f.id.startsWith('cap-')).length, 4)
    assert.equal(fields.filter(f => f.id.startsWith('old-')).length, 3)
  })
  test('bands read one at a time: each start sits next to its cap, and the first band says where it starts', () => {
    const ids = fields.filter(f => f.group === 'Caps and bands').map(f => f.id)
    assert.deepEqual(ids, ['cap-0', 'band-1', 'cap-1', 'band-2', 'cap-2', 'band-3', 'cap-3'])
    const first = fields.find(f => f.id === 'cap-0')!
    assert.equal(first.label, 'Band W: top amount on one order')
    assert.equal(first.hint, "The month's total net sales decide its band. Band W starts at 0 and runs up to where band X starts.")
    assert.equal(fields.find(f => f.id === 'cap-1')!.hint, undefined)
  })
  test('each box shows its figure in its own unit and writes it back', () => {
    const by = (id: string) => fields.find(f => f.id === id)!
    assert.equal(by('newTarget').get(BASE), 6.5)
    assert.equal(by('flatBp').get(BASE), 0.8)
    assert.equal(by('newFixed').get(BASE), 24000)
    assert.equal(by('newTarget').set(BASE, 7.25).newTarget, 725000)
    assert.equal(by('flatBp').set(BASE, 1.25).flatBp, 125)
    assert.deepEqual(by('cap-1').set(BASE, 999).caps, [3000, 999, 5200, 6300])
    assert.deepEqual(by('band-2').set(BASE, 8).bandFrom, [0, 600000, 800000, 2100000])
    assert.equal(by('old-beta').set(BASE, 0.5).oldRatesBp.beta, 50)
    for (const f of fields) assert.ok(sameFigures(f.set(BASE, f.get(BASE)), BASE), `${f.id} does not round-trip`)
  })
  test('a typed box', () => {
    assert.equal(typedNumber('12.5'), 12.5)
    assert.equal(typedNumber(' 1,50,000 '), 150000)
    assert.equal(typedNumber(''), null)
    assert.equal(typedNumber('-1'), null)
    assert.equal(typedNumber('abc'), null)
  })
})

describe('the warm parts: a goal card, a line per section, the sign-off at the top', () => {
  const build = (extra: object) => { const doc = parseStructureDoc({ ...EXAMPLE_PAGE, ...extra }, RULES); return buildPage(RULES, doc, baseFigures(RULES, doc), 'x') }
  test('the goal is the first card and each section line is filled from the figures', () => {
    const m = build({ goal: { value: 'A bigger month', sub: 'past {target}' }, hearts: { works: 'Every order above {target} counts.', note: 'Thank you.', top: 'not a section line' } })
    assert.deepEqual(m.stats[0], { key: 'goal', label: 'Your goal', value: 'A bigger month', sub: 'past ₹6.5 lakh' })
    assert.deepEqual(m.hearts, { works: 'Every order above ₹6.5 lakh counts.', note: 'Thank you.' })
  })
  test('the top note is signed with the closing note, else the owner section, else not at all', () => {
    assert.equal(page().sign, '')
    assert.equal(build({ owner: { title: 'T', paras: ['P.'], sign: 'From the owner' } }).sign, 'From the owner')
    assert.equal(build({ owner: { title: 'T', paras: ['P.'], sign: 'A' }, closing: { title: 'T', paras: ['P.'], sign: 'B' } }).sign, 'B')
  })
  test('a section line with an unknown figure is refused when the page is read', () => {
    assert.throws(() => parseStructureDoc({ ...EXAMPLE_PAGE, hearts: { works: 'Past {nope}.' } }, RULES), SeniorRulesError)
  })
})
