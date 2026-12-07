// Pricing > Training: the questions a taught product raises (ask.ts). Rates here are EXAMPLES in made-up rupees.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { answered, buildAnswer, caneNote, caneWorked, questions, skipAnswer, usualPct, waiting, type Ask } from './ask'
import type { ReviewCase, ReviewLine } from './parts'
import type { SavedLine } from './api'

const line = (position: number, element: string, more: Partial<ReviewLine> = {}): ReviewLine => ({ position, element, material: null, quantity: null, unit: null, rate: null, amount: 1000, part: null, kind: 'material', calc_type: null, pct: null, ...more })
const kase = (case_no: number, lines: ReviewLine[], more: Partial<ReviewCase> = {}): ReviewCase => ({ id: `c${case_no}`, case_no, name: `Chair ${case_no}`, status: 'submitted', family: 'chair', image_path: null, width_in: 18, depth_in: 20, height_in: 34, answers: {}, lines, ...more })
const types = (c: ReviewCase, all: ReviewCase[] = [c]) => questions(c, usualPct(all)).map(q => q.type)

describe('what a case leaves unsaid', () => {
  test('nothing is asked before the database part is applied (the read carries no answers)', () => {
    assert.deepEqual(questions({ ...kase(1, [line(1, 'Back weaving')]), answers: undefined, width_in: undefined }), [])
  })

  test('a complete case raises nothing', () => {
    const c = kase(1, [
      line(1, 'Wooden structure', { kind: 'structure', material: 'Teak' }),
      line(2, 'Cane back', { quantity: 1.5, unit: 'sq ft', rate: 350, amount: 525 }),
      line(3, 'Cane seat', { calc_type: 'panel' }),
      line(4, 'Metal frame', { kind: 'metal', calc_type: 'metal' }),
      line(5, 'Seat cushion', { amount: 600 }),
      line(6, 'Margin', { kind: 'margin', calc_type: 'percent', pct: '20' }),
    ])
    assert.deepEqual(types(c), [])
  })

  test('the size is asked for the boxes that are empty only', () => {
    const q = questions(kase(1, [], { depth_in: null, height_in: null }))
    assert.deepEqual(q.map(x => [x.key, x.missing]), [['size', ['depth_in', 'height_in']]])
  })

  test('cane as one amount, a frame not weighed, a structure with no wood, a row called Other: most useful first', () => {
    const c = kase(1, [
      line(1, 'Other', { amount: 300 }),
      line(2, 'Wooden structure', { kind: 'structure' }),
      line(3, 'Metal frame', { kind: 'metal' }),
      line(4, 'Back weaving', { amount: 1200 }),
    ], { width_in: null })
    const q = questions(c)
    assert.deepEqual(q.map(x => x.key), ['cane|back weaving', 'frame|metal frame', 'size', 'wood|wooden structure', 'what|other'])
    assert.match(q[0].text, /How big is the cane on "Back weaving"\?/)
    assert.match(q[4].text, /What does "Other" \(.*300.*\) cover\?/)
  })

  test('a row a person named cane is asked even when its words do not say cane; one named "none of these" is not', () => {
    assert.deepEqual(types(kase(1, [line(1, 'Panel', { part: 'cane' })])), ['cane'])
    assert.deepEqual(types(kase(1, [line(1, 'Cane tray', { part: 'none' })])), [])
  })

  test('a frame typed by weight, and a structure worked from a cut list, are left alone', () => {
    assert.deepEqual(types(kase(1, [line(1, 'Metal frame', { kind: 'metal', quantity: 12, unit: 'kg', rate: 180 }), line(2, 'Wooden structure', { kind: 'structure', calc_type: 'wood' })])), [])
  })

  test('"Back" with nothing said offers the usual answers; with a material it is not asked', () => {
    const q = questions(kase(1, [line(1, 'Back'), line(2, 'Seat', { material: 'Cushion' })]))
    assert.deepEqual(q.map(x => [x.key, x.chips]), [['what|back', ['Cane', 'Upholstery', 'Wood']]])
  })

  test('two rows of the same name keep their own key, whichever is answered first', () => {
    const c = kase(1, [line(1, 'Other'), line(2, 'Other')])
    assert.deepEqual(questions(c).map(x => x.key), ['what|other', 'what|other#2'])
    // The first is answered and its material filled: the second is still asked, under its own key.
    const after = kase(1, [line(1, 'Other', { material: 'Packing' }), line(2, 'Other')], { answers: { 'what|other': { q: 'x', a: 'Packing' } } })
    assert.deepEqual(questions(after).map(x => x.key), ['what|other#2'])
  })

  test('an answered or skipped question is never asked again', () => {
    const c = kase(1, [line(1, 'Back weaving')], { answers: { 'cane|back weaving': { q: 'x', skip: true } } })
    assert.deepEqual(questions(c), [])
  })

  test('an unusual percentage is asked only when at least three submitted cases agree on another', () => {
    const usual = (n: number) => Array.from({ length: n }, (_, i) => kase(10 + i, [line(1, 'Margin', { kind: 'margin', calc_type: 'percent', pct: '20' })]))
    const odd = kase(2, [line(1, 'Margin', { kind: 'margin', calc_type: 'percent', pct: '35' })])
    assert.deepEqual(types(odd, [odd, ...usual(2)]), [])
    const q = questions(odd, usualPct([odd, ...usual(3)]))
    assert.equal(q[0].key, 'pct|margin')
    assert.match(q[0].text, /Margin is 35% here; most products use 20%/)
    assert.deepEqual(types(usual(3)[0], [odd, ...usual(3)]), [])
  })

  test('the waiting list puts the case with the most useful question first', () => {
    const a = kase(1, [], { width_in: null })
    const b = kase(2, [line(1, 'Back weaving')])
    const done = kase(3, [line(1, 'Seat cushion')])
    assert.deepEqual(waiting([a, b, done]).map(x => x.c.case_no), [2, 1])
  })
})

describe('an answer', () => {
  const ask = (c: ReviewCase, type: Ask['type']) => questions(c, { margin: 20 }).find(q => q.type === type)!

  test('a size fills only the empty boxes and needs each of them', () => {
    const q = ask(kase(1, [], { depth_in: null, height_in: null }), 'size')
    assert.equal(buildAnswer(q, { depth_in: '20' }), 'Give the depth and height in inches.')
    assert.deepEqual(buildAnswer(q, { width_in: '99', depth_in: '20', height_in: '34' }), { value: { q: q.text, a: 'Depth 20, Height 34 in' }, facts: { size: { depth_in: 20, height_in: 34 } } })
  })

  test('a wood fills the row; what a row is made of names the part when the words say one', () => {
    const c = kase(1, [line(1, 'Wooden structure', { kind: 'structure' }), line(2, 'Back')])
    assert.deepEqual(buildAnswer(ask(c, 'wood'), { text: ' Teak ' }), { value: { q: 'Which wood is "Wooden structure" made of?', a: 'Teak' }, facts: { rows: [{ position: 1, element: 'Wooden structure', material: 'Teak' }] } })
    const what = buildAnswer(ask(c, 'what'), { text: 'Cane' })
    assert.deepEqual(typeof what === 'string' ? null : what.facts, { rows: [{ position: 2, element: 'Back', material: 'Cane', part: 'cane' }] })
    assert.match(String(buildAnswer(ask(c, 'what'), { text: '  ' })), /Type a short answer/)
  })

  test('a frame weight and a reason are kept as said and change nothing on the case', () => {
    const c = kase(1, [line(1, 'Metal frame', { kind: 'metal' }), line(2, 'Margin', { kind: 'margin', calc_type: 'percent', pct: '35' })])
    assert.deepEqual(buildAnswer(ask(c, 'frame'), { kg: '12.5' }), { value: { q: 'About how many kg does "Metal frame" weigh?', a: '12.5 kg', kg: 12.5 }, facts: null })
    assert.equal(buildAnswer(ask(c, 'frame'), { kg: 'heavy' }), 'Give the weight in kg.')
    const why = buildAnswer(ask(c, 'pct'), { text: 'A one-off piece' })
    assert.deepEqual(typeof why === 'string' ? null : [why.value.a, why.facts], ['A one-off piece', null])
  })

  test('cane kept at the taught price: the size is remembered and the row named cane, nothing else', () => {
    const q = ask(kase(1, [line(1, 'Back', { material: 'Cane', amount: 1200 })]), 'cane')
    const kept = buildAnswer(q, { width_in: '18', height_in: '14' })
    assert.ok(typeof kept !== 'string')
    assert.equal(kept.value.sqft, 1.75)
    assert.match(String(kept.value.a), /18 × 14 in = 1\.75 sq ft; price kept at .*1,200/)
    assert.deepEqual(kept.facts, { rows: [{ position: 1, element: 'Back', part: 'cane' }] })
    assert.match(String(buildAnswer(q, {})), /width and height of the cane/)
  })

  test('"Not needed" and what was answered read back as asked', () => {
    const q = ask(kase(1, [line(1, 'Metal frame', { kind: 'metal' })]), 'frame')
    assert.deepEqual(skipAnswer(q), { value: { q: q.text, skip: true }, facts: null })
    assert.deepEqual(answered(kase(1, [], { answers: { a: { q: 'Q1', a: '12 kg' }, b: { q: 'Q2', skip: true }, c: 'junk' } })), [{ key: 'a', q: 'Q1', a: '12 kg', again: true }, { key: 'b', q: 'Q2', a: 'Not needed for this product', again: true }])
  })
})

describe('cane by the square foot, old price against new', () => {
  const saved = (element: string, kind: string, amount: number, more: Partial<SavedLine> = {}): SavedLine => ({ element, kind, material: null, quantity: null, unit: null, rate: null, amount, reasoning: null, from_ai: false, wood_amount: null, ...more })
  const d = { width_in: null, depth_in: null, height_in: null, lines: [
    saved('Wooden structure', 'structure', 3000),
    saved('Back weaving', 'labour', 1200),
    saved('Margin', 'margin', 840, { calc: { type: 'percent', pct: 20, of: 'cost' } }),
  ] }
  const q = questions(kase(1, [line(1, 'Wooden structure', { kind: 'structure', material: 'Teak' }), line(2, 'Back weaving', { kind: 'labour', amount: 1200 })]))[0]

  test('only the cane row and the percentages on top of it move', () => {
    const w = caneWorked(d, q, { width_in: '18', height_in: '14' }, 350)!
    assert.deepEqual([w.sqft, w.rowBefore, w.rowAfter, w.before, w.after], [1.75, 1200, 612.5, 5040, 4335])
    assert.deepEqual([w.lines[1].kind, w.lines[1].part, w.lines[1].rate_key, w.lines[1].calc?.type], ['material', 'cane', 'cane', 'panel'])
    assert.deepEqual(w.lines[0], caneWorked(d, q, { sqft: '2' }, 350)!.lines[0])
    assert.match(caneNote(q, w, 350), /Cane on "Back weaving" is now priced by the square foot: 1\.75 sq ft × .*350 = .*612\.5 \(it was .*1,200.*\)\. Price .*5,040.* → .*4,335/)
  })

  test('square feet typed directly work too; a row that has moved or no size gives nothing', () => {
    assert.equal(caneWorked(d, q, { sqft: '2' }, 350)!.rowAfter, 700)
    assert.equal(caneWorked({ ...d, lines: [d.lines[1], d.lines[0], d.lines[2]] }, q, { sqft: '2' }, 350), null)
    assert.equal(caneWorked(d, q, {}, 350), null)
  })
})

describe('the database part (20270918000000)', () => {
  const sql = readFileSync('supabase/migrations/20270918000000_pricing_training_answers.sql', 'utf8')
  const fn = sql.slice(sql.indexOf('create or replace function public.pricing_training_answer('), sql.indexOf('revoke all on function public.pricing_training_answer('))

  test('answering never touches a status, an amount, a quantity, a rate or a calculation', () => {
    assert.ok(fn.length > 500)
    assert.doesNotMatch(fn, /status|amount|quantity|\brate\b|calc/)
    assert.match(fn, /if not a\.p_create then/)
  })

  test('a fact only fills a blank, on the row of that position AND name', () => {
    assert.match(fn, /width_in = coalesce\(width_in, v_w\)/)
    assert.match(fn, /material = coalesce\(material, /)
    assert.match(fn, /position = \(r->>'position'\)::int and lower\(btrim\(element\)\) = lower\(btrim\(coalesce\(r->>'element', ''\)\)\)/)
  })

  test('the answers table is closed to the browser', () => {
    assert.match(sql, /alter table public\.pricing_training_answers enable row level security;\s+revoke all on public\.pricing_training_answers from public, anon, authenticated;/)
  })
})
