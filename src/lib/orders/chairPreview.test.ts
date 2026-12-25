import test from 'node:test'
import assert from 'node:assert/strict'
import { paintChair, swatchColour } from './chairPreview'

const px = (...c: number[][]) => Uint8ClampedArray.from(c.flatMap(([r, g, b]) => [r, g, b, 255]))
// Two pixels: the first is wall, the second is the chair in full light (sqrt(1 / 2) = 180) without any shine.
const layers = { background: px([90, 90, 90], [0, 0, 0]), light: px([0, 0, 0], [180, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]) }

test('the wall stays, and the lit metal has the colour of the swatch', () => {
  const out = paintChair(layers, px([155, 36, 35]), 'matt', 2, 1)
  assert.deepEqual([...out.slice(0, 3)], [90, 90, 90])
  for (const [i, want] of [155, 36, 35].entries()) assert.ok(Math.abs(out[4 + i] - want) <= 2, `${out[4 + i]} is not ${want}`)
})

test('the colour is the average of the whole swatch, in light and not in bytes', () => {
  const [r] = swatchColour(px([0, 0, 0], [255, 255, 255]))
  assert.ok(Math.abs(r - 0.5) < 0.001)
})
