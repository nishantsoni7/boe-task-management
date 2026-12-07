// Pricing > Training: the admin's list of questions (ask.ts with 20270919000000): a built-in question switched off, a question
// of the admin's own for one kind of product, and which answers can be asked again.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ASK_ORDER, BUILTIN, BUILTIN_TYPES, answered, buildAnswer, kindLabel, kindOf, questions, waiting, type Question } from './ask'
import type { ReviewCase, ReviewLine } from './parts'

const line = (position: number, element: string, more: Partial<ReviewLine> = {}): ReviewLine => ({ position, element, material: null, quantity: null, unit: null, rate: null, amount: 1000, part: null, kind: 'material', calc_type: null, pct: null, ...more })
const kase = (case_no: number, name: string, lines: ReviewLine[], more: Partial<ReviewCase> = {}): ReviewCase => ({ id: `c${case_no}`, case_no, name, status: 'submitted', family: 'wooden_chair', image_path: null, width_in: 18, depth_in: 20, height_in: 34, answers: {}, lines, ...more })
const builtin = (key: string, active: boolean): Question => ({ key, builtin: true, family: null, ask: null, answer: 'text', unit: null, active })
const own = (key: string, ask: string, more: Partial<Question> = {}): Question => ({ key, builtin: false, family: null, ask, answer: 'text', unit: null, active: true, ...more })

describe('the admin\'s list', () => {
  test('every built-in question has its words for the list', () => {
    assert.deepEqual(Object.keys(BUILTIN), [...BUILTIN_TYPES])
    assert.ok(BUILTIN_TYPES.every(x => (ASK_ORDER as readonly string[]).includes(x)))
  })

  test('a built-in question that is switched off is not asked; the others still are', () => {
    const c = kase(1, 'Chair', [line(1, 'Other'), line(2, 'Back weaving')], { width_in: null })
    assert.deepEqual(questions(c).map(q => q.type), ['cane', 'size', 'what'])
    assert.deepEqual(questions(c, {}, [builtin('what', false), builtin('size', false), builtin('cane', true)]).map(q => q.type), ['cane'])
    assert.deepEqual(waiting([c], [builtin('what', false), builtin('size', false), builtin('cane', false)]), [])
  })

  test('a question of his own is asked on its kind of product only, after the built-in ones', () => {
    const fabric = own('own_1', 'How many metres of fabric?', { family: 'sofa', answer: 'number', unit: 'm' })
    const sofa = kase(9, 'Booth Sofa', [line(1, 'Back weaving')])
    const chair = kase(3, 'Chair', [])
    const q = questions(sofa, {}, [fabric])
    assert.deepEqual(q.map(x => x.key), ['cane|back weaving', 'own|own_1'])
    assert.match(q[1].why, /Your own question for sofa products/)
    assert.deepEqual(questions(chair, {}, [fabric]), [])
    // Every kind, and one that is switched off.
    assert.deepEqual(questions(chair, {}, [own('own_2', 'Who made it?'), own('own_3', 'Off?', { active: false })]).map(x => x.key), ['own|own_2'])
  })

  test('the kind is the one a person chose, or what the name says until someone does', () => {
    assert.equal(kindOf({ family: 'wooden_chair', name: 'Booth Sofa' }), 'sofa')
    assert.equal(kindOf({ family: 'chair', name: 'Booth Sofa' }), 'chair')
    assert.equal(kindOf({ family: 'wooden_chair', name: 'Thing' }), '')
    assert.equal(kindLabel(null), 'Every kind')
    assert.equal(kindLabel('sofa'), 'Sofa')
  })

  test('his own question is answered with a number and its unit, a few words, or yes or no; it changes nothing on the case', () => {
    const c = kase(9, 'Booth Sofa', [])
    const ask = (o: Question) => questions(c, {}, [o])[0]
    const metres = ask(own('own_1', 'How many metres of fabric?', { answer: 'number', unit: 'm' }))
    assert.deepEqual(buildAnswer(metres, { text: '4.5' }), { value: { q: 'How many metres of fabric?', a: '4.5 m', n: 4.5 }, facts: null })
    assert.equal(buildAnswer(metres, { text: 'a lot' }), 'Give a number.')
    assert.deepEqual(buildAnswer(ask(own('own_2', 'Who made it?')), { text: ' Ramesh ' }), { value: { q: 'Who made it?', a: 'Ramesh' }, facts: null })
    const yes = ask(own('own_3', 'Is it for outdoors?', { answer: 'yesno' }))
    assert.deepEqual(yes.chips, ['Yes', 'No'])
    assert.deepEqual(buildAnswer(yes, { text: 'Yes' }), { value: { q: 'Is it for outdoors?', a: 'Yes' }, facts: null })
  })

  test('an answer can be asked again unless it was typed onto the product itself', () => {
    const c = kase(1, 'Chair', [], { answers: {
      size: { q: 'Size?', a: 'Width 18 in' }, 'wood|wooden structure': { q: 'Wood?', a: 'Teak' }, 'what|other': { q: 'Other?', skip: true },
      'frame|metal frame': { q: 'Kg?', a: '12 kg' }, 'own|own_1': { q: 'Metres?', a: '4.5 m' }, 'cane|back': { q: 'Cane?', a: '1.75 sq ft; price kept at ₹1,200' },
    } })
    assert.deepEqual(Object.fromEntries(answered(c).map(a => [a.key, a.again])), { size: false, 'wood|wooden structure': false, 'what|other': true, 'frame|metal frame': true, 'own|own_1': true, 'cane|back': true })
  })
})

describe('the database part (20270919000000)', () => {
  const sql = readFileSync('supabase/migrations/20270919000000_pricing_training_questions.sql', 'utf8')
  const between = (from: string, to: string) => sql.slice(sql.indexOf(from), sql.indexOf(to))

  test('the list starts with the six built-in questions, one per rule', () => {
    const seeded = [...between('insert into public.pricing_training_questions (key, builtin)', 'create or replace function public.pricing_training_questions_list').matchAll(/\('([a-z]+)', true\)/g)].map(m => m[1])
    // 'amount' joined in 20270920000000 (learn.test.ts reads that file).
    assert.deepEqual([...seeded, 'amount'].sort(), [...BUILTIN_TYPES].sort())
  })

  test('only an admin changes a question, and a built-in one keeps its words', () => {
    const fn = between('create or replace function public.pricing_training_question_save(', 'revoke all on function public.pricing_training_question_save(')
    assert.match(fn, /if not a\.p_admin then/)
    assert.match(fn, /ask = case when not builtin and p_doc \? 'ask'/)
    assert.match(fn, /active = case when p_doc \? 'active' then/)
  })

  test('forgetting an answer deletes that answer and touches nothing else', () => {
    const fn = between('create or replace function public.pricing_training_answer_clear(', 'revoke all on function public.pricing_training_answer_clear(')
    assert.match(fn, /delete from public\.pricing_training_answers where case_id = p_id and key = p_key;/)
    assert.doesNotMatch(fn, /update |insert /)
    assert.match(fn, /if not a\.p_create then/)
  })

  test('the table is closed to the browser', () => {
    assert.match(sql, /alter table public\.pricing_training_questions enable row level security;\s+revoke all on public\.pricing_training_questions from public, anon, authenticated;/)
  })
})
