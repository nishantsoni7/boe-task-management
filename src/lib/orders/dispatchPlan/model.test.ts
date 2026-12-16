import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SheetData } from './sheet'
import {
  addMonths, agentOf, buildCatalogue, closeMonth, decideList, draftOf, leftOf, logChanges, money, monthEnded, monthTotals, move, newState, normalise,
  fairShare, problems, reorder, setPieces, shareMonth, sharedView, suggest, sumsOf, sync, trackOf, windowOf,
  type Catalogue, type PlanState, type Sales,
} from './model'

const line = (no: string, n: number, toPack: number, rate: number, extra: Partial<SheetData['lines'][number]> = {}) => ({
  code: `${no}-BE000${n}`, no, item: `Item ${n}`, ordered: toPack, packed: 0, toPack, rate, urgent: false, wood: 'Completed', metal: 'Not required', ...extra,
})

const SHEET: SheetData = {
  orders: [
    { no: '457', client: 'Lemon Tree', agent: 'Ashok', urgent: true, packing: 'Partially packed' },
    { no: '509', client: 'Parth Patel', agent: 'Saksham', urgent: false, packing: '' },
    { no: '528', client: 'Surya Residency', agent: 'Shravi', urgent: false, packing: '' },
    { no: 'R004', client: 'Vikrant ji', agent: 'Prerna', urgent: false, packing: '' },
  ],
  lines: [
    line('457', 1, 10, 1000), line('457', 2, 4, 5000, { wood: 'Not aligned' }),
    line('509', 1, 6, 2000), line('509', 2, 3, 3000),
    line('528', 1, 5, 4000),
    line('R004', 1, 2, 4500),
  ],
}

/** The catalogue from a sheet with `packed` pieces packed so far, counted from `since` (packed at the month's start). */
const catWith = (packed: Record<string, number> = {}, since: Record<string, number> = {}): Catalogue => {
  const sheet = { ...SHEET, lines: SHEET.lines.map(l => ({ ...l, packed: l.packed + (packed[l.code] ?? 0), toPack: l.toPack - (packed[l.code] ?? 0) })) }
  return buildCatalogue(sheet, null, Object.fromEntries(SHEET.lines.map(l => [l.code, l.packed + (since[l.code] ?? 0)])))
}

const setup = (packed: Record<string, number> = {}) => {
  const cat = catWith(packed)
  const s: PlanState = normalise(newState('2026-12', '2026-12-01T00:00:00.000Z'), '2026-12-16')
  const ms = windowOf(s)
  return { cat, s, ms }
}

describe('Dispatch plan rules', () => {
  it('months roll over the year end', () => {
    assert.equal(addMonths('2026-12', 1), '2027-01')
    assert.equal(addMonths('2026-12', 2), '2027-02')
    assert.deepEqual(windowOf(newState('2026-12', null)), ['2026-12', '2027-01', '2027-02'])
  })

  it('a whole order goes into December and out again', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '457', 'w', '0p')
    assert.deepEqual(s.months['2026-12'].pr, ['457'])
    assert.equal(sumsOf(s, ms, cat.get('457')!, 0).p, 10 * 1000 + 4 * 5000)
    assert.deepEqual(problems(s, cat, ms), [])
    move(s, cat, ms, '457', '0p', 'w')
    assert.deepEqual(s.months['2026-12'].pr, [])
    assert.equal(sumsOf(s, ms, cat.get('457')!, 0).rest, 30000)
    assert.deepEqual(problems(s, cat, ms), [])
  })

  it('a December buffer order is also in January, and counted once', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '528', 'w', '0b')
    assert.deepEqual(s.months['2026-12'].bu, ['528'])
    assert.deepEqual(s.months['2027-01'].pr, ['528'])
    assert.equal(monthTotals(s, cat, ms, 0).planned, 0)
    assert.equal(monthTotals(s, cat, ms, 0).buffer, 20000)
    assert.equal(monthTotals(s, cat, ms, 1).planned, 20000)
    assert.equal(sumsOf(s, ms, cat.get('528')!, 0).rest, 0)
    // Doing it in December takes it out of January.
    move(s, cat, ms, '528', '0b', '0p')
    assert.deepEqual(s.months['2026-12'].pr, ['528'])
    assert.deepEqual(s.months['2026-12'].bu, [])
    assert.deepEqual(s.months['2027-01'].pr, [])
    assert.deepEqual(problems(s, cat, ms), [])
  })

  it('taking an order out of January also takes it out of December\'s buffer', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '528', 'w', '0b')
    move(s, cat, ms, '528', '1p', 'w')
    assert.deepEqual(s.months['2026-12'].bu, [])
    assert.deepEqual(s.months['2027-01'].pr, [])
    assert.deepEqual(problems(s, cat, ms), [])
  })

  it('part of an order: chosen items only', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '509', 'w', '0p', ['509-BE0001'])
    move(s, cat, ms, '509', 'w', '1p')
    assert.equal(sumsOf(s, ms, cat.get('509')!, 0).p, 12000)
    assert.equal(sumsOf(s, ms, cat.get('509')!, 1).p, 9000)
    setPieces(s, cat, ms, '509', 0, { '509-BE0001': 99 })
    // Never more than is left: January keeps its pieces, December gets nothing extra.
    assert.equal(s.months['2026-12'].alloc['509'].p['509-BE0001'], 6)
    assert.deepEqual(problems(s, cat, ms), [])
  })

  it('pieces packed this month stay in December', () => {
    const { cat, s, ms } = setup({ '457-BE0001': 4 })
    move(s, cat, ms, '457', 'w', '0p')
    assert.equal(sumsOf(s, ms, cat.get('457')!, 0).done, 4000)
    move(s, cat, ms, '457', '0p', '1p')
    assert.equal(s.months['2026-12'].alloc['457'].p['457-BE0001'], 4)
    assert.equal(s.months['2027-01'].alloc['457'].p['457-BE0001'], 6)
    assert.deepEqual(problems(s, cat, ms), [])
  })

  it('an order the newest sheet no longer lists counts as packed', () => {
    const start = Object.fromEntries(SHEET.lines.map(l => [l.code, 0]))
    const gone: SheetData = { orders: [SHEET.orders[3]], lines: [SHEET.lines[5]] }
    const current: SheetData = { orders: SHEET.orders.slice(0, 3), lines: SHEET.lines.slice(0, 5) }
    const cat = buildCatalogue(current, gone, start)
    const r = cat.get('R004')!
    assert.equal(r.gone, true)
    assert.equal(r.lines[0].k, 2)
    assert.equal(r.lines[0].toPack, 0)
  })

  it('reorder and the promise goes first', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '457', 'w', '0p')
    move(s, cat, ms, '509', 'w', '0p')
    reorder(s, ms, '0p', '509', '457')
    assert.deepEqual(s.months['2026-12'].pr, ['509', '457'])
    s.promises['528'] = { codes: ['528-BE0001'], by: '2026-12-20', who: 'Shravi', note: '', at: '', noted: '' }
    assert.equal(decideList(s, cat, ms)[0].id, '528')
    move(s, cat, ms, '528', 'w', '0p')
    assert.equal(s.months['2026-12'].pr[0], '528')
    assert.deepEqual(decideList(s, cat, ms), [])
  })

  it('a shared month logs changes, and viewers see the shared copy', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '457', 'w', '0p')
    shareMonth(s, ms, 0, '2026-12-16T10:00:00Z', 'Nishant')
    const before = draftOf(s)
    move(s, cat, ms, '509', 'w', '0p')
    logChanges(before, s, ms, '509 is number 2 in December', '2026-12-16T11:00:00Z', 'Nishant')
    assert.equal(s.months['2026-12'].log.length, 1)
    assert.deepEqual(sharedView(s.months['2026-12']).pr, ['457'])
    // Taking a shared order out puts it in Decide first.
    move(s, cat, ms, '457', '0p', 'w')
    assert.equal(decideList(s, cat, ms).find(d => d.id === '457')?.kind, 'took')
  })

  it('a suggested list fits the room, whole orders, decide-first then urgent', () => {
    const { cat, s, ms } = setup()
    s.months['2026-12'].target = 40000
    s.promises['R004'] = { codes: ['R004-BE0001'], by: '2026-12-20', who: 'Prerna', note: '', at: '', noted: '' }
    const picks = suggest(s, cat, ms, 0)
    assert.equal(picks[0], 'R004')
    assert.equal(picks[1], '457')
    const total = picks.reduce((t, id) => t + sumsOf(s, ms, cat.get(id)!, 0).rest, 0)
    assert.ok(total <= 40000)
  })

  it('a random walk of moves never breaks a rule', () => {
    const { cat, s, ms } = setup({ '457-BE0001': 3 })
    const lanes = ['w', '0p', '0b', '1p', '1b'] as const
    let seed = 7
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
    const ids = [...cat.keys()]
    for (let i = 0; i < 400; i++) {
      const id = ids[rnd(ids.length)], a = lanes[rnd(5)], b = lanes[rnd(5)]
      move(s, cat, ms, id, a, b, rnd(3) === 0 ? [cat.get(id)!.lines[0].code] : undefined)
      assert.deepEqual(problems(s, cat, ms), [], `after move ${i}: ${id} ${a}→${b}`)
    }
    sync(s, cat, ms)
    assert.deepEqual(problems(s, cat, ms), [])
  })

  it('Track: packed pieces fill the list first, then the buffer; the rest are outside the plan', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '457', 'w', '0p')
    move(s, cat, ms, '509', 'w', '0p')
    move(s, cat, ms, '528', 'w', '0b')
    // A newer sheet: the plan is not re-synced, as on the page.
    const t = trackOf(s, catWith({ '457-BE0001': 4, '509-BE0001': 6, '528-BE0001': 2, 'R004-BE0001': 1 }), ms)
    assert.deepEqual(t.list, [
      { id: '457', planned: 30000, packed: 4000, items: 2, itemsDone: 0, notAligned: 1 },
      { id: '509', planned: 21000, packed: 12000, items: 2, itemsDone: 1, notAligned: 0 },
    ])
    assert.deepEqual(t.buffer, [{ id: '528', planned: 20000, packed: 8000, items: 1, itemsDone: 0, notAligned: 0 }])
    assert.equal(t.planned, 51000)
    assert.equal(t.packed, 16000)
    assert.equal(t.bufferPacked, 8000)
    assert.equal(t.outside, 4500)
  })

  it('Close month: carried orders lead January with the reason; the rest are asked about again', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '457', 'w', '0p')
    move(s, cat, ms, '509', 'w', '0p')
    move(s, cat, ms, '528', 'w', '0b')
    move(s, cat, ms, 'R004', 'w', '1p')
    shareMonth(s, ms, 1, '2026-12-20T10:00:00Z', 'Nishant')
    const packed = { '457-BE0001': 4, '509-BE0001': 6 }
    const cat2 = catWith(packed)
    assert.deepEqual(leftOf(s, cat2, ms).map(x => [x.id, x.value]), [['457', 26000], ['509', 9000]])
    assert.equal(monthEnded(s, '2026-12-31'), false)
    assert.equal(monthEnded(s, '2027-01-02'), true)

    closeMonth(s, cat2, ms, { '457': 'Material not ready' }, '2027-01-02T05:00:00.000Z', 'Nishant')
    assert.equal(s.open, '2027-01')
    assert.equal(s.openedAt, '2027-01-02T05:00:00.000Z')
    assert.deepEqual(s.months['2027-01'].pr, ['457', '528', 'R004'])
    assert.equal(s.months['2027-01'].from['457'], 'Dec, material not ready')
    assert.equal(s.months['2027-01'].log.length, 1)
    assert.deepEqual(s.took['509'], { from: '2026-12', at: '2027-01-02T05:00:00.000Z' })
    assert.deepEqual(s.months['2026-12'].closed, { at: '2027-01-02T05:00:00.000Z', by: 'Nishant', planned: 51000, packed: 16000, carried: 1, back: 1 })
    assert.ok(s.months['2027-03'])

    // Read again: packing now counts from the close, so December's packed pieces are gone from the count.
    const cat3 = catWith(packed, packed), ms2 = windowOf(s)
    sync(s, cat3, ms2)
    assert.deepEqual(problems(s, cat3, ms2), [])
    assert.equal(sumsOf(s, ms2, cat3.get('457')!, 0).p, 26000)
    assert.equal(monthTotals(s, cat3, ms2, 0).planned, 26000 + 20000 + 9000)
    assert.deepEqual(decideList(s, cat3, ms2).map(d => [d.id, d.kind, d.value]), [['509', 'took', 9000]])
  })

  it('money in lakh and crore', () => {
    assert.equal(money(17_500_000), '₹1.75 Cr')
    assert.equal(money(8_370_584), '₹83.7 L')
    assert.equal(money(-2_610_000), '−₹26.1 L')
    assert.equal(money(4500), '₹4,500')
  })
  it('fair share: the target as the same percent of everyone\'s sales, whole orders only', () => {
    const { cat, s, ms } = setup()
    s.months['2026-12'].target = 50000
    const sales: Sales = {
      from: '2026-10-01', to: '2026-11-30', unassigned: { value: 0, orders: 0 }, noValue: 0,
      people: [{ name: 'ashok KUMAR', value: 600000, orders: 3 }, { name: 'Saksham Bhardwaj', value: 300000, orders: 2 }, { name: 'Shravi Sharma', value: 100000, orders: 1 }],
    }
    assert.equal(agentOf('ashok KUMAR'), 'Ashok')
    // Nothing planned: whoever is furthest below goes first; 509 (21000) no longer fits after 457, 528 (20000) does.
    assert.deepEqual(suggest(s, cat, ms, 0, sales), ['457', '528'])
    move(s, cat, ms, '457', 'w', '0p')
    move(s, cat, ms, '528', 'w', '0p')
    const F = fairShare(s, cat, ms, 0, sales)
    assert.equal(F.rate, 0.05)
    assert.equal(F.planned, 50000)
    const by = Object.fromEntries(F.rows.map(r => [r.agent, r]))
    assert.deepEqual(F.rows.map(r => r.agent), ['Ashok', 'Saksham', 'Shravi'])
    assert.equal(by.Ashok.fair, 30000)
    assert.equal(by.Ashok.status, 'fair')
    assert.equal(by.Saksham.status, 'short')
    assert.deepEqual(by.Saksham.add, { id: '509', value: 21000 })
    assert.equal(by.Shravi.status, 'over')
    assert.equal(by.Shravi.planned, 20000)
    // No sales in the window: nobody has a share, and the old suggestion rule is used.
    assert.equal(fairShare(s, cat, ms, 0, { ...sales, people: [] }).rate, 0)
  })
})
