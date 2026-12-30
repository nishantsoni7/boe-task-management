import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pictureModel } from './customizationImage'

test('a table goes to Seedream, everything else to FLUX (owner, 28 Dec 2026)', () => {
  assert.match(pictureModel('Product: Option 1 4 Seater Rectangular Table').modelId, /seedream/)
  assert.match(pictureModel('Product: Table Resize the table to 60 in long').modelId, /nano-banana-2/)
  assert.match(pictureModel('Product: Table Lighter wood').modelId, /seedream/)
  assert.match(pictureModel('Product: Dining chair. Material: portable').modelId, /flux/)
  assert.match(pictureModel('').modelId, /flux/)
})
