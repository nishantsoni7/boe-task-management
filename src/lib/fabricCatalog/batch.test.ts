// Run: npm run test:file -- src/lib/fabricCatalog/batch.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { type Status, codeProblems, continueCodes, nextUp, timeLeft, zipNames } from './batch'

test('photos are made in order, one asked for again goes first', () => {
  const x = (id: number, status: Status, urgent = false) => ({ id, status, urgent })
  assert.equal(nextUp([x(1, 'done'), x(2, 'waiting'), x(3, 'waiting')])?.id, 2)
  assert.equal(nextUp([x(1, 'waiting'), x(2, 'done', true), x(3, 'waiting', true)])?.id, 3)
  assert.equal(nextUp([x(1, 'done'), x(2, 'failed'), x(3, 'working'), x(4, 'reading')]), undefined)
})

test('a missing, wrong or repeated code is named', () => {
  const p = codeProblems(['024', ' ', 'a&b', 'f18', 'F18 '])
  assert.equal(p[0], '')
  assert.ok(p.slice(1).every(Boolean), JSON.stringify(p))
  assert.match(p[4], /F18 is in this list twice/)
})

test('shade codes carry on from the last one typed', () => {
  assert.deepEqual(continueCodes(['007', '', '', '', '', '']), ['007', '008', '009', '010', '011', '012'])
  assert.deepEqual(continueCodes(['F9', '', 'F10', '', 'X', '']), ['F9', 'F11', 'F10', 'F12', 'X', ''])
  assert.equal(continueCodes(['', '7']), null)
  assert.equal(continueCodes(['1', '2']), null)
})

test('no picture in the ZIP overwrites another', () => {
  assert.deepEqual(zipNames('Solara', ['024', '7/B', '7-B', '7 b']), ['SOLARA-SHADE-024.jpg', 'SOLARA-SHADE-7-B.jpg', 'SOLARA-SHADE-7-B-2.jpg', 'SOLARA-SHADE-7-B-3.jpg'])
})

test('the time left comes from the pictures already made', () => {
  assert.equal(timeLeft(10, []), 'about 5 min')
  assert.equal(timeLeft(1, [20, 30]), 'under a minute')
  assert.equal(timeLeft(12, [20, 40]), 'about 6 min')
})
