// Fabric Catalog Images, on made-up swatches whose right answer is known.
// Run: npm run test:file -- src/lib/fabricCatalog/engine.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardSpan, flatMarks } from './browser'
import { deltaE2000 } from './colour'
import { type CatalogRequest, makeCatalogImage } from './engine'
import { type Img, blur, makeImg, random, sampleInto, transpose } from './pixels'
import { quilt } from './quilt'
import { type Quad, bandProfiles, ownSpan } from './straighten'
import { classify } from './structure'
import { photograph, swatches } from './testSwatches'

const run = (name: string, more: Partial<CatalogRequest> = {}) => {
  const { photo, quad } = photograph(swatches[name]())
  return makeCatalogImage({ photo, quad, width: 320, height: 320, versions: 1, ...more })
}

/** Where red-minus-blue changes sign, i.e. both sides of every navy stripe, in each of ten bands. */
function navyEdges(a: Img): number[][] {
  return bandProfiles(a, 30, 30).map(({ p }) => {
    const v = (x: number) => p.d[x * 3] - p.d[x * 3 + 2], out: number[] = []
    for (let x = 4; x < a.w - 5; x++) if (v(x) < 0 !== v(x + 1) < 0) out.push(x + v(x) / (v(x) - v(x + 1)))
    return out
  })
}

test('CIEDE2000 matches the published reference pair', () => {
  assert.ok(Math.abs(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485]) - 2.0425) < 1e-3)
})

for (const [name, turned] of [['stripesUp', false], ['stripesAcross', true]] as const) {
  test(`${name}: every stripe stays straight, in place and at its own width`, () => {
    const { image, report } = run(name), bands = navyEdges(turned ? transpose(image) : image)
    assert.equal(report.kind, 'stripes')
    assert.equal(report.stripesRun, turned ? 'across' : 'up')
    assert.equal(report.status, 'PASS', report.notes.join(' '))
    assert.deepEqual([image.w, image.h], [320, 320])
    assert.ok(bands[0].length >= 6)
    for (const b of bands) {
      assert.equal(b.length, bands[0].length, 'no stripe added or lost')
      b.forEach((x, i) => assert.ok(Math.abs(x - bands[0][i]) < 1, `edge ${i} moved ${(x - bands[0][i]).toFixed(2)} px`))
    }
    // The navy stripe is one eighth of the 96 px sequence.
    const e = bands[4], from = e.findIndex((x, i) => i + 2 < e.length && e[i + 1] - x < e[i + 2] - e[i + 1])
    assert.ok(Math.abs((e[from + 1] - e[from]) / (e[from + 2] - e[from]) - 1 / 8) < 0.015)
  })
}

test('stripes are still stripes when a corner is marked askew', () => {
  const { photo, quad } = photograph(swatches.stripesUp())
  const { report } = makeCatalogImage({ photo, quad: [quad[0], { x: quad[1].x - 10, y: quad[1].y }, quad[2], quad[3]], width: 320, height: 320, versions: 1 })
  assert.equal(report.kind, 'stripes')
  assert.equal(report.status, 'PASS', report.notes.join(' '))
})

test('checks and diamonds are extended by their real repeat', () => {
  for (const [name, across, up] of [['check', 84, 84], ['diamond', 96, 120]] as const) {
    const { report } = run(name)
    assert.equal(report.kind, 'repeat', name)
    assert.ok(Math.abs(report.repeat!.across - across) <= 2 && Math.abs(report.repeat!.up - up) <= 2, JSON.stringify(report.repeat))
    assert.ok(report.alignment!.p95 < 1)
    assert.equal(report.status, 'PASS', `${name}: ${report.notes.join(' ')}`)
  }
})

test('a big motif seen little more than once is extended whole, with nothing left empty', () => {
  const { image, report } = run('motif', { width: 320, height: 480 })
  assert.equal(report.kind, 'repeat')
  assert.ok(Math.abs(report.repeat!.across - 240) <= 2 && Math.abs(report.repeat!.up - 200) <= 2, JSON.stringify(report.repeat))
  assert.ok(report.patches > 0)
  assert.equal(report.status, 'PASS', report.notes.join(' '))
  for (let i = 0; i < image.d.length; i += 3) assert.ok(image.d[i] + image.d[i + 1] + image.d[i + 2] > 20, 'an empty place was left')
})

test('a print that drops sideways keeps its drop', () => {
  const { report } = run('drop', { width: 480, height: 320 })
  assert.ok(Math.abs(report.repeat!.across - 240) <= 2, JSON.stringify(report.repeat))
  assert.ok(report.patches > 0)
  assert.ok(report.alignment!.p95 < 1.5 && !report.alignment!.lost, JSON.stringify(report.alignment))
  assert.equal(report.notes.length, 1, report.notes.join(' '))
  assert.match(report.notes[0], /off level/) // print or camera: only the person can tell
})

test('folded cloth is straightened from its own checks', () => {
  const flat = swatches.check(), photo = makeImg(480, 300, 3), bend = (x: number, y: number) => ({ x: x - 30 + 7 * Math.sin(y / 45) - 0.12 * y, y: y - 25 + 9 * Math.sin(x / 60) })
  for (let y = 0; y < photo.h; y++) for (let x = 0; x < photo.w; x++) { const p = bend(x, y); if (p.x > 1 && p.y > 1 && p.x < flat.w - 3 && p.y < flat.h - 3) sampleInto(flat, p.x, p.y, photo.d, (y * photo.w + x) * 3) }
  // Where a point of the flat cloth lies in the photo, by walking back; marked 2 px carelessly.
  const find = (u: number, v: number) => { const q = { x: u + 30, y: v + 25 }; for (let i = 0; i < 60; i++) { const p = bend(q.x, q.y); q.x += (u - p.x) * 0.7; q.y += (v - p.y) * 0.7 } return q }
  const quad = [find(188, 86), find(270, 84), find(270, 170), find(186, 168)] as Quad
  const { image, report } = makeCatalogImage({ photo, quad, folded: { square: true }, width: 320, height: 320 })
  assert.equal(report.status, 'NEEDS REVIEW', 'folded cloth is always looked at')
  assert.ok(report.repeat!.across === report.repeat!.up && Math.abs(report.repeat!.across - 86) <= 8, JSON.stringify(report.repeat))
  assert.ok(report.alignment!.p95 < 1.5, `off by ${report.alignment!.p95}`)
  assert.ok(!report.notes.some(n => /colour|line up|Joins/.test(n)), report.notes.join(' '))
  for (let i = 0; i < image.d.length; i += 3) assert.ok(image.d[i] + image.d[i + 1] + image.d[i + 2] > 20, 'an empty place was left')
  assert.throws(() => makeCatalogImage({ photo, quad: [{ x: 150, y: 90 }, { x: 160, y: 90 }, { x: 160, y: 100 }, { x: 150, y: 100 }], folded: { square: true }, width: 320, height: 320 }), /too small/)
})

test('uneven light on a plain fabric is not mistaken for stripes, and a marked stain disappears', () => {
  const { photo, quad } = photograph(swatches.plain())
  for (let y = 100; y < 116; y++) for (let x = 150; x < 166; x++) photo.d.fill(250, (y * photo.w + x) * 3, (y * photo.w + x) * 3 + 3)
  const { image, report } = makeCatalogImage({ photo, quad, spots: [{ x: 158, y: 108, r: 14 }], width: 320, height: 320, versions: 1 })
  assert.equal(report.kind, 'plain')
  assert.equal(report.status, 'PASS', report.notes.join(' '))
  assert.ok(image.d.reduce((m, v) => Math.max(m, v), 0) < 190, 'the white stain is still there')
})

test('paper left inside the corners never passes', () => {
  for (const name of ['stripesUp', 'check', 'plain']) {
    const { photo, quad } = photograph(swatches[name]())
    const { report } = makeCatalogImage({ photo, quad: [{ x: quad[0].x, y: quad[0].y - 14 }, { x: quad[1].x, y: quad[1].y - 14 }, quad[2], quad[3]], width: 320, height: 320, versions: 1 })
    assert.equal(report.status, 'NEEDS REVIEW', name)
    assert.ok(report.notes.some(n => n.includes('along the top')), `${name}: ${report.notes.join(' ')}`)
  }
})

test('a large print with no repeat is cropped, never invented', () => {
  const { report } = run('print')
  assert.equal(report.kind, 'print')
  assert.equal(report.patches, 0)
  assert.equal(report.status, 'NEEDS REVIEW')
})

test('uneven thick yarns on a cloth of one colour are extended at their own size, never cropped and enlarged', () => {
  // Blurred noise in one colour: big soft patches of light and shade that never come round again.
  const cloth = swatches.plain(), rnd = random(5), noise = makeImg(cloth.w, cloth.h, 1)
  for (let i = 0; i < noise.d.length; i++) noise.d[i] = rnd() - 0.5
  const patchy = blur(noise, 9)
  for (let i = 0; i < noise.d.length; i++) for (let k = 0; k < 3; k++) cloth.d[i * 3 + k] += patchy.d[i] * 900
  const { photo, quad } = photograph(cloth), wide = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y)
  const { report } = makeCatalogImage({ photo, quad, width: 320, height: 320, versions: 1 })
  assert.ok(classify(photo).measures.shapes > 2.2, 'the patches are strong enough to look like shapes')
  assert.equal(report.kind, 'plain')
  assert.ok(report.patches > 0)
  assert.ok(Math.abs(report.enlarged - 320 / wide) < 0.03, `the whole swatch width should fill the picture, but it was enlarged ${report.enlarged}`)
})

test('the widest flat swatch of a photo sets the size for all, and one swatch alone needs none', () => {
  const at = (w: number, h: number) => flatMarks([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }])
  assert.equal(cardSpan([at(900, 500), at(1950, 500), { ...at(3000, 500), folded: true }], 1), 1950)
  assert.equal(cardSpan([at(900, 500), at(400, 600)], 2), 1200)
  assert.equal(cardSpan([at(900, 500)], 1), undefined)
})

test('a narrow swatch is extended to show as much cloth as the widest one on its card', () => {
  const { quad } = photograph(swatches.plain()), alone = ownSpan(quad, 1)
  for (const name of ['plain', 'diamond']) {
    const { report } = run(name, { span: 1.8 * alone })
    assert.ok(Math.abs(report.enlarged * 1.8 * alone / 320 - 1) < 0.02, `${name}: ${report.enlarged}`)
    assert.ok(!report.notes.some(n => n.includes('match its card')), report.notes.join(' '))
    assert.ok(report.colour.overall < 2 && report.seams < 1.12, `${name}: ${report.seams}`)
  }
  // Columns are never added to stripes, so it says that it does not match.
  const { report } = run('stripesUp', { span: 1.8 * alone })
  assert.equal(report.kind, 'stripes')
  assert.match(report.notes.join(' '), /match its card.*1\.[789] times bigger/)
})

test('looser and tighter weave runs down the cloth instead of standing in blocks', () => {
  // Uneven yarns, columns lighter in some places than in others, and few places a piece could come from: a real narrow swatch.
  const w = 240, h = 160, src = makeImg(w, h, 3), rnd = random(3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = 110 + 12 * Math.sin((2 * Math.PI * x) / 10) * Math.sin((2 * Math.PI * y) / 26) + 6 * Math.sin(x / 23) + 90 * (rnd() - 0.5)
    src.d.fill(v, (y * w + x) * 3, (y * w + x) * 3 + 3)
  }
  for (const basis of [[{ x: 10, y: 0 }, { x: 0, y: 26 }], null]) {
    const { img } = quilt(src, new Uint8Array(w * h), 500, 500, { kind: basis ? 'repeat' : 'plain', basis, patchW: 47, patchH: 47, overlapX: 13, overlapY: 13, seed: 7 })
    const mean = (x: number, y: number) => { let s = 0; for (let j = 0; j < 60; j++) for (let i = 0; i < 20; i++) s += img.d[((y + j) * 500 + x + i) * 3] / 1200; return s }
    let off = 0
    for (let x = 0; x < 500; x += 20) for (let y = 120; y + 60 <= 500; y += 60) off += Math.abs(mean(x, y) - mean(x, 0)) / 150
    assert.ok(off < 1.4, `${basis ? 'repeat' : 'plain'}: ${off.toFixed(2)}`)
  }
})

test('a size the photo cannot fill sharply says so', () => {
  const { image, report } = run('plain', { width: 900, height: 600 })
  assert.deepEqual([image.w, image.h], [900, 600])
  assert.equal(report.status, 'LOW RESOLUTION')
})

test('the same photo always gives the same picture', () => {
  assert.deepEqual(run('diamond').image.d, run('diamond').image.d)
})

test('a tiny marked area is refused', () => {
  const { photo } = photograph(swatches.plain())
  assert.throws(() => makeCatalogImage({ photo, quad: [{ x: 30, y: 30 }, { x: 50, y: 30 }, { x: 50, y: 50 }, { x: 30, y: 50 }], width: 300, height: 300 }), /too small/)
})
