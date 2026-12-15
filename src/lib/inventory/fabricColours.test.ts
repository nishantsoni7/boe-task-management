/**
 * Fabric colour naming (owner, 15 Dec 2026): what the Add shades sheet keeps from the AI's answer.
 *
 * Run: npm run test:file -- src/lib/inventory/fabricColours.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cleanColour, parseColours } from './fabricColours'

describe('cleanColour', () => {
  it('keeps a plain name, capitalised once', () => {
    assert.equal(cleanColour('dusty ROSE'), 'Dusty rose')
    assert.equal(cleanColour('  Beige with brown '), 'Beige with brown')
    assert.equal(cleanColour('Off-white'), 'Off-white')
  })
  it('drops digits, punctuation and markup, and caps the length', () => {
    assert.equal(cleanColour('<b>Navy</b> #1!'), 'B navy b')
    assert.equal(cleanColour('Emerald.'), 'Emerald')
    assert.equal(cleanColour('x'.repeat(80)).length, 40)
    assert.equal(cleanColour(42), '')
    assert.equal(cleanColour(''), '')
  })
})

describe('parseColours', () => {
  it('puts each name at its photo number, in order', () => {
    assert.deepEqual(parseColours({ colours: [{ photo: 2, colour: 'navy' }, { photo: 1, colour: 'wine' }] }, 3), ['Wine', 'Navy', ''])
  })
  it('ignores numbers out of range, repeats and a broken answer', () => {
    assert.deepEqual(parseColours({ colours: [{ photo: 0, colour: 'a' }, { photo: 4, colour: 'b' }, { photo: 1, colour: 'teal' }, { photo: 1, colour: 'red' }] }, 2), ['Teal', ''])
    assert.deepEqual(parseColours(undefined, 2), ['', ''])
    assert.deepEqual(parseColours({ colours: 'navy' }, 1), [''])
  })
})

describe('the route', () => {
  const src = readFileSync('src/app/api/inventory/fabrics/colours/route.ts', 'utf8')
  it('lets only a fabric manager call it, and only with JPEG thumbnails', () => {
    assert.match(src, /asUser\.rpc\('fabric_can_manage'\)/)
    assert.match(src, /may !== true\) return reply\(\{ ok: false, error: 'Only someone allowed to manage fabrics/)
    assert.match(src, /sniffMedia\(Buffer\.from\(p, 'base64'\)\) !== 'image\/jpeg'/)
    assert.match(src, /photos\.length > COLOURS_PER_CALL/)
  })
  it('never writes to the database', () => {
    assert.doesNotMatch(src, /\.(insert|update|upsert|delete)\(/)
    assert.doesNotMatch(src, /adminClient/)
  })
})
