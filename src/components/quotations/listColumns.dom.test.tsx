// The Quotations list (owner, 12 Dec 2026, design B): Lead once for all of its quotations, picture, Quotation, Sales person, Before GST,
// Status, Last activity and a ⋯ menu, in the order chosen; on a phone a card. The real Row in jsdom (no layout: which cell a phone hides is CSS, drawn separately).
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { byLead, lastActivity, Row, sortRows } from './ListScreen'

const said = (r: ListRow) => `${lastActivity(r).what} ${lastActivity(r).day}`
import type { ListRow } from '@/lib/quotations/api'

// next/link (AppLink inside the layout imports) calls `self.requestIdleCallback`; node has no `self`.
Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true, writable: true })

const NOW = Date.parse('2026-11-23T08:00:00Z'), DAY = 86_400_000
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const base: ListRow = {
  id: 'q1', lead_id: 'l1', quote_no: 'QT-N-01008', status: 'sent', client_name: 'Srujan', project_name: null, owner_id: 'u1', owner_name: 'Namrata',
  created_at: ago(9 * DAY), updated_at: ago(5 * DAY), sent_at: ago(5 * DAY + 3_600_000), valid_days: 15, shared: true, line_count: 15, first_image: null,
  value_before_gst: 817500, last_opened_at: ago(5 * DAY), may_delete: true,
}
const mounted: Array<{ unmount: () => void }> = []
afterEach(() => { for (const m of mounted.splice(0)) m.unmount() })
function show(r: Partial<ListRow>, calls: string[] = [], o: { dup?: boolean; rename?: boolean; lead?: number } = {}) {
  const m = mount(createElement('table', null, createElement('tbody', null, createElement(Row, {
    r: { ...base, ...r }, lead: o.lead, opening: false, url: p => p, onOpen: () => { calls.push('open') }, onDelete: () => { calls.push('delete') },
    ...(o.dup ? { onDuplicate: () => { calls.push('duplicate') } } : {}), ...(o.rename ? { onRename: () => { calls.push('rename') } } : {}),
  })))); mounted.push(m)
  return m
}
type Shown = ReturnType<typeof show>
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()
const cells = (m: Shown) => m.all('td').map(text)
const menu = (m: Shown) => { m.click(m.one('button[aria-label="Actions for QT-N-01008"]')); return m.all('[role="menuitem"]') }
const gone = () => mounted.pop()!.unmount()

describe('the Quotations list, grouped by lead', () => {
  const row = (id: string, lead_id: string | null | undefined, client_name = 'Srujan') => ({ ...base, id, lead_id, client_name })

  test('a lead\'s quotations sit together, where its newest one was', () => {
    const groups = byLead([row('a', 'l1'), row('b', 'l2', 'Addy'), row('c', 'l1')])
    assert.deepEqual(groups.map(g => g.map(r => r.id)), [['a', 'c'], ['b']])
  })

  test('two leads with one name stay apart, and so does a quotation that carries another client name', () => {
    assert.equal(byLead([row('a', 'l1'), row('b', 'l2')]).length, 2)
    assert.equal(byLead([row('a', 'l1'), row('b', 'l1', 'Another name')]).length, 2)
  })

  test('without a lead id (before 20271016000000) every quotation is on its own', () => {
    assert.equal(byLead([row('a', undefined), row('b', null)]).length, 2)
  })
})

describe('the order of the list', () => {
  const row = (id: string, quote_no: string, changed: number, lead_id = id) => ({ ...base, id, quote_no, lead_id, updated_at: ago(changed * DAY), last_opened_at: null })
  const rows = [row('a', 'QT-S-01044', 1, 'l1'), row('b', 'QT-P-01052', 3), row('c', 'QT-NS-01049', 2, 'l1')]
  const ids = (order: Parameters<typeof sortRows>[1]) => sortRows(rows, order).map(r => r.id).join('')

  test('by last activity or by the running part of the quote number, either way round', () => {
    assert.deepEqual(['activity', 'activity_old', 'quote', 'quote_old'].map(o => ids(o as 'activity')), ['acb', 'bca', 'bca', 'acb'])
  })

  test('a lead stays together, placed by its first quotation in that order', () => {
    const shown = (order: 'activity' | 'quote') => byLead(sortRows(rows, order)).map(g => g.map(r => r.id).join(''))
    assert.deepEqual(shown('activity'), ['ac', 'b'])
    assert.deepEqual(shown('quote'), ['b', 'ca'])
  })
})

describe('a row of the Quotations list', () => {
  test('the lead cell spans its quotations and says how many; the row under it draws none', () => {
    let m = show({}, [], { lead: 3 })
    assert.equal(cells(m)[0], 'Srujan3 quotations'); assert.equal(m.one('td').getAttribute('rowspan'), '3'); assert.equal(m.all('td').length, 8)
    gone()
    m = show({}, [], { lead: 0 })
    assert.equal(m.all('td').length, 7)
  })

  test('with several quotations the lead name opens none of them; with one it opens it', () => {
    const calls: string[] = []
    let m = show({}, calls, { lead: 2 })
    m.click(m.one('td')); assert.deepEqual(calls, [])
    gone()
    m = show({}, calls)
    assert.equal(cells(m)[0], 'Srujan'); m.click(m.one('td')); assert.deepEqual(calls, ['open'])
  })

  test('Quotation is its own column: the name and the number, with the project only when it differs from the client', () => {
    let m = show({ project_name: 'Udaipur lobby refit', quote_name: 'Budget option' })
    assert.match(cells(m)[2], /^Budget optionQT-N-01008 · Udaipur lobby refit/)
    gone()
    m = show({ project_name: 'Srujan' })
    assert.match(cells(m)[2], /^No name yetQT-N-01008(?! ·)/)
  })

  test('Sales person is the quotation\'s owner; a row with no owner shows a dash', () => {
    assert.equal(cells(show({}))[3], 'Namrata')
    gone()
    assert.equal(cells(show({ owner_name: null }))[3], '—')
  })

  test('the value, the status alone (no waiting time), and the last activity', () => {
    const m = show({})
    assert.equal(cells(m)[4], '₹8,17,500'); assert.equal(cells(m)[5], 'Sent'); assert.equal(cells(m)[6], 'Changed 18 Nov 2026')
    assert.ok(!/days|not sent|since/.test(text(m.one('tr'))))
  })

  test('last activity is the later of a change and the client opening it', () => {
    assert.equal(said({ ...base, updated_at: ago(5 * DAY), last_opened_at: ago(DAY) }), 'Opened by the client 22 Nov 2026')
    assert.equal(said({ ...base, updated_at: ago(DAY), last_opened_at: ago(5 * DAY) }), 'Changed 22 Nov 2026')
    assert.equal(said({ ...base, last_opened_at: null }), 'Changed 18 Nov 2026')
  })

  test('on a phone the status, the sales person and the last activity sit under the quotation', () => {
    const meta = show({ last_opened_at: null }).one('td:nth-child(3)').querySelector('div:last-child')!
    assert.match(text(meta), /^Sent NamrataChanged 18 Nov 2026$/)
  })

  test('the ⋯ menu offers only what this person may do, and nothing in it opens the row', () => {
    const calls: string[] = []
    assert.deepEqual(menu(show({}, calls, { dup: true, rename: true })).map(text), ['Rename…', 'Duplicate…', 'Delete…'])
    gone()
    for (const i of [0, 1, 2]) {
      const m = show({}, calls, { dup: true, rename: true })
      m.click(menu(m)[i]); gone()
    }
    assert.deepEqual(calls, ['rename', 'duplicate', 'delete'])
    assert.deepEqual(menu(show({ may_delete: false }, [], { dup: true })).map(text), ['Duplicate…'])
    gone()
    assert.equal(show({ may_delete: false }).all('button').length, 0)
  })

  test('a quotation with no name offers "Add name", which renames; a named one does not', () => {
    const calls: string[] = []
    let m = show({ quote_name: 'Teak, no fabric' }, calls, { rename: true })
    assert.ok(!m.all('button').some(b => /Add name/.test(b.textContent ?? '')))
    gone()
    m = show({ quote_name: null }, calls, { rename: true })
    m.click(m.one('button[aria-label="Add a name to QT-N-01008"]')); assert.deepEqual(calls, ['rename'])
  })
})
