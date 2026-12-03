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
  BED_PIECE, bedPrompt, changePrompt, CHANGE_CHIPS, instructionProblem, MAX_INSTRUCTION, MAX_NAME, nameProblem,
  PIECE_CHANGE_CHIPS, picturePath, UUID,
} from './catalog'
import { cameraOf, pieceOf, piecePrompt, PIECES, ROOM_PIECES } from './pieces'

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

// ── The room pieces (step 2) ────────────────────────────────────────────────────────────────────────────────
test('the room set is the king bed and the thirteen pieces the owner listed, each with its own key', () => {
  assert.equal(PIECES[0].key, BED_PIECE)
  assert.equal(ROOM_PIECES.length, 13)
  assert.equal(new Set(PIECES.map(p => p.key)).size, PIECES.length)
  // The key is stored in hotel_catalog_pictures.piece, which accepts this shape only.
  for (const p of PIECES) assert.match(p.key, /^[a-z0-9_]{1,40}$/)
  assert.equal(pieceOf('wardrobe')?.label, 'Wardrobe')
  for (const bad of ['', 'Wardrobe', 'constructor', 7, null, undefined]) assert.equal(pieceOf(bad), undefined, String(bad))
})

test('every room piece has a size guide that fits inside the picture', () => {
  for (const piece of ROOM_PIECES) {
    for (const headboard of ['wide', 'bed'] as const) {
      const boxes = piece.boxes(headboard)
      const shapes = polygons(guideSvg(boxes, cameraOf(piece, boxes)))
      assert.equal(shapes.length, boxes.length * 3, piece.key)
      const xs = shapes.flatMap(s => s.points.map(p => p[0]))
      const ys = shapes.flatMap(s => s.points.map(p => p[1]))
      assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 1024 && Math.min(...ys) >= 0 && Math.max(...ys) <= 768, `${piece.key} ${headboard}: outside the picture`)
      // Not a speck either: the model reads proportions from it.
      assert.ok(Math.max(...xs) - Math.min(...xs) > 250 || Math.max(...ys) - Math.min(...ys) > 250, `${piece.key} ${headboard}: drawn too small`)
    }
  }
})

test('a room piece is asked for from the locked bed, with its size guide numbered last', () => {
  const table = pieceOf('study_table')!
  const withPhoto = piecePrompt(table, 'wide', true)
  assert.match(withPhoto, /THE PIECE: A hotel study table .*48 inches wide, 24 inches deep, 30 inches high/)
  assert.match(withPhoto, /bed set in IMAGE 1/)
  assert.match(withPhoto, /IMAGE 2 is a factory photograph of the real bed/)
  assert.match(withPhoto, /IMAGE 3 is a grey block model/)
  const without = piecePrompt(table, 'wide', false)
  assert.doesNotMatch(without, /factory photograph|IMAGE 3/)
  assert.match(without, /IMAGE 2 is a grey block model/)
})

test('every room piece is asked for with the same shot and the same design words', () => {
  const singles = ROOM_PIECES.filter(p => !p.bedSet)
  const shot = (p: string) => p.slice(0, p.indexOf('THE PIECE:'))
  const design = (p: string) => p.slice(p.indexOf('DESIGN:'), p.indexOf('SIZE:'))
  const first = piecePrompt(singles[0], 'wide', false)
  for (const piece of singles) {
    const prompt = piecePrompt(piece, 'wide', false)
    assert.equal(shot(prompt), shot(first), piece.key)
    assert.equal(design(prompt), design(first), piece.key)
    // The wood and the fabric come from the locked bed, never from the piece's own words.
    assert.doesNotMatch(piece.words('wide'), /walnut|oak|teak|sheesham|mango|beige|grey fabric|leather/i, piece.key)
  }
})

test('twin beds say which headboard was chosen, and draw one bedside table between two beds', () => {
  const twin = pieceOf('bed_twin')!
  assert.match(piecePrompt(twin, 'wide', false), /ONE continuous headboard runs behind both beds/)
  assert.match(piecePrompt(twin, 'bed', false), /Each bed has its own headboard/)
  assert.equal(twin.boxes('wide').length, 6) // headboard, two bases, two mattresses, one bedside table
  assert.equal(twin.boxes('bed').length, 7)
})

test('a change to a room piece names the piece, and uses the bed for colour only', () => {
  const prompt = changePrompt('Make the legs thicker.', true, 'study table')
  assert.match(prompt, /current studio photograph of a hotel study table/)
  assert.match(prompt, /Make ONLY this change to it: Make the legs thicker\. Keep everything else exactly/)
  assert.match(prompt, /IMAGE 2 is the bed of the same collection.*do not add the bed to the picture/)
  for (const chip of PIECE_CHANGE_CHIPS) assert.equal(instructionProblem(chip), null, chip)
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

test('a room piece waits for the locked bed, and its own lock stops it, both before any credit is taken', () => {
  for (const refusal of ['fail(409, BED_NOT_LOCKED', 'fail(409, PIECE_LOCKED', 'fail(409, isBed ? LOCKED : PIECE_LOCKED']) {
    assert.ok(GENERATE.indexOf(refusal) > 0, refusal)
    assert.ok(GENERATE.indexOf(refusal) < GENERATE.indexOf('spendCredits('), refusal)
  }
  // The piece key comes from the browser: it is looked up in the list, never used as typed.
  assert.match(GENERATE, /ROOM_PIECES\.find\(p => p\.key === body\.piece\)/)
  assert.match(ONE, /if \(!pieceOf\(piece\)\) return fail\(400/)
})

test('one locked picture for each piece of a collection, and only a generated picture', () => {
  const sql = read('supabase/migrations/20270908000000_hotel_catalog_piece_locks.sql')
  assert.match(sql, /create unique index if not exists hotel_catalog_pictures_one_locked_per_piece\s+on public\.hotel_catalog_pictures \(collection_id, piece\) where locked_at is not null/)
  assert.match(sql, /check \(locked_at is null or kind = 'generated'\)/)
  assert.doesNotMatch(sql, /create policy|grant /i)
  // The route releases the old lock before it sets the new one, so the index never refuses a change of mind.
  assert.ok(ONE.indexOf("update({ locked_at: null, locked_by: null })") < ONE.indexOf('update({ locked_at: now, locked_by: auth.userId })'))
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
