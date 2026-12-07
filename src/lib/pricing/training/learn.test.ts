// Pricing > Training proposes questions from what is usual (learn.ts with 20270920000000), and asks the approved ones (ask.ts):
// what it learns from, when it proposes, the usual amount of a row, and the three new questions on a product.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GROUPS, groupOf, proposals, usualAmounts } from './learn'
import { answered, buildAnswer, questions, waiting, type Question } from './ask'
import { PARTS, type ReviewCase, type ReviewLine } from './parts'

const line = (position: number, element: string, more: Partial<ReviewLine> = {}): ReviewLine => ({ position, element, material: null, quantity: null, unit: null, rate: null, amount: 1000, part: null, kind: 'material', calc_type: null, pct: null, ...more })
const kase = (case_no: number, name: string, lines: ReviewLine[], more: Partial<ReviewCase> = {}): ReviewCase => ({ id: `c${case_no}`, case_no, name, status: 'submitted', family: 'chair', image_path: null, width_in: 18, depth_in: 20, height_in: 34, answers: {}, lines, ...more })
const structure = line(1, 'Wooden structure', { kind: 'structure', material: 'Teak', amount: 2000 })
const finish = (material: string | null, amount = 500) => line(2, 'Polish', { part: 'wood_finish', material, amount })
const builtin = (key: string, active: boolean): Question => ({ key, builtin: true, family: null, ask: null, answer: 'text', unit: null, active })
const learned = (rule: 'part' | 'material', part: string, more: Partial<Question> = {}): Question => ({ key: `${rule}_chair_${part}`, builtin: false, family: 'chair', ask: 'Ask it', answer: 'text', unit: null, active: true, rule, part, ...more })
/** Five chairs: all have a structure, four a named finish (three say which), one a cushion. */
const CHAIRS = [
  kase(1, 'Chair A', [structure, finish('Melamine')]), kase(2, 'Chair B', [structure, finish('Melamine')]), kase(3, 'Chair C', [structure, finish('PU')]),
  kase(4, 'Chair D', [structure, finish(null), line(3, 'Seat cushion', { part: 'cushion' })]), kase(5, 'Chair E', [structure]),
]

describe('what a row is counted under', () => {
  test('its named part, or the kind every product has; a guess from words only when asked for', () => {
    assert.equal(groupOf(finish('PU')), 'wood_finish')
    assert.equal(groupOf(structure), 'structure')
    assert.equal(groupOf(line(1, 'Margin', { kind: 'margin' })), 'margin')
    assert.equal(groupOf(line(1, 'Polish')), null)
    assert.equal(groupOf(line(1, 'Polish'), true), 'wood_finish')
    assert.equal(groupOf(line(1, 'Polish', { part: 'none' }), true), null, 'a person said it is none of the parts')
    assert.deepEqual(GROUPS.slice(0, PARTS.length), [...PARTS])
  })
})

describe('what Training proposes', () => {
  test('a part most products of a kind have, and a row that usually names its material', () => {
    const p = proposals(CHAIRS)
    assert.deepEqual(p.map(x => x.key), ['part_chair_wood_finish', 'material_chair_wood_finish', 'part_chair_structure'])
    assert.equal(p[0].ask, 'Ask where "Wood finish" is when a chair product has no row for it')
    assert.equal(p[0].evidence, '4 of 5 submitted chair products have one.')
    assert.equal(p[1].ask, 'Ask what "Wood finish" is made of when a chair product leaves it blank')
    assert.equal(p[1].evidence, '3 of 4 "Wood finish" rows on chair products name it.')
    // The key is what the database demands: rule, kind, part.
    for (const x of p) assert.equal(x.key, `${x.rule}_${x.family}_${x.part}`)
  })

  test('it needs four submitted products of a kind, and two in three agreeing', () => {
    assert.deepEqual(proposals(CHAIRS.slice(0, 3)), [])
    // Two of five have a finish: not usual.
    assert.deepEqual(proposals([CHAIRS[0], CHAIRS[1], kase(6, 'F', [structure]), kase(7, 'G', [structure]), CHAIRS[4]]).map(x => x.key), ['part_chair_structure'])
  })

  test('it learns only from submitted products whose kind a person chose, and only from rows a person named', () => {
    assert.deepEqual(proposals(CHAIRS.map(c => ({ ...c, status: 'draft' }))), [])
    assert.deepEqual(proposals(CHAIRS.map(c => ({ ...c, family: 'wooden_chair' }))), [], 'the old default kind says nothing')
    assert.deepEqual(proposals(CHAIRS.map(c => ({ ...c, family: 'other' }))), [])
    const unnamed = CHAIRS.map(c => ({ ...c, lines: c.lines.map(l => ({ ...l, part: null })) }))
    assert.deepEqual(proposals(unnamed).map(x => x.key), ['part_chair_structure'], 'a row called Polish that nobody named is not counted')
  })

  test('a proposal the admin approved or declined is not made again', () => {
    assert.deepEqual(proposals(CHAIRS, [{ key: 'part_chair_wood_finish' }, { key: 'part_chair_structure' }]).map(x => x.key), ['material_chair_wood_finish'])
  })
})

describe('the usual amount of a row', () => {
  const five = [400, 500, 500, 600, 700].map((a, i) => kase(i + 1, `Chair ${i}`, [finish('PU', a), line(3, 'Margin', { kind: 'margin', amount: 900 })]))
  test('the middle amount, once five rows of that part exist on that kind of product', () => {
    assert.deepEqual(usualAmounts(five), { 'chair|wood_finish': 500 })
    assert.deepEqual(usualAmounts(five.slice(0, 4)), {})
    assert.deepEqual(usualAmounts([...five, kase(6, 'Chair 6', [finish('PU', 900)])]), { 'chair|wood_finish': 550 })
  })
})

describe('the approved questions on a product', () => {
  const bare = kase(8, 'Chair H', [structure])
  const part = learned('part', 'wood_finish')

  test('a product of the kind with no row of the usual part is asked where it is priced', () => {
    const [q] = questions(bare, {}, [part])
    assert.equal(q.key, 'usual|part_chair_wood_finish')
    assert.equal(q.text, 'Most chair products have a row for "Wood finish". This one has none. Where is it priced?')
    assert.deepEqual(q.chips, ['It has none'])
    assert.deepEqual(buildAnswer(q, { text: 'It has none' }), { value: { q: q.text, a: 'It has none' }, facts: null })
    assert.deepEqual(buildAnswer(q, { text: ' Inside the structure price ' }), { value: { q: q.text, a: 'Inside the structure price' }, facts: null })
    // The kind is the name's until someone chooses.
    assert.equal(questions(kase(9, 'Dining chair', [structure], { family: 'wooden_chair' }), {}, [part]).length, 1)
  })

  test('not when it is declined, on another kind, or when a row already looks like that part', () => {
    assert.deepEqual(questions(bare, {}, [{ ...part, active: false }]), [])
    assert.deepEqual(questions({ ...bare, family: 'sofa' }, {}, [part]), [])
    assert.deepEqual(questions(kase(8, 'Chair H', [structure, line(2, 'Polish', { material: 'PU' })]), {}, [part]), [])
    assert.deepEqual(questions({ ...bare, answers: { 'usual|part_chair_wood_finish': { q: 'x', a: 'It has none' } } }, {}, [part]), [])
  })

  test('a row of the part that names no material is asked what it is made of, and the answer fills the blank', () => {
    const c = kase(4, 'Chair D', [structure, finish(null)])
    const [q] = questions(c, {}, [learned('material', 'wood_finish')])
    assert.equal(q.key, 'material|polish')
    assert.equal(q.text, 'What is "Polish" made of?')
    assert.deepEqual(buildAnswer(q, { text: 'Melamine' }), { value: { q: q.text, a: 'Melamine' }, facts: { rows: [{ position: 2, element: 'Polish', material: 'Melamine' }] } })
    assert.deepEqual(questions(kase(1, 'Chair A', [structure, finish('PU')]), {}, [learned('material', 'wood_finish')]), [])
    // Typed onto the product, so it has no "Ask again"; where a missing part is priced is only remembered, so it has.
    assert.deepEqual(answered({ ...c, answers: { 'material|polish': { q: 'x', a: 'Melamine' }, 'usual|part_chair_wood_finish': { q: 'y', a: 'It has none' } } }).map(a => a.again), [false, true])
  })

  test('"Is this amount right?": a row three times above or below the usual is asked why; the switch turns it off', () => {
    const cases = [...[500, 500, 500, 500, 500].map((a, i) => kase(i + 1, `Chair ${i}`, [finish('PU', a)])), kase(6, 'Chair F', [finish('PU', 2000)]), kase(7, 'Chair G', [finish('PU', 1400)])]
    const w = waiting(cases)
    assert.deepEqual(w.map(x => [x.c.case_no, x.asks.map(q => q.key)]), [[6, ['amount|polish']]])
    assert.equal(w[0].asks[0].text, '"Polish" is ₹2,000 here; on most chair products it is about ₹500. Why is this one different?')
    assert.deepEqual(buildAnswer(w[0].asks[0], { text: 'Hand-rubbed PU, three coats' }), { value: { q: w[0].asks[0].text, a: 'Hand-rubbed PU, three coats' }, facts: null })
    assert.deepEqual(waiting(cases, [builtin('amount', false)]), [])
    assert.equal(waiting([...cases, kase(8, 'Chair H', [finish('PU', 150)])])[1].c.case_no, 8, 'far below is asked too')
  })
})

describe('the database part (20270920000000)', () => {
  const sql = readFileSync('supabase/migrations/20270920000000_pricing_training_learned_questions.sql', 'utf8')
  const save = sql.slice(sql.indexOf('create or replace function public.pricing_training_question_save('), sql.indexOf('revoke all on function public.pricing_training_question_save('))

  test('a row may carry exactly the parts the screen offers, and the new standing question is seeded', () => {
    assert.ok(sql.includes(`check (part is null or part in (${[...PARTS, 'none'].map(p => `'${p}'`).join(', ')}))`))
    assert.ok(sql.includes("insert into public.pricing_training_questions (key, builtin) values ('amount', true);"))
  })

  test('only an admin decides a proposal, its key must be its rule, kind and part, and afterwards only its switch moves', () => {
    assert.ok(save.includes('if not a.p_admin then'))
    assert.ok(save.includes("v_key is distinct from v_rule || '_' || v_family || '_' || v_part"))
    assert.ok(save.includes("ask = case when not builtin and rule is null and p_doc ? 'ask'"))
    assert.ok(save.includes("active = case when p_doc ? 'active' then"))
  })

  test('the migration changes no existing row: outside the functions it only widens two checks and adds one question', () => {
    const outside = sql.slice(0, sql.indexOf('create or replace function public.pricing_training_questions_list')) + sql.slice(sql.indexOf('-- ── self-assertion'))
    assert.doesNotMatch(outside, /^\s*(update|delete)\s/im)
    assert.equal([...outside.matchAll(/^\s*insert into/gim)].length, 1)
  })
})
