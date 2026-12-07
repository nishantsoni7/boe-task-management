// Pricing > Training: named parts, the panel by sq ft and the kind of product (owner, 6 Dec 2026; 20270917000000).
// The rates and prices here are EXAMPLES in made-up rupees.
// Run: npm run test:file -- src/lib/pricing/training/parts.test.ts
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { newCalc, packCalc, panelArea, unpackCalc, workCalc, type Calc } from './calc'
import { caseForm, emptyForm, emptyLine, readingToLines, rowLabel, saveDoc, toLine, workCase, type Line } from './doc'
import { guessKind, guessPart, productKind, toCheck, PRODUCT_KINDS, type ReviewCase, type ReviewLine } from './parts'
import { chairRecipe, followRates } from '../partRates'

const NO_SIZE = { width: null, depth: null, height: null }
const line = (p: Partial<Line>): Line => ({ ...emptyLine(), ...p })
const panel = (p: Partial<Extract<Calc, { type: 'panel' }>>): Calc => ({ ...(newCalc('panel') as Extract<Calc, { type: 'panel' }>), ...p })

describe('a panel by sq ft: the cane on a chair back', () => {
  test('width × height in inches become square feet, × the rate', () => {
    const w = workCalc(panel({ width: '18', height: '12', rate: '350' }), NO_SIZE)
    assert.equal(w.quantity, 1.5); assert.equal(w.unit, 'sq ft'); assert.equal(w.rate, 350); assert.equal(w.amount, 525)
    assert.equal(w.problem, undefined)
    assert.match(w.note, /18 × 12 in = 1\.50 sq ft × ₹350/)
  })
  test('the square feet can be typed instead; a measured panel wins over a typed figure', () => {
    assert.equal(workCalc(panel({ sqft: '2.25', rate: '350' }), NO_SIZE).amount, 787.5)
    assert.equal(panelArea({ width: '18', height: '12', sqft: '9' }), 1.5)
    assert.equal(panelArea({ width: '18', height: '', sqft: '2' }), 2)
    assert.equal(panelArea({ width: '', height: '', sqft: '' }), null)
  })
  test('wastage is added to the square feet, and the amount is exactly the saved quantity × rate', () => {
    const w = workCalc(panel({ width: '18', height: '12', waste_pct: '10', rate: '350' }), NO_SIZE)
    assert.equal(w.quantity, 1.65); assert.equal(w.amount, 577.5); assert.equal(w.amount, w.quantity! * w.rate!)
    assert.match(w.note, /\+ 10% wastage = 1\.65 sq ft/)
  })
  test('what is missing is said: the size, then the rate; wastage above 100% is a slip', () => {
    assert.match(workCalc(panel({ rate: '350' }), NO_SIZE).problem ?? '', /width and height of the panel, or its square feet/)
    assert.match(workCalc(panel({ sqft: '1.5' }), NO_SIZE).problem ?? '', /rate per sq ft/)
    assert.match(workCalc(panel({ sqft: '1.5', rate: '350', waste_pct: '150' }), NO_SIZE).problem ?? '', /Wastage above 100%/)
  })
  test('it is kept as numbers and read back as typed text', () => {
    const c = panel({ width: '18', height: '12', waste_pct: '5', rate: '350' })
    assert.deepEqual(packCalc(c), { type: 'panel', width: 18, height: 12, sqft: null, waste_pct: 5, rate: 350 })
    assert.deepEqual(unpackCalc(packCalc(c)), { type: 'panel', width: '18', height: '12', sqft: '', waste_pct: '5', rate: '350' })
  })
  test('a saved panel row keeps its Rates entry, its square feet in the row\'s own columns, and its part', () => {
    const doc = saveDoc({ ...emptyForm(), name: 'Chair' }, [
      line({ element: 'Cane back', part: 'cane', rate_key: 'cane', calc: panel({ width: '18', height: '12', rate: '350' }) }),
      line({ element: 'Seats', rate_key: 'cane', calc: { type: 'seat', seats: '2', rate: '500' } }),
    ])
    assert.deepEqual({ q: doc.lines[0].quantity, u: doc.lines[0].unit, r: doc.lines[0].rate, a: doc.lines[0].amount, k: doc.lines[0].rate_key, p: doc.lines[0].part },
      { q: 1.5, u: 'sq ft', r: 350, a: 525, k: 'cane', p: 'cane' })
    // A seat row never follows a rate, and a row nobody named is saved with no part.
    assert.equal(doc.lines[1].rate_key, null); assert.equal(doc.lines[1].part, null)
  })
  test('when the cane rate changes, a panel that follows it takes today\'s rate and keeps its square feet', () => {
    const row = line({ element: 'Cane back', rate_key: 'cane', calc: panel({ width: '18', height: '12', rate: '350' }) })
    const r = followRates([row], { cane: 380 })
    assert.deepEqual(r.changes, [{ key: 'cane', element: 'Cane back', was: 350, now: 380, percent: false }])
    assert.equal(workCase(r.lines, NO_SIZE)[0].amount, 570)
    assert.deepEqual(followRates(r.lines, { cane: 380 }).changes, [], 'already at today\'s rate')
    // A panel that follows nothing stays as taught.
    assert.deepEqual(followRates([{ ...row, rate_key: '' }], { cane: 380 }).changes, [])
  })
})

describe('what a row is: cane weaving, wood finish, metal finish', () => {
  test('a saved row reads its part back; anything else the database could not hold reads as not said', () => {
    const saved = { element: 'Back weaving', kind: 'material', material: null, quantity: 1, unit: null, rate: 1800, amount: 1800, reasoning: null, from_ai: false }
    assert.equal(toLine({ ...saved, part: 'cane' }).part, 'cane')
    assert.equal(toLine({ ...saved, part: 'none' }).part, 'none')
    assert.equal(toLine({ ...saved, part: 'bogus' }).part, '')
    assert.equal(toLine(saved).part, '', 'a row saved before parts existed')
  })
  test('a row is called by its part when it has one, otherwise by its kind', () => {
    assert.equal(rowLabel(line({ kind: 'material', part: 'cane' })), 'Cane weaving')
    assert.equal(rowLabel(line({ kind: 'labour', part: 'metal_finish' })), 'Metal finish')
    assert.equal(rowLabel(line({ kind: 'material', part: 'none' })), 'Material')
    assert.equal(rowLabel(line({ kind: 'structure' })), 'Wooden structure')
  })
  test('the ways cane and finish were typed in the first 21 cases are all recognised', () => {
    for (const element of ['Back weaving', 'Cane Weaving', 'Cane']) assert.equal(guessPart({ element }), 'cane', element)
    assert.equal(guessPart({ element: 'Back panel', unit: 'sq ft' }), 'cane')
    assert.equal(guessPart({ element: 'Back', unit: 'sq ft' }), 'cane')
    assert.equal(guessPart({ element: 'Back', material: 'Rattan' }), 'cane')
    for (const element of ['Finish', 'Polish', 'Wood Finish']) assert.equal(guessPart({ element }), 'wood_finish', element)
    for (const element of ['Metal Finish', 'Powder coating', 'Brass plating']) assert.equal(guessPart({ element }), 'metal_finish', element)
  })
  test('a row that is none of them is left alone: no part is guessed', () => {
    for (const element of ['Wooden structure', 'Back', 'Seat', 'Miscellaneous', 'Brass caps', 'Metal frame']) assert.equal(guessPart({ element }), null, element)
  })
  test('upholstery and a seat cushion are recognised by their words (7 Dec 2026)', () => {
    for (const element of ['Seat cushion', 'Cushion', 'Foam']) assert.equal(guessPart({ element }), 'cushion', element)
    for (const element of ['Upholstery', 'Seat upholstery', 'Fabric', 'Leather']) assert.equal(guessPart({ element }), 'upholstery', element)
    assert.equal(guessPart({ element: 'Seat', material: 'Fabric' }), 'upholstery')
    assert.equal(guessPart({ element: 'Back', material: 'Cane' }), 'cane', 'cane still wins on a back')
  })
  test('rows read from a photo come named when the reader said cane or polish', () => {
    const rows = readingToLines({ category: 'Chair', variant: '', confidence: 80, cannot_see: '', materials: [
      { part: 'Wooden structure', material: 'dark wood', note: '', confidence: 80 },
      { part: 'Back', material: 'Cane weave', note: '', confidence: 80 },
      { part: 'Seat', material: 'Fabric', note: '', confidence: 80 },
    ] })
    assert.deepEqual(rows.map(r => r.part), ['', 'cane', 'upholstery'])
  })
  test('"Start from Rates" names its cane and its finish rows', () => {
    const r = chairRecipe([], 'upto40')
    assert.deepEqual(r.lines.map(l => [l.element, l.part]), [['Wooden structure', ''], ['Finish', 'wood_finish'], ['Cane weaving', 'cane'], ['Seat cushion', 'cushion'], ['Miscellaneous', '']])
  })
})

describe('the kind of product', () => {
  test('every case taught before this carries the old default, which reads as not chosen', () => {
    assert.equal(productKind('wooden_chair'), ''); assert.equal(productKind(null), ''); assert.equal(productKind(undefined), '')
    assert.equal(productKind('chair'), 'chair'); assert.equal(productKind('other'), 'other')
    const base = { name: 'Chair', variant: null, width_in: null, depth_in: null, height_in: null, sold_price: null, notes: null, image_path: null, ai_reading: null }
    assert.equal(caseForm({ ...base, family: 'wooden_chair' }).family, '')
    assert.equal(caseForm({ ...base, family: 'sofa' }).family, 'sofa')
    assert.equal(caseForm(base).family, '')
  })
  test('the kind is sent with every save; not chosen goes as null', () => {
    assert.equal(saveDoc({ ...emptyForm(), name: 'Booth sofa', family: 'sofa' }, []).family, 'sofa')
    assert.equal(saveDoc({ ...emptyForm(), name: 'Booth sofa' }, []).family, null)
  })
  test('a name suggests a kind, and the list offers every product type once, then Other', () => {
    assert.equal(guessKind('Dining chair, cane back'), 'chair'); assert.equal(guessKind('Booth sofa 72 in'), 'sofa')
    assert.equal(guessKind('Three-door sideboard cabinet with drawers and marble top'), 'cabinet'); assert.equal(guessKind('C-1'), '')
    assert.equal(new Set(PRODUCT_KINDS.map(k => k.type)).size, PRODUCT_KINDS.length)
    assert.equal(PRODUCT_KINDS[PRODUCT_KINDS.length - 1].type, 'other')
  })
})

describe('check the old cases', () => {
  const row = (position: number, element: string, part: string | null = null, extra: Partial<ReviewLine> = {}): ReviewLine => ({ position, element, material: null, quantity: null, unit: null, rate: null, amount: 100, part, ...extra })
  const c = (case_no: number, name: string, family: string, lines: ReviewLine[]): ReviewCase => ({ id: `id-${case_no}`, case_no, name, status: 'submitted', family, image_path: null, lines })
  test('a case is listed for its kind, for a row that looks like a named part, or both', () => {
    const list = toCheck([
      c(1, 'Dining chair', 'wooden_chair', [row(1, 'Wooden structure'), row(2, 'Back weaving'), row(3, 'Polish')]),
      c(2, 'Coffee table', 'coffee_table', [row(1, 'Top'), row(2, 'Metal Finish')]),
      c(3, 'C-1', 'wooden_chair', [row(1, 'Wooden structure')]),
    ])
    assert.deepEqual(list.map(x => [x.c.case_no, x.needsKind, x.kindGuess, x.rows.map(r => `${r.line.position}:${r.guess}`)]), [
      [1, true, 'chair', ['2:cane', '3:wood_finish']],
      [2, false, '', ['2:metal_finish']],
      [3, true, '', []],
    ])
  })
  test('a row that has been named, or said to be none of these, is never asked again; a finished case leaves the list', () => {
    assert.deepEqual(toCheck([c(1, 'Dining chair', 'chair', [row(1, 'Back weaving', 'cane'), row(2, 'Polish', 'none'), row(3, 'Seat cushion', 'cushion'), row(4, 'Brass caps')])]), [])
    assert.deepEqual(toCheck([]), [])
  })
})

describe('the database part and the screens agree (20270917000000)', () => {
  const sql = readFileSync('supabase/migrations/20270917000000_pricing_training_named_parts.sql', 'utf8')
  test('the migration allows exactly the parts and calculators the screen can save', () => {
    assert.match(sql, /part is null or part in \('cane', 'wood_finish', 'metal_finish', 'none'\)/)
    assert.match(sql, /calc->>'type' in \('wood', 'metal', 'area', 'seat', 'panel', 'percent'\)/)
    for (const type of ['wood', 'metal', 'area', 'seat', 'panel', 'percent'] as const) assert.ok(packCalc(newCalc(type)), type)
  })
  test('naming things never touches a price or a case\'s status, and no existing row is changed by the migration', () => {
    const tag = sql.slice(sql.indexOf('create or replace function public.pricing_training_tag'), sql.indexOf('create or replace function public.pricing_training_parts_review'))
    assert.doesNotMatch(tag, /status|amount|updated_at|pricing_training_events/)
    assert.match(tag, /a\.p_create/)
    // Outside the two functions the migration writes one row only: the new Metal finish rate, with no rate.
    const outside = sql.slice(0, sql.indexOf('create or replace function public.pricing_training_save')) + sql.slice(sql.indexOf('-- ── self-assertion'))
    assert.doesNotMatch(outside, /^\s*(update|delete)\s/im)
    assert.match(sql, /\('metal_finish', 'Metal finish', 'powder coating or plating', 'each', 'parts', 55, true, null\)/)
  })
  test('the screens call the two new functions, and the list uses only classes that exist', () => {
    const api = readFileSync('src/lib/pricing/training/api.ts', 'utf8')
    assert.match(api, /rpc\('pricing_training_parts_review'\)/); assert.match(api, /rpc\('pricing_training_tag', \{ p_id: id, p_family: family, p_parts: parts \}\)/)
    const css = readFileSync('src/components/pricing/training/training.module.css', 'utf8')
    const src = readFileSync('src/components/pricing/training/PartsReview.tsx', 'utf8')
    assert.doesNotMatch(src, /from 'next\/link'|router\.prefetch|\.from\('pricing_training/)
    for (const m of src.matchAll(/\bt\.([A-Za-z0-9_]+)/g)) assert.ok(new RegExp(`\\.${m[1]}\\b`).test(css), `.${m[1]} is not in training.module.css`)
    assert.match(readFileSync('src/components/pricing/training/TrainingList.tsx', 'utf8'), /a\?\.create && <PartsReview \/>/)
  })
})
