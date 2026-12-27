import test from 'node:test'
import assert from 'node:assert/strict'
import { grainOf, isTwoShade, paintChair, paintRopeChair, ropeColour, swatchColour, swatchSize } from './chairPreview'

const px = (...c: number[][]) => Uint8ClampedArray.from(c.flatMap(([r, g, b]) => [r, g, b, 255]))
// Two pixels: the first is wall, the second is the chair in full light (sqrt(1 / 2) = 180) without any shine.
const layers = { background: px([90, 90, 90], [0, 0, 0]), light: px([0, 0, 0], [180, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]) }

test('the wall stays, and the lit metal has the colour of the swatch', () => {
  const out = paintChair(layers, { data: px([155, 36, 35]), size: 1 }, 'matt', 2, 1)
  assert.deepEqual([...out.slice(0, 3)], [90, 90, 90])
  for (const [i, want] of [155, 36, 35].entries()) assert.ok(Math.abs(out[4 + i] - want) <= 2, `${out[4 + i]} is not ${want}`)
})

test('the colour is the average of the whole swatch, in light and not in bytes', () => {
  const [r] = swatchColour(px([0, 0, 0], [255, 255, 255]))
  assert.ok(Math.abs(r - 0.5) < 0.001)
})

test('a textured shade keeps its bumps on the metal, a smooth one does not', () => {
  const size = swatchSize('texture'), n = 200
  const speckled = { data: px(...Array.from({ length: size * size }, (_, i) => ((i % size) + Math.floor(i / size)) % 4 < 2 ? [60, 60, 60] : [120, 120, 120])), size }
  // A strip of metal in even light.
  const row = (v: number) => Array.from({ length: n }, () => [v, 0, 0])
  const lit = { background: px(...row(0).map(() => [0, 0, 0])), light: px(...row(180), ...row(0), ...row(0), ...row(0)) }
  const reds = (type: 'texture' | 'matt') => Array.from({ length: n }, (_, x) => paintChair(lit, speckled, type, n, 1)[x * 4])
  const rough = reds('texture')
  assert.ok(Math.max(...rough) - Math.min(...rough) > 40 && Math.min(...rough) > 0, `${Math.min(...rough)} to ${Math.max(...rough)}`)
  assert.equal(new Set(reds('matt')).size, 1)
  const grain = grainOf(speckled.data, 1), hollow = grain[0], bump = grain[2 * 3]
  assert.ok(hollow < 1 && bump > 1)
  assert.equal(swatchSize(null), 48)
})

// Wall, rope in full light and in focus (sqrt(1 / 2) = 180), rope out of focus.
const none = [0, 0, 0], full = [180, 180, 180], all = [255, 255, 255]
const woven = (n: number, focus: number[]) => px([90, 90, 90], ...Array(n).fill(none), ...Array(n + 1).fill(full), none, ...Array(n).fill(all), none, ...Array(n).fill(focus))

test('a plain rope takes its lit plaits, not the gaps, and the wall stays', () => {
  const swatch = px(...Array.from({ length: 100 }, (_, i) => (i < 40 ? [5, 5, 5] : [40, 60, 150])))
  const [r, g, b] = ropeColour(swatch)
  assert.ok(b > 5 * r && b > 5 * g)
  const out = paintRopeChair(woven(1, all), { data: swatch, size: 10 }, false, 2, 1)
  assert.deepEqual([...out.slice(0, 3)], [90, 90, 90])
  for (const [i, want] of [40, 60, 150].entries()) assert.ok(Math.abs(out[4 + i] - want) <= 9, `${out[4 + i]} is not ${want}`)
})

test('only a pure red is calmed', () => {
  const of = (...c: number[]) => ropeColour(px(c))
  assert.ok(of(150, 10, 20)[0] < 0.9 * of(150, 60, 50)[0])
  assert.ok(Math.abs(of(10, 20, 150)[2] - of(60, 50, 150)[2]) < 1e-6)
})

test('a two-shade rope shows both yarns in focus, and mixes them out of focus', () => {
  const size = 16, n = 60, data = px(...Array.from({ length: size * size }, (_, i) => (Math.floor(i / size / 2) % 2 ? [200, 190, 170] : [90, 60, 40])))
  const spread = (focus: number[]) => { const out = paintRopeChair(woven(n, focus), { data, size }, true, n + 1, 1), reds = Array.from({ length: n }, (_, x) => out[(x + 1) * 4]); return Math.max(...reds) - Math.min(...reds) }
  assert.ok(spread(all) > 60, `${spread(all)}`)
  assert.ok(spread(none) < spread(all) / 2, `${spread(none)}`)
})

test('the name says which ropes have two shades', () => {
  for (const name of ['Dark Brown - Ivory', 'Lt. Jute/Silver', 'Olive SF Black']) assert.ok(isTwoShade(name), name)
  for (const name of ['Black', 'True Red BR', 'DS Grey', 'Silver FR', 'Braid Blue']) assert.ok(!isTwoShade(name), name)
})
