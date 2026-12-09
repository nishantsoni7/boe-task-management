/**
 * THE CUSTOMIZATION PICTURE STRIP, ACTUALLY RENDERED (Edit PI).
 *
 * Run:
 *   npx tsx --test src/components/orders/piPictureStrip.render.test.tsx
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { PiPictureStrip, fitPictures } from './PiPictureStrip'
import type { PiEditPicture } from '@/lib/orders/piEdit'

const pic = (position: number): PiEditPicture => ({
  storage_path: `submissions/s/images/i/customization/${position}-x.jpg`, sha256: 'x', mime_type: 'image/jpeg', position,
})
const draw = (pictures: PiEditPicture[], uploading = 0) => renderToStaticMarkup(
  <PiPictureStrip productLabel="Product 1" pictures={pictures} urls={Object.fromEntries(pictures.map(p => [p.storage_path, 'https://signed/' + p.position]))}
    uploading={uploading} disabled={false} onChange={() => undefined} onAdd={() => undefined} />,
)

describe('the strip', () => {
  test('with no pictures it says so and offers Add pictures', () => {
    const html = draw([])
    assert.match(html, /0 \/ 8/)
    assert.match(html, /None yet/)
    assert.match(html, /Add customization pictures to Product 1/)
  })

  test('each picture is numbered and has its own Remove button', () => {
    const html = draw([pic(0), pic(4)])
    assert.match(html, /2 \/ 8/)
    assert.match(html, /Remove customization picture 1/)
    assert.match(html, /Remove customization picture 2/)
    assert.match(html, /https:\/\/signed\/4/)
    assert.doesNotMatch(html, /None yet/)
  })

  test('at 8 the Add tile goes and the limit is stated', () => {
    const html = draw(Array.from({ length: 8 }, (_, i) => pic(i)))
    assert.match(html, /8 \/ 8/)
    assert.match(html, /Limit reached \(8\)/)
    assert.doesNotMatch(html, /Add customization pictures/)
  })

  test('uploads in flight count toward the limit', () => {
    const html = draw([pic(0)], 7)
    assert.match(html, /8 \/ 8/)
    assert.match(html, /Uploading…/)
    assert.doesNotMatch(html, /Add customization pictures/)
  })

  test('only as many files as fit are taken, and the rest are counted', () => {
    assert.deepEqual(fitPictures(5, 3, 0), { take: 5, left: 0 })
    assert.deepEqual(fitPictures(5, 6, 0), { take: 2, left: 3 })
    assert.deepEqual(fitPictures(2, 8, 0), { take: 0, left: 2 })
    assert.deepEqual(fitPictures(3, 2, 4), { take: 2, left: 1 })
  })
})
