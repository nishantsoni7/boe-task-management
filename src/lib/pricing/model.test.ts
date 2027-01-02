// Pricing model v2 against data made from a KNOWN rule, so the test can say what the model should have learned:
// bed price = 40,000 × (plan area / 6,000 sq in)^0.5 × 1.20 for teak × 0.94 for 60 pieces instead of 4 × 1.05 per year newer,
// with a little noise. Names, sizes and materials are written the ways real PIs write them.

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { dimensionsInches, lineFeatures, productType } from './features'
import { explainFit, fitType, predict, priceLine, productionPrice, type ModelPoint } from './model'

const NOW = Date.parse('2026-11-12T06:00:00Z')
let seed = 7
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 }
const SIZES: [string, number][] = [[`5'0" x 6'6"`, 60 * 78], [`6'0" x 6'6"`, 72 * 78], ['72 x 84', 72 * 84], ['1500 x 2000 mm', (1500 / 25.4) * (2000 / 25.4)]]

function bedPoints(n: number): ModelPoint[] {
  return Array.from({ length: n }, (_, i) => {
    const [dims, area] = SIZES[i % SIZES.length]
    const teak = i % 3 === 0
    const bulk = i % 4 === 1
    const yearsAgo = (i % 5) * 0.4
    const price = 40000 * Math.sqrt(area / 6000) * (teak ? 1.2 : 1) * (bulk ? 0.94 : 1) * Math.pow(1.05, -yearsAgo) * (1 + (rand() - 0.5) * 0.04)
    return {
      k: 'order', p: Math.round(price), q: bulk ? 60 : 4, at: new Date(NOW - yearsAgo * 365.25 * 86_400_000).toISOString(),
      name: i % 2 ? 'King Bed with headboard' : 'Boho room · Double bed', dims, material: teak ? 'Teak wood' : 'Mango wood', finish: 'PU matt', client_type: null,
    }
  })
}

describe('reading a line', () => {
  test('product type, size in any unit, material, finish, quantity band', () => {
    assert.equal(productType('Boho room · King bed'), 'bed')
    assert.equal(productType('Bedside table'), 'bedside')
    assert.equal(productType('Sofa cum bed'), 'sofa_bed')
    assert.equal(productType('Coffee table round'), 'coffee_table')
    assert.equal(productType('Something else'), null)
    assert.deepEqual(dimensionsInches(`6'0" x 6'6"`), [72, 78])
    assert.deepEqual(dimensionsInches('1800 x 2000 mm'), [70.87, 78.74])
    assert.deepEqual(dimensionsInches('180 x 200 cm'), [70.87, 78.74])
    assert.deepEqual(dimensionsInches('72 x 78 x 18'), [72, 78, 18])
    const f = lineFeatures({ name: 'King bed', size: '72 x 78', material: 'Sheesham wood', finish: 'Duco white', qty: 56 })
    assert.deepEqual([f.type, f.area, f.material, f.finish, f.qtyBand], ['bed', 5616, 'sheesham', 'duco', 'q51'])
  })
})

describe('the model learns how prices are made', () => {
  const points = bedPoints(40)
  const fit = fitType(points, 'bed', NOW)!

  test('it recovers the rule: teak about +20%, twice the area about +41%, the quantity standard, about +5% a year', () => {
    const eff = Object.fromEntries(explainFit(fit).map(e => [e.label, e.pct]))
    assert.ok(Math.abs(eff['Teak instead of Mango'] - 20) <= 3, JSON.stringify(eff))
    assert.ok(Math.abs(eff['Twice the plan area'] - 41) <= 6, JSON.stringify(eff))
    assert.deepEqual([eff['1 piece (your standard)'], eff['5 or more pieces (your standard)']], [25, -15])
    // learned all the same, so the normal price is right: 6% less from 4 to 60 pieces
    assert.ok(Math.abs(Math.pow(60 / 4, fit.coef[fit.columns.indexOf('logQty')]) - 0.94) < 0.02)
    assert.ok(Math.abs(eff['Price change per year'] - 5) <= 3, JSON.stringify(eff))
    assert.ok(fit.r2 > 0.9)
  })

  test('it prices a bed BOE never sold in exactly that form, with reasons, close to the rule', () => {
    const s = priceLine(points, { name: 'Queen bed', size: `5'6" x 6'6"`, material: 'Teak', finish: 'PU', qty: 4 }, NOW)!
    const truth = 40000 * Math.sqrt((66 * 78) / 6000) * 1.2
    assert.ok(Math.abs(s.price - truth) / truth < 0.05, `${s.price} vs ${Math.round(truth)}`)
    assert.equal(s.confidence, 'high')
    assert.ok(s.low < s.price && s.price < s.high)
    assert.ok(s.reasons.some(r => /^\+\d+% Teak instead of Mango$/.test(r)), s.reasons.join(' | '))
    assert.match(s.basis, /price model for Bed \(40 prices/)
  })

  test('a material never seen is priced as the usual one, says so, and is not high confidence', () => {
    const s = predict(fit, lineFeatures({ name: 'King bed', size: '72 x 78', material: 'Walnut', qty: 2 }))
    assert.notEqual(s.confidence, 'high')
    assert.ok(s.reasons.some(r => /Walnut material not seen before/.test(r)), s.reasons.join(' | '))
  })

  test('too few prices, an unknown type, or only lost quotations: no model (the screen falls back to the history lookup)', () => {
    assert.equal(priceLine(bedPoints(5), { name: 'King bed', size: '72 x 78' }, NOW), null)
    assert.equal(priceLine(points, { name: 'Pergola', size: '10 x 10' }, NOW), null)
    assert.equal(priceLine(points.map(p => ({ ...p, k: 'lost' as const })), { name: 'King bed' }, NOW), null)
  })

  test('a kept fit gives the same price and the pool is read once per type, not once per line (typing lag, 20 Nov 2026)', () => {
    const fits = new Map<string, ReturnType<typeof fitType>>()
    const a = { name: 'Queen bed', size: `5'6" x 6'6"`, material: 'Teak', finish: 'PU', qty: 2 }
    const b = { name: 'King bed', size: '72 x 78', material: 'Mango', finish: 'PU', qty: 60 }
    const first = priceLine(points, a, NOW, fits)
    assert.deepEqual(first, priceLine(points, a, NOW))
    assert.equal(fits.size, 1)
    // The pool is gone: only a kept fit can still answer, so nothing re-read the points.
    assert.deepEqual(priceLine([], b, NOW, fits), priceLine(points, b, NOW))
    // "Too few prices" is kept too, so a type without a model is not refitted on every keystroke either.
    const few = new Map<string, ReturnType<typeof fitType>>()
    assert.equal(priceLine(bedPoints(5), a, NOW, few), null)
    assert.equal(few.get('bed'), null)
    assert.equal(priceLine(points, a, NOW, few), null)
  })

  test('the exact quantity counts: 50 pieces are cheaper each than 12, and a huge order is priced as the biggest one learned', () => {
    const at = (qty: number) => predict(fit, lineFeatures({ name: 'King bed', size: '72 x 78', material: 'Mango', finish: 'PU', qty })).price
    assert.ok(at(1) > at(12) && at(12) > at(50), [at(1), at(12), at(50)].join(' '))
    assert.equal(at(60), at(5000))
  })

  test('quantity never makes a product dearer, nor 50 pieces less than half the price of one', () => {
    const at = (rule: (q: number) => number) => { const f = fitType(points.map((p, i) => ({ ...p, q: i % 2 ? 1 : 50, p: Math.round(p.p * rule(i % 2 ? 1 : 50)) })), 'bed', NOW)!; return f.coef[f.columns.indexOf('logQty')] }
    assert.equal(at(q => (q > 1 ? 1.5 : 1)), 0)
    assert.ok(Math.abs(Math.pow(50, at(q => (q > 1 ? 0.2 : 1))) - 0.5) < 1e-9)
  })

  test('a line is priced by the quantity standard: one step, one price, and the exam still prices what was really charged', () => {
    const named = (name: string) => points.map(p => ({ ...p, name }))
    const price = (name: string, qty: number) => priceLine(named(name), { name, size: '72 x 78', material: 'Mango', finish: 'PU', qty }, NOW)!.price
    for (const [name, normal, steps] of [
      ['Chair', 20, [[1, 1.25], [11, 1.25], [12, 1.1], [19, 1.1], [49, 1], [50, 0.85], [500, 0.85]]],
      ['Arm chair', 3, [[2, 1.25], [9, 1], [10, 0.85]]],
      ['Sofa', 2, [[1, 1.25], [4, 1], [5, 0.85]]],
    ] as const) for (const [qty, times] of steps) assert.ok(Math.abs(price(name, qty) / price(name, normal) - times) < 0.01, `${name} ${qty}: ${price(name, qty)} against ${price(name, normal)}`)
    const s = priceLine(named('Chair'), { name: 'Chair', size: '72 x 78', material: 'Mango', qty: 6 }, NOW)!
    assert.ok(s.reasons.includes('+25% under 12 pieces (your standard)'), s.reasons.join(' | '))
  })

  test('a production price in Remarks is learned for the pieces it starts at: chairs 50, armchairs 10, others 5 (owner, 2 Jan 2027)', () => {
    const said = (finish: string, p = 10_400) => productionPrice({ p, finish })
    assert.equal(said('Production Price: 7900/-'), 7900)
    assert.equal(said('PU matt Production price will be 13,500/- ', 22_300), 13_500)
    for (const other of ['Production price after 45 days', 'bulk price for 100 pieces', 'Production Price: 79000', 'PU matt', '']) assert.equal(said(other), null, other)
    for (const [name, type, from] of [['Chair', 'chair', 50], ['Arm chair', 'lounge_chair', 10], ['Sofa', 'sofa', 5], ['Table', 'table', 5]] as const) {
      const f = fitType(points.map(p => ({ ...p, name, q: 1, finish: `PU matt Production Price: ${Math.round(p.p * 0.8)}/-` })), type, NOW)!
      assert.deepEqual([f.n, f.maxQty], [80, from], name)
      const at = (qty: number) => predict(f, lineFeatures({ name, size: '72 x 78', material: 'Mango', finish: 'PU', qty })).price
      assert.ok(Math.abs(at(from) / at(1) - 0.8) < 0.02, `${name}: ${at(from)} / ${at(1)}`)
    }
  })

  test('other product types are not mixed in', () => {
    const mixed = [...points, ...points.map(p => ({ ...p, name: 'Bedside table', p: p.p / 5 }))]
    assert.equal(fitType(mixed, 'bed', NOW)!.n, 40)
    assert.equal(fitType(mixed, 'bedside', NOW)!.n, 40)
  })
})
