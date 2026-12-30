// Every change not settled yet, as one list in the PI changes card (owner, 25 and 29 Dec 2026).
import '@/lib/testing/cssModuleStub'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { PiRevisionView } from './PiRevisionChanges'
import type { NormalizedLine, NormalizedPi } from '@/lib/orders/piEdit'

const line = (over: Partial<NormalizedLine>): NormalizedLine => ({
  id: 'a', name: 'Outdoor Table', code: '', description: '', dimensions: '', material: 'Marble', customization: 'Brass inlay',
  quantity: 1, rate: 30600, total: 30600, photo: 'one', pictures: [], pictureNotes: [], ...over,
})
const before: NormalizedPi = { fields: {}, lines: [line({}), line({ id: 'b' })], grandTotal: 2192145 }
const after: NormalizedPi = { fields: {}, lines: [line({ customization: '', rate: 26800, photo: 'two' }), line({ id: 'b', rate: 100 })], grandTotal: 2147305 }
const codes = new Map([['a', '556-BE0001'], ['b', '556-BE0002']])
const view = (over: Partial<Parameters<typeof PiRevisionView>[0]> = {}) => (
  <PiRevisionView pair={{ before, after, codes }} previous={2} current={4} onOpenFull={() => {}} {...over} />
)

test('each product line is named once, even when two lines share a name', () => {
  const html = renderToStaticMarkup(view())
  assert.deepEqual([...html.matchAll(/<th scope="rowgroup" rowSpan="(\d)"><div class="order-product-code">[^<]+<\/div>Outdoor Table/g)].map(m => m[1]), ['3', '1'])
  assert.match(html, /All changes since V2/)
  // The Order value follows from the lines, so it is the last row, with the difference.
  assert.match(html, /Order value<\/td>[^₹]*₹21,92,145[^₹]*₹21,47,305<small> \(−₹44,840\)<\/small>/)
  assert.match(html, /Open full PI V4 with photos/)
})

test('every product carries its Order code; a missing one is said, and the whole PI has none', () => {
  const shown = (html: string) => [...html.matchAll(/class="order-product-code">([^<]+)</g)].map(m => m[1])
  assert.deepEqual(shown(renderToStaticMarkup(view())), ['556-BE0001', '556-BE0002'])
  const moved = { before, after: { ...after, lines: [after.lines[0], line({ id: 'c', name: 'Bench' })] } }
  assert.deepEqual(shown(renderToStaticMarkup(view({ pair: { ...moved, codes } }))), ['556-BE0001', 'Code given on approval', '556-BE0002'])
  assert.deepEqual(shown(renderToStaticMarkup(view({ pair: { ...moved, codes: new Map() } }))), ['No code recorded', 'Code given on approval', 'No code recorded'])
  assert.deepEqual(shown(renderToStaticMarkup(view({ pair: { ...moved, codes: null } }))), Array(3).fill('Code could not be read'))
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
    before: { fields: {}, lines: [line(was)], grandTotal: 1 }, after: { fields: {}, lines: [line(now)], grandTotal: 1 }, codes })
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

test('while reading, and when it fails, that is said and no value is invented', () => {
  for (const pair of ['loading', 'failed'] as const) {
    const html = renderToStaticMarkup(view({ pair }))
    assert.match(html, pair === 'loading' ? /Reading the changes…/ : /could not be read just now/)
    assert.doesNotMatch(html, /Order value|<table/)
  }
})

test('with V5 waiting on top of V4, one list from V2, and each change says which version it came in with', () => {
  const live = after
  const next: NormalizedPi = { fields: {}, lines: [after.lines[0], line({ id: 'b', rate: 100, customization: 'Umbrella hole' })], grandTotal: 2147305 }
  const html = renderToStaticMarkup(view({ pair: { before, after: next, live, codes }, waiting: 5 }))
  const came = [...html.matchAll(/<td class="what">([^<]+)<\/td>.*?<td class="cameIn">V(\d)<\/td>/g)].map(m => m[1] + ' V' + m[2])
  assert.ok(came.includes('Customization V4') && came.includes('Customization V5') && came.includes('Order value V4'), came.join(', '))
})

test('a waiting version that cannot be read is said; the changes of the one in force stay', () => {
  const html = renderToStaticMarkup(view({ pair: { before, after, unread: true, codes }, waiting: 5 }))
  assert.match(html, /The changes of V5 could not be read just now\. These are V4’s only\./)
  assert.match(html, /<table/)
  assert.doesNotMatch(html, />V5</)
})
