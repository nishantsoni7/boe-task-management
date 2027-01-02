import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type LeadToRead, parseRead, readInput, readLead } from './readLead'

const lead: LeadToRead = { id: 'a', version: 1, requirement: 'Call me on +91 98290 12345 or a.b@c.in, 60 chairs', location: 'Jaipur', quantity: null, timeline: null, client_type: null, segment: null, contact_role: null, notes: ['Spoke, 9829012345'] }
const GOOD = { summary: 'Wants 60 chairs.', project: 'cafe', seats: 60, pieces: 0, rooms: 0, city: 'Jaipur', products: ['chairs'], days: 0, asker: 'owner', buyer: 'yes' }
const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status })
const says = (x: unknown, stop_reason = 'end_turn') => ({ stop_reason, content: [{ type: 'text', text: JSON.stringify(x) }] })

test('no phone number and no email leaves BOE One', () => {
  const sent = readInput(lead)
  assert.ok(!/98290|9829012345|a\.b@c/.test(sent), sent)
  assert.ok(sent.includes('60 chairs') && !sent.includes('facts_from_our_team'))
  assert.ok(readInput({ ...lead, quantity: '80 seats' }).includes('"facts_from_our_team":{"quantity":"80 seats"}'))
})

test('an answer that does not fit is dropped, odd numbers become 0', () => {
  assert.equal(parseRead({ ...GOOD, project: 'spaceship' }), null)
  assert.equal(parseRead({ ...GOOD, summary: '' }), null)
  assert.equal(parseRead('x'), null)
  assert.deepEqual([parseRead({ ...GOOD, seats: -5 })!.seats, parseRead({ ...GOOD, seats: '9' })!.seats], [0, 0])
})

test('good, unfit, cut short, failed and blank', async () => {
  const run = (f: () => Promise<Response>, l = lead) => readLead(l, 'key', f as typeof fetch)
  const good = await run(reply(says(GOOD)))
  assert.ok(good.read && good.read.seats === 60)
  for (const [f, service] of [
    [reply(says({ a: 1 })), false], [reply(says(GOOD, 'schema_enforcement_failed')), false], [reply({}, 529), true], [reply({}, 401), true],
    [reply({ error: { message: 'Your credit balance is too low' } }, 400), true], [reply({ error: { message: 'bad' } }, 400), false],
    [async () => { throw new Error('offline') }, true], [reply({}, 404), true],
  ] as const) {
    const r = await run(f)
    assert.ok(!r.read && r.service === service, JSON.stringify(r))
  }
  const blank = await run(async () => assert.fail('a blank lead is not sent'), { ...lead, requirement: ' ', location: null, notes: null })
  assert.ok(blank.read && blank.model === 'none')
})
