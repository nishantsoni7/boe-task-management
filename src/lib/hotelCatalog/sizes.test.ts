// Hotel Catalog: the standard sizes (sizes.ts) and how every new picture follows them.
//
// Run:
//   npx tsx --test src/lib/hotelCatalog/sizes.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { bedPrompt } from './catalog'
import { specRows } from './catalogPdf'
import { pieceOf, piecePrompt, PIECES, ROOM_PIECES, sizeText } from './pieces'
import { roomPieces, roomPrompt, ROOMS } from './rooms'
import { BED_CAMERA, bedCamera, bedKingBoxes, outerSize } from './sizeGuide'
import { completeSizes, DEFAULT_SIZES as D, madeAtOldSize, SIZE_GROUPS, sizesProblem, type Sizes } from './sizes'

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')
const withSizes = (change: Sizes): Sizes => {
  const s = completeSizes(D)
  for (const [k, g] of Object.entries(change)) s[k] = { ...s[k], ...g }
  return s
}
/** A whole set of sizes different from the owner's in every number. */
const BIG = withSizes({
  bed_king: { w: 76, l: 80 }, bed_twin: { w: 48, l: 80 }, bedside: { w: 22, d: 18, h: 24 },
  study_table: { w: 60, d: 30, h: 30 }, study_chair: { w: 20, d: 22, h: 36, seat: 19 }, wardrobe: { w: 48, d: 24, h: 84 },
  lounge_chair: { w: 30, d: 32, h: 34, seat: 18 }, coffee_table: { w: 44, d: 26, h: 16 }, coffee_table_round: { dia: 30, h: 16 },
  bench: { w: 48, d: 16, h: 18 }, luggage_rack: { w: 32, d: 20, h: 22 }, pantry_unit: { w: 30, d: 24, h: 36 },
  tv_unit: { w: 60, d: 18, h: 22 }, sofa: { w: 72, d: 34, h: 30, seat: 18 },
})

test('the owner’s sizes are every piece of the room set, and pass the check they are saved through', () => {
  assert.deepEqual(SIZE_GROUPS.map(g => g.key), PIECES.map(p => p.key))
  assert.equal(sizesProblem(D), null)
  assert.equal(sizesProblem(BIG), null)
  assert.deepEqual(completeSizes(null), D, 'a picture with no sizes stored was made at the owner’s sizes')
})

test('at the owner’s sizes the block models are the tested ones', () => {
  // The literal boxes of 3 Dec 2026, before sizes could change (the words were compared in full when this was built).
  assert.deepEqual(bedKingBoxes('wide', D), [[0, 82, 0, 120, 3, 44], [22, 0, 0, 76, 82, 12], [24, 2, 12, 72, 78, 10], [1, 64, 0, 18, 18, 20], [101, 64, 0, 18, 18, 20]])
  assert.deepEqual(bedKingBoxes('bed', D)[0], [22, 82, 0, 76, 3, 44])
  assert.deepEqual(bedCamera(D), BED_CAMERA)
  assert.deepEqual(pieceOf('bed_twin')!.boxes('bed', D), [[0, 82, 0, 46, 3, 44], [66, 82, 0, 46, 3, 44], [0, 0, 0, 46, 82, 12], [66, 0, 0, 46, 82, 12], [2, 2, 12, 42, 78, 10], [68, 2, 12, 42, 78, 10], [47, 64, 0, 18, 18, 20]])
  assert.deepEqual(pieceOf('study_chair')!.boxes('wide', D), [[0, 0, 14, 18, 18, 4], [0, 18, 14, 18, 2, 19], [0, 0, 0, 2, 2, 14], [16, 0, 0, 2, 2, 14], [0, 18, 0, 2, 2, 14], [16, 18, 0, 2, 2, 14]])
  assert.deepEqual(pieceOf('sofa')!.boxes('wide', D), [[5, 0, 9, 50, 26, 8], [5, 26, 9, 50, 6, 23], [0, 0, 0, 5, 32, 24], [55, 0, 0, 5, 32, 24]])
  assert.equal(sizeText(pieceOf('study_chair')!, D), '18 x 20 x 33, seat height 18')
  assert.equal(sizeText(pieceOf('coffee_table_round')!, D), '24 across x 18')
})

test('every piece’s block model is exactly the size typed, at the owner’s sizes and at changed ones', () => {
  for (const sizes of [D, BIG]) {
    for (const piece of ROOM_PIECES.filter(p => !p.bedSet)) {
      const z = sizes[piece.key]
      const want = z.dia !== undefined ? [z.dia, z.dia, z.h] : [z.w, z.d, z.h]
      assert.deepEqual(outerSize(piece.boxes('wide', sizes)), want, piece.key)
      // Every part is a real block: nothing of zero or negative size, nothing below the floor.
      for (const b of piece.boxes('wide', sizes)) assert.ok(b[3] > 0 && b[4] > 0 && b[5] > 0 && b[2] >= 0, `${piece.key} ${b}`)
    }
  }
  // The beds grow with their mattress and bedside tables.
  // bedside + gap + base (mattress + 4) + gap + bedside + 1 wide; base depth + the 3 inch headboard deep.
  assert.deepEqual(outerSize(bedKingBoxes('wide', BIG)), [22 + 4 + 80 + 3 + 22 + 1, 84 + 3, 44])
  assert.equal(bedKingBoxes('wide', BIG)[2][3], 76)
  assert.equal(bedCamera(BIG).lookAt[0], outerSize(bedKingBoxes('wide', BIG))[0] / 2)
})

test('the words sent with a new picture carry the changed numbers and keep every other word', () => {
  const table = pieceOf('study_table')!
  const before = piecePrompt(table, 'wide', false, D), after = piecePrompt(table, 'wide', false, BIG)
  assert.match(after, /A hotel study table \(writing desk\), 60 inches wide, 30 inches deep, 30 inches high\./)
  assert.equal(after.replace(/\d+(\.\d+)?/g, '#'), before.replace(/\d+(\.\d+)?/g, '#'), 'only the numbers differ')
  assert.match(bedPrompt(1, 'wide', BIG), /a king mattress \(76 inches wide, 80 inches long, 10 inches thick\).*each a simple cube 22 inches wide, 18 inches deep and 24 inches high/)
  assert.match(piecePrompt(pieceOf('bed_twin')!, 'wide', false, BIG), /a single mattress 48 inches wide, 80 inches long/)
  assert.match(piecePrompt(pieceOf('sofa')!, 'wide', false, BIG), /72 inches wide, about 34 inches deep and 30 inches high, with a seat height of 18 inches/)
})

test('a room describes each locked piece at the sizes its own picture was made at', () => {
  const [hero, entrance] = ROOMS
  const locked = new Set(['bed_king', 'bench', 'tv_unit', 'study_table'])
  const sizesOf = (key: string) => (key === 'bench' ? BIG : D)
  const prompt = roomPrompt(hero, roomPieces(hero, 'king', locked), sizesOf) + roomPrompt(entrance, roomPieces(entrance, 'king', locked), sizesOf)
  assert.match(prompt, /the mattress is 72 inches wide and 78 inches long/)
  assert.match(prompt, /the bench \(48 inches wide, 16 deep and 18 high\)/)
  assert.match(prompt, /the study table \(48 inches wide, 24 deep and 30 high\)/)
})

test('the PDF page gives the sizes the picture was made at', () => {
  const rows = (key: string, sizes: Sizes) => Object.fromEntries(specRows(pieceOf(key)!, '', sizes))
  assert.equal(rows('wardrobe', BIG)['Size (W x D x H)'], '48 x 24 x 84 in (122 x 61 x 213 cm)')
  assert.equal(rows('lounge_chair', BIG)['Seat height'], '18 in (46 cm)')
  assert.equal(rows('bed_king', BIG).Mattress, '76 x 80 in (193 x 203 cm)')
  assert.match(rows('bed_twin', BIG)['Bedside table'], /22 x 18 x 24 in/)
  assert.equal(rows('pantry_unit', BIG).Details, 'Mini fridge behind a door, one drawer, marble top, 3-inch wooden rim at the back and sides')
})

test('sizes are refused in plain words when a number is missing, out of range, not a half inch, or a seat is too high', () => {
  const bad: Array<[unknown, RegExp]> = [
    [null, /could not be read/],
    [{}, /King mattress: every size is needed/],
    [withSizes({ wardrobe: { h: 0 } }), /Wardrobe: the height must be between 12 and 240 inches/],
    [withSizes({ sofa: { w: 300 } }), /Sofa: the width must be between/],
    [withSizes({ bench: { d: 18.3 } }), /Bench: use whole or half inches/],
    [withSizes({ study_chair: { seat: 30 } }), /Study chair: the seat height must be at least 6 inches below the full height/],
    [withSizes({ bedside: { w: NaN } }), /Bedside table: give the width in inches/],
    [{ ...D, tv_unit: { w: '48', d: 16, h: 24 } }, /TV unit: give the width in inches/],
  ]
  for (const [sizes, message] of bad) assert.match(sizesProblem(sizes) ?? 'null', message, JSON.stringify(sizes))
  assert.equal(sizesProblem(withSizes({ bench: { w: 48.5 } })), null)
  // What is stored keeps only the known pieces and numbers.
  const stored = completeSizes({ ...BIG, extra: { w: 1 }, sofa: { ...BIG.sofa, colour: 3 } })
  assert.deepEqual(Object.keys(stored), SIZE_GROUPS.map(g => g.key))
  assert.deepEqual(stored.sofa, BIG.sofa)
})

test('a picture is marked old only when the sizes it depends on changed', () => {
  const sofaOnly = withSizes({ sofa: { w: 72 } })
  assert.equal(madeAtOldSize('sofa', D, sofaOnly), true)
  assert.equal(madeAtOldSize('study_table', D, sofaOnly), false)
  // A bed set carries the bedside tables, so a new bedside size marks both beds and the bedside table.
  const bedside = withSizes({ bedside: { h: 22 } })
  for (const key of ['bed_king', 'bed_twin', 'bedside']) assert.equal(madeAtOldSize(key, D, bedside), true, key)
  assert.equal(madeAtOldSize('wardrobe', D, bedside), false)
  // A room picture has no sizes of its own.
  assert.equal(madeAtOldSize(ROOMS[0].key, D, BIG), false)
  assert.equal(madeAtOldSize('sofa', D, D), false)
})

// ── The doors ───────────────────────────────────────────────────────────────────────────────────────────────
const SIZES_ROUTE = read('src/app/api/image-editor/catalog/sizes/route.ts')
const GENERATE = read('src/app/api/image-editor/catalog/collections/[id]/generate/route.ts')
const SERVER = read('src/lib/hotelCatalog/server.ts')

test('anyone with View reads the sizes; only "Lock catalog designs" saves them, after the check, keeping known numbers only', () => {
  assert.deepEqual([...SIZES_ROUTE.matchAll(/authorizeCatalogCaller\(req, '([a-z]+)'\)/g)].map(m => m[1]), ['view', 'approve'])
  for (const handler of SIZES_ROUTE.split(/export async function /).slice(1)) {
    assert.match(handler.split('\n').find(line => line.includes('await '))!, /authorizeCatalogCaller\(req, /)
  }
  assert.ok(SIZES_ROUTE.indexOf('sizesProblem(body.sizes)') < SIZES_ROUTE.indexOf(".from('hotel_catalog_sizes')"))
  assert.match(SIZES_ROUTE, /const sizes = completeSizes\(body\.sizes\)/)
  assert.doesNotMatch(SIZES_ROUTE, /FAL_KEY|callFal|spendCredits/)
})

test('a new picture follows the saved sizes and stores them; a change keeps its parent’s; a failed read makes nothing', () => {
  assert.ok(GENERATE.indexOf('readSizes(svc)') < GENERATE.indexOf('spendCredits('), 'the sizes are read before any credit is taken')
  assert.match(GENERATE, /piece\.boxes\(headboard, standard\.sizes\)/)
  assert.match(GENERATE, /piecePrompt\(piece, headboard, !!photo, standard\.sizes, collection\.design_theme\)/)
  assert.match(GENERATE, /guideSvg\(bedKingBoxes\(headboard, standard\.sizes\), bedCamera\(standard\.sizes\)\)/)
  assert.match(GENERATE, /bedPrompt\(references\.length, headboard, standard\.sizes, collection\.design_theme\)/)
  assert.match(GENERATE, /sizes = isRoom \? null : completeSizes\(parent\.sizes\)/)
  assert.match(GENERATE, /created_by: userId, sizes,/)
  assert.match(SERVER, /if \(error\) throw new Error\(`hotel catalog sizes could not be read/)
})

test('the old-size note is one string, so the space after the piece name survives', () => {
  // Live on 3 Dec 2026 the text run with an entity rendered "study tableto follow".
  assert.match(read('src/app/catalog-manager/hotel/[id]/page.tsx'), /\{`Made at an old standard size\. Make a fresh \$\{isBed \? 'bed picture' : name\} to follow today's sizes\.`\}/)
})

test('the migration adds one closed single-row table and one empty column, and changes no row', () => {
  const sql = read('supabase/migrations/20270909000000_hotel_catalog_sizes.sql')
  assert.match(sql, /id\s+boolean\s+primary key default true check \(id\)/)
  assert.match(sql, /alter table public\.hotel_catalog_sizes enable row level security;/)
  assert.match(sql, /revoke all on table public\.hotel_catalog_sizes from anon, authenticated;/)
  assert.match(sql, /add column if not exists sizes jsonb;/)
  assert.doesNotMatch(sql, /create policy|grant |update public\.|insert into|delete from/i)
})
