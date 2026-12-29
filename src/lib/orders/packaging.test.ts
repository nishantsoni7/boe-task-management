import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lineDone, orderTitle, packagingSummary, quotedPackingTotal } from './packaging'

test('one answer per order: any line without a type means not filled', () => {
  const l = (quantity: number, packaging: 'bcf' | 'carton' | null) => ({ quantity, packaging })
  assert.equal(packagingSummary([l(2, 'bcf'), l(3, 'bcf')]).kind, 'bcf')
  assert.equal(packagingSummary([l(2, 'carton')]).kind, 'carton')
  assert.deepEqual(packagingSummary([l(12, 'carton'), l(48, 'bcf')]), { bcf: 48, carton: 12, pending: 0, kind: 'mix' })
  assert.equal(packagingSummary([l(12, 'carton'), l(1, null)]).kind, 'none')
  assert.equal(packagingSummary([]).kind, 'none')
})

test('a carton is done only once the cost question is answered', () => {
  assert.equal(lineDone({ packaging: 'bcf', carton_charged: null }), true)
  assert.equal(lineDone({ packaging: 'carton', carton_charged: null }), false)
  assert.equal(lineDone({ packaging: 'carton', carton_charged: false }), true)
  assert.equal(lineDone({ packaging: null, carton_charged: null }), false)
})

test('quoted total ignores lines the sheet left blank', () => {
  assert.equal(quotedPackingTotal([{ quantity: 2, quoted_per_piece: 650 }, { quantity: 5, quoted_per_piece: null }]), 1300)
  assert.equal(quotedPackingTotal([{ quantity: 5, quoted_per_piece: null }]), null)
  assert.equal(orderTitle('0547'), 'Order 547')
  assert.equal(orderTitle(null), 'PI draft')
})
