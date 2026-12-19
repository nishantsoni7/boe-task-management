import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SheetData } from './sheet'
import {
  absorb, addedLinesOf, addMonths, agentOf, buildCatalogue, removeAdded, closeMonth, dateOrder, decideList, draftOf, leftOf, logChanges, money, monthEnded, monthTotals, move, newState, normalise,
  fairShare, problems, readinessOf, readinessWords, reorder, scopeOf, sheetPreview, setPieces, shareMonth, sharedView, suggest, sumsOf, sync, trackOf, windowOf,
  type Catalogue, type Found, type PlanState, type Sales,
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

  it('the list runs by dispatch date, earliest first; undated orders keep their order below', () => {
    const { cat, s, ms } = setup()
    for (const id of ['457', '509', '528', 'R004']) move(s, cat, ms, id, 'w', '0p')
    const P = s.months['2026-12']
    P.dates = { '528': '2026-12-20', 'R004': '2026-12-08' }
    dateOrder(P)
    assert.deepEqual(P.pr, ['R004', '528', '457', '509'])
    // Dragging a dated order out of place puts it back; undated ones still move among themselves.
    reorder(s, ms, '0p', '528', 'R004')
    assert.deepEqual(P.pr, ['R004', '528', '457', '509'])
    reorder(s, ms, '0p', '509', '457')
    assert.deepEqual(P.pr, ['R004', '528', '509', '457'])
    // Same date: the order between them is kept. A new order goes below the dated ones until it has a date.
    P.dates['509'] = '2026-12-20'
    sync(s, cat, ms)
    assert.deepEqual(P.pr, ['R004', '528', '509', '457'])
    assert.deepEqual(problems(s, cat, ms), [])
  })

  it('Remove takes the packed pieces out of December too', () => {
    const { cat, s, ms } = setup({ '457-BE0001': 4 })
    move(s, cat, ms, '457', 'w', '0p')
    shareMonth(s, ms, 0, '2026-12-16T10:00:00Z', 'Nishant')
    move(s, cat, ms, '457', '0p', 'w')
    assert.deepEqual(s.months['2026-12'].pr, [])
    assert.ok(!('457' in s.months['2026-12'].alloc))
    assert.equal(sumsOf(s, ms, cat.get('457')!, 0).rest, 6 * 1000 + 4 * 5000)
    assert.equal(trackOf(s, cat, ms).outside, 4000)
    assert.deepEqual(decideList(s, cat, ms), [])
    assert.deepEqual(problems(s, cat, ms), [])
    move(s, cat, ms, '457', 'w', '0p')
    assert.equal(s.months['2026-12'].alloc['457'].p['457-BE0001'], 10)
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

  it('reorder; an old promise no longer jumps the queue', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '457', 'w', '0p')
    move(s, cat, ms, '509', 'w', '0p')
    reorder(s, ms, '0p', '509', '457')
    assert.deepEqual(s.months['2026-12'].pr, ['509', '457'])
    s.promises['528'] = { codes: ['528-BE0001'], by: '2026-12-20', who: 'Shravi', note: '', at: '', noted: '' }
    assert.deepEqual(decideList(s, cat, ms), [])
    move(s, cat, ms, '528', 'w', '0p')
    assert.deepEqual(s.months['2026-12'].pr, ['509', '457', '528'])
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
    // Taking a shared order out puts it back in Not planned, not Decide first.
    move(s, cat, ms, '457', '0p', 'w')
    assert.deepEqual(decideList(s, cat, ms), [])
    // One removed that way before 19 Dec still shows nowhere special; a closed month's does.
    s.took['457'] = { from: '2026-12', at: '' }
    assert.deepEqual(decideList(s, cat, ms), [])
    s.took['457'] = { from: '2026-11', at: '' }
    assert.equal(decideList(s, cat, ms)[0]?.id, '457')
  })

  it('a suggested list fits the room, whole orders, decide-first then urgent', () => {
    const { cat, s, ms } = setup()
    s.months['2026-12'].target = 40000
    s.took['R004'] = { from: '2026-11', at: '' }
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
  it('found orders: pieces not yet dispatched, with codes a later sheet uses', () => {
    const f: Found = {
      source: 'clickup', no: '487', client: 'Old Client', agent: 'Prerna Purohit', status: 'running orders', state: 'saved',
      lines: [
        { code: '487-B001', row: 3, item: 'Bed', qty: 4, rate: 1000, sent: 1 },
        { code: 'MS 487-B002', row: 4, item: 'Chair', qty: 2, rate: null, sent: 0 },
        { code: '', row: 5, item: 'Lamp', qty: 1, rate: 500, sent: 0 },
        { code: '487-B1', row: 6, item: 'Bed again', qty: 1, rate: 1000, sent: 0 },
        { code: '487-B003', row: 7, item: 'Sent', qty: 2, rate: 800, sent: 2 },
        { code: '487-B004', row: 8, item: 'Rate from total', qty: 2, rate: 1250.5, sent: 0 },
      ],
    }
    assert.deepEqual(addedLinesOf(f), [
      { code: '487-BE0001', item: 'Bed', ordered: 3, rate: 1000 },
      { code: '487-BE0002', item: 'Chair', ordered: 2, rate: 0 },
      { code: '487-R5', item: 'Lamp', ordered: 1, rate: 500 },
      { code: '487-R6', item: 'Bed again', ordered: 1, rate: 1000 },
      { code: '487-BE0004', item: 'Rate from total', ordered: 2, rate: 1250.5 },
    ])
    const c: Found = { ...f, source: 'confirmed', no: '546', lines: [{ code: '546-BE0012', row: 2, item: 'Sofa', qty: 3, rate: 21000, sent: 0 }] }
    assert.deepEqual(addedLinesOf(c), [{ code: '546-BE0012', item: 'Sofa', ordered: 3, rate: 21000 }])
  })

  it('an order added by search is planned like any other until the sheet lists it', () => {
    const { s, ms } = setup()
    s.added['546'] = { source: 'confirmed', client: 'New Hotel', agent: 'mohit Sharma', at: '2026-12-16T10:00:00.000Z', by: 'Nishant',
      lines: [{ code: '546-BE0001', item: 'Sofa', ordered: 3, rate: 20000 }, { code: '546-BE0002', item: 'Table', ordered: 2, rate: 5000 }] }
    // An older sheet's lines for the same number do not join the added copy.
    const gone: SheetData = { orders: [{ no: '546', client: 'Old', agent: 'X', urgent: false, packing: '' }], lines: [line('546', 9, 1, 99)] }
    let cat = buildCatalogue(SHEET, gone, {}, s.added)
    const o = cat.get('546')!
    assert.equal(o.added, 'confirmed')
    assert.equal(o.agent, 'Mohit')
    assert.deepEqual(o.lines.map(l => [l.code, l.t, l.k]), [['546-BE0001', 3, 0], ['546-BE0002', 2, 0]])
    move(s, cat, ms, '546', 'w', '0p')
    assert.equal(sumsOf(s, ms, o, 0).p, 70000)
    assert.equal(trackOf(s, cat, ms).list.find(r => r.id === '546')!.packed, 0)
    shareMonth(s, ms, 0, '2026-12-16T11:00:00.000Z', 'Nishant')

    // The sheet now lists 546 with the same codes: it takes over, nothing to decide, the plan keeps its pieces.
    const sheet2 = { orders: [...SHEET.orders, { no: '546', client: 'New Hotel', agent: 'Mohit', urgent: false, packing: '' }],
      lines: [...SHEET.lines, line('546', 1, 3, 20000), line('546', 2, 2, 5000)] }
    const a = draftOf(s)
    cat = buildCatalogue(sheet2, null, {}, a.added)
    assert.equal(cat.get('546')!.added, undefined)
    absorb(a, cat, ms, '2026-12-20T00:00:00.000Z')
    sync(a, cat, ms)
    assert.deepEqual(a.added, {})
    assert.equal(a.took['546'], undefined)
    assert.equal(sumsOf(a, ms, cat.get('546')!, 0).p, 70000)

    // The sheet lists 546 with other codes: those pieces drop out, and 546 is asked about in Decide first.
    const sheet3 = { orders: sheet2.orders, lines: [...SHEET.lines, line('546', 7, 5, 20000)] }
    const b = draftOf(s)
    cat = buildCatalogue(sheet3, null, {}, b.added)
    absorb(b, cat, ms, '2026-12-20T00:00:00.000Z')
    sync(b, cat, ms)
    assert.deepEqual(b.added, {})
    assert.ok(!b.months['2026-12'].pr.includes('546'))
    const d = decideList(b, cat, ms).find(x => x.id === '546')!
    assert.equal(d.why, 'Now on the sheet, items changed')
    assert.equal(d.value, 100000)
  })

  it('Remove from plan takes an added order out of every list, logged in a shared month', () => {
    const { s, ms } = setup()
    s.added['546'] = { source: 'clickup', client: 'C', agent: '', at: '', by: '', lines: [{ code: '546-BE0001', item: 'Sofa', ordered: 4, rate: 1000 }] }
    const cat = buildCatalogue(SHEET, null, {}, s.added)
    move(s, cat, ms, '546', 'w', '0p', ['546-BE0001'])
    move(s, cat, ms, '546', '0p', '0b')
    s.promises['546'] = { codes: ['546-BE0001'], by: '2027-01-10', who: 'A', note: '', at: '', noted: '' }
    shareMonth(s, ms, 1, '2026-12-16T11:00:00.000Z', 'Nishant')
    const after = draftOf(s)
    removeAdded(after, '546')
    logChanges(s, after, ms, '546 removed from the plan', '2026-12-16T12:00:00.000Z', 'Nishant')
    for (const k of ms) {
      const P = after.months[k]
      assert.ok(!P.pr.includes('546') && !P.bu.includes('546') && !P.alloc['546'])
    }
    assert.deepEqual([after.added, after.promises], [{}, {}])
    assert.equal(after.months['2027-01'].log[0].t, '546 removed from the plan')
    // The state read back keeps added orders.
    assert.deepEqual(normalise(JSON.parse(JSON.stringify(s)), '2026-12-16').added, s.added)
  })

  it('readiness of an order in a month: items ready, not aligned, value ready to pack', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '457', 'w', '1p')
    assert.deepEqual(readinessOf(s, ms, cat.get('457')!, 1, 'p'), { items: 2, ready: 1, notAligned: 1, readyValue: 10 * 1000 })
    assert.deepEqual(readinessOf(s, ms, cat.get('457')!, 1, 'b'), { items: 0, ready: 0, notAligned: 0, readyValue: 0 })
  })

  it('a new sheet is previewed on a copy: the month before and after, the orders that change', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '457', 'w', '1p')
    move(s, cat, ms, '509', 'w', '1p')
    // The new sheet: 6 of 457's first item packed, 509 no longer listed.
    const next = buildCatalogue({
      orders: SHEET.orders.filter(o => o.no !== '509'),
      lines: SHEET.lines.filter(l => l.no !== '509').map(l => l.code === '457-BE0001' ? { ...l, packed: 6, toPack: 4 } : l),
    }, null, {})
    const before = JSON.stringify(s)
    const p = sheetPreview(s, cat, next, ms, 1, '2026-12-16T12:00:00.000Z')
    assert.deepEqual([p.before, p.after], [51000, 24000])
    assert.deepEqual(p.changes, [{ id: '509', before: 21000, after: 0 }, { id: '457', before: 30000, after: 24000 }])
    assert.equal(JSON.stringify(s), before, 'the plan itself is not changed')
  })

  it('full or partial: a whole order, then part of it, then a January part after packing (19 Dec)', () => {
    const { cat, s, ms } = setup({ '457-BE0001': 2 })
    const o = cat.get('457')!
    move(s, cat, ms, '457', 'w', '0p')
    assert.deepEqual(scopeOf(s, ms, o, 0, 'p'), { whole: true, items: 2, of: 2, value: 10 * 1000 + 4 * 5000, total: 30000 })
    setPieces(s, cat, ms, '457', 0, { '457-BE0002': 1 })
    assert.deepEqual(scopeOf(s, ms, o, 0, 'p'), { whole: false, items: 2, of: 2, value: 10 * 1000 + 5000, total: 30000 })
    move(s, cat, ms, '457', 'w', '1p')
    const jan = scopeOf(s, ms, o, 1, 'p')
    assert.equal(jan.whole, false)
    assert.deepEqual([jan.items, jan.value], [1, 15000])
  })

  it('a dispatch date stays with the order while it is in the month, and goes when it leaves (19 Dec)', () => {
    const { cat, s, ms } = setup()
    move(s, cat, ms, '509', 'w', '0p')
    s.months['2026-12'].dates = { '509': '2026-12-24' }
    const d = draftOf(s)
    d.months['2026-12'].dates!['509'] = '2026-12-26'
    assert.equal(s.months['2026-12'].dates!['509'], '2026-12-24', 'a draft edits its own copy')
    move(s, cat, ms, '509', '0p', '0b')
    assert.equal(s.months['2026-12'].dates!['509'], '2026-12-24', 'still in the month, as its buffer')
    move(s, cat, ms, '509', '0b', 'w')
    assert.equal(s.months['2026-12'].dates!['509'], undefined)
    assert.deepEqual(normalise({ open: '2026-12', months: { '2026-12': { pr: [] } } }, '2026-12-19').months['2026-12'].dates, {}, 'an old plan gets an empty list')
  })

  it('readiness in words', () => {
    assert.equal(readinessWords({ items: 3, ready: 3, notAligned: 0, readyValue: 1 }, false).t, 'all 3 ready')
    assert.equal(readinessWords({ items: 3, ready: 1, notAligned: 1, readyValue: 1 }, false).t, '1 not aligned')
    assert.equal(readinessWords({ items: 3, ready: 1, notAligned: 0, readyValue: 1 }, false).t, '1 of 3 ready')
    assert.equal(readinessWords({ items: 3, ready: 3, notAligned: 0, readyValue: 1 }, true).t, 'packing not known')
  })
})
