// Hotel Catalog, step 4: the 4K pictures and the catalog PDF.
//
// Run:
//   npx tsx --test src/lib/hotelCatalog/finalsAndPdf.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { bedDimensions, buildCatalogPdf, CODE, drawCatalog, MATERIALS, MAX_PDF_BYTES, pieceCode, SHEETS, specRows } from './catalogPdf'
import { downloadName, finalFactor, finalPath, finalSize } from './finals'
import { pieceOf, PIECES } from './pieces'
import { DEFAULT_SIZES as D } from './sizes'

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')
const API = 'src/app/api/image-editor/catalog/collections'

test('a 4K picture keeps the locked picture’s exact shape, with a 3840 long side', () => {
  // The two sizes the picture model makes: 4:3 pieces and 3:2 rooms (measured on the test pictures).
  assert.deepEqual(finalSize(1200, 896), { width: 3840, height: 2867 })
  assert.deepEqual(finalSize(1264, 848), { width: 3840, height: 2576 })
  assert.deepEqual(finalSize(896, 1200), { width: 2867, height: 3840 })
  // The enlargement asked for reaches 4K and is never more than the enlarger takes.
  assert.equal(finalFactor(1200, 896), 3.2)
  assert.equal(finalFactor(1264, 848), 3.04)
  assert.equal(finalFactor(400, 300), 4)
  assert.equal(finalPath('c1', 'p1'), 'c1/final/p1.jpg')
  assert.equal(downloadName('Trial 1 / walnut', 'Business hotel: bed wall'), 'Trial 1 walnut - Business hotel bed wall 4K.jpg')
})

test('each piece’s page gives its size in mm and inches, its features and the materials, and no price', () => {
  const rows = (key: string, finish = '') => Object.fromEntries(specRows(pieceOf(key)!, finish, D))
  assert.equal(rows('study_table')['Size (W x D x H)'], '1220 x 610 x 760 mm (48 x 24 x 30 in)')
  assert.equal(rows('study_chair')['Seat height'], '455 mm (18 in)')
  assert.equal(rows('pantry_unit').Features, 'Mini fridge behind a door, one drawer, marble top, 3-inch wooden rim at the back and sides')
  assert.equal(rows('study_chair').Features, SHEETS.study_chair.features)
  assert.equal(rows('bed_king').Mattress, '1830 x 1980 mm (72 x 78 in)')
  assert.match(rows('bed_king')['Overall (W x D x H)'], /^\d+ x \d+ x 1120 mm \(\d+ x \d+ x 44 in\)$/)
  assert.match(rows('bed_twin').Mattresses, /^Two, each 1065 x 1980 mm \(42 x 78 in\)/)
  assert.equal(rows('sofa')['Design style'], 'Contemporary hospitality')
  assert.match(rows('sofa').Application, /Hotel guest rooms/)
  assert.equal(rows('bench').Materials, MATERIALS)
  assert.equal(rows('bench').Finish, undefined, 'an empty finish is left out')
  assert.equal(rows('bench', '  Walnut   veneer ').Finish, 'Walnut veneer')
  for (const piece of PIECES) {
    for (const [label, value] of specRows(piece, 'x', D)) assert.doesNotMatch(`${label} ${value}`, /price|rs\.?\s?\d|₹|\$/i, piece.key)
  }
})

test('every piece has its code letters and a line, and a piece code needs a typed collection code', () => {
  for (const piece of PIECES) assert.ok(SHEETS[piece.key]?.code && SHEETS[piece.key].line, piece.key)
  const letters = PIECES.map(p => SHEETS[p.key].code)
  assert.equal(new Set(letters).size, letters.length, 'no two pieces share letters')
  assert.equal(pieceCode('T1', 'bed_king'), 'BOE-T1-KB')
  assert.equal(pieceCode('', 'bed_king'), null)
  assert.equal(pieceCode('T1', 'not_a_piece'), null)
  assert.ok(CODE.test('T1') && CODE.test('WH-01') && !CODE.test('t1') && !CODE.test('ABCDEFGHIJK') && !CODE.test('T 1'))
})

test('the king bed’s dimension view gives the sizes its picture was made at', () => {
  const d = bedDimensions(D)
  // A 76-inch base on a 72-inch mattress, an 18-inch bedside table each side, the headboard behind them, 44 high.
  assert.equal(d.bedWidth, D.bed_king.w + 4)
  assert.equal(d.overallWidth, d.bedLeft + d.bedWidth + 3 + D.bedside.w + 1)
  assert.equal(d.overallDepth, D.bed_king.l + 4 + 3)
  assert.equal(d.height, 44)
  const wide = bedDimensions({ ...D, bed_king: { w: 76, l: 80 } })
  assert.equal(wide.bedWidth, 80)
  assert.equal(wide.overallDepth, 87)
})

test('the catalog has a cover, a page per room and per piece, and a back page, and fits the size limit', async () => {
  const picture = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#a0785a' } }).jpeg().toBuffer()
  const [room, piece] = await Promise.all([picture(1264, 848), picture(1200, 896)])
  const input = {
    title: 'Test collection', finish: 'Walnut', code: 'T1', logo: null, cover: room,
    rooms: [{ label: 'Business hotel: bed wall', image: room }],
    pieces: [{ key: 'bed_king', image: piece, sizes: D }, { key: 'not_a_piece', image: piece, sizes: D }, { key: 'sofa', image: piece, sizes: D }],
  }
  const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length
  const drawn = await drawCatalog(input)
  assert.equal(drawn.subarray(0, 5).toString(), '%PDF-')
  assert.equal(pages(drawn), 1 + 1 + 2 + 1, 'cover, one room, two real pieces (the unknown key is skipped), back page')
  // The longest title and finish still fit their page: nothing spills onto an extra page.
  const long = await drawCatalog({ ...input, title: 'T'.repeat(80), finish: 'Walnut veneer, matte finish; '.repeat(6).slice(0, 160), code: 'ABCDEFGHIJ' })
  assert.equal(pages(long), 5)
  assert.equal(pages(await drawCatalog({ ...input, code: '' })), 5, 'no code: the name takes its place')
  const built = await buildCatalogPdf(input)
  assert.ok(built && built.byteLength <= MAX_PDF_BYTES)
})

test('locking makes the 4K picture only after the lock is saved, and the enlarger is called once and costs no credits', () => {
  const one = read(`${API}/[id]/route.ts`)
  const finals = read('src/lib/hotelCatalog/finals.ts')
  assert.equal((one.match(/return answer\(\)/g) ?? []).length, 2, 'both lock paths answer through the 4K step')
  assert.ok(one.indexOf('const answer = async') < one.indexOf('return answer()'))
  assert.match(one, /export const maxDuration = 60/)
  assert.equal((finals.match(/callFal\(/g) ?? []).length, 1)
  assert.doesNotMatch(finals + one, /spendCredits/)
  // Made once: a picture that already has its 4K version is not sent again.
  assert.match(finals, /if \(\(await finalIds\(svc, collectionId\)\)\.has\(pictureId\)\) return null/)
})

test('the PDF needs "Use", refuses before reading pictures until the bed is locked, and uses locked pictures only', () => {
  const pdf = read(`${API}/[id]/pdf/route.ts`)
  const first = pdf.split('export async function POST')[1].split('\n').find(line => line.includes('await '))!
  assert.match(first, /authorizeCatalogCaller\(req, 'create'\)/)
  assert.ok(pdf.indexOf('Lock the king bed first') < pdf.indexOf(".from('hotel_catalog_pictures')"))
  assert.match(pdf, /\.or\(`locked_at\.not\.is\.null,id\.eq\.\$\{collection\.locked_picture_id\}`\)/)
  assert.doesNotMatch(pdf, /spendCredits|callFal/)
  // A typed code is checked before anything is read.
  assert.ok(pdf.indexOf('CODE.test(code)') > 0 && pdf.indexOf('CODE.test(code)') < pdf.indexOf('await readCollection'))
})

test('both routes ship sharp’s library, and the PDF route the logo', () => {
  const config = read('next.config.ts')
  assert.match(config, /'\/api\/image-editor\/catalog\/collections\/\\\\\[id\\\\\]': \['\.\/node_modules\/@img\/sharp-libvips-linux-x64/)
  assert.match(config, /'\/api\/image-editor\/catalog\/collections\/\\\\\[id\\\\\]\/pdf': \[\s*'\.\/node_modules\/@img\/sharp-libvips-linux-x64\/\*\*\/\*',\s*'\.\/public\/branding\/boe-one-logo-horizontal\.png'/)
})
