/**
 * THE REVISED PI IN FULL, WITH EVERY CHANGE TO TICK, rendered.
 *
 * Run:
 *   npx tsx --import ./scripts/testing/screen-source-preload.mjs --test src/components/orders/piFullReview.render.test.tsx
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { diffPi, type NormalizedLine, type NormalizedPi } from '@/lib/orders/piEdit'
import { badPrice, PiFullReview, reviewChanges, sendBackDraft, type PiPricing } from './PiFullReview'

const line = (id: string, name: string, quantity: number, rate: number, over: Partial<NormalizedLine> = {}): NormalizedLine => ({
  id, name, code: `C-${id}`, description: '', dimensions: '84 x 34 in', material: 'Teak legs', customization: '', quantity, rate,
  total: quantity * rate, photo: null, pictures: [], pictureNotes: [], ...over,
})
const pi = (lines: NormalizedLine[], fields: Record<string, string> = {}): NormalizedPi =>
  ({ fields, lines, grandTotal: lines.reduce((t, l) => t + (l.total ?? 0), 0) })

const current = pi([line('a', 'Sofa', 2, 1000), line('b', 'Bed', 1, 500), line('c', 'Lamp', 1, 100)], { client_name: 'Old Co', due_date: '2027-01-20' })
const revised = pi([line('a', 'Sofa', 3, 1000, { material: 'MS legs, powder coated' }), line('b', 'Bed', 1, 500), line('d', 'Chair', 4, 50)], { client_name: 'Old Co', due_date: '2027-01-28' })
const diff = diffPi(current, revised)

const render = (checked: Record<string, boolean> = {}) => renderToStaticMarkup(
  <PiFullReview current={current} revised={revised} diff={diff} revisedLabel="V2" photoUrls={{}} checked={checked} remarks={{}} onCheck={() => {}} onRemark={() => {}} />,
)

test('every change is its own tick item, material and quantity apart, line total left out', () => {
  const titles = reviewChanges(diff).map(c => c.title)
  assert.ok(titles.includes('Sofa: Material'))
  assert.ok(titles.includes('Sofa: Quantity'))
  assert.ok(titles.includes('Due date changed'))
  assert.ok(titles.includes('New product: Chair'))
  assert.ok(titles.includes('Removed: Lamp'))
  assert.ok(!titles.some(t => t.endsWith('Line total')))
})

test('the whole PI is on screen, unchanged products included, with the old and new material painted', () => {
  const html = render()
  assert.match(html, /Bed/, 'an unchanged product is still shown')
  assert.match(html, /84 x 34 in/, 'size is shown')
  assert.match(html, /Teak legs/)
  assert.match(html, /MS legs, powder coated/)
  assert.match(html, /data-card-kind="removed"/)
  assert.match(html, /data-card-kind="added"/)
  assert.match(html, /5 CHANGES · 0 CHECKED/)
})

test('the three views are offered, and ticks move the count', () => {
  const html = render({ 'f:due_date': true })
  assert.match(html, /Revised PI \(V2\)/)
  assert.match(html, /Changes highlighted/)
  assert.match(html, /Current PI \(in force\)/)
  assert.match(html, /5 CHANGES · 1 CHECKED/)
})

test('remarks become the first draft of the send-back comments; empty remarks add nothing', () => {
  const changes = reviewChanges(diff)
  const legs = changes.find(c => c.title === 'Sofa: Material')!
  assert.equal(sendBackDraft(changes, {}), '')
  assert.match(sendBackDraft(changes, { [legs.id]: 'MS legs will not hold this design' }), /Sofa: Material.*MS legs will not hold this design/)
})

test('Pass to Operations is locked until every change is ticked (source check)', () => {
  const src = readFileSync('src/components/orders/PiVersionsPanel.tsx', 'utf8')
  assert.match(src, /const allChecked = changeList\.every\(c => checked\[c\.id\]\)/)
  assert.match(src, /disabled=\{busy \|\| pricesBad \|\| !allChecked\}/)
  assert.match(src, /setReason\(sendBackDraft\(changeList, remarks\)\)/)
})

test('Edit prices: a box per product on the revised PI only, what Sales sent kept in sight, a bad price said', () => {
  const show = (pricing?: PiPricing) => renderToStaticMarkup(
    <PiFullReview current={current} revised={revised} diff={diff} revisedLabel="V2" photoUrls={{}} checked={{}} remarks={{}} onCheck={() => {}} onRemark={() => {}} pricing={pricing} />)
  const pricing: PiPricing = { editing: false, typed: {}, sent: { a: 1200, b: 500, d: 50 }, onStart: () => {}, onType: () => {}, onReset: () => {} }
  assert.doesNotMatch(show(), /Edit prices/, 'nobody but the approver is offered it')
  assert.match(show(pricing), /Edit prices/)
  const html = show({ ...pricing, editing: true, typed: { a: '1000', b: '0' } })
  assert.equal(html.match(/Price per piece: /g)?.length, 3, 'the removed product has none')
  assert.match(html, /Sales sent ₹1,200/)
  assert.match(html, /Enter a price more than 0/)
  assert.deepEqual([undefined, '', 'abc', '0', '-1', '1,200.50'].map(badPrice), [false, true, true, true, true, false])
})
