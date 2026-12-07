// Pricing > Training > Questions (QuestionSetup.tsx; 20270919000000), and what it changes in the questions card (Questions.tsx), run for
// real in jsdom: the switches, a question of the admin's own, who may change the list, an own question being asked, and "Ask again".
// Run: npm run test:file -- src/components/pricing/training/QuestionSetup.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, type ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { QuestionSetup } from './QuestionSetup'
import { Questions } from './Questions'
import type { Question } from '@/lib/pricing/training/ask'
import type { ReviewCase } from '@/lib/pricing/training/parts'

// next/link looks for `self`, which the jsdom harness does not copy across.
Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true, writable: true })

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const BUILT: Question[] = ['cane', 'frame', 'size', 'wood', 'what', 'amount', 'pct'].map(key => ({ key, builtin: true, family: null, ask: null, answer: 'text', unit: null, active: key !== 'what' }))
const FABRIC: Question = { key: 'own_1', builtin: false, family: 'sofa', ask: 'How many metres of fabric?', answer: 'number', unit: 'm', active: true }
const SOFA: ReviewCase = { id: 'c9', case_no: 9, name: 'Booth Sofa', status: 'submitted', family: 'wooden_chair', image_path: null, width_in: 48, depth_in: 24, height_in: 36, lines: [],
  answers: { 'frame|metal frame': { q: 'About how many kg does "Metal frame" weigh?', a: '12 kg' }, size: { q: 'What is the size of this product, in inches?', a: 'Width 48 in' } } }

async function open(el: (client: never) => ReactElement, o: { admin?: boolean; list?: Question[]; cases?: ReviewCase[] } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const client = { rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args })
    if (fn === 'pricing_training_access') return { data: { uid: 'u', admin: o.admin ?? true, create: true }, error: null }
    if (fn === 'pricing_training_questions_list') return { data: o.list ?? BUILT, error: null }
    if (fn === 'pricing_training_parts_review') return { data: o.cases ?? [SOFA], error: null }
    if (fn === 'pricing_part_rates_list' || fn === 'pricing_woods_list') return { data: [], error: null }
    if (fn === 'pricing_training_question_save') return { data: 'own_new', error: null }
    return { data: null, error: null }
  } }
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } })
  const ui = mount(createElement(QueryClientProvider, { client: qc }, el(client as never)))
  cleanup = () => ui.unmount()
  for (let i = 0; i < 20 && !calls.some(c => c.fn === 'pricing_training_questions_list'); i++) await ui.settle()
  for (let i = 0; i < 4; i++) await ui.settle()
  return { ui, sent: (fn: string) => calls.filter(c => c.fn === fn).map(c => c.args) }
}
const settle = async (ui: { settle: () => Promise<void> }) => { for (let i = 0; i < 6; i++) await ui.settle() }
const setup = (client: never) => createElement(QuestionSetup, { client })

describe('the Questions page', () => {
  test('the seven built-in questions each have a switch showing whether it is asked', async () => {
    const { ui, sent } = await open(setup)
    assert.match(ui.text(), /Standing questions/)
    assert.equal(ui.all('section[aria-label="Standing questions"] input[type="checkbox"]').length, 7)
    assert.equal(ui.one<HTMLInputElement>('input[aria-label="Ask: Is this amount right?"]').checked, true)
    assert.equal(ui.one<HTMLInputElement>('input[aria-label="Ask: How big is the cane?"]').checked, true)
    const what = ui.one<HTMLInputElement>('input[aria-label="Ask: What does this row cover?"]')
    assert.equal(what.checked, false)
    ui.click(what)
    await settle(ui)
    assert.deepEqual(sent('pricing_training_question_save'), [{ p_key: 'what', p_doc: { active: true } }])
  })

  test('a question of his own: the kind, the words, a number and its unit', async () => {
    const { ui, sent } = await open(setup)
    assert.match(ui.text(), /None yet\. Example: for Sofa/)
    ui.click(ui.button('Add question'))
    assert.match(ui.text(), /Write the question first\./)
    const selects = ui.all<HTMLSelectElement>('section[aria-label="Your own questions"] select')
    selects[0].value = 'sofa'; selects[0].dispatchEvent(new Event('change', { bubbles: true }))
    await ui.settle()
    ui.type(ui.one<HTMLInputElement>('input[placeholder="How many metres of fabric?"]'), '  How many metres of   fabric? ')
    ui.type(ui.one<HTMLInputElement>('input[placeholder="m, kg, pieces"]'), 'm')
    ui.click(ui.button('Add question'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_question_save'), [{ p_key: null, p_doc: { family: 'sofa', ask: 'How many metres of fabric?', answer: 'number', unit: 'm' } }])
  })

  test('his own question is listed with its kind and how it is answered, and can be changed or switched off', async () => {
    const { ui, sent } = await open(setup, { list: [...BUILT, FABRIC] })
    assert.match(ui.text(), /How many metres of fabric\?Sofa · answered with a number in m/)
    ui.click(ui.one('button[aria-label="Change: How many metres of fabric?"]'))
    assert.match(ui.text(), /Change this question/)
    ui.type(ui.one<HTMLInputElement>('input[placeholder="How many metres of fabric?"]'), 'How many metres of fabric, with wastage?')
    ui.click(ui.button('Save changes'))
    await settle(ui)
    ui.click(ui.one('input[aria-label="Ask: How many metres of fabric?"]'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_question_save'), [
      { p_key: 'own_1', p_doc: { family: 'sofa', ask: 'How many metres of fabric, with wastage?', answer: 'number', unit: 'm' } },
      { p_key: 'own_1', p_doc: { active: false } },
    ])
  })

  test('a person who is not an admin reads the list and can change nothing', async () => {
    const { ui } = await open(setup, { admin: false, list: [...BUILT, FABRIC] })
    assert.match(ui.text(), /Only an admin changes them\./)
    assert.ok(ui.all<HTMLInputElement>('input[type="checkbox"]').every(b => b.disabled))
    assert.doesNotMatch(ui.text(), /Add a question/)
    assert.equal(ui.all('button').length, 0)
  })
})

// Part 2 (20270920000000): Training proposes from what is usual, the admin decides.
describe('proposed by Training', () => {
  const chair = (n: number): ReviewCase => ({ id: `k${n}`, case_no: n, name: `Chair ${n}`, status: 'submitted', family: 'chair', image_path: null, width_in: 18, depth_in: 20, height_in: 34, answers: {},
    lines: [{ position: 1, element: 'Wooden structure', material: 'Teak', quantity: null, unit: null, rate: null, amount: 2000, part: null, kind: 'structure', calc_type: null, pct: null }] })
  const CHAIRS = [1, 2, 3, 4].map(chair)
  const ASK = 'Ask where "Wooden structure" is when a chair product has no row for it'
  const DECIDED: Question = { key: 'part_chair_structure', builtin: false, family: 'chair', ask: ASK, answer: 'text', unit: null, active: false, rule: 'part', part: 'structure' }
  const section = 'section[aria-label="Learned from your products"]'

  test('nothing is proposed until four submitted products of one kind agree', async () => {
    const { ui } = await open(setup)
    await settle(ui)
    assert.match(ui.one(section).textContent ?? '', /Nothing yet\. Training proposes a question once 4 submitted products of one kind agree\./)
  })

  test('a proposal shows what it was learned from; Approve keeps it as a question that is asked', async () => {
    const { ui, sent } = await open(setup, { cases: CHAIRS })
    await settle(ui)
    assert.match(ui.one(section).textContent ?? '', /1 to decide/)
    assert.match(ui.one(section).textContent ?? '', /Proposed · 4 of 4 submitted chair products have one\./)
    ui.click(ui.button('Approve'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_question_save'), [{ p_key: 'part_chair_structure', p_doc: { rule: 'part', family: 'chair', part: 'structure', ask: ASK, active: true } }])
  })

  test('No keeps it as declined, so it is not proposed again', async () => {
    const { ui, sent } = await open(setup, { cases: CHAIRS })
    await settle(ui)
    ui.click(ui.button('No'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_question_save'), [{ p_key: 'part_chair_structure', p_doc: { rule: 'part', family: 'chair', part: 'structure', ask: ASK, active: false } }])
  })

  test('a decided proposal is listed with its switch, not among his own questions, and is not proposed again', async () => {
    const { ui, sent } = await open(setup, { cases: CHAIRS, list: [...BUILT, DECIDED] })
    await settle(ui)
    assert.match(ui.one(section).textContent ?? '', /Declined · proposed by Training/)
    assert.equal(ui.all('button').filter(b => b.textContent === 'Approve').length, 0)
    assert.match(ui.one('section[aria-label="Your own questions"]').textContent ?? '', /None yet\./)
    ui.click(ui.one(`${section} input[type="checkbox"]`))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_question_save'), [{ p_key: 'part_chair_structure', p_doc: { active: true } }])
  })
})

describe('the questions card with the admin\'s list', () => {
  const card = (client: never) => createElement(Questions, { caseId: 'c9', client })

  test('his own question is asked on a sofa and its answer kept with the unit', async () => {
    const { ui, sent } = await open(card, { list: [...BUILT, FABRIC] })
    assert.match(ui.text(), /How many metres of fabric\?/)
    assert.match(ui.text(), /Your own question for sofa products\./)
    ui.type(ui.one<HTMLInputElement>('input[aria-label="Number"]'), '4.5')
    ui.click(ui.button('Save answer'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_answer'), [{ p_id: 'c9', p_key: 'own|own_1', p_value: { q: 'How many metres of fabric?', a: '4.5 m', n: 4.5 }, p_facts: null }])
  })

  test('"Ask again" forgets a remembered answer; a size typed onto the product has no such button', async () => {
    const { ui, sent } = await open(card)
    assert.match(ui.text(), /Already answered/)
    assert.equal(ui.all('button[aria-label^="Ask again"]').length, 1)
    ui.click(ui.one('button[aria-label="Ask again: About how many kg does \\"Metal frame\\" weigh?"]'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_answer_clear'), [{ p_id: 'c9', p_key: 'frame|metal frame' }])
    assert.match(ui.text(), /That answer is forgotten\. The question is asked again\./)
  })

  test('an approved proposal is asked on a product of its kind: "It has none" is one press', async () => {
    const rule: Question = { key: 'part_sofa_upholstery', builtin: false, family: 'sofa', ask: 'Ask it', answer: 'text', unit: null, active: true, rule: 'part', part: 'upholstery' }
    const { ui, sent } = await open(card, { list: [...BUILT, rule] })
    const q = 'Most sofa products have a row for "Upholstery". This one has none. Where is it priced?'
    assert.ok(ui.text().includes(q))
    ui.click(ui.button('It has none'))
    await settle(ui)
    assert.deepEqual(sent('pricing_training_answer'), [{ p_id: 'c9', p_key: 'usual|part_sofa_upholstery', p_value: { q, a: 'It has none' }, p_facts: null }])
  })
})
