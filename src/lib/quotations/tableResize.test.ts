import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_INSTRUCTION } from './pictureStudio'
import { tableChoices, tableGuidePrompt, tableGuideSvg, tableInstruction, tableSize } from './tableResize'

const bases = (size: string, name = 'Table', unit: 'in' | 'cm' = 'in') => tableSize(name, size, unit)?.bases ?? null

describe('table base rules (owner, 28 Dec 2026)', () => {
  test('the guide shows exactly two columns; a deep top asks for slightly thicker ones; other changes get none', () => {
    const words = tableInstruction(tableSize('Table', '60 × 42 × 30', 'in')!, 'round')
    assert.match(words, /a little thicker/)
    assert.match(tableInstruction(tableSize('Table', '60 × 30', 'in')!, 'round'), /no wider/)
    assert.ok(tableGuideSvg(words))
    assert.equal(tableGuideSvg('walnut finish'), null)
    // Making a table smaller keeps its own kind of base; two pedestals become one.
    const small = tableSize('Table', '30 × 24', 'in')!
    assert.match(tableInstruction(small, 'same'), /Keep exactly the same base/)
    assert.match(tableInstruction(small, 1), /ONE central pedestal/)
  })
  test('two pedestals are joined by what the original stands on: metal plate, or wooden bar', () => {
    const t = tableSize('Table', '60 × 30', 'in')!
    assert.deepEqual(tableChoices(t), ['same', 'round', 'square', 'wood', 'iron'])
    const metal = tableInstruction(t, 'round'), square = tableInstruction(t, 'square'), wood = tableInstruction(t, 'wood')
    assert.match(tableGuidePrompt(metal), /ONE flat metal plate.*capsule/)
    assert.match(tableGuidePrompt(square), /ONE flat metal plate.*never rounded ends/)
    assert.notEqual(tableGuideSvg(metal), tableGuideSvg(square))
    assert.match(tableGuidePrompt(wood), /NO metal.*wooden rail/)
    assert.notEqual(tableGuideSvg(metal), tableGuideSvg(wood))
  })
  test('cast iron bases are never joined, and are the only two-pedestal choice for a cast iron line', () => {
    const t = tableSize('Table', '60 × 42 × 30', 'in', 'Marble Top & Cast Iron Base')!
    assert.deepEqual(tableChoices(t), ['same', 'iron'])
    const words = tableInstruction(t, 'iron')
    assert.ok(words.length <= MAX_INSTRUCTION)
    assert.doesNotMatch(words, /Join them/)
    assert.match(tableGuidePrompt(words), /NOTHING joins them/)
    assert.ok(tableGuideSvg(words))
  })
  test('one up to 36, a choice up to 42, two above', () => {
    assert.deepEqual(bases('36 × 24'), [1])
    assert.deepEqual(bases('36.5 × 24'), [1, 2])
    assert.deepEqual(bases('42 x 30'), [1, 2])
    assert.deepEqual(bases('60 × 42 × 30(H)'), [2])
    assert.deepEqual(bases('30 × 60'), [2])
  })
  test('units: feet, cm, inch marks', () => {
    assert.deepEqual(bases("5' × 3'"), [2])
    assert.deepEqual(bases('90 × 60', 'Table', 'cm'), [1])
    assert.deepEqual(bases('1500 × 900 mm'), [2])
    assert.deepEqual(bases('60" × 42"'), [2])
  })
  test('not a table, round, or unreadable: nothing offered', () => {
    assert.equal(bases('60 × 42', 'Dining chair'), null)
    assert.equal(bases('48 dia × 30'), null)
    assert.equal(bases('48 × 48', 'Round table'), null)
    assert.equal(bases('as per drawing'), null)
    assert.equal(bases('60'), null)
  })
  test('the words fit Change it and join two bases', () => {
    for (const size of ['42 × 30', '60 × 42 × 30(H)', '96.5 × 48.5 × 30']) {
      const t = tableSize('Table', size, 'in')!
      for (const n of tableChoices(t)) assert.ok(tableInstruction(t, n).length <= MAX_INSTRUCTION)
      if (t.bases.includes(2)) assert.match(tableInstruction(t, 'wood'), /join them into ONE base/i)
    }
  })
})
