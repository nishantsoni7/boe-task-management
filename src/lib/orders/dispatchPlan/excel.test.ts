import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ExcelJS from 'exceljs'
import type { SheetData } from './sheet'
import { buildCatalogue, move, newState, normalise, setPieces, windowOf } from './model'
import { buildPlanWorkbook, planRows } from './excel'

const line = (no: string, n: number, toPack: number, rate: number) => ({
  code: `${no}-BE000${n}`, no, item: `Item ${n}`, ordered: toPack, packed: 0, toPack, rate, urgent: false, wood: 'Completed', metal: 'Not required',
})
const SHEET: SheetData = {
  orders: [
    { no: '525', client: 'Toit', agent: 'Mohit', urgent: true, packing: '' },
    { no: '534', client: 'Mahantesh', agent: 'Saksham', urgent: false, packing: '' },
    { no: '351', client: 'SAR RIO - BLOCK A', agent: 'Ashok', urgent: false, packing: '' },
  ],
  lines: [line('525', 1, 10, 100_000), line('534', 1, 5, 100_000), line('534', 2, 5, 100_000), line('351', 1, 2, 100_000)],
}

const setup = () => {
  const cat = buildCatalogue(SHEET, null, {})
  const s = normalise(newState('2026-12', '2026-12-01T00:00:00.000Z'), '2026-12-19')
  const ms = windowOf(s)
  s.months['2027-01'].target = 1_500_000
  move(s, cat, ms, '525', 'w', '1p')
  move(s, cat, ms, '534', 'w', '1p')
  setPieces(s, cat, ms, '534', 1, { '534-BE0002': 0 })
  move(s, cat, ms, '351', 'w', '1b')
  s.months['2027-01'].dates = { '525': '2027-01-08' }
  return { cat, s, ms }
}

describe('Dispatch plan Excel (19 Dec)', () => {
  it('rows follow the priority, mark the target crossing, full or partial, and the buffer', () => {
    const { cat, s, ms } = setup()
    const { list, buffer } = planRows({ s, cat, ms, i: 1 })
    assert.deepEqual(list.map(r => [r.rank, r.no, r.scope, r.items, r.value, r.total, r.over, r.date, r.urgent]), [
      ['1', '525', 'Full', '1 of 1', 1_000_000, 1_000_000, false, '2027-01-08', true],
      ['2', '534', 'Partial', '1 of 2', 500_000, 1_000_000, false, null, false],
    ])
    assert.deepEqual(buffer.map(r => [r.rank, r.no, r.value]), [['B1', '351', 200_000]])
    s.months['2027-01'].target = 1_200_000
    assert.deepEqual(planRows({ s, cat, ms, i: 1 }).list.map(r => r.over), [false, true], 'the order that crosses the target and those below')
  })

  it('the workbook opens with both sheets, the header frozen, rupees and dates as numbers', async () => {
    const { cat, s, ms } = setup()
    s.months['2027-01'].target = 1_200_000
    const bytes = await buildPlanWorkbook({ s, cat, ms, i: 1, status: 'Draft, not shared', sheet: 'Packing sheet of 16 Dec, 5:10 pm', at: new Date('2026-12-19T10:30:00Z') })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(bytes.buffer as ArrayBuffer)
    assert.deepEqual(wb.worksheets.map(w => w.name), ['January plan', 'Items'])
    const ws = wb.getWorksheet('January plan')!
    assert.equal(ws.getCell('A1').value, 'BOE · Dispatch plan, January 2027')
    assert.match(String(ws.getCell('A3').value), /Target ₹12,00,000 .*Planned ₹15,00,000 .*Over the target ₹3,00,000/)
    assert.equal(ws.getCell('C5').value, 'Client')
    assert.equal(ws.views[0].state, 'frozen')
    assert.deepEqual([ws.getCell('B6').value, ws.getCell('H6').value, ws.getCell('K6').value], ['525', 1_000_000, 'Urgent'])
    assert.ok(ws.getCell('E6').value instanceof Date)
    assert.match(String(ws.getCell('A7').value), /reached inside order 534/)
    assert.deepEqual([ws.getCell('B8').value, ws.getCell('F8').value], ['534', 'Partial'])
    assert.match(String(ws.getCell('A9').value), /^Total, 2 orders/)
    assert.equal(ws.getCell('H9').value, 1_500_000)
    assert.match(String(ws.getCell('A11').value), /^Buffer for February/)
    assert.equal(ws.getCell('B13').value, '351')
    const it2 = wb.getWorksheet('Items')!
    assert.deepEqual([it2.getCell('B4').value, it2.getCell('D4').value, it2.getCell('F4').value], ['525', '525-BE0001', 10])
    assert.deepEqual([it2.getCell('B5').value, it2.getCell('D5').value], ['534', '534-BE0001'])
    assert.equal(it2.getCell('B6').value, '351')
  })
})
