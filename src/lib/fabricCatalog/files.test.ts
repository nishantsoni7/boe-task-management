// Run: npm run test:file -- src/lib/fabricCatalog/files.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { catalogFileName, isFourSided, sideProblem, withSrgbProfile } from './files'
import { findFabric } from './findFabric'
import { makeImg } from './pixels'

test('the file is named after the fabric and the shade', () => {
  assert.equal(catalogFileName('Solara', '024'), 'SOLARA-SHADE-024.jpg')
  assert.equal(catalogFileName(' new  velvet ', 'Shade 7/b'), 'NEW-VELVET-SHADE-7-B.jpg')
  assert.equal(catalogFileName('', 'F18'), 'SHADE-F18.jpg')
})

test('sizes and corners are checked before any work', () => {
  assert.equal(sideProblem(1000), null)
  for (const n of [0, 199, 3001, 1000.5, NaN]) assert.ok(sideProblem(n))
  const [a, b, c, d] = [{ x: 0, y: 0 }, { x: 9, y: 1 }, { x: 8, y: 9 }, { x: 0, y: 8 }]
  assert.ok(isFourSided([a, b, c, d]))
  assert.ok(!isFourSided([a, c, b, d]))
})

test('the JPG gets an sRGB profile once, and still opens', async () => {
  const jpg = new Uint8Array(await sharp({ create: { width: 20, height: 10, channels: 3, background: '#B9472E' } }).jpeg().toBuffer())
  const out = withSrgbProfile(jpg), meta = await sharp(out).metadata()
  assert.deepEqual([meta.width, meta.height, meta.icc?.length], [20, 10, 480])
  assert.equal(withSrgbProfile(out), out)
})

test('fabric on paper is found; a photo full of fabric is taken whole', () => {
  const a = makeImg(200, 160, 3)
  a.d.fill(240)
  for (let y = 40; y < 120; y++) for (let x = 30; x < 170; x++) a.d.fill((x >> 3) % 2 ? 90 : 150, (y * 200 + x) * 3, (y * 200 + x) * 3 + 3)
  const [p, , q] = findFabric(a)
  assert.ok(p.x >= 30 && p.x < 40 && p.y >= 40 && p.y < 48 && q.x < 170 && q.x > 160 && q.y < 120 && q.y > 112, JSON.stringify([p, q]))
  a.d.forEach((_, i) => { a.d[i] = (Math.floor(i / 3) * 7919) % 200 })
  assert.ok(findFabric(a)[0].x < 10)
})
