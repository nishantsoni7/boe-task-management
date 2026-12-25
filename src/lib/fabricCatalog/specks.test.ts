import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeCatalogImage } from './engine'
import { type Img } from './pixels'
import { findSpecks } from './specks'
import { photograph, swatches } from './testSwatches'

/** A soft grey-blue dot, a colour the cloth does not have. */
const dot = (a: Img, cx: number, cy: number, r: number): Img => {
  const d = a.d.slice()
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) [60, 95, 85].forEach((v, k) => { d[(y * a.w + x) * 3 + k] = v })
  return { ...a, d }
}

test('a speck is found on plain and on patterned cloth, and clean cloth is left alone', () => {
  for (const name of ['plain', 'diamond']) {
    const clean = swatches[name](), found = findSpecks(dot(clean, 200, 90, 5))
    assert.ok(found.some(s => Math.hypot(s.x - 200, s.y - 90) < 6), `${name}: ${JSON.stringify(found)}`)
    assert.ok(findSpecks(clean).length <= 1, `${name}: ${JSON.stringify(findSpecks(clean))}`)
  }
})

test('a short dull hair is found on patterned cloth', () => {
  const clean = swatches.diamond(), d = clean.d.slice()
  for (let i = 0; i < 10; i++) for (let j = 0; j < 2; j++) [90, 75, 65].forEach((v, k) => { d[((150 + j + (i >> 2)) * clean.w + 120 + i) * 3 + k] = v })
  const found = findSpecks({ ...clean, d })
  assert.ok(found.some(s => Math.hypot(s.x - 125, s.y - 152) < 8), JSON.stringify(found))
})

test('the flowers of a print are not taken for specks', () => {
  assert.deepEqual(findSpecks(swatches.print()), [])
})

test('a speck nobody marked is not copied into the picture, and the note says it was cleaned', () => {
  const { photo, quad } = photograph(dot(swatches.diamond(), 200, 90, 5)), { image, report } = makeCatalogImage({ photo, quad, width: 320, height: 320 })
  let left = 0
  for (let i = 0; i < image.w * image.h; i++) if (image.d[i * 3 + 1] - image.d[i * 3] > 15) left++
  assert.ok(left < 6, `${left} pixels of the speck's colour are left`)
  assert.match(report.notes.join(' '), /cleaned with fabric from the same swatch/)
})
