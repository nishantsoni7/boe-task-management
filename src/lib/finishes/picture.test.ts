import test from 'node:test'
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import sharp from 'sharp'
import { chairPicture, shadePicture } from './picture'

const flat = sharp({ create: { width: 1600, height: 1600, channels: 3, background: { r: 60, g: 70, b: 65 } } }).jpeg().toBuffer()

test('every picture is small and carries the watermark', async () => {
  for (const [view, mark, w, h] of [['thumb', { staff: 'BOE · A Person · 27 Dec' }, 400, 400], ['close', { staff: 'BOE · A Person · 27 Dec' }, 700, 700], ['copy', 'client', 700, 700]] as const) {
    const out = await shadePicture(await flat, view, 'rope', mark)
    const meta = await sharp(out).metadata()
    assert.deepEqual([meta.width, meta.height], [w, h], view)
    // A flat picture stays flat unless something is drawn on it.
    assert.ok((await sharp(out).stats()).channels[0].stdev > 1.5, `${view} has no watermark`)
  }
})

test('a metal swatch carries no mark', async () => {
  const out = await shadePicture(await flat, 'close', 'metal', 'client')
  assert.ok((await sharp(out).stats()).channels[0].stdev < 0.5)
})

test('the chair is painted on the server, rope and metal', async () => {
  for (const material of ['rope', 'metal'] as const) {
    const meta = await sharp(await chairPicture(await flat, 'Black', material, null, 'client')).metadata()
    assert.deepEqual([meta.width, meta.height], [560, 700])
  }
})

test('no screen asks for a shade photo by its public address, and no chair photo is served as a file', () => {
  assert.equal(execSync('git grep -l "imageUrl([^)]*STANDARD_BUCKET" -- src ":!*.test.*" || true', { encoding: 'utf8' }), '')
  assert.equal(execSync('git ls-files public/finishes', { encoding: 'utf8' }), '')
})
