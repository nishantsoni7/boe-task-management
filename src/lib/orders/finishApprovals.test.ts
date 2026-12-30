import { test } from 'node:test'
import assert from 'node:assert/strict'
import { approvedPages, withOrderCodes, byFinish, clientChooses, clientSheetOf, countsOf, docPages, draftsFromPi, finishError, headingMeans, isProduct, needsStockCheck, onChair, rowForSeq, optionFinish, productStages, roundNo, roundsOf, sameShade, sameSupply, openCount, shortState, stateText, asksSales, where, type ClientItem, type FinishEvent, type FinishItem, type FinishOption, type FinishRead } from './finishApprovals'
import { finishRows } from './finishExcel'
import { nameFromFile } from './standardFinishNames'

const line = (finish: { heading: string; value: string; imagePath?: string | null; source?: string | null }[]) => ({
  itemSequence: 'B1', sheet: null, typed: { finish: finish.map(f => ({ imagePath: null, imageSha256: null, source: null, code: null, supplier: null, ref: null, ...f })) },
}) as never
const item = (o: Partial<FinishItem>): FinishItem => ({ id: 'x', item_sequence: 'B1', material: 'wood', part: 'Full product', options: [], picked: null, state: 'draft', approved_qty: null, ...o }) as FinishItem

test('a PI heading gives a material and a part', () => {
  assert.deepEqual(headingMeans('Seat'), { material: 'fabric', part: 'Seat' })
  assert.deepEqual(headingMeans('Fabric cushion'), { material: 'fabric', part: 'Removable cushion' })
  assert.deepEqual(headingMeans('Wood  finish'), { material: 'wood', part: 'Full product' })
  assert.deepEqual(headingMeans('Marble/Rope'), { material: 'marble', part: 'Full product' })
  assert.deepEqual(headingMeans('Rope colour'), { material: 'rope', part: 'Full product' })
  assert.deepEqual(headingMeans('Cane'), { material: 'wicker', part: 'Full product' })
  assert.equal(headingMeans('Remarks'), null)
})

test('a typed name without a picture is never a choice; pending and NA are left out', () => {
  const [p] = draftsFromPi([line([
    { heading: 'Wood finish', value: 'Walnut' }, { heading: 'Metal finish', value: 'PENDING' }, { heading: 'Marble', value: 'NA' },
    { heading: 'Seat', value: 'Olive', imagePath: 'p.jpg', source: 'client' }])], new Set(['B1']))
  assert.deepEqual(p.items.map(i => [i.material, i.part, i.options.length]), [['wood', 'Full product', 0], ['fabric', 'Seat', 1]])
  assert.equal(p.items[1].options[0].source, 'client')
  assert.deepEqual(draftsFromPi([line([{ heading: 'Seat', value: 'Olive' }])], new Set(['B2'])), [])
})

test('counts say whose turn it is, and name products with nothing chosen', () => {
  const c = countsOf({
    products: ['B1', 'B2', 'B3'].map(seq => ({ seq, name: seq, code: null, qty: 1 })), sheet: { no_finish: ['B3'] } as never,
    items: [item({ state: 'ready' }), item({ state: 'with_client' }), item({ state: 'reopen' }), item({ state: 'approved' })],
  })
  assert.deepEqual([c.sales, c.client, c.ops, c.done, c.ready, c.noneYet.map(p => p.seq)], [1, 1, 1, 1, 1, ['B2']])
})

test('more pieces than approved is checked only for fabric that can run out', () => {
  const approved = (source: 'stock' | 'standard') => item({ state: 'approved', picked: 0, approved_qty: 50, options: [{ source, name: 'x' }] })
  assert.equal(needsStockCheck(approved('stock'), 80), true)
  assert.equal(needsStockCheck(approved('stock'), 50), false)
  assert.equal(needsStockCheck(approved('standard'), 80), false)
})

test('the same shade is one group; a choice of options stays alone', () => {
  const w = [{ source: 'standard' as const, name: 'Walnut', code: 'W1' }]
  const g = byFinish([item({ id: 'a', options: w }), item({ id: 'b', options: w }), item({ id: 'c', options: [...w, ...w] })])
  assert.deepEqual(g.map(x => x.map(i => i.id)), [['a', 'b'], ['c']])
})

test('PDF pages lose no finish, keep a short product whole and split a long one', () => {
  const products = [['A', 3], ['B', 6], ['C', 14]].map(([seq]) => ({ seq: String(seq), name: null, code: null, qty: 1 }))
  const items = [['A', 3], ['B', 6], ['C', 14]].flatMap(([seq, n]) => Array.from({ length: Number(n) }, (_, k) => ({ id: `${seq}${k}`, seq }) as unknown as ClientItem))
  const pages = docPages({ products, items })
  assert.equal(pages.flat().flatMap(b => b.items).length, 23)
  for (const p of pages) assert.ok(p.reduce((n, b) => n + 1 + b.items.length, 0) <= 9)
  assert.equal(pages.flat().filter(b => b.product.seq === 'B').length, 1)
})

test('words', () => {
  assert.equal(where('Chair', 'Seat'), 'Chair, seat'); assert.equal(where('Table', 'Full product'), 'Table')
  assert.equal(finishError('FINISH_PHOTO_NEEDED: Teak needs a photo'), 'Teak needs a photo.')
  assert.match(finishError('boom'), /did not work/)
})

test('a photo file name gives the code and the name', () => {
  assert.deepEqual(nameFromFile('WD-01 Java 25.jpg'), { code: 'WD-01', name: 'Java 25' })
  assert.deepEqual(nameFromFile('pc02_Ivory matt.JPEG'), { code: 'PC02', name: 'Ivory matt' })
  assert.deepEqual(nameFromFile('Java 25.png'), { code: '', name: 'Java 25' })
  assert.deepEqual(nameFromFile('H8N00827A2 Antique Copper.jpg'), { code: 'H8N00827A2', name: 'Antique Copper' })
  assert.deepEqual(nameFromFile('H1C0293CS9 Pure Blue Gloss.jpg'), { code: 'H1C0293CS9', name: 'Pure Blue Gloss' })
  assert.deepEqual(nameFromFile('Java 25 dark.png'), { code: '', name: 'Java 25 dark' })
})

test('the finish type is said in words, and only a standard metal shade or rope goes on a chair', () => {
  const o = (finish?: 'satin' | 'gloss'): FinishOption => ({ source: 'standard', name: 'Black', image_path: 'p', ...(finish ? { finish } : {}) })
  assert.equal(optionFinish({ options: [o('satin')], picked: null }), 'Satin finish')
  assert.equal(optionFinish({ options: [o('satin'), o('gloss')], picked: null }), 'Satin or Gloss finish')
  assert.equal(optionFinish({ options: [o('satin'), o('gloss')], picked: 1 }), 'Gloss finish')
  assert.equal(optionFinish({ options: [o()], picked: null }), '')
  assert.equal(onChair('metal', o()), true); assert.equal(onChair('rope', o()), true); assert.equal(onChair('wood', o()), false); assert.equal(onChair('metal', { ...o(), source: 'custom' }), false)
})

test('a fabric the client will choose and send holds nothing up, and is on the approved copy', () => {
  const steel = item({ id: 'm', material: 'metal', state: 'approved', picked: 0, options: [{ source: 'standard', name: 'Black' }] })
  const read = (fabric: Partial<FinishItem>) => ({
    products: [{ seq: 'B1', name: 'Outdoor Chair', code: 'B003', qty: 20 }], sheet: { no_finish: [] }, order: {}, signatures: [], events: [], complete: true,
    items: [steel, item({ id: 'f', material: 'fabric', ...fabric })],
  }) as unknown as FinishRead
  const sent = read({ client_supplies_at: '2026-12-30' }), open = read({})
  assert.deepEqual([openCount(open), productStages(open, 'B1')], [1, ['none']])
  assert.deepEqual([openCount(sent), productStages(sent, 'B1')], [0, ['approved']])
  assert.equal(stateText(sent.items[1]), 'Client will choose and send it')
  const on = (r: FinishRead) => approvedPages(clientSheetOf(r, 's')).flat().flatMap(b => b.items.map(i => i.id))
  assert.deepEqual([on(open), on(sent)], [['m'], ['m', 'f']])
  assert.equal(clientChooses(item({ material: 'marble', client_supplies_at: '2026-12-30' })), false)
  assert.deepEqual(finishRows(sent)[1], { product: 'Outdoor Chair', code: 'B003', qty: 20, material: 'Fabric', part: 'Full product', finish: 'Not chosen yet', finishCode: '', type: '', from: 'Client is sending this', status: 'Client will choose and send it', on: '', by: '', path: null })
})

test('a product is found by name or code, and by what is still to do on it', () => {
  const shade = [{ source: 'standard' as const, name: 'Walnut', code: 'W1' }]
  const of = (seq: string, state: FinishItem['state'], options: FinishOption[] = shade) => item({ item_sequence: seq, state, options })
  const r = { sheet: { no_finish: ['none needed'] } as never, items: [of('half', 'ready'), of('half', 'draft', []), of('sent', 'approved'), of('sent', 'with_client'), of('done', 'approved'), of('ready', 'ready')] }
  assert.deepEqual(['new', 'half', 'none needed', 'ready', 'sent', 'done'].map(x => productStages(r, x)), [['none'], ['none', 'sales'], ['approved'], ['sales'], ['client'], ['approved']])
  const two = { ...r, items: [of('a', 'with_client'), of('a', 'ready')] }
  assert.deepEqual(productStages(two, 'a'), ['sales', 'client'], 'one product waits for two at once')
  const p = { seq: 'B50', name: 'Garden Bench', code: '539-B050', qty: 1 }
  assert.ok(isProduct(p, ' b050') && isProduct(p, 'garden') && isProduct(p, '') && !isProduct(p, 'stool'))
})

test('the rounds of one choice, newest first, old ones by name only', () => {
  const e = (text: string, who: 'sales' | 'client' = 'sales', data?: object) => ({ item_id: 'x', who, text, at: '2026-12-25T10:00:00Z', name: null, ...(data ? { data } : {}) }) as FinishEvent
  // Stored newest first, as order_finish_read returns them.
  const events = [e('Asked: Is it matt?', 'client', { kind: 'question' }), e('Sent to the client, issue 4', 'sales', { kind: 'sent', options: [{ source: 'standard', name: 'Teak', image_path: 'p' }], terms: 'No change' }), e('Chose Teak'),
    e('Asked for a change: Darker', 'client'), e('Sent to the client, issue 1'), e('Chose Walnut'), { ...e('Sent to the client, issue 1'), item_id: 'other' }]
  const r = roundsOf(events, 'x')
  assert.deepEqual(r.map(x => [x.n, x.name, x.options?.length ?? 0, x.terms]), [[2, 'Teak', 1, 'No change'], [1, 'Walnut', 0, null], [0, '', 0, null]])
  assert.deepEqual(r[1].said.map(x => x.text), ['Asked for a change: Darker', 'Chose Teak']); assert.equal(roundNo(events, 'x'), 2); assert.equal(roundNo([], 'x'), 0)
})

test('a question or a wish is for Sales to answer', () => {
  const i = item({ state: 'with_client', options: [{ source: 'standard', name: 'Walnut' }], question: 'Matt?', answer: null })
  assert.ok(asksSales(i)); assert.equal(shortState(i), 'Asks a question'); assert.equal(shortState({ ...i, answer: 'Yes' }), 'With client')
  assert.ok(asksSales({ ...i, state: 'approved', question: null, wish: 'Olive' })); assert.ok(!asksSales({ ...i, state: 'reopen', question: null, wish: 'Olive' }))
})

test('the same shade elsewhere can go with one request', () => {
  const of = (id: string, name: string, state = 'with_client', client_ok = false) => ({ id, seq: id, material: 'fabric', part: 'Seat', state, client_ok, picked: null, options: [{ source: 'standard', name }] }) as unknown as ClientItem
  const all = [of('a', 'Sand'), of('b', 'Sand'), of('c', 'Clay'), of('d', 'Sand', 'approved'), of('e', 'Sand', 'with_client', true)]
  assert.deepEqual(sameShade(all, [all[0]]).map(i => i.id), ['b'])
})

test('a finish product finds its Order row, and so its picture, whatever the line number looks like', () => {
  const rows = [{ id: 'u1', itemSequence: 'BE0001' }, { id: 'u2', itemSequence: 'A-7' }, { id: 'u3', itemSequence: null }]
  assert.deepEqual(['B001', 'A-7', 'u3', 'B002'].map(s => rowForSeq(rows, s)?.id), ['u1', 'u2', 'u3', undefined])
})

test('the approved copy: a block to a product, materials in one order, room kept for the signature', () => {
  const item = (seq: string, material: ClientItem['material'], state: ClientItem['state'] = 'approved') => ({ id: seq + material, seq, material, state }) as ClientItem
  const products = ['1', '2', '3', '4', '5', '6'].map(seq => ({ seq, name: seq, code: null, qty: 1 }))
  const pages = approvedPages({ products, items: [...products.flatMap(p => [item(p.seq, 'marble'), item(p.seq, 'wood')]), item('1', 'rope', 'with_client')] })
  assert.deepEqual(pages.map(p => p.map(b => b.product.seq)), [['1', '2', '3'], ['4', '5', '6']])
  assert.deepEqual(pages[0][0].items.map(i => i.material), ['wood', 'marble'])
  // A full last page sends the signature to its own.
  assert.deepEqual(approvedPages({ products: products.slice(0, 1), items: Array.from({ length: 8 }, (_, n) => ({ ...item('1', 'wood'), id: String(n) })) }).map(p => p.length), [1, 0])
})

test('a product carries the code its Order gave it, not the PI line number', () => {
  const products = ['B001', 'B002'].map(seq => ({ seq, name: null, code: seq, qty: 1 }))
  assert.deepEqual(withOrderCodes({ number: '0556', products }, { B001: 7 }).products.map(p => p.code), ['556-BE0007', 'BE0002'])
})

test('one "client sends it" answer can cover the same shade on other products', () => {
  const walnut = { source: 'standard' as const, name: 'Walnut', code: 'WD-3' }
  const a = item({ id: 'a', options: [walnut] }), b = item({ id: 'b', options: [walnut] })
  const sent = item({ id: 'c', options: [walnut], client_supplies_at: '2026-12-29T00:00:00Z' })
  assert.deepEqual(sameSupply([a, b, sent], a).map(i => i.id), ['b'])
})
