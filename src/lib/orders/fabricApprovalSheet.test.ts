import { test } from 'node:test'
import assert from 'node:assert/strict'
import { approvalSheetFileName, approvalSheetProducts } from './fabricApprovalSheet'
import type { FabricFinishLine, LineValues } from './fabricFinishCost'

const values = (v: Partial<LineValues>): LineValues => ({ fabricMetresPerPiece: null, fabricPricePerMetre: null, packingCostPerPiece: null, packingType: null, finish: [], ...v })
const line = (seq: string, sheet: Partial<LineValues> | null, typed: Partial<LineValues> | null = null): FabricFinishLine => ({
  itemSequence: seq, itemId: `i-${seq}`, productName: `Product ${seq}`, productCode: `C-${seq}`, quantity: 4, sortOrder: 0,
  sheet: sheet ? values(sheet) : null, typed: typed ? values(typed) : null, typedByName: null, typedAt: null,
})

test('each product with a fabric or finish, each entry with its name, code and source in the client’s words; nothing chosen reads as not chosen', () => {
  const out = approvalSheetProducts({ lines: [
    line('B001',
      { finish: [{ heading: 'Fabric Approval', value: 'PENDING', imagePath: null }, { heading: 'Metal Finish', value: 'Black powder coat', imagePath: null }] },
      { finish: [{ heading: 'Seat', value: 'SULA / 114', imagePath: 'p/seat.jpg', source: 'stock', code: '114', ref: 'R:SULA / 114', supplier: null }] }),
    line('B002', { finish: [{ heading: 'Fabric Approval', value: 'PENDING', imagePath: null }] }),
    line('B003', null, { finish: [{ heading: 'Back', value: 'Vienna', imagePath: null, source: 'code', code: 'VN-204', supplier: 'D’Decor' }] }),
  ] })
  assert.deepEqual(out.map(p => p.itemSequence), ['B001', 'B003'], 'a product with nothing chosen is left off')
  const open = (heading: string) => ({ heading, name: null, code: null, from: null, imagePath: null })
  assert.deepEqual(out[0].areas, [
    open('Fabric Approval'),
    { heading: 'Metal Finish', name: 'Black powder coat', code: null, from: null, imagePath: null },
    { heading: 'Seat', name: 'SULA / 114', code: '114', from: 'From BOE stock', imagePath: 'p/seat.jpg' },
    open('Back'),
  ], 'every heading the PI uses, in its order; the ones still open read as not chosen')
  assert.deepEqual(out[1].areas.map(x => x.heading), ['Fabric Approval', 'Metal Finish', 'Seat', 'Back'])
  assert.deepEqual(out[1].areas[3], { heading: 'Back', name: 'Vienna', code: 'D’Decor · VN-204', from: 'Custom catalogue, we order it', imagePath: null })
  assert.ok(!JSON.stringify(out).includes('R:SULA'), 'the stock reference never reaches the sheet')
})

test('the file name says the Order, or that it is a PI draft', () => {
  assert.equal(approvalSheetFileName('612'), 'Fabric approval sheet Order 612')
  assert.equal(approvalSheetFileName(null), 'Fabric approval sheet PI draft')
})

test('nothing chosen anywhere: no product, so the page says to add them first', () => {
  assert.deepEqual(approvalSheetProducts({ lines: [line('B001', { finish: [{ heading: 'Fabric Approval', value: 'PENDING', imagePath: null }] })] }), [])
})

test('a heading the workbook marks NA for a product is left off its sheet; a product with only NA is left off', () => {
  const out = approvalSheetProducts({ lines: [
    line('B001', { finish: [{ heading: 'Fabric Approval', value: 'Tony 115', imagePath: null }, { heading: 'Marble/Rope Approval', value: 'NA', imagePath: null }] }),
    line('B002', { finish: [{ heading: 'Fabric Approval', value: 'n/a', imagePath: null }, { heading: 'Marble/Rope Approval', value: 'NA', imagePath: null }] }),
  ] })
  assert.deepEqual(out.map(p => p.itemSequence), ['B001'])
  assert.deepEqual(out[0].areas.map(a => a.heading), ['Fabric Approval'])
})
