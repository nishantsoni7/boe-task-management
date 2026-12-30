// The client sends the fabric for some products, and the PI's price follows (owner, 29 Dec 2026). The figures are a real
// Order's: Chair 0.7 m × 50 × ₹950, Outdoor Chair 1.25 m × 20 × ₹1,250. Run: npm run test:file -- src/lib/orders/clientFabric.test.ts

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { fabricEditHref, fabricGapLines, fabricPriceGaps, fabricStatement, parseClientFabric, parseClientFabricRead } from './clientFabric'
import { lineFigures, parseFabricFinishData, sheetCostsForEdit } from './fabricFinishCost'
import {
  buildEditProposal, clientFabricLeft, diffPi, editChangesSomething, editQuantities, editStateFromProposal, initialEditState, normalizePi,
  normalizeProposal, priceEdit, repriceProposal, validateEdit, withClientFabric, withFabricResponsibility, type PiContent, type PiEditState,
} from './piEdit'

const CHAIR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OUTDOOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const item = (id: string, seq: string, name: string, quantity: number, price: number, order: number) => ({
  id, source_row: order + 1, item_sequence: seq, source_product_code: null, product_name: name, quantity, dimensions: null, material: null,
  customization: null, cost_per_piece: price, total_amount: quantity * price, sort_order: order,
})
const pi = (): PiContent => ({
  submission: {
    client_name: 'A client', creation_date: '2026-12-01', due_date: '2027-02-01', fabric_responsibility: 'boe',
    gross_product_amount: 1755250, discount_amount: 0, subtotal_after_discount: 1755250,
    fabric_cost: 64500, fabric_cost_meaning: 'numeric', packing_cost: 0, packing_cost_meaning: 'numeric',
    total_before_gst: 1819750, gst_amount: 327555, grand_total: 2147305,
  } as PiContent['submission'],
  items: [item(CHAIR, 'B002', 'Chair', 50, 25000, 0), item(OUTDOOR, 'B003', 'Outdoor Chair', 20, 25262.5, 1)] as PiContent['items'],
  images: [],
})
const sheet = parseFabricFinishData({
  found: true, items: [{ item_sequence: 'B002', quantity: 50 }, { item_sequence: 'B003', quantity: 20 }],
  lines: [
    { item_sequence: 'B002', sheet: { fabric_metres_per_piece: 0.7, fabric_price_per_metre: 950 } },
    { item_sequence: 'B003', sheet: { fabric_metres_per_piece: 1.25, fabric_price_per_metre: 1250 } },
  ],
})!
const costs = (current: PiContent, s: PiEditState) => {
  const c = sheetCostsForEdit(sheet.lines, editQuantities(s), clientFabricLeft(current, s))
  return { fabric: c.fabric, packing: null, boeFabric: c.boeFabric }
}
const BOTH = [CHAIR, OUTDOOR]
const price = (current: PiContent, s: PiEditState) => priceEdit(current, s, costs(current, s))
const propose = (current: PiContent, s: PiEditState) => buildEditProposal({
  current, state: s, priced: price(current, s), baseVersionId: 'v1', newId: () => CHAIR, fingerprint: () => 'fp',
})
const chairByClient = (left = '') => withClientFabric(initialEditState(pi()), CHAIR, { left }, BOTH)

describe('the client sends one product’s fabric', () => {
  test('its cost comes off the fabric, the total and the GST; the other product keeps its own', () => {
    const { commercial, moneyChanged, client_fabric } = price(pi(), chairByClient())
    assert.deepEqual([commercial.fabric_cost, commercial.total_before_gst, commercial.grand_total], [31250, 1786500, 2108070])
    assert.equal(moneyChanged, true)
    assert.deepEqual(client_fabric, { B002: { was: 33250, left: 0 } })
  })

  test('a part BOE still supplies stays charged', () => {
    assert.equal(price(pi(), chairByClient('10000')).commercial.fabric_cost, 41250)
    assert.match(validateEdit(chairByClient('ten')).map(p => p.message).join(), /fabric cost BOE still charges/)
  })

  test('the change list names the product and both costs, also when undone', () => {
    const v5 = propose(pi(), chairByClient())
    const diff = diffPi(normalizePi(pi()), normalizeProposal(v5))
    assert.equal(editChangesSomething(diff), true)
    assert.deepEqual(diff.changed.map(c => [c.name, c.changes]), [['Chair', [{ label: 'Fabric', before: 'BOE supplies it, ₹33,250', after: 'Client sends it, ₹0' }]]])
    const back = diffPi(normalizeProposal(v5), normalizePi(pi()))
    assert.deepEqual(back.changed[0].changes, [{ label: 'Fabric', before: 'Client sends it, ₹0', after: 'BOE supplies it, ₹33,250' }])
  })

  test('adding to the waiting PI keeps it, and BOE supplying again puts the cost back', () => {
    const state = editStateFromProposal(pi(), propose(pi(), chairByClient()))
    assert.equal(price(pi(), state).commercial.fabric_cost, 31250)
    assert.equal(price(pi(), withClientFabric(state, CHAIR, null, BOTH)).commercial.grand_total, 2147305)
  })

  test('once approved, the next edit starts with it and changes nothing by itself', () => {
    const inForce = pi()
    Object.assign(inForce.submission, { fabric_cost: 31250, total_before_gst: 1786500, gst_amount: 321570, grand_total: 2108070 })
    inForce.clientFabric = { B002: { was: 33250, left: 0 } }
    const s = initialEditState(inForce)
    assert.equal(price(inForce, s).moneyChanged, false)
    assert.deepEqual(propose(inForce, s).client_fabric, inForce.clientFabric)
    // An edit saved before the answer existed says what the PI in force says.
    const old = { ...s, items: s.items.map(({ client_fabric: _, ...i }) => i) }
    assert.equal(price(inForce, old).commercial.fabric_cost, 31250)
  })

  test('the approver’s own prices keep it', () => {
    const { proposal } = repriceProposal(propose(pi(), chairByClient()), { [CHAIR]: 26000 })
    assert.equal((proposal.payload.commercial as { fabric_cost: number }).fabric_cost, 31250)
    assert.deepEqual(proposal.client_fabric, { B002: { was: 33250, left: 0 } })
  })

  test('a removed product leaves nothing behind', () => {
    const s = chairByClient()
    s.items[0] = { ...s.items[0], removed: true }
    assert.equal(propose(pi(), s).client_fabric, undefined)
  })
})

describe('the whole PI’s answer follows the products', () => {
  test('all of them: the client provides the fabric; one back: BOE again', () => {
    const all = withClientFabric(chairByClient(), OUTDOOR, { left: '' }, BOTH)
    assert.equal(all.terms.fabric_responsibility, 'client')
    assert.equal(price(pi(), all).commercial.fabric_cost, 0)
    const back = withClientFabric(all, CHAIR, null, BOTH)
    assert.equal(back.terms.fabric_responsibility, 'boe')
    assert.equal(price(pi(), back).commercial.fabric_cost, 33250)
  })

  test('answered for the whole PI, each product’s own cost goes too', () => {
    const first = initialEditState(pi())
    const s = withFabricResponsibility(first, 'client', first, BOTH)
    assert.equal(price(pi(), s).commercial.fabric_cost, 0)
    assert.deepEqual(Object.keys(price(pi(), s).client_fabric), ['B002', 'B003'])
    assert.equal(price(pi(), withFabricResponsibility(s, 'boe', first, BOTH)).commercial.fabric_cost, 64500)
  })
})

describe('the product’s own fabric cost', () => {
  test('0 on the cost sheet, with its metres kept', () => {
    const data = parseFabricFinishData({
      found: true, items: [{ item_sequence: 'B002', quantity: 50 }], client_fabric: { B002: { was: 33250, left: 0 } },
      lines: [{ item_sequence: 'B002', sheet: { fabric_metres_per_piece: 0.7, fabric_price_per_metre: 950 } }],
    })!
    const f = lineFigures(data.lines[0])
    assert.equal(f.fabricAmount, 0)
    assert.ok(Math.abs(f.metres! - 35) < 0.001)
  })
})

describe('until the PI agrees with the approvals, the Order says so', () => {
  const read = (over: Record<string, unknown> = {}) => parseClientFabricRead({
    in_force: null, waiting: null, all_client: false, pi_fabric_cost: 64500,
    products: [{ seq: 'B002', name: 'Chair', marked: true, has_fabric: true, cost: 33250 }, { seq: 'B003', name: 'Outdoor Chair', marked: false, has_fabric: false, cost: 31250 }], ...over,
  })
  const rs = (n: number) => `₹${n}`

  test('marked but still charged', () => {
    const gaps = fabricPriceGaps(read())
    assert.deepEqual(fabricGapLines(gaps, rs), ['The client sends the fabric for Chair. The PI still charges ₹33250 for it.'])
    assert.equal(fabricEditHref('o1', gaps), '/orders/o1/edit-pi?clientFabric=B002')
  })
  test('quiet once the PI in force, or the one that waits, says it', () => {
    const said = { B002: { was: 33250, left: 0 } }
    assert.deepEqual(fabricGapLines(fabricPriceGaps(read({ in_force: said })), rs), [])
    assert.deepEqual(fabricGapLines(fabricPriceGaps(read({ waiting: { version: 6, client_fabric: said, all_client: false } })), rs), [])
    // The version that waits takes it back: asked again.
    assert.equal(fabricPriceGaps(read({ in_force: said, waiting: { version: 7, client_fabric: null, all_client: false } })).remove.length, 1)
    assert.deepEqual(fabricGapLines(fabricPriceGaps(read({ all_client: true })), rs), [])
  })
  test('the mark taken off again asks for the cost back; a product with no fabric chosen asks nothing', () => {
    const unmarked = [{ seq: 'B002', name: 'Chair', marked: false, has_fabric: true, cost: 33250 }]
    const gaps = fabricPriceGaps(read({ in_force: { B002: { was: 33250, left: 0 }, B003: { was: 31250, left: 0 } }, products: [...unmarked, read()!.products[1]] }))
    assert.deepEqual([gaps.remove, gaps.restore.map(g => g.seq)], [[], ['B002']])
    assert.equal(fabricEditHref('o1', gaps), '/orders/o1/edit-pi?boeFabric=B002')
  })
  test('nothing is read from what is not there', () => {
    assert.equal(parseClientFabricRead(null), null)
    assert.deepEqual(fabricPriceGaps(null), { remove: [], restore: [] })
    assert.deepEqual(parseClientFabric({ B1: null, B2: { left: -1 }, B3: { left: 5 } }), { B3: { was: null, left: 5 } })
  })
})

test('the client’s PI names the products whose fabric they send', () => {
  const items = [{ seq: 'B002', name: 'Chair' }, { seq: 'B003', name: 'Outdoor Chair' }]
  assert.equal(fabricStatement('boe', { B002: { was: 33250, left: 0 } }, items), 'Fabric for Chair will be sent by the client. All other fabric will be provided by BOE.')
  assert.equal(fabricStatement('boe', {}, items), 'Fabric will be provided by BOE.')
})
