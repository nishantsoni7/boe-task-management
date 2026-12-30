/**
 * THE REVISED PI IN FULL, EARLIER BESIDE CHANGED, rendered.
 *
 * Run:
 *   npx tsx --import ./scripts/testing/screen-source-preload.mjs --test src/components/orders/piFullReview.render.test.tsx
 */

import '@/lib/testing/cssModuleStub'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { diffPi, normalizePi, type NormalizedLine, type NormalizedPi } from '@/lib/orders/piEdit'
import { badPrice, PiFullReview, type PiPricing } from './PiFullReview'

const line = (id: string, name: string, quantity: number, rate: number, over: Partial<NormalizedLine> = {}): NormalizedLine => ({
  id, name, code: `C-${id}`, description: '', dimensions: '84 x 34 in', material: 'Teak legs', customization: '', quantity, rate,
  total: quantity * rate, photo: null, pictures: [], pictureNotes: [], ...over,
})
const pi = (lines: NormalizedLine[], fields: Record<string, string> = {}): NormalizedPi =>
  ({ fields, lines, grandTotal: lines.reduce((t, l) => t + (l.total ?? 0), 0) })

const current = pi([line('a', 'Sofa', 2, 1000), line('b', 'Bed', 1, 500), line('c', 'Lamp', 1, 100)], { client_name: 'Old Co', due_date: '2027-01-20' })
const revised = pi([line('a', 'Sofa', 3, 1000, { material: 'MS legs, powder coated' }), line('b', 'Bed', 1, 500), line('d', 'Chair', 4, 50)], { client_name: 'Old Co', due_date: '2027-01-28' })
const diff = diffPi(current, revised)
const codes = new Map([['a', '556-BE0001'], ['b', '556-BE0002'], ['c', '556-BE0003']])

const render = () => renderToStaticMarkup(
  <PiFullReview current={current} revised={revised} diff={diff} codes={codes} currentLabel="V1" revisedLabel="V2" photoUrls={{}} />,
)

test('the whole PI is on screen, unchanged products included, with the old and new material side by side', () => {
  const html = render()
  assert.match(html, /Bed/, 'an unchanged product is still shown')
  assert.match(html, /84 x 34 in/, 'size is shown')
  assert.match(html, /Teak legs/)
  assert.match(html, /MS legs, powder coated/)
  assert.match(html, /data-card-kind="removed"/)
  assert.match(html, /data-card-kind="added"/)
  assert.match(html, /<th scope="row">Due date<\/th><td>2027-01-20<\/td><td class="now">2027-01-28<\/td>/, 'a changed date is still shown, old beside new')
  assert.doesNotMatch(html, /Client name|Old Co/, 'the client details this revision leaves alone are not repeated')
  assert.doesNotMatch(html, /line-through/)
  assert.doesNotMatch(html, /type="checkbox"|Remark for Sales/, 'no list of ticks beside it')
})

test('the three views are offered', () => {
  const html = render()
  assert.match(html, /Revised PI \(V2\)/)
  assert.match(html, />Changes</)
  assert.match(html, /Current PI \(V1\)/)
})

test('every kind of product change is drawn on its card, since no list repeats it', () => {
  const was = line('a', 'Sofa', 2, 1000, { photo: 'p1', pictures: ['x'], pictureNotes: ['Round edge'], customization: 'Piping' })
  const becomes = line('a', 'Settee', 3, 900, { code: '', dimensions: '90 in', material: 'MS', customization: 'No piping', photo: 'p2', pictures: ['x', 'y'], pictureNotes: ['Round edge', ''] })
  const cards = (after: NormalizedLine) => {
    const [a, b] = [pi([was]), pi([after])]
    const d = diffPi(a, b)
    return { labels: d.changed[0].changes.map(c => c.label), html: renderToStaticMarkup(<PiFullReview current={a} revised={b} diff={d} codes={codes} currentLabel="V1" revisedLabel="V2" photoUrls={{}} />) }
  }
  const all = cards(becomes)
  assert.deepEqual(all.labels, ['Name', 'Code', 'Size', 'Material', 'Customization', 'Quantity', 'Price', 'Line total', 'Customization pictures', 'Photo'])
  const rows = (html: string) => [...html.matchAll(/<th scope="row">([^<]+)<\/th><td>(.*?)<\/td><td class="now">(.*?)<\/td><\/tr>/g)].filter(m => !m[3].includes('class="delta"')).map(m => [m[1], m[2].replace(/<[^>]+>/g, ''), m[3].replace(/<[^>]+>/g, '')])
  assert.deepEqual(rows(all.html), [
    ['Photo', 'Loading photo…', 'Loading photo…'], ['Name', 'Sofa', 'Settee'], ['Code in the PI', 'C-a', '—'], ['Size', '84 x 34 in', '90 in'],
    ['Material', 'Teak legs', 'MS'], ['Customization', 'Piping', 'No piping'], ['Quantity', '2', '3'], ['Price per piece', '₹1,000', '₹900'],
    ['Line total', '₹2,000', '₹2,700'], ['Customization pictures', '1', '2'],
  ])
  assert.doesNotMatch(all.html, /<dt>|>Qty |>Rate /, 'a changed fact is said once')
  const note = cards({ ...was, pictureNotes: ['Square edge'] })
  assert.deepEqual(note.labels, ['Customization picture notes'])
  assert.match(note.html, /Customization picture notes.*reworded or replaced/)
})

test('the decision is pinned to the window, and waits only for the PI and a good price (source check)', () => {
  const src = readFileSync('src/components/orders/PiVersionsPanel.tsx', 'utf8')
  assert.match(src, /data-review-actions style=\{\{ position: 'sticky', bottom: 0/)
  assert.match(src, /disabled=\{busy \|\| pricesBad \|\| \(!content && !unavailable\)\}/)
  assert.match(src, /disabled=\{busy \|\| reason\.trim\(\) === ''\}/, 'sending back still needs comments')
})

test('Edit prices: a box per product on the revised PI only, what Sales sent kept in sight, a bad price said', () => {
  const show = (pricing?: PiPricing) => renderToStaticMarkup(
    <PiFullReview current={current} revised={revised} diff={diff} codes={codes} currentLabel="V1" revisedLabel="V2" photoUrls={{}} pricing={pricing} />)
  const pricing: PiPricing = { editing: false, typed: {}, sent: { a: 1200, b: 500, d: 50 }, onStart: () => {}, onType: () => {}, onReset: () => {} }
  assert.doesNotMatch(show(), /Edit prices/, 'nobody but the approver is offered it')
  assert.match(show(pricing), /Edit prices/)
  const html = show({ ...pricing, editing: true, typed: { a: '1000', b: '0' } })
  assert.equal(html.match(/Price per piece: /g)?.length, 3, 'the removed product has none')
  assert.match(html, /Sales sent ₹1,200/)
  assert.match(html, /Enter a price more than 0/)
  assert.deepEqual([undefined, '', 'abc', '0', '-1', '1,200.50'].map(badPrice), [false, true, true, true, true, false])
})

test('every product carries its Order code, removed ones included; a new one says when it gets its code', () => {
  const shown = (html: string) => [...html.matchAll(/class="order-product-code">([^<]+)</g)].map(m => m[1])
  assert.deepEqual(shown(render()), ['556-BE0001', '556-BE0002', 'Code given on approval', '556-BE0003'])
  assert.match(render(), /Code in the PI: C-a/)
  assert.deepEqual(shown(renderToStaticMarkup(<PiFullReview current={current} revised={current} diff={diffPi(current, current)} codes={null} currentLabel="V1" revisedLabel="V2" photoUrls={{}} />)),
    Array(3).fill('Code could not be read'))
})

test('a product whose only change is who sends the fabric says so on its card, with the cost', () => {
  const after = pi([line('a', 'Sofa', 2, 1000, { clientFabric: { left: 0, was: 33250 } })])
  const before = pi([line('a', 'Sofa', 2, 1000)])
  const html = renderToStaticMarkup(<PiFullReview current={before} revised={after} diff={diffPi(before, after)} codes={codes} currentLabel="V1" revisedLabel="V2" photoUrls={{}} />)
  assert.match(html, /<th scope="row">Fabric<\/th><td>BOE supplies it, ₹33,250<\/td><td class="now">Client sends it, ₹0<\/td>/)
})

test('the calculation: earlier, changed and a difference that adds up; a cost left alone is not listed', () => {
  const made = (c: Record<string, unknown>) => normalizePi({ submission: c, items: [], images: [] })
  const before = made({ gross_product_amount: 1792000, discount_amount: 92000, fabric_responsibility: 'boe', fabric_cost: 64500, packing_cost: 93250, total_before_gst: 1857750, gst_amount: 334395, grand_total: 2192145 })
  const calc = (after: NormalizedPi) => {
    const html = renderToStaticMarkup(<PiFullReview current={before} revised={after} diff={diffPi(before, after)} codes={codes} currentLabel="V2" revisedLabel="V7" photoUrls={{}} />)
    return [...html.matchAll(/<th scope="row">([^<]+)<\/th><td>([^<]*)<\/td><td(?: class="now")?>([^<]*)<\/td><td class="delta">([^<]*)</g)].map(m => m.slice(1))
  }
  const after = { gross_product_amount: 1754000, discount_amount: 92000, fabric_responsibility: 'client', fabric_cost: 0, packing_cost: 93250, total_before_gst: 1755250, gst_amount: 315945, grand_total: 2071195 }
  assert.deepEqual(calc(made(after)), [
    ['Product value before discount', '₹17,92,000', '₹17,54,000', '−₹38,000'],
    ['Fabric', 'Provided by BOE, ₹64,500', 'Provided by the client, ₹0', '−₹64,500'],
    ['Total before GST', '₹18,57,750', '₹17,55,250', '−₹1,02,500'],
    ['GST', '₹3,34,395', '₹3,15,945', '−₹18,450'],
    ['Grand total', '₹21,92,145', '₹20,71,195', '−₹1,20,950'],
  ])
  // A bigger discount brings the total down; a cost that is now only worded adds nothing.
  const other = calc(made({ ...after, discount_amount: 100000, packing_cost: null, packing_cost_text: 'As per actual' }))
  assert.deepEqual(other.filter(r => ['Discount', 'Packing'].includes(r[0])), [
    ['Discount', '−₹92,000', '−₹1,00,000', '−₹8,000'], ['Packing', '₹93,250', 'As per actual', '−₹93,250']])
})
