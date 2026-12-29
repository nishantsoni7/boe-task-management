import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activityDays, activityLines, activityTone, headerNeeds, heldByLabel, orderTermRows, paymentBar } from './orderPageLayout'
import type { ActivityTone } from './orderPageLayout'
import type { OrderAttentionItem } from './orderWorkspace'

const item = (key: OrderAttentionItem['key'], label = key as string): OrderAttentionItem => ({ key, label, tone: 'amber' })

test('missing details are one sentence; what the page says elsewhere is not repeated', () => {
  assert.deepEqual(headerNeeds([item('overdue'), item('production'), item('operations_review'), item('pi_revision'), item('advance_below')], false), [])
  assert.deepEqual(headerNeeds([item('salesperson')], false), [{ key: 'missing', text: 'Salesperson is not set.' }])
  assert.deepEqual(headerNeeds([item('due_date'), item('salesperson'), item('lead_source'), item('change_requests', '1 change request awaiting review')], false).map(l => l.text),
    ['Due date, salesperson and lead source are not set.', '1 change request awaiting review'])
  assert.equal(headerNeeds([item('advance_below', 'On hold')], true)[0].text, 'On hold', 'a production hold is said at the top')
})

test('the days a version has been held are counted in India', () => {
  assert.equal(heldByLabel('operations', '2026-12-25T13:36:00Z', new Date('2026-12-29T13:00:00Z')), 'With Operations, 4 days')
  assert.equal(heldByLabel('sales', '2026-12-28T18:40:00Z', new Date('2026-12-29T01:00:00Z')), 'With Sales, today')
})

test('the bar is measured on the Order value, so what is empty is the balance', () => {
  const bar = paymentBar({ orderValue: '2147305.00', verified: '800000.00', awaiting: '200000.00', required: 727900 })
  assert.ok(bar)
  assert.equal(bar.verified.toFixed(2), '37.26')
  assert.equal(bar.awaiting.toFixed(2), '9.31')
  assert.equal(bar.advance?.toFixed(2), '33.90')
  assert.deepEqual(paymentBar({ orderValue: '100', verified: '120', awaiting: '30', required: null }), { verified: 100, awaiting: 0, advance: null })
  assert.equal(paymentBar({ orderValue: null, verified: '1', awaiting: '0', required: null }), null)
})

test('the middleman is one line, and a restricted reader still reads Restricted', () => {
  const rows = (commission: string, name: string, muted: boolean) => orderTermRows([
    { key: 'middleman_commission', label: 'Middleman commission', value: commission, muted },
    { key: 'middleman_name', label: 'Middleman name', value: name, muted },
    { key: 'payment_terms', label: 'Payment terms', value: '50% advance', muted: false },
  ]).map(r => `${r.label}: ${r.value}`)
  assert.deepEqual(rows('2%', 'Sample Associates', false), ['Middleman: Sample Associates, 2%'])
  assert.deepEqual(rows('No', 'Not applicable', true), ['Middleman: None'])
  assert.deepEqual(rows('Restricted', 'Restricted', true), ['Middleman: Restricted'])
})

const rec = (key: string, atIso: string, actor = 'Asha', over: { important?: boolean; isNew?: boolean; tone?: ActivityTone } = {}) => ({ key, atIso, actor, ...over })

test('one action is one line and keeps every record; another person or another moment is its own line', () => {
  const lines = activityLines([
    rec('a', '2026-12-29T11:11:02.100Z'), rec('b', '2026-12-29T11:11:02Z', 'Asha', { important: true }), rec('c', '2026-12-29T11:11:01Z', 'Asha', { isNew: true }),
    rec('d', '2026-12-29T11:11:01Z', 'Ravi'), rec('e', '2026-12-29T11:10:00Z', 'Ravi'),
  ])
  assert.deepEqual(lines.map(l => [l.head.key, l.records.length, l.isNew]), [['b', 3, true], ['d', 1, false], ['e', 1, false]])
  assert.equal(lines.flatMap(l => l.records).length, 5)
})

test('the approval names the line, not the price change it carried', () => {
  const [line] = activityLines([rec('prices', '2026-12-25T13:36:00Z', 'Asha', { important: true, tone: 'neutral' }), rec('approved', '2026-12-25T13:36:00Z', 'Asha', { important: true, tone: 'green' })])
  assert.equal(line.head.key, 'approved')
})

test('days are India days', () => {
  const days = activityDays(activityLines([rec('a', '2026-12-28T19:00:00Z'), rec('b', '2026-12-28T10:00:00Z'), rec('c', '2026-12-25T10:00:00Z')]), new Date('2026-12-29T06:00:00Z'))
  assert.deepEqual(days.map(d => d.day), ['Today', 'Yesterday', '25 Dec 2026'])
})

test('a dot has one meaning', () => {
  assert.equal(activityTone('PI V5 withdrawn'), 'amber')
  assert.equal(activityTone('Payment verified'), 'green')
  assert.equal(activityTone('Revised PI uploaded'), 'blue')
  assert.equal(activityTone('Production not aligned'), 'amber')
})
