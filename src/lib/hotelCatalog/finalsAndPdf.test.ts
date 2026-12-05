// Hotel Catalog, step 4: the 4K pictures and the catalog PDF.
//
// Run:
//   npx tsx --test src/lib/hotelCatalog/finalsAndPdf.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { buildCatalogPdf, catalogFileName, COVER_LINES, drawCatalog, MATERIALS, MAX_PDF_BYTES, specRows } from './catalogPdf'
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

test('each piece’s page gives its size in inches and cm and the materials, and no price', () => {
  const rows = (key: string, finish = '') => Object.fromEntries(specRows(pieceOf(key)!, finish, D))
  assert.equal(rows('study_table')['Size (W x D x H)'], '48 x 24 x 30 in (122 x 61 x 76 cm)')
  assert.equal(rows('study_chair')['Seat height'], '18 in (46 cm)')
  assert.equal(rows('pantry_unit').Details, 'Mini fridge behind a door, one drawer, marble top, 3-inch wooden rim at the back and sides')
  assert.equal(rows('bed_king').Mattress, '72 x 78 in (183 x 198 cm)')
  assert.match(rows('bed_twin').Mattresses, /^Two, each 42 x 78 in/)
  assert.equal(rows('bench').Materials, MATERIALS)
  assert.equal(rows('bench').Finish, undefined, 'an empty finish is left out')
  assert.equal(rows('bench', '  Walnut   veneer ').Finish, 'Walnut veneer')
  for (const piece of PIECES) {
    for (const [label, value] of specRows(piece, 'x', D)) assert.doesNotMatch(`${label} ${value}`, /price|rs\.?\s?\d|₹|\$/i, piece.key)
  }
})

test('the catalog has a cover, a page per room and per piece, and a back page, and fits the size limit', async () => {
  const picture = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#a0785a' } }).jpeg().toBuffer()
  const [room, piece] = await Promise.all([picture(1264, 848), picture(1200, 896)])
  const input = {
    title: 'Test collection', finish: 'Walnut', logo: null, cover: room,
    rooms: [{ label: 'Business hotel: bed wall', image: room }],
    pieces: [{ key: 'bed_king', image: piece, sizes: D }, { key: 'not_a_piece', image: piece, sizes: D }, { key: 'sofa', image: piece, sizes: D }],
  }
  const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length
  const drawn = await drawCatalog(input)
  assert.equal(drawn.subarray(0, 5).toString(), '%PDF-')
  assert.equal(pages(drawn), 1 + 1 + 2 + 1, 'cover, one room, two real pieces (the unknown key is skipped), back page')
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
})

test('both routes ship sharp’s library, and the PDF route the logo', () => {
  const config = read('next.config.ts')
  assert.match(config, /'\/api\/image-editor\/catalog\/collections\/\\\\\[id\\\\\]': \['\.\/node_modules\/@img\/sharp-libvips-linux-x64/)
  assert.match(config, /'\/api\/image-editor\/catalog\/collections\/\\\\\[id\\\\\]\/pdf': \[\s*'\.\/node_modules\/@img\/sharp-libvips-linux-x64\/\*\*\/\*',\s*'\.\/public\/branding\/boe-one-logo-horizontal\.png'/)
})

// Owner, 5 Dec 2026 (plan step 5): each edition is its own catalog, to be sent to its own kind of hotel.
test('the catalog PDF says its edition: the cover line, the plain summary, the file name and the built-in sizes', async () => {
  assert.equal(catalogFileName('Travis', 'business'), 'Travis - Business hotel.pdf')
  assert.equal(catalogFileName('Travis / teal', 'resort'), 'Travis teal - Resort.pdf')
  assert.equal(catalogFileName('***', 'resort'), 'Hotel catalog - Resort.pdf')
  assert.match(COVER_LINES.business, /^Business hotel edition: built-in furniture, made to size and installed on site$/)
  assert.match(COVER_LINES.resort, /^Resort edition/)
  const rows = (key: string, edition: 'resort' | 'business' = 'resort') => Object.fromEntries(specRows(pieceOf(key)!, '', D, edition))
  assert.equal(rows('bed_king', 'business')['Bedside tables'], 'One each side, wall-hung, 20 x 16 x 12 in (51 x 41 x 30 cm), top 24 in (61 cm) above the floor')
  assert.ok(rows('bed_king')['Bedside tables'].startsWith('One each side, ' + D.bedside.w + ' x ' + D.bedside.d + ' x ' + D.bedside.h + ' in') && !/wall-hung/.test(rows('bed_king')['Bedside tables']), 'Resort unchanged')
  const desk = rows('desk_tv_wall', 'business')
  assert.equal(desk['Size (W x D x H)'], '120 x 22 x 48 in (305 x 56 x 122 cm)')
  assert.equal(desk['Top height'], '30 in (76 cm)')
  assert.match(desk.Details, /end panel under the desk end, a hung two-drawer TV cabinet/)
  assert.equal(desk.Installation, 'Made to size for the room and fixed to the wall on site')
  assert.equal(rows('bedside_wall', 'business')['Top height'], '24 in (61 cm)')
  assert.equal(rows('study_chair', 'business').Installation, undefined, 'a loose seat is not built in')
  assert.equal(rows('study_table')['Top height'], undefined)
  const pdfRoute = read(`${API}/[id]/pdf/route.ts`)
  assert.ok(pdfRoute.includes('edition: collection.edition,') && pdfRoute.includes('summary: briefSummary(collection.design_theme),'))
  assert.ok(pdfRoute.includes('const fileName = catalogFileName(title, collection.edition)'))
  const picture = await sharp({ create: { width: 1200, height: 896, channels: 3, background: '#a0785a' } }).jpeg().toBuffer()
  const drawn = await drawCatalog({ title: 'T', finish: '', logo: null, cover: picture, rooms: [], pieces: [{ key: 'desk_tv_wall', image: picture, sizes: D }], edition: 'business', summary: 'Built into the walls and made to fit each room.' })
  assert.equal((drawn.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 3, 'cover, one piece, back page')
})
