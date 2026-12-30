// Hotel Catalog: BOE's own five pages in the client's catalogue, and replacing the photos on them.
//
// Run:
//   npm run test:file -- src/lib/hotelCatalog/boePages.test.ts
//
// The pixel comparison with the owner's design is scripts/dev/compare-hotel-catalogue-boe-pages.mts (local: the photos are
// never in git). Here plain pictures stand in.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { BOE_PAGES, BOE_PHOTOS, boePageOf, boePhotoOf, cropFor, originalPath, printWidth, replacedPath } from './boePages'
import { contentsPagesFor } from './master'
import { buildBook, type BookEntry } from './masterPdf'

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')
const plain = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#8a6d55' } }).jpeg().toBuffer()

async function book(replaced: boolean, keep: (id: string) => boolean = () => true) {
  const photo = await plain(900, 672), bed = await plain(900, 672)
  const boe = BOE_PAGES.filter(p => keep(p.id)).map(p => ({ place: p.place, entry: {
    kind: 'boe', page: p.key, label: p.label,
    photos: async () => new Map(BOE_PHOTOS.filter(x => x.page === p.key).map(x => [x.key, { bytes: photo, replaced }])),
  } satisfies BookEntry }))
  const collection: BookEntry = {
    kind: 'collection', title: 'Atlantis', edition: 'Resort edition', construction: 'Wood', rooms: [], finishes: [],
    pieces: [{ key: 'bed_king', name: 'King bed', size: '' }], pictures: async () => new Map([['bed_king', bed]]),
  }
  const bytes = await buildBook([...boe.filter(b => b.place === 'intro').map(b => b.entry), collection, ...boe.filter(b => b.place === 'end').map(b => b.entry)], 'Test')
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise
  const pages = await Promise.all(Array.from({ length: doc.numPages }, async (_, i) => {
    const page = await doc.getPage(i + 1)
    const words = (await page.getTextContent()).items.map(t => 'str' in t ? t.str : '').join('|').replace(/[\s|]+/g, ' ')
    const links = (await page.getAnnotations()) as { dest?: string; url?: string }[]
    return { words, links }
  }))
  const contents = await doc.getDestination('contents')
  return { pages, contentsPage: contents ? await doc.getPageIndex(contents[0]) + 1 : null, outline: (await doc.getOutline()).map(o => o.title) }
}

test('the four pages open the catalogue, the enquiry page closes it, and both links go to the contents page', async () => {
  for (const replaced of [false, true]) {
    const { pages, contentsPage, outline } = await book(replaced)
    assert.equal(pages.length, 8, 'four, contents, two of the collection, one')
    assert.equal(contentsPage, 5, 'made even for one collection')
    assert.match(pages[0].words, /Hotel furniture collections/)
    assert.match(pages[7].words, /your next project\./)
    for (const n of [0, 7]) {
      assert.ok(pages[n].links.some(l => l.dest === 'contents'), `page ${n + 1}`)
      assert.doesNotMatch(pages[n].words, /\/ 08/, 'the cover and the last page have no number')
    }
    for (const n of [1, 2, 3]) assert.ok(pages[n].words.includes(`0${n + 1} / 08`), `page ${n + 1} counts the whole catalogue`)
    assert.match(pages[5].words, /06 \/ 08/)
    assert.deepEqual(pages[7].links.flatMap(l => l.url ?? []).sort(), ['https://bestofexports.com/', 'mailto:info@bestofexports.com', 'tel:+918003034966'])
    assert.deepEqual([outline[0], outline.at(-1)], ['Cover', 'Project enquiries'])
  }
})

test('a page can be left out; with neither link page, one collection has no contents page', async () => {
  const { pages, contentsPage } = await book(false, id => id === 'boe-about')
  assert.equal(pages.length, 3)
  assert.equal(contentsPage, null)
  assert.doesNotMatch(pages[0].words, /Contents/)
  assert.deepEqual([contentsPagesFor(1), contentsPagesFor(1, true), contentsPagesFor(0, true), contentsPagesFor(23, true)], [0, 1, 0, 2])
})

test('a new photo fills its frame, is never stretched, and stays inside itself', () => {
  for (const frame of BOE_PHOTOS) for (const [iw, ih] of [[4000, 3000], [3000, 4000], [500, 5000]]) for (const zoom of [0.5, 1, 2.5]) for (const at of [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }, { x: -3, y: 9 }]) {
    const c = cropFor(iw, ih, frame, zoom, at)
    assert.ok(Math.abs(c.w / c.h - frame.w / frame.h) < 1e-9, 'the frame’s shape')
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= iw + 1e-6 && c.y + c.h <= ih + 1e-6, `${frame.key} ${iw}x${ih}`)
  }
  assert.equal(printWidth(boePhotoOf('woodworking')!), 655)
})

test('every photo has its own frame and file, and only a key of the list ever becomes a path', () => {
  assert.equal(new Set(BOE_PHOTOS.map(p => p.key)).size, 10)
  for (const p of BOE_PAGES) assert.ok(BOE_PHOTOS.some(x => x.page === p.key), p.label)
  for (const p of BOE_PHOTOS) assert.notEqual(originalPath(p.key), replacedPath(p.key), 'the first photo is never overwritten')
  for (const bad of ['../x', '', null, 'cover']) assert.equal(boePhotoOf(bad), undefined)
  assert.equal(boePageOf('cover'), undefined)
  const route = read('src/app/api/image-editor/catalog/master/photos/route.ts')
  for (const method of ['POST', 'DELETE']) {
    const body = route.split(`export async function ${method}`)[1]
    assert.match(body.split('\n').find(l => l.includes('await '))!, /authorizeCatalogCaller\(req, 'approve'\)/)
    assert.ok(body.indexOf('if (!photo) return') < body.indexOf('.storage.'))
  }
  assert.doesNotMatch(route, /originalPath/)
})

test('no photo is in the public repository', () => {
  const files = execFileSync('git', ['ls-files', 'assets/hotel-catalogue', 'src/lib/hotelCatalog', 'src/app/catalog-manager/hotel'], { encoding: 'utf8' })
  assert.doesNotMatch(files, /\.(jpe?g|webp)$/m)
})
