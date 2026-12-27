/**
 * Fabric Stock, sales view (owner, 20 Dec 2026): one card per fabric, "I need N pieces × m", the filters and the
 * library rate. Run: npm run test:file -- src/lib/inventory/fabricStockView.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { colourDistance, filterStock, groupStock, libraryMatch, libraryRates, lowestPrice, priceInput, metresByRef, needMetres, rateFor, stockCatalogues, stockRef, type StockFilter, type StockItem } from './fabricStock'

let n = 0
const roll = (o: Partial<StockItem>): StockItem => ({
  id: `id${++n}`, erp_id: `e${n}`, code: null, name: null, colour: null, photo_url: null, rate: null, quantity: 0, unit: 'm',
  in_erp: true, last_seen_at: '2026-12-20T00:00:00Z', material: null, received_as: null, colour_family: null, colour_code: null,
  catalogue_name: null, swatch_code: null, ...o,
})
// As the live feed sends them (20 Dec 2026): regular catalogue rolls named "SULA / 114", one-offs named "Fabric · <shade>".
const ROLLS = [
  roll({ code: '1478-1', name: 'SULA / 114', colour: 'Slate grey', quantity: 40, material: 'Leatherette', received_as: 'Regular catalogue', colour_family: 'Grey', colour_code: '#868B86', catalogue_name: 'SULA', swatch_code: '114', photo_url: 'https://x/sula114.jpg' }),
  roll({ code: '1480-1', name: 'SULA / 114', colour: 'Slate grey', quantity: 4, material: 'Leatherette', received_as: 'Regular catalogue', colour_family: 'Grey', catalogue_name: 'SULA', swatch_code: '114' }),
  roll({ code: '1479-1', name: 'SULA / 114', colour: 'Slate grey', quantity: 2, material: 'Leatherette', received_as: 'Regular catalogue', colour_family: 'Grey', catalogue_name: 'SULA', swatch_code: '114' }),
  roll({ code: '1061-1', name: 'Fabric · Olive green', colour: 'Olive green', quantity: 120, material: 'Fabric', received_as: 'Other catalogue', colour_family: 'Green' }),
  roll({ code: '1061-2', name: 'Fabric · Olive green', colour: 'Olive green', quantity: 70, material: 'Fabric', received_as: 'Other catalogue', colour_family: 'Green' }),
  // Same shade name, another entry: a different fabric, so its own card.
  roll({ code: '1099-1', name: 'Fabric · Olive green', colour: 'Olive green', quantity: 9, material: 'Fabric', received_as: 'Other catalogue', colour_family: 'Green' }),
  roll({ code: '1052-1', name: 'Fabric · Charcoal grey', colour: 'Charcoal grey', quantity: 45, material: 'Fabric', received_as: 'Other catalogue', colour_family: 'Grey', colour_code: '#3E3E3E' }),
  roll({ code: '1032-1', name: 'Fabric · Midnight blue', colour: 'Midnight blue', quantity: 150, material: 'Fabric', received_as: 'Other catalogue', colour_family: 'Blue', colour_code: '#272E35' }),
  roll({ code: '1446-1', name: 'OREO / 113', colour: 'Green', quantity: 35, material: 'Leatherette', received_as: 'Regular catalogue', colour_family: 'Green', catalogue_name: 'OREO', swatch_code: '113' }),
]
const ALL: StockFilter = { q: '', material: 'all', stock: 'all', catalogue: null, family: null, need: 0 }
const titles = (f: Partial<StockFilter>) => filterStock(groupStock(ROLLS), { ...ALL, ...f }).shown.map(g => `${g.title} ${g.metres}`)

describe('groupStock', () => {
  it('adds up a regular fabric over its rolls, biggest roll first, keeping the photo and colour', () => {
    const g = groupStock(ROLLS).find(x => x.title === 'SULA / 114')!
    assert.equal(g.metres, 46)
    assert.deepEqual(g.rolls.map(r => r.metres), [40, 4, 2])
    assert.equal(g.photo_url, 'https://x/sula114.jpg')
    assert.equal(g.hex, '#868B86')
    assert.equal(g.regular, true)
  })
  it('keeps one-off rolls of different entries apart, and joins the rolls of one entry', () => {
    const olive = groupStock(ROLLS).filter(x => x.title === 'Olive green').map(x => x.metres).sort((a, b) => b - a)
    assert.deepEqual(olive, [190, 9])
  })
})

describe('needMetres', () => {
  it('is pieces × metres per piece, and 0 until both make sense', () => {
    assert.equal(needMetres('30', '1.5'), 45)
    assert.equal(needMetres('20', '1,2'), 24)
    assert.equal(needMetres('30', ''), 0)
    assert.equal(needMetres('abc', '2'), 0)
    assert.equal(needMetres('-3', '2'), 0)
  })
})

describe('filterStock', () => {
  it('without a need lists the most metres first', () => {
    assert.deepEqual(titles({}), ['Olive green 190', 'Midnight blue 150', 'SULA / 114 46', 'Charcoal grey 45', 'OREO / 113 35', 'Olive green 9'])
  })
  it('with a need shows only fabrics holding at least that much, closest fit first, and counts the rest', () => {
    const r = filterStock(groupStock(ROLLS), { ...ALL, need: 45 })
    assert.deepEqual(r.shown.map(g => g.title), ['Charcoal grey', 'SULA / 114', 'Midnight blue', 'Olive green'])
    assert.equal(r.short, 2)
  })
  it('matches every typed word anywhere on the card: "grey leatherette", a code, a roll id', () => {
    assert.deepEqual(titles({ q: 'grey leatherette' }), ['SULA / 114 46'])
    assert.deepEqual(titles({ q: 'sula 114' }), ['SULA / 114 46'])
    assert.deepEqual(titles({ q: '1099' }), ['Olive green 9'])
    assert.deepEqual(titles({ q: 'velvet' }), [])
  })
  it('filters by type, catalogue and colour family', () => {
    assert.deepEqual(titles({ material: 'Leatherette' }), ['SULA / 114 46', 'OREO / 113 35'])
    assert.deepEqual(titles({ stock: 'regular', catalogue: 'OREO' }), ['OREO / 113 35'])
    assert.deepEqual(titles({ stock: 'all', catalogue: 'OREO', material: 'Leatherette' }), ['SULA / 114 46', 'OREO / 113 35'], 'a catalogue counts only under Regular')
    assert.deepEqual(stockCatalogues(groupStock(ROLLS)), ['OREO', 'SULA'])
  })
  it('a colour brings its near families after the exact ones, closest to the dot first, and marks them', () => {
    const r = filterStock(groupStock(ROLLS), { ...ALL, stock: 'other', family: 'Grey' })
    assert.deepEqual(r.shown.map(g => g.title), ['Charcoal grey', 'Midnight blue'], 'Blue is near Grey; Green is not')
    assert.deepEqual([...r.near].map(k => r.shown.find(g => g.key === k)!.title), ['Midnight blue'])
    assert.deepEqual(titles({ family: 'Grey', stock: 'regular' }), ['SULA / 114 46'])
  })
  it('measures colour closeness as the guide does', () => {
    assert.equal(colourDistance('#8C8C8C', '#8C8C8C'), 0)
    assert.ok(colourDistance('#8C8C8C', '#868B86')! < colourDistance('#8C8C8C', '#3E3E3E')!)
    assert.equal(colourDistance(null, '#8C8C8C'), null)
  })
})

describe('stockRef (what a quotation keeps)', () => {
  it('names a regular fabric by its title and a one-off by its entry, and maps each to its metres now', () => {
    const list = groupStock(ROLLS)
    const byTitle = (t: string) => list.find(g => g.title === t)!
    assert.equal(stockRef(byTitle('SULA / 114')), 'R:SULA / 114')
    assert.equal(stockRef(list.find(g => g.title === 'Olive green' && g.metres === 190)!), 'O:1061')
    assert.equal(metresByRef(list).get('R:SULA / 114'), 46)
    assert.equal(metresByRef(list).get('O:1061'), 190)
  })
})

describe('library rate', () => {
  it('finds the shade of the same catalogue and code, its own rate first', () => {
    const rates = libraryRates([{ id: 'c1', name: 'SULA', rate: 650 }], [{ catalog_id: 'c1', code: '114', own_rate: null }, { catalog_id: 'c1', code: '107', own_rate: 700 }])
    const [sula] = groupStock(ROLLS.slice(0, 1))
    assert.equal(rateFor(sula, rates), 650)
    assert.equal(rateFor({ ...sula, swatch_code: '107' }, rates), 700)
    assert.equal(rateFor(groupStock(ROLLS.slice(3, 4))[0], rates), null)
  })
})

describe('the fabric detail view', () => {
  it('takes its specifications from the library shade of the same catalogue and code', () => {
    const cats = [{ id: 'c1', name: 'Sula ' }], shades = [{ catalog_id: 'c1', code: '114' }]
    const [sula] = groupStock(ROLLS.slice(0, 1))
    assert.equal(libraryMatch(sula, cats, shades)?.shade, shades[0])
    assert.equal(libraryMatch({ ...sula, swatch_code: '999' }, cats, shades), null)
    assert.equal(libraryMatch(groupStock(ROLLS.slice(3, 4))[0], cats, shades), null)
  })
  it('works out the lowest price and refuses a wrong MRP or discount', () => {
    assert.equal(lowestPrice({ mrp: 1000, discount_pct: 20 }), 800)
    assert.equal(lowestPrice({ mrp: 1000, discount_pct: null }), null)
    assert.deepEqual(priceInput('₹1,250', '10%'), { mrp: 1250, discount: 10 })
    assert.deepEqual(priceInput('', ''), { mrp: null, discount: null })
    for (const [m, d] of [['', '10'], ['0', ''], ['12.5', ''], ['100', '91'], ['100', 'x']]) assert.ok('error' in priceInput(m, d), m + '/' + d)
  })
})

describe('what reaches the browser', () => {
  it('reads named fields of the ERP record, never the whole of it (it holds the rack)', () => {
    const lib = readFileSync('src/lib/inventory/fabricStock.ts', 'utf8')
    assert.doesNotMatch(lib, /\.select\([^)]*\braw\b(?!->>)/)
    assert.match(lib, /'material', 'received_as', 'colour_family', 'colour_code', 'catalogue_name', 'swatch_code'/)
  })
})
