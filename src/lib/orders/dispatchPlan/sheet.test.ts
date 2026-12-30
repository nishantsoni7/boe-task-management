import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { checkSheetData, keepMissing, readPendingSheet, sheetGeneratedAt, workState } from './sheet'

// The real sheet's layout (Pending project.xlsx of 4 Dec 2026), cut down.
const SUMMARY = [
  ['Pending projects - value not packed, wood and metal status'],
  ['47 projects · values before GST · generated 4/12/2026, 3:21:51 am'],
  [],
  ['Urgent', 'Project', 'Client', 'Sales Agent', 'Packing', 'Items To Pack', 'Pieces To Pack', 'Value Not Packed (before GST)'],
  ['URGENT', '457', 'Pacific Developement - Lemon Tree', 'ashok kumar', 'Partially packed', 2, 122, 8370584],
  ['', 'R004', 'Vikrant ji', 'Prerna Purohit', 'Packing not started', 1, 1, 4500],
  ['Total', null, null, null, null, null, 123, 8375084],
]
const HEAD = ['Image', 'Item Code', 'Item', 'Ordered', 'Packed', 'To Pack', 'Rate', 'Value To Pack', 'Wood', 'Wood Photo', 'Metal', 'Metal Photo']
const T457 = [
  ['URGENT · 457 · Pacific Developement - Lemon Tree'], ['Partially packed · 44 items · 775 pieces'], [], HEAD,
  ['', '457-BE0001', '[URGENT] Bed Side (DR47-B003)', '208', '135', '73', '6491', '473843', 'Completed', '', 'Not required', ''],
  ['', '457-BE0003', '[URGENT] Study Table (DR47-B005)', '124', '5', '71', '9191', '652561', 'Inhouse aligned, 0 of 49 made', '', 'Jagannath (PO-0342): received 3 of 71', 'View photo'],
]
const TR004 = [['R004 · Vikrant ji'], [], [], HEAD, ['', 'R004-BE0001', 'Two seater', '1', '0', '1', '4500', '4500', 'Not aligned', '', '', '']]

describe('Pending projects sheet', () => {
  it('reads the Summary and the order tabs', () => {
    const r = readPendingSheet({ Summary: SUMMARY, '457 Pacific Developement - L': T457, 'R004 Vikrant ji': TR004 }, ['Summary', '457 Pacific Developement - L', 'R004 Vikrant ji'])
    assert.equal(r.generatedAt, '2026-12-03T21:51:51.000Z')
    assert.deepEqual(r.data.orders.map(o => [o.no, o.agent, o.urgent]), [['457', 'Ashok', true], ['R004', 'Prerna', false]])
    assert.equal(r.data.lines.length, 3)
    assert.deepEqual(r.data.lines[0], { code: '457-BE0001', no: '457', item: 'Bed Side (DR47-B003)', ordered: 208, packed: 135, toPack: 73, rate: 6491, urgent: true, wood: 'Completed', metal: 'Not required' })
    // 124 ordered, 5 packed, 71 to pack: the sheet's own To Pack is kept, and the owner is told.
    assert.equal(r.data.lines[1].toPack, 71)
    assert.ok(r.notes.some(n => n.includes('1 line does not add up')))
    assert.ok(checkSheetData(r.data))
  })

  it('refuses a file that is not the sheet', () => {
    assert.throws(() => readPendingSheet({ Sheet1: [['a']] }, ['Sheet1']), /no Summary tab/)
  })

  it('leaves out a tab that is not in the Summary', () => {
    const r = readPendingSheet({ Summary: SUMMARY, '457 x': T457, '999 Stray': TR004 }, ['Summary', '457 x', '999 Stray'])
    assert.ok(r.notes.some(n => n.includes('999 Stray')))
    assert.deepEqual(r.data.orders.map(o => o.no), ['457'])
  })

  it('refuses an edited copy whose Summary leaves out three or more order tabs', () => {
    const tabs = { Summary: SUMMARY, '457 x': T457, '901 A': TR004, '902 B': TR004, '903 C': TR004 }
    assert.throws(() => readPendingSheet(tabs, Object.keys(tabs)), /edited copy: 3 order tabs \(901, 902, 903\)/)
  })

  it('reads the printed time as India time, pm included', () => {
    assert.equal(sheetGeneratedAt('generated 16/12/2026, 2:05:00 pm'), '2026-12-16T08:35:00.000Z')
    assert.equal(sheetGeneratedAt('no time here'), null)
  })

  it('checks what a browser sends', () => {
    assert.equal(checkSheetData({ orders: [], lines: [] }), null)
    assert.equal(checkSheetData({ orders: [{ no: '1', client: '', agent: '', urgent: false, packing: '' }], lines: [{ code: '1-BE0001', no: '1', item: '', ordered: 1, packed: -1, toPack: 1, rate: 1, urgent: false, wood: '', metal: '' }] }), null)
    const ok = checkSheetData({ orders: [{ no: '1', client: 'A', agent: 'B', urgent: false, packing: '', extra: 'x' }], lines: [{ code: '1-BE0001', no: '1', item: 'x', ordered: 1, packed: 0, toPack: 1, rate: 10.5, urgent: false, wood: '', metal: '', more: 1 }] })
    assert.deepEqual(Object.keys(ok!.orders[0]), ['no', 'client', 'agent', 'urgent', 'packing'])
    assert.equal('more' in ok!.lines[0], false)
  })

  it('says wood and metal in a word', () => {
    assert.equal(workState('Not required').state, 'none')
    assert.equal(workState('Completed').state, 'ready')
    assert.deepEqual(workState('Inhouse aligned, 0 of 49 made'), { state: 'making', say: '0 of 49 made' })
    assert.deepEqual(workState('Jagannath (PO-0342): received 3 of 71'), { state: 'making', say: '3 of 71 received' })
    assert.equal(workState('Not aligned').state, 'not_aligned')
  })
})

describe('a new sheet only updates the orders it lists', () => {
  const order = (no: string) => ({ no, client: '', agent: '', urgent: false, packing: '' })
  const line = (no: string, n: number, toPack: number) => ({ code: `${no}-BE000${n}`, no, item: '', ordered: 10, packed: 10 - toPack, toPack, rate: 1, urgent: false, wood: '', metal: '' })
  const prev = { orders: [order('1'), order('2'), order('3')], lines: [line('1', 1, 5), line('1', 2, 5), line('2', 1, 5), line('3', 1, 5)] }
  const next = { orders: [order('1')], lines: [line('1', 1, 2)] }

  it('keeps every order it does not list, and takes its own items for those it does', () => {
    const r = keepMissing(prev, next)
    assert.deepEqual(r.orders.map(o => o.no), ['1', '2', '3'])
    assert.deepEqual(r.lines.map(l => [l.code, l.toPack]), [['1-BE0001', 2], ['2-BE0001', 5], ['3-BE0001', 5]])
  })

  it('leaves out an order named as fully packed; a first sheet is taken as it is', () => {
    assert.deepEqual(keepMissing(prev, next, new Set(['2'])).orders.map(o => o.no), ['1', '3'])
    assert.deepEqual(keepMissing(null, next), next)
  })
})
