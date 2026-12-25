// The owner's hub: where each offer stands and what it waits for. Every name here is made up.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { OfferState } from './offerApi'
import type { OfferEntry } from './offerView'
import type { OwnerDocListItem } from './ownerApi'
import { freePeople, offerGroups, offerRow, splitTitle, suggestedPerson } from './offerBoard'

const doc = (o: Partial<OwnerDocListItem> = {}): OwnerDocListItem => ({ doc_key: 'one', title: 'Asha: final offer', kind: 'structure', updated_at: '2026-12-20T00:00:00Z', ...o })
const shared = { shared_with: 'u1', shared_name: 'Asha Rao', shared_at: '2026-12-24T20:00:00Z' }
const entry = (version: number, accepted_at: string | null = null): OfferEntry => ({ id: 'v', version, note: null, changes: [], locked_at: '2026-12-25T11:16:00Z', locked_by_name: null, accepted_at, accepted_name: null, accepted_by_name: null })
const state = (history: OfferEntry[], same = true): OfferState => ({ history, last: null, same })

describe('where an offer stands', () => {
  test('not shared: an earlier person\'s history does not count', () => {
    const r = offerRow(doc(), state([entry(2, '2026-12-25T12:00:00Z')]))
    assert.deepEqual([r.stage, r.name, r.about, r.initials, r.shared.text, r.accepted.tone], ['unshared', 'Asha', 'Final offer', 'A', 'Not yet', 'none'])
  })
  test('shared but only version 0, or no version: ready to lock', () => {
    for (const h of [[], [entry(0)]]) assert.equal(offerRow(doc(shared), state(h)).stage, 'lock')
  })
  test('locked and unchanged: waiting, with the full name and the times in IST', () => {
    const r = offerRow(doc(shared), state([entry(1), entry(0)]))
    assert.deepEqual([r.stage, r.name, r.initials, r.shared.text, r.locked.text, r.accepted.text], ['waiting', 'Asha Rao', 'AR', '25 Dec', 'Version 1', 'Waiting'])
    assert.match(r.locked.sub!, /25 Dec, 4:46\spm/i)
  })
  test('accepted and unchanged: accepted', () => {
    const r = offerRow(doc(shared), state([entry(1, '2026-12-26T04:42:00Z')]))
    assert.deepEqual([r.stage, r.accepted.tone, r.acceptedVersion], ['accepted', 'done', true])
  })
  test('the page changed after the lock: back to the owner, and an acceptance already given still shows', () => {
    const r = offerRow(doc(shared), state([entry(2, '2026-12-26T04:42:00Z')], false))
    assert.deepEqual([r.stage, r.locked.text, r.locked.sub, r.accepted.tone, r.accepted.text], ['lock', 'Page changed', 'They still see version 2', 'done', 'Version 2'])
  })
  test('a status that could not be read is said, never guessed', () => {
    const r = offerRow(doc(shared), undefined)
    assert.deepEqual([r.stage, r.locked.text], ['unknown', 'Could not be read'])
  })
  test('shared with somebody the title does not name: the row says with whom', () => {
    assert.equal(offerRow(doc({ ...shared, shared_name: 'Ashank Jain' }), state([])).about, 'Final offer, shared with Ashank Jain')
  })
})

test('groups: what needs the owner first, empty ones left out, nobody lost', () => {
  const rows = [offerRow(doc(shared), state([entry(1, '2026-12-26T04:42:00Z')])), offerRow(doc(), undefined), offerRow(doc(shared), state([entry(1)])), offerRow(doc(shared), state([]))]
  assert.deepEqual(offerGroups(rows).map(g => [g.stage, g.rows.length]), [['lock', 1], ['waiting', 1], ['unshared', 1], ['accepted', 1]])
})

test('a title without a colon is shown whole', () => assert.deepEqual(splitTitle('Workings'), { name: 'Workings', about: '' }))

test('sharing: people who hold a page are left out, and a name is suggested only when exactly one fits', () => {
  const people = [{ id: 'u1', name: 'Asha Rao' }, { id: 'u2', name: 'Bina' }, { id: 'u3', name: 'Ashank Jain' }]
  assert.deepEqual(freePeople(people, [doc(shared)]).map(p => p.id), ['u2', 'u3'])
  assert.equal(suggestedPerson('Asha: final offer', people), 'u1')
  assert.equal(suggestedPerson('Asha: final offer', [...people, { id: 'u4', name: 'asha' }]), '')
  assert.equal(suggestedPerson('Chetan: final offer', people), '')
})
