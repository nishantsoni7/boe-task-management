import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { countedOnPi, formatUsd, ownMoney, parseUsdRate, rupeesBeside, storedMoney, toDollars, toRupees } from './usdMoney'

describe('an export PI’s money', () => {
  test('a rate is a plain number from 1 to 1000', () => {
    assert.equal(parseUsdRate('93'), 93)
    assert.equal(parseUsdRate(' 93.45678 '), 93.4568)
    for (const bad of ['', '0', '0.5', '1001', '9e1', '₹93', '-93', null, undefined, Number.NaN]) assert.equal(parseUsdRate(bad), null, String(bad))
  })

  test('dollars survive being stored in rupees, to the cent', () => {
    for (const rate of [1, 82.5, 93, 93.4567, 1000]) {
      for (const usd of [0.01, 79.2, 8103.7, 18103.8, 99999.99]) assert.equal(toDollars(toRupees(usd, rate), rate), usd, `${usd} at ${rate}`)
    }
  })

  test('stored amounts are divided, own amounts are not, and a rupee PI is untouched', () => {
    assert.equal(storedMoney(93)(753644.1), '$8,103.70')
    assert.equal(ownMoney(93)(8103.7), '$8,103.70')
    assert.equal(storedMoney(null)(753644.1), ownMoney(null)(753644.1))
    assert.equal(rupeesBeside(753644.1, 93), '₹7,53,644.10 at ₹93 per dollar')
    assert.equal(rupeesBeside(753644.1, null), null)
    assert.equal(formatUsd(-20), '−$20')
  })

  test('a payment counts at the dollars its bank gave: 40% stays 40% when the rate moves', () => {
    assert.equal(countedOnPi(306319.86, 94.5, 93), 301457.64)
    assert.equal(countedOnPi(285250.24, 88, 93), 301457.64)
    assert.equal(countedOnPi(100000, null, 93), 100000)
    assert.equal(countedOnPi(100000, 94.5, null), 100000)
  })

  test('paying every dollar in parts never leaves the PI unpaid by a paisa', () => {
    const rate = 93.4567
    const total = toRupees(8103.71, rate)
    const paid = [2701.23, 2701.23, 2701.25].reduce((sum, usd) => sum + countedOnPi(toRupees(usd, 95.1), 95.1, rate), 0)
    assert.ok(Math.round(paid * 100) >= Math.round(total * 100))
  })
})
