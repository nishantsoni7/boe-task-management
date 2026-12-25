// The revised PI's notice (owner, 25 Dec 2026): the buttons in the title row, then
// the reason and the Order value on the left, the changes on the right.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { PiRevisionView } from './PiRevisionChanges'
import { OrderAttentionBar } from '@/app/orders/[id]/OrderWorkspace'
import type { NormalizedLine, NormalizedPi } from '@/lib/orders/piEdit'

const line = (over: Partial<NormalizedLine>): NormalizedLine => ({
  id: 'a', name: 'Outdoor Table', code: '', description: '', dimensions: '', material: 'Marble', customization: 'Brass inlay',
  quantity: 1, rate: 30600, total: 30600, photo: 'one', pictures: [], pictureNotes: [], ...over,
})
const before: NormalizedPi = { fields: {}, lines: [line({}), line({ id: 'b' })], grandTotal: 2192145 }
const after: NormalizedPi = { fields: {}, lines: [line({ customization: '', rate: 26800, photo: 'two' }), line({ id: 'b', rate: 100 })], grandTotal: 2147305 }
const view = (over: Partial<Parameters<typeof PiRevisionView>[0]> = {}) => (
  <PiRevisionView pair={{ before, after }} previous={2} current={4} changedLine="Saksham · 25 Dec 2026" reason="New top." onOpenFull={() => {}} {...over} />
)

test('each product line is named once, even when two lines share a name', () => {
  const html = renderToStaticMarkup(view())
  assert.deepEqual([...html.matchAll(/<th scope="rowgroup" rowSpan="(\d)">Outdoor Table/g)].map(m => m[1]), ['3', '1'])
  assert.match(html, /4 changes from PI V2/)
  assert.match(html, /New top\.<\/p><p class="pi-rev-by">Saksham · 25 Dec 2026/)
  assert.match(html, /₹21,92,145.*₹21,47,305.*−₹44,840 from PI V2/)
  assert.match(html, /Open full PI V4 with photos/)
})

test('a changed photo is drawn old and new once its address is known; until then, and if one is refused, the words stay', () => {
  assert.match(renderToStaticMarkup(view()), /Previous photo<\/td>.*New photo<\/td>/)
  const html = renderToStaticMarkup(view({ photoUrls: { one: 'https://x/one', two: 'https://x/two' } }))
  assert.match(html, /aria-label="View Previous photo \(PI V2\) of Outdoor Table"[^>]*><img src="https:\/\/x\/one"/)
  assert.match(html, /aria-label="View New photo \(PI V4\) of Outdoor Table"[^>]*><img src="https:\/\/x\/two"/)
  assert.equal(html.split('<img').length, 3, 'only the line whose photo changed')
  const half = renderToStaticMarkup(view({ photoUrls: { two: 'https://x/two' } }))
  assert.match(half, /Previous photo<\/td>/)
  assert.equal(half.split('<img').length, 2)
})

test('customization pictures are drawn old and new; the ones that came or went say so, a moved one does not', () => {
  const urls = Object.fromEntries(['p/0-aa.jpg', 'p/1-bb.jpg', 'p/0-bb.jpg', 'p/1-cc.jpg'].map(p => [p, `https://x/${p}`]))
  const pair = (was: Partial<NormalizedLine>, now: Partial<NormalizedLine>) => ({
    before: { fields: {}, lines: [line(was)], grandTotal: 1 }, after: { fields: {}, lines: [line(now)], grandTotal: 1 } })
  const html = renderToStaticMarkup(view({ photoUrls: urls, pair: pair(
    { pictures: ['p/0-aa.jpg', 'p/1-bb.jpg'], pictureNotes: ['', 'Cane back'] }, { pictures: ['p/0-bb.jpg', 'p/1-cc.jpg'], pictureNotes: ['Cane back', ''] }) }))
  assert.equal(html.split('<img').length, 5)
  assert.deepEqual([...html.matchAll(/data-mark="(\w+)"/g)].map(m => m[1]), ['Removed', 'New'])
  assert.match(html, /View Customization picture 2 of 2 \(PI V4\) of Outdoor Table/)
  const notes = renderToStaticMarkup(view({ photoUrls: urls, pair: pair(
    { pictures: ['p/0-aa.jpg', 'p/1-bb.jpg'], pictureNotes: ['Same', ''] }, { pictures: ['p/0-aa.jpg', 'p/1-bb.jpg'], pictureNotes: ['Same', 'Darker'] }) }))
  assert.equal(notes.split('<img').length, 3, 'only the picture whose note changed')
  assert.match(notes, /No note<\/span>.*Darker<\/span>/)
})

test('while reading, and when it fails, the reason still shows and no value is invented', () => {
  for (const pair of ['loading', 'failed'] as const) {
    const html = renderToStaticMarkup(view({ pair, reason: null }))
    assert.match(html, /No reason was given\./)
    assert.doesNotMatch(html, /Order value|<table/)
  }
})

test('the notice draws the buttons in its title row, the changes under it, and only on the review notice', () => {
  const html = renderToStaticMarkup(
    <OrderAttentionBar revision={view()} actions={<button type="button">Withdraw request</button>} items={[
      { key: 'operations_review', label: 'PI V4', tone: 'amber' }, { key: 'overdue', label: 'Overdue', tone: 'red' },
    ]} />,
  )
  assert.ok(html.indexOf('Withdraw request') < html.indexOf('class="pi-rev"'))
  assert.equal(html.split('order-notice--review').length, 2)
  assert.doesNotMatch(renderToStaticMarkup(<OrderAttentionBar items={[{ key: 'operations_review', label: 'PI V1', tone: 'amber' }]} />), /order-notice--review/)
})
