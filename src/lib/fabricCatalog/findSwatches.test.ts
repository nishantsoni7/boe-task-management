import test from 'node:test'
import assert from 'node:assert/strict'
import { makeImg, random } from './pixels'
import { findSwatches } from './findSwatches'

type Box = [x: number, y: number, w: number, h: number]
/** A page of paper in uneven light, with rows of cut cloth on it. `bridge` is dark dirt joining two of them. */
function card(boxes: Box[], bridge?: Box) {
  const a = makeImg(600, 800, 3), r = random(7)
  const inside = (x: number, y: number, [bx, by, w, h]: Box) => x >= bx && x < bx + w && y >= by && y < by + h
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const light = 0.8 + (0.2 * x) / a.w, on = boxes.some(b => inside(x, y, b)) || (bridge && inside(x, y, bridge)), yarn = (x + y) % 6 < 3 ? 18 : -18
    for (let k = 0; k < 3; k++) a.d[(y * a.w + x) * 3 + k] = light * (on ? [150, 105, 70][k] + yarn : 232) + 4 * r()
  }
  return a
}
const CARD: Box[] = [[60, 80, 220, 130], [310, 80, 220, 130], [60, 250, 470, 130], [60, 420, 220, 130], [310, 420, 220, 130]]
const check = (found: ReturnType<typeof findSwatches>) => {
  assert.equal(found.length, CARD.length)
  found.forEach((q, i) => {
    const [x, y, w, h] = CARD[i]
    q.forEach((p, c) => {
      const right = c === 1 || c === 2, low = c > 1, inX = right ? x + w - p.x : p.x - x, inY = low ? y + h - p.y : p.y - y
      assert.ok(inX > 0 && inX < 12 && inY > 0 && inY < 12, `shade ${i + 1} corner ${c + 1} is ${inX.toFixed(1)}, ${inY.toFixed(1)} inside`)
    })
  })
}

test('every swatch on a card is found, in reading order, just inside its edge', () => check(findSwatches(card(CARD))))
test('two swatches joined by a narrow bridge still come out as two', () => check(findSwatches(card(CARD, [150, 370, 30, 60]))))
