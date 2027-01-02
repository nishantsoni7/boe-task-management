import assert from 'node:assert/strict'
import test from 'node:test'
import { asksSize, type LeadRead, readOf, scoreLead, scoreRank, SIZE_NOT_KNOWN, SIZE_UNITS, sizeInWords } from './score'

const none: LeadRead = { summary: '', project: 'unknown', seats: 0, pieces: 0, rooms: 0, city: '', products: [], days: 0, asker: 'unknown', buyer: 'yes' }
const points = (r: Partial<LeadRead>) => { const s = scoreLead({ ...none, ...r }); return s.kind === 'score' ? s.score : s.kind }

test('size points at each edge', () => {
  for (const [r, n] of [[{ seats: 19 }, 0], [{ seats: 20 }, 2], [{ pieces: 49 }, 2], [{ pieces: 50 }, 3], [{ seats: 199 }, 3], [{ seats: 200 }, 4], [{ rooms: 9 }, 2], [{ rooms: 10 }, 3], [{ rooms: 24 }, 3], [{ rooms: 25 }, 4], [{ seats: 40, rooms: 8 }, 2], [{ seats: 10, rooms: 30 }, 4]] as const) assert.equal(points(r), n, JSON.stringify(r))
})

test('everything known adds up to 10, home and resellers stop at 3', () => {
  const full = { seats: 200, city: 'Jaipur', products: ['chairs'], days: 60, asker: 'owner' } as const
  assert.equal(points({ ...full, project: 'hotel', products: ['chairs'] }), 10)
  assert.equal(points({ ...full, project: 'hotel', products: ['chairs'], days: 59 }), 9)
  assert.equal(points({ ...full, project: 'home', products: ['chairs'] }), 3)
  assert.equal(points({ ...full, project: 'reseller', products: ['chairs'] }), 3)
})

test('no size asks first, and sits between a good and a small lead', () => {
  const r = scoreLead({ ...none, project: 'hotel' })
  assert.equal(r.kind, 'ask')
  assert.ok(r.kind === 'ask' && r.ask[0] === 'How many seats or rooms?')
  assert.equal(points({ buyer: 'no', seats: 300 }), 'not_buyer')
  assert.ok(scoreRank({ ...none, seats: 50, city: 'Pune' }) > scoreRank(none) && scoreRank(none) > scoreRank({ ...none, seats: 5, city: 'Pune' }))
  assert.equal(scoreRank(null), scoreRank(none))
})

test('what a person filled in wins over the reading', () => {
  const read: LeadRead = { ...none, seats: 40, city: 'Pune', project: 'home', days: 20 }
  const size = (quantity: string) => { const r = readOf({ read, quantity })!; return [r.seats, r.pieces, r.rooms] }
  assert.deepEqual(size('60 rooms'), [0, 0, 60])
  assert.deepEqual(size('1,200 chairs'), [1200, 0, 0])
  assert.deepEqual(size('50-100 seats'), [50, 0, 0])
  assert.deepEqual(size('Above 100+'), [0, 100, 0])
  assert.deepEqual(size('2 sofas and 60 chairs'), [40, 0, 0], 'left to the AI')
  assert.deepEqual(size('not sure'), [40, 0, 0])
  const r = readOf({ read, location: ' Jaipur ', timeline: '2-3 months', segment: 'bulk', client_type: 'hotel', contact_role: 'architect' })!
  assert.deepEqual([r.city, r.days, r.project, r.asker], ['Jaipur', 60, 'hotel', 'professional'])
  assert.equal(readOf({ read, timeline: 'March 2027' })!.days, 20)
  assert.equal(readOf({ read: null, location: 'Jaipur' }), null)
  assert.equal(read.city, 'Pune', 'the reading itself is not changed')
})

test('the size is asked until it is known, and stays quiet for 7 days after "Not known yet"', () => {
  const now = Date.parse('2027-01-02T12:00:00Z')
  const hotel: LeadRead = { ...none, project: 'hotel' }
  const said = (at: string) => [{ at, note: `Called.\n${SIZE_NOT_KNOWN}` }]
  assert.ok(asksSize({ read: hotel }, [], now))
  assert.ok(asksSize({ read: hotel }, [{ at: '2027-01-02T11:00:00Z', note: 'Called.' }, { at: '2027-01-02T10:00:00Z', note: null }], now))
  assert.ok(!asksSize({ read: hotel }, said('2026-12-27T12:00:00Z'), now))
  assert.ok(asksSize({ read: hotel }, said('2026-12-26T12:00:00Z'), now))
  assert.ok(!asksSize({ read: { ...hotel, rooms: 30 } }, [], now))
  for (const r of [{ project: 'home' }, { project: 'reseller' }, { buyer: 'no' }] as const) assert.ok(!asksSize({ read: { ...none, ...r } }, [], now), 'the size changes nothing here')
  assert.ok(!asksSize({ read: null }, [], now), 'not read yet')
  for (const u of SIZE_UNITS) assert.ok(!asksSize({ read: hotel, quantity: `60 ${u}` }, [], now), `the answer in ${u} is understood`)
  assert.equal(readOf({ read: hotel, quantity: '60 rooms' })!.rooms, 60)
})

test('a size already in the update is not typed twice', () => {
  for (const [text, n, unit] of [
    ['It is a 28 room hotel in Udaipur', '28', 'rooms'], ['cafe, 60 seater, opening in June', '60', 'seats'], ['needs 36 chairs and 9 tables', '36', 'seats'], ['about 120+ pieces', '120', 'pieces'],
  ] as const) assert.deepEqual(sizeInWords(text), { n, unit }, text)
  for (const text of ['Call back in 2 days', 'Budget 1,200 per chair', 'his room is ready', 'Wants 0 rooms', '']) assert.equal(sizeInWords(text), null, text)
})
