/**
 * THE PI PRODUCTS GALLERY VIEW, ACTUALLY RENDERED.
 *
 * Run:
 *   npx tsx --test src/components/orders/piProductGallery.render.test.tsx
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { PiGalleryToggle, PiProductGallery, noteLabeller } from './PiProductGallery'
import { PiImageViewer } from './piPreview'
import type { PiViewerItem } from '@/lib/pi/previewView'

const product = (row: number, name: string, quantity = 4) => ({ id: `p${row}`, row, itemSequence: `BE000${row}`, productName: name, quantity })
const thumb = (url?: string) => ({ url, label: 'Open picture' })

describe('the gallery', () => {
  const html = renderToStaticMarkup(
    <PiProductGallery
      products={[product(1, 'Booth Sofa'), product(2, 'Chair', 1)]}
      representativeThumbnail={row => thumb(`https://signed/photo${row}`)}
      customizationThumbnails={row => (row === 1 ? [{ key: 'a', props: thumb('https://signed/c1') }, { key: 'b', props: thumb('https://signed/c2') }] : [])}
    />,
  )

  test('each product gets its photo, then its customization pictures, numbered', () => {
    assert.match(html, /BE0001 · Booth Sofa/)
    assert.match(html, /4 pcs · 2 customization pictures/)
    assert.match(html, /Product photo/)
    assert.match(html, /Customization 1/)
    assert.match(html, /Customization 2/)
    assert.match(html, /https:\/\/signed\/c2/)
  })

  test('a product with none says so, and one piece is singular', () => {
    assert.match(html, /1 pc · no customization pictures/)
    assert.equal(html.split('No customization pictures</div>').length, 2)
  })

  test('a picture that could not be signed is an honest gap, not another product\u2019s photo', () => {
    const gap = renderToStaticMarkup(
      <PiProductGallery products={[product(1, 'Sofa')]} representativeThumbnail={() => thumb(undefined)} customizationThumbnails={() => []} />,
    )
    assert.match(gap, /Picture unavailable/)
  })
})

describe('the toggle', () => {
  test('marks the pressed view', () => {
    const html = renderToStaticMarkup(<PiGalleryToggle mode="gallery" onChange={() => undefined} />)
    assert.match(html, /aria-pressed="false"[^>]*>(?:<svg[\s\S]*?<\/svg>)?List/)
    assert.match(html, /aria-pressed="true"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Gallery/)
  })
})

describe('the viewer strip', () => {
  const item = (i: number): PiViewerItem => ({
    key: `k${i}`, row: 1, role: i === 0 ? 'representative' : 'customization', roleLabel: i === 0 ? 'Representative image' : `Customization image ${i}`,
    sequence: 'BE0001', name: 'Sofa', url: `https://signed/${i}`, label: 'x',
  })
  const nav = { canPrev: false, canNext: true, prevIndex: null, nextIndex: 1, position: '1 of 3' }
  const draw = (siblings?: PiViewerItem[]) => renderToStaticMarkup(
    <PiImageViewer item={item(0)} nav={nav} onClose={() => undefined} onPrev={() => undefined} onNext={() => undefined} siblings={siblings} onPick={() => undefined} />,
  )

  test('shows this product\u2019s pictures and marks the current one', () => {
    const html = draw([item(0), item(1), item(2)])
    assert.match(html, /Pictures of this product/)
    assert.equal(html.split('aria-current="true"').length, 2)
  })

  test('a lone picture has no strip', () => {
    assert.doesNotMatch(draw([item(0)]), /Pictures of this product/)
    assert.doesNotMatch(draw(undefined), /Pictures of this product/)
  })
})

test('both PI pages offer the toggle and the gallery, and pass the strip to the viewer', () => {
  const read = (p: string) => readFileSync(p, 'utf8').replace(/\r/g, '')
  const draft = read('src/app/orders/drafts/[submissionId]/page.tsx')
  const order = read('src/app/orders/[id]/OrderPiSections.tsx')
  const orderPage = read('src/app/orders/[id]/page.tsx')
  for (const src of [draft, order]) {
    assert.match(src, /<PiGalleryToggle /)
    assert.match(src, /<PiProductGallery/)
  }
  for (const src of [draft, orderPage]) assert.match(src, /siblings=\{/)
})

describe('notes', () => {
  const notes = new Map([['p1', ['fabric: Sula 102', null]]])
  test('a note replaces "Customization n" on its tile; no note keeps the label', () => {
    const html = renderToStaticMarkup(
      <PiProductGallery products={[product(1, 'Sofa')]} notes={notes}
        representativeThumbnail={() => thumb('https://signed/p')}
        customizationThumbnails={() => [{ key: 'a', props: thumb('https://signed/1') }, { key: 'b', props: thumb('https://signed/2') }]} />,
    )
    assert.match(html, /fabric: Sula 102/)
    assert.match(html, /Customization 2/)
    assert.doesNotMatch(html, /Customization 1</)
  })

  test('notes that do not line up with the pictures shown are ignored, never put on the wrong picture', () => {
    const html = renderToStaticMarkup(
      <PiProductGallery products={[product(1, 'Sofa')]} notes={notes}
        representativeThumbnail={() => thumb('https://signed/p')}
        customizationThumbnails={() => [{ key: 'a', props: thumb('https://signed/1') }]} />,
    )
    assert.doesNotMatch(html, /Sula/)
  })

  test('the viewer title carries the note', () => {
    const items = [{ key: 'customization-1-0', row: 1, role: 'customization', roleLabel: 'x', sequence: 'BE1', name: 'Sofa', url: 'u', label: 'l' },
      { key: 'customization-1-1', row: 1, role: 'customization', roleLabel: 'x', sequence: 'BE1', name: 'Sofa', url: 'u', label: 'l' }] as PiViewerItem[]
    const label = noteLabeller([{ id: 'p1', row: 1 }], items, notes)
    assert.equal(label(items[0]).name, 'Sofa · fabric: Sula 102')
    assert.equal(label(items[1]).name, 'Sofa')
  })
})
