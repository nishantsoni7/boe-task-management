// Hotel Catalog, step 1: the size guide, the fixed words, and the doors.
//
// Run:
//   npx tsx --test src/lib/hotelCatalog/hotelCatalog.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { bedKingBoxes, guideSvg } from './sizeGuide'
import {
  bedPrompt, changePrompt, CHANGE_CHIPS, instructionProblem, MAX_INSTRUCTION, MAX_NAME, nameProblem, picturePath, UUID,
} from './catalog'

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')

/** Every polygon of a guide, as [fill, points]. */
function polygons(svg: string): Array<{ fill: string; points: Array<[number, number]> }> {
  return [...svg.matchAll(/<polygon points="([^"]+)" fill="([^"]+)"/g)].map(m => ({
    fill: m[2],
    points: m[1].split(' ').map(p => p.split(',').map(Number) as [number, number]),
  }))
}

test('the king bed guide draws every block inside the picture, three faces each', () => {
  for (const headboard of ['wide', 'bed'] as const) {
    const shapes = polygons(guideSvg(bedKingBoxes(headboard)))
    assert.equal(shapes.length, 5 * 3, headboard)
    for (const { points } of shapes) {
      for (const [x, y] of points) {
        assert.ok(x >= 0 && x <= 1024 && y >= 0 && y <= 768, `${headboard}: ${x},${y} is outside the picture`)
      }
    }
  }
})

test('the headboard is drawn first, so the bed and the bedside tables cover it and not the other way round', () => {
  // The first block drawn is the tallest one: its front face spans the most pixels top to bottom.
  const shapes = polygons(guideSvg(bedKingBoxes('wide')))
  const height = (s: { points: Array<[number, number]> }) => Math.max(...s.points.map(p => p[1])) - Math.min(...s.points.map(p => p[1]))
  const fronts = shapes.filter(s => s.fill === '#d6d6d6')
  assert.equal(fronts.indexOf(fronts.reduce((a, b) => (height(b) > height(a) ? b : a))), 0)
})

test('a headboard as wide as the bed is drawn narrower than one that runs behind the bedside tables', () => {
  const width = (headboard: 'wide' | 'bed') => {
    const front = polygons(guideSvg(bedKingBoxes(headboard))).filter(s => s.fill === '#d6d6d6')[0]
    return Math.max(...front.points.map(p => p[0])) - Math.min(...front.points.map(p => p[0]))
  }
  assert.ok(width('bed') < width('wide') * 0.75)
})

test('the bed prompt numbers the photographs first and the size guide last', () => {
  const one = bedPrompt(1, 'wide')
  assert.match(one, /IMAGE 1 is a factory photograph of the real bed/)
  assert.match(one, /IMAGE 2 is a grey block model/)
  const three = bedPrompt(3, 'bed')
  assert.match(three, /IMAGES 1 to 3 are factory photographs of the real bed/)
  assert.match(three, /IMAGE 4 is a grey block model/)
  assert.match(one, /extends past it on both sides/)
  assert.match(three, /only as wide as the bed/)
})

test('every bed is asked for with the same shot, so two collections look like one catalog', () => {
  const shot = (p: string) => p.slice(p.indexOf('Seamless off-white'))
  assert.equal(shot(bedPrompt(1, 'wide')), shot(bedPrompt(3, 'bed')))
  assert.match(bedPrompt(2, 'wide'), /no text, no logo, no watermark/)
})

test('a change carries the person’s words once, and keeps everything else', () => {
  const prompt = changePrompt('  Remove the   brass lines ', true)
  assert.match(prompt, /Make ONLY this change to it: Remove the brass lines\. Keep everything else exactly/)
  assert.match(prompt, /IMAGE 2 is a factory photograph/)
  assert.doesNotMatch(changePrompt('Remove the brass lines.', false), /IMAGE 2|lines\.\./)
})

test('the ready-made changes all pass the check they are sent through', () => {
  for (const chip of CHANGE_CHIPS) assert.equal(instructionProblem(chip), null, chip)
})

test('names and changes are refused when empty or too long', () => {
  assert.equal(nameProblem('Walnut Business Room'), null)
  for (const bad of ['', '   ', 5, null, 'x'.repeat(MAX_NAME + 1)]) assert.ok(nameProblem(bad), String(bad))
  assert.equal(instructionProblem('Remove the brass lines'), null)
  for (const bad of ['', '   ', undefined, 'x'.repeat(MAX_INSTRUCTION + 1)]) assert.ok(instructionProblem(bad), String(bad))
})

test('a picture is stored under its collection, and ids are checked before they reach a query', () => {
  assert.equal(picturePath('c', 'p'), 'c/p.jpg')
  assert.ok(UUID.test('0b0e7f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b'))
  for (const bad of ['', '../x', '0b0e7f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b/..', 'eq.1']) assert.equal(UUID.test(bad), false, bad)
})

// ── The doors ───────────────────────────────────────────────────────────────────────────────────────────────
const API = 'src/app/api/image-editor/catalog/collections'
const LIST = read(`${API}/route.ts`)
const ONE = read(`${API}/[id]/route.ts`)
const REFERENCES = read(`${API}/[id]/references/route.ts`)
const GENERATE = read(`${API}/[id]/generate/route.ts`)

test('each route asks for the grant its action needs, before anything else', () => {
  const grantsOf = (src: string) => [...src.matchAll(/authorizeCatalogCaller\(req, '([a-z]+)'\)/g)].map(m => m[1])
  assert.deepEqual(grantsOf(LIST), ['view', 'create'])
  assert.deepEqual(grantsOf(ONE), ['view', 'approve'])
  assert.deepEqual(grantsOf(REFERENCES), ['create', 'create'])
  assert.deepEqual(grantsOf(GENERATE), ['create'])
  for (const src of [LIST, ONE, REFERENCES, GENERATE]) {
    for (const handler of src.split(/export async function /).slice(1)) {
      const first = handler.split('\n').find(line => line.includes('await '))!
      assert.match(first, /authorizeCatalogCaller\(req, /, 'the grant check is the first thing the handler waits for')
    }
  }
})

test('a second grant is checked on top of View, and administrators bypass it as everywhere else', () => {
  const server = read('src/lib/hotelCatalog/server.ts')
  assert.match(server, /const auth = await authorizeHistoryCaller\(req\)/)
  assert.match(server, /if \(!auth\.ok \|\| need === 'view' \|\| auth\.isAdmin\) return auth/)
  assert.match(server, /hasPermission\(auth\.svc, auth\.userId, IMAGE_EDITOR_MODULE_KEY, need\)/)
})

test('a locked bed is refused before any credit is taken, and before a photograph is added or removed', () => {
  assert.ok(GENERATE.indexOf('fail(409, LOCKED') > 0)
  assert.ok(GENERATE.indexOf('fail(409, LOCKED') < GENERATE.indexOf('spendCredits('))
  assert.equal(REFERENCES.split('fail(409, LOCKED)').length - 1, 2)
})

test('ids that arrive from the browser are tied to the collection in the query itself', () => {
  assert.match(ONE, /\.eq\('id', pictureId\)\.eq\('collection_id', id\)\.eq\('kind', 'generated'\)/)
  assert.match(GENERATE, /\.eq\('id', body\.pictureId as string\)\.eq\('collection_id', id\)\.eq\('kind', 'generated'\)/)
  assert.match(REFERENCES, /\.eq\('id', pictureId\)\.eq\('collection_id', id\)\.eq\('kind', 'reference'\)/)
})

test('one press is one provider request, and the routes that make none never read the key', () => {
  assert.equal(GENERATE.split('callFal({').length - 1, 1)
  for (const src of [LIST, ONE, REFERENCES]) assert.doesNotMatch(src, /FAL_KEY|callFal/)
})

test('the tables and the bucket are closed to browsers', () => {
  const sql = read('supabase/migrations/20270907000000_hotel_catalog_collections.sql')
  assert.equal((sql.match(/enable row level security/g) ?? []).length, 2)
  assert.doesNotMatch(sql, /create policy/i)
  assert.match(sql, /revoke all on table public\.hotel_catalog_collections, public\.hotel_catalog_pictures from anon, authenticated/)
  assert.match(sql, /values \('hotel-catalog', 'hotel-catalog', false,/)
})

test('the screens use links that never prefetch, and say nothing about providers or money', () => {
  for (const file of ['src/app/image-editor/catalog/page.tsx', 'src/app/image-editor/catalog/[id]/page.tsx']) {
    const src = read(file)
    assert.match(src, /import \{ AppLink as Link \} from '@\/components\/ui\/AppLink'/)
    assert.doesNotMatch(src, /router\.prefetch|from 'next\/link'/)
    assert.doesNotMatch(src, /\bfal\b|Nano Banana|\bRs\.? ?\d|rupee|dollar/i, file)
  }
})
