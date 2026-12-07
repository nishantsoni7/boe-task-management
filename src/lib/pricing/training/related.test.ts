// Pricing > Training: the same product taught twice, and related products (related.ts). The owner's rules: a look-alike that
// differs is only marked related; "the same" is the same code or exactly the same name. Amounts are EXAMPLES in made-up rupees.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { codeOf, decidedPairs, makeUp, relatedTo, sameAs, samePairs, sameProduct, sizeText, taughtTotal } from './related'
import type { ReviewCase, ReviewLine } from './parts'

const line = (position: number, element: string, more: Partial<ReviewLine> = {}): ReviewLine => ({ position, element, material: null, quantity: null, unit: null, rate: null, amount: 1000, part: null, kind: 'material', calc_type: null, pct: null, ...more })
const kase = (case_no: number, name: string, lines: ReviewLine[] = [], more: Partial<ReviewCase> = {}): ReviewCase => ({ id: `c${case_no}`, case_no, name, status: 'submitted', family: 'wooden_chair', image_path: null, width_in: null, depth_in: null, height_in: null, answers: {}, lines, ...more })
const structure = line(1, 'Wooden structure', { kind: 'structure', amount: 2000 })
const caneChair = [structure, line(2, 'Back weaving'), line(3, 'Upholstery'), line(4, 'Polish'), line(5, 'Margin', { kind: 'margin' })]

describe('the same product taught twice', () => {
  test('the same product code, whatever else the name says', () => {
    assert.equal(codeOf('100-AB002 Chair'), '100-AB002')
    assert.equal(sameProduct(kase(1, '100-AB002 Chair'), kase(2, 'Dining chair 100-ab002')), true)
    assert.equal(sameProduct(kase(1, '100-AB002 Chair'), kase(2, '100-AB001 Chair')), false)
  })

  test('exactly the same name, ignoring capitals, spaces and commas', () => {
    assert.equal(sameProduct(kase(1, 'Wooden Chair Option - 1'), kase(2, 'wooden chair  option-1')), true)
    assert.equal(sameProduct(kase(1, 'Wooden Chair Option - 1'), kase(2, 'Wooden Chair Option - 2')), false)
  })

  test('a one-word name or a short code alone is not enough', () => {
    assert.equal(sameProduct(kase(1, 'Chair'), kase(2, 'Chair')), false)
    assert.equal(sameProduct(kase(1, 'C-1 Chair'), kase(2, 'C-1 Counter stool')), false)
  })

  test('a size that differs says it is another piece; a size only one of them has says nothing', () => {
    const a = kase(9, 'Booth Sofa', [], { width_in: 48, depth_in: 24 })
    assert.equal(sameProduct(a, kase(10, 'Booth Sofa', [], { width_in: 72, depth_in: 24 })), false)
    assert.equal(sameProduct(a, kase(10, 'Booth Sofa', [], { width_in: 48.5 })), true)
    assert.equal(sameProduct(a, kase(10, 'Booth Sofa')), true)
  })

  test('two kinds of product are never the same; the kind a person chose wins over the name', () => {
    assert.equal(sameProduct(kase(1, 'T-1 Round Table', [], { family: 'chair' }), kase(2, 'T-1 Round Table', [], { family: 'table' })), false)
  })

  test('the product being typed is compared with every other one, never with itself', () => {
    const cases = [kase(11, '100-AB002 Chair'), kase(12, '100-AB001 Chair')]
    assert.deepEqual(sameAs({ name: '100-ab002 chair', family: '' }, cases).map(c => c.case_no), [11])
    assert.deepEqual(sameAs({ id: 'c11', name: '100-AB002 Chair', family: '' }, cases), [])
  })
})

describe('related products', () => {
  const cases = [
    kase(1, 'Dining chair, cane back', caneChair), kase(3, 'Chair', caneChair), kase(8, 'Upholstered armchair', [structure, line(2, 'Upholstery')]),
    kase(9, '100-AB008 Booth Sofa', [structure, line(2, 'Upholstery'), line(3, 'Seat cushion')], { width_in: 48 }), kase(10, '100-AB007 Booth Sofa', [structure, line(2, 'Upholstery')], { width_in: 72 }),
    kase(22, 'Metal Chair Option - 1', [line(1, 'Metal frame', { kind: 'other' }), line(2, 'Seat cushion')]), kase(24, 'T-1 Table', [line(1, 'Top'), line(2, 'Base')]), kase(26, 'T-3 Table', [line(1, 'Top')]),
  ]
  const of = (no: number) => relatedTo(cases.find(c => c.case_no === no)!, cases).map(r => [r.c.case_no, r.why])

  test('what a product is made of: its structure, cane, upholstery and cushion; finishes and margin tell nothing apart', () => {
    assert.deepEqual(makeUp(cases[0]), ['structure', 'cane', 'upholstery'])
    assert.deepEqual(makeUp(cases[5]), ['metal', 'cushion'])
    assert.deepEqual(makeUp(cases[6]), [])
  })

  test('the same kind made of the same parts is related, and says why', () => {
    assert.deepEqual(of(1), [[3, 'Same parts: wooden structure, cane weaving, upholstery']])
    assert.deepEqual(of(8), [], 'a chair with no cane is not related to the cane chairs')
    assert.deepEqual(of(22), [])
    // By its name an armchair is another kind than a chair; once a person chooses the kind, that is what counts.
    const arm = kase(2, 'Dining armchair, cane back', caneChair)
    assert.deepEqual(relatedTo(arm, [...cases, arm]), [])
    assert.deepEqual(relatedTo({ ...arm, family: 'chair' }, [...cases, arm]).map(r => r.c.case_no), [1, 3])
  })

  test('the same name in another size is related, even when one has a row the other does not', () => {
    assert.deepEqual(of(9), [[10, 'Same name, another size or make']])
    assert.deepEqual(of(10), [[9, 'Same name, another size or make']])
  })

  test('nothing named is nothing in common: two tables with no named part are not related', () => {
    assert.deepEqual(of(24), [])
  })

  test('the same product is never listed as related, and a product whose kind is unknown has none', () => {
    const twice = [kase(11, '100-AB002 Chair', caneChair), kase(30, '100-AB002 Chair', caneChair), kase(12, '100-AB001 Chair', caneChair)]
    assert.deepEqual(relatedTo(twice[0], twice).map(r => r.c.case_no), [12])
    assert.deepEqual(relatedTo(kase(40, 'C-9', caneChair), [kase(41, 'C-9 b', caneChair)]), [])
  })

  test('the price shown is the rows added up, and the size as typed', () => {
    assert.equal(taughtTotal(cases[0]), 6000)
    assert.equal(sizeText(kase(1, 'x', [], { width_in: 48, depth_in: 24 })), '48 × 24 in')
    assert.equal(sizeText(kase(1, 'x')), '')
  })
})

describe('the pairs offered for merging (part 2)', () => {
  const twice = [kase(12, '100-AB002 Chair'), kase(3, 'Dining chair 100-AB002'), kase(7, '100-AB002 chair, cane'), kase(9, 'T-1 Table')]
  const nos = (pairs: [ReviewCase, ReviewCase][]) => pairs.map(([a, b]) => [a.case_no, b.case_no])

  test('every two that look the same, lowest number first; a product with no twin is in none', () => {
    assert.deepEqual(nos(samePairs(twice)), [[3, 7], [3, 12], [7, 12]])
    assert.deepEqual(samePairs([twice[0], twice[3]]), [])
  })

  test('a pair called "Not the same" is never offered again, whichever way round it was said; the others stay', () => {
    const no = decidedPairs([['c12', 'c3']])
    assert.deepEqual(nos(samePairs(twice, no)), [[3, 7], [7, 12]])
    assert.deepEqual(sameAs(twice[0], twice, no).map(c => c.case_no), [7], 'the notice on #12 stops naming #3')
    assert.deepEqual(sameAs({ name: '100-AB002 Chair', family: '' }, twice, no).map(c => c.case_no), [12, 3, 7], 'a product not saved yet has no decided pair')
  })

  test('two entries called "Not the same" that share a name are then listed as related', () => {
    const a = kase(1, 'Corner Booth Sofa', caneChair), b = kase(2, 'corner booth sofa', caneChair)
    assert.deepEqual(relatedTo(a, [a, b]), [])
    assert.deepEqual(relatedTo(a, [a, b], decidedPairs([['c1', 'c2']])).map(r => r.why), ['Same name, another size or make'])
  })
})
