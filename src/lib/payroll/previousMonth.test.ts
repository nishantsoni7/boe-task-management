import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previousMonthVerdict } from './previousMonth'

const months = { previousLabel: 'October 2026', currentLabel: 'November 2026' }

test('payment never recorded: says so, warns, and names what this month carries', () => {
  const v = previousMonthVerdict({ ...months, closingBalance: null, carriedForward: 0 })
  assert.equal(v.tone, 'warn')
  assert.equal(v.text, "October 2026's payment is not recorded, so its balance is not known. Nothing is carried into November 2026.")
})

test('paid in full and nothing carried: no warning', () => {
  const v = previousMonthVerdict({ ...months, closingBalance: 0, carriedForward: 0 })
  assert.equal(v.tone, 'ok')
  assert.equal(v.text, 'October 2026 was paid in full. Nothing is carried into November 2026.')
})

test('left unpaid and carried in full: no warning', () => {
  const v = previousMonthVerdict({ ...months, closingBalance: 1800, carriedForward: 1800 })
  assert.equal(v.tone, 'ok')
  assert.equal(v.text, "₹1,800 of October 2026's salary is still unpaid. November 2026 carries +₹1,800 as Previous Balance.")
})

test('left unpaid but NOT carried: warns', () => {
  const v = previousMonthVerdict({ ...months, closingBalance: 1800, carriedForward: 0 })
  assert.equal(v.tone, 'warn')
  assert.match(v.text, /still unpaid\. Nothing is carried into November 2026\.$/)
})

test('overpaid and recovered this month', () => {
  const v = previousMonthVerdict({ ...months, closingBalance: -500, carriedForward: -500 })
  assert.equal(v.tone, 'ok')
  assert.equal(v.text, 'October 2026 was overpaid by ₹500. November 2026 carries −₹500 as Previous Balance.')
})

test('a hand-entered balance that last month does not explain: warns', () => {
  assert.equal(previousMonthVerdict({ ...months, closingBalance: 0, carriedForward: 700 }).tone, 'warn')
  assert.equal(previousMonthVerdict({ ...months, closingBalance: null, carriedForward: 700 }).tone, 'warn')
})

test('this month has no settlement to read: only last month is stated', () => {
  const v = previousMonthVerdict({ ...months, closingBalance: 0, carriedForward: null })
  assert.deepEqual(v, { tone: 'ok', text: 'October 2026 was paid in full.' })
})
