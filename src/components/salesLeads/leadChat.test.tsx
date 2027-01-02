import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, test } from 'node:test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ChatLine } from '@/lib/salesLeads/api'

// A CSS module is read as the names asked of it.
const require = createRequire(import.meta.url)
require('node:module')._extensions['.css'] = (m: { exports: unknown }) => { m.exports = { __esModule: true, default: new Proxy({}, { get: (_, k) => String(k) }) } }
const { ChatWaiting, LeadChat, waitedFor } = require('./LeadChat') as typeof import('./LeadChat')

const NOW = Date.parse('2027-01-02T12:00:00Z')
const line = (id: string, from: ChatLine['from'], more: Partial<ChatLine> = {}): ChatLine => ({ id, from, kind: 'text', text: id, at: '2027-01-02T09:00:00Z', ...more })
const draw = (lines: ChatLine[], since: string | null, onUpdate?: () => void) =>
  renderToStaticMarkup(<LeadChat lines={lines} waitingSince={since} now={NOW} today="2027-01-02" head={null} onUpdate={onUpdate} />)

describe('the chat beside the lead', () => {
  test('how long a client has waited, in minutes, hours and days', () => {
    assert.deepEqual(['2027-01-02T12:00:00Z', '2027-01-02T11:24:00Z', '2027-01-02T09:00:00Z', '2027-01-01T11:00:00Z', '2026-12-30T12:00:00Z'].map(t => waitedFor(t, NOW)), ['1 min', '36 min', '3 h', '1 day', '3 days'])
    assert.equal(renderToStaticMarkup(<ChatWaiting since={null} now={NOW} />), '')
    assert.match(renderToStaticMarkup(<ChatWaiting since="2027-01-02T09:00:00Z" now={NOW} />), /No reply for 3 h/)
  })

  test('each side is named once in a run, and a photo or a file says what it is', () => {
    const html = draw([line('a', 'client'), line('b', 'client'), line('c', 'us', { kind: 'file', text: null, file: 'Hotel.pdf' }), line('d', 'client', { kind: 'photo', text: 'Like this' })], null)
    assert.equal((html.match(/>Client</g) ?? []).length, 2)
    assert.equal((html.match(/>Company phone</g) ?? []).length, 1)
    for (const t of ['File', 'Hotel.pdf', 'Photo', 'Like this', 'To read only']) assert.ok(html.includes(t), t)
    assert.ok(!html.includes('has waited'))
  })

  test('the waiting line offers an update only to somebody who can write one', () => {
    assert.match(draw([line('a', 'client')], '2027-01-02T09:00:00Z', () => {}), /has waited 3 h for a reply.*Post an update<\/button>/)
    assert.ok(!draw([line('a', 'client')], '2027-01-02T09:00:00Z').includes('<button'))
  })
})
