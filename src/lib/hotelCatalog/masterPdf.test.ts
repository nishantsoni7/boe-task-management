// Hotel Catalog: the client's catalogue (one collection, several, or the master of all) and its list.
//
// Run:
//   npm run test:file -- src/lib/hotelCatalog/masterPdf.test.ts
//
// The pixel comparison with the approved artwork is scripts/dev/compare-hotel-catalogue.mts (local: its pictures are never
// in git). Here plain coloured pictures stand in, and the approved positions are held as numbers.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { arrange, bookFileName, catalogueSize, cleanPages, cleanSheet, CROP_W, startingSheet, type SavedPage } from './master'
import { buildBook, fillWindow, planSheets, productBox, titleLines, type BookCollection, type BookEntry, type BookPiece } from './masterPdf'
import { pendingPieces, piecesFor } from './pieces'
import { DEFAULT_SIZES } from './sizes'

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')
const pieces = (keys: string[]): BookPiece[] => keys.map(key => ({ key, name: piecesFor('resort').concat(piecesFor('business')).find(p => p.key === key)!.label, size: catalogueSize(key, DEFAULT_SIZES) }))
const APPROVED = ['bed_king', 'bed_twin', 'bedside', 'lounge_chair', 'coffee_table', 'sofa', 'wardrobe', 'study_table', 'tv_unit', 'study_chair', 'pantry_unit', 'luggage_rack']
const refs = (keys: string[]) => planSheets(pieces(keys)).map(s => [s.section, [s.anchor, ...s.large, ...s.small].filter(p => !!p).map(p => `${p.ref} ${p.key}`)])

test('the approved twelve pieces take the approved places, whatever order they arrive in', () => {
  const sheets = planSheets(pieces([...APPROVED].reverse()))
  assert.equal(sheets.length, 2)
  const [sleep, work] = sheets
  assert.deepEqual([...sleep.large, ...sleep.small].map(p => p.key), APPROVED.slice(0, 6))
  assert.equal(work.anchor?.key, 'wardrobe')
  assert.deepEqual([work.anchor!, ...work.large, ...work.small].map(p => p.key), APPROVED.slice(6))
  assert.deepEqual([...sleep.large, ...sleep.small, work.anchor!, ...work.large, ...work.small].map(p => p.ref), APPROVED.map((_, i) => String(i + 1).padStart(2, '0')))
})

test('every piece of every size of collection is shown once, and no extra page holds one piece alone', () => {
  for (const edition of ['resort', 'business'] as const) {
    const all = piecesFor(edition).map(p => p.key)
    for (let mask = 1; mask < 2 ** all.length; mask++) {
      const keys = all.filter((_, i) => mask & (1 << i))
      const sheets = planSheets(keys.map(key => ({ key, name: key, size: '' })))
      const shown = sheets.map(s => [s.anchor, ...s.large, ...s.small].filter(p => !!p))
      assert.deepEqual(shown.flat().map(p => p.key).sort(), [...keys].sort())
      for (const section of ['sleep', 'work']) {
        const mine = shown.filter((_, i) => sheets[i].section === section)
        if (mine.length > 1) assert.ok(mine.every(s => s.length > 1), keys.join())
      }
    }
  }
  assert.deepEqual(refs(piecesFor('resort').map(p => p.key)).map(s => s[0]), ['sleep', 'sleep', 'work'], 'the full Resort range takes one more page')
  assert.equal(planSheets([{ key: 'new_piece', name: 'New', size: '' }]).length, 1, 'a piece the list does not know is still shown')
})

test('a picture fills its window, and is moved or made smaller before it would cut the furniture', () => {
  // The approved cuts, with where the furniture was found in the approved pictures.
  const wardrobe = fillWindow(1800, 1344, 244, 371, { x0: 0.321, y0: 0.067, x1: 0.717, y1: 0.939 }, 0.5)
  assert.ok(Math.abs(wardrobe.dx + (371 * 1800 / 1344 - 244) / 2) < 1e-9 && wardrobe.dy === 0)
  const bed = fillWindow(1800, 1344, 382, 240, { x0: 0.021, y0: 0.14, x1: 0.971, y1: 0.922 }, 0.6)
  assert.ok(Math.abs(bed.dy + (382 * 1344 / 1800 - 240) * 0.6) < 1e-9)
  for (const box of [{ x0: 0, y0: 0, x1: 1, y1: 1 }, { x0: 0.02, y0: 0.01, x1: 0.6, y1: 0.8 }, { x0: 0.5, y0: 0.3, x1: 1, y1: 1 }]) {
    for (const [w, h] of [[244, 371], [382, 240]]) {
      const at = fillWindow(1800, 1344, w, h, box, 0.6)
      assert.ok(at.dx + box.x0 * at.dw >= -1e-6 && at.dx + box.x1 * at.dw <= w + 1e-6, 'sides')
      assert.ok(at.dy + box.y0 * at.dh >= -1e-6 && at.dy + box.y1 * at.dh <= h + 1e-6, 'top and bottom')
      assert.ok(Math.abs(at.dw / at.dh - 1800 / 1344) < 1e-9, 'never stretched')
    }
  }
})

test('the furniture is found on its off-white background', async () => {
  const brown = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#6b4a35' } }).png().toBuffer()
  const picture = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#ece9e4' } }).composite([{ input: brown, left: 300, top: 250 }]).jpeg().toBuffer()
  const box = await productBox(picture)
  for (const [found, real] of [[box.x0, 0.25], [box.x1, 0.5], [box.y0, 250 / 900], [box.y1, 650 / 900]]) assert.ok(Math.abs(found - real) < 0.02)
  // The Atlantis wardrobe: the wall turns warmer to the right, and was taken for furniture, so the wardrobe came out small.
  const wall = Buffer.from('<svg width="1200" height="900"><linearGradient id="g"><stop offset="0" stop-color="#ece9e4"/><stop offset="0.5" stop-color="#ece9e4"/><stop offset="1" stop-color="#d9c8ae"/></linearGradient><rect width="1200" height="900" fill="url(#g)"/></svg>')
  const warm = await productBox(await sharp(wall).composite([{ input: brown, left: 300, top: 250 }]).jpeg().toBuffer())
  for (const key of ['x0', 'x1', 'y0', 'y1'] as const) assert.ok(Math.abs(warm[key] - box[key]) < 0.01, `${key} on a warm wall`)
  const empty = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#ece9e4' } }).jpeg().toBuffer()
  assert.deepEqual(await productBox(empty), { x0: 0, y0: 0, x1: 1, y1: 1 }, 'nothing found: the whole picture is kept')
})

test('a long name takes more lines and then smaller letters, down to 24 points', () => {
  const width = (s: string, size: number) => s.length * size * 0.42
  assert.deepEqual(titleLines('Wingback Channel', width, 240), { size: 42, lines: ['Wingback', 'Channel'] })
  assert.equal(titleLines('Atlantis', width, 240).lines.length, 1)
  const long = titleLines('The Grand Heritage Wingback Channel Collection of Jodhpur', width, 240)
  assert.ok(long.size < 42 && long.size >= 24 && long.lines.every(l => width(l, long.size) <= 240))
})

const colour = (w: number, h: number, background: string) => sharp({ create: { width: w, height: h, channels: 3, background } }).jpeg().toBuffer()
async function collection(title: string, keys: string[], extra: Partial<BookCollection> = {}): Promise<BookCollection> {
  const [piece, room] = await Promise.all([colour(1200, 896, '#a0785a'), colour(1264, 848, '#c0b0a0')])
  return {
    kind: 'collection', title, edition: 'Resort edition', construction: 'Solid wood and plywood with wood veneer', pieces: pieces(keys),
    rooms: [{ key: 'room_hero', caption: 'Guest room view' }, { key: 'room_entrance', caption: 'Entrance view' }],
    finishes: [{ name: 'Walnut veneer', piece: 'wardrobe', x: 0.3, y: 0.1 }, { name: '', piece: null, x: 0, y: 0 }],
    pictures: async () => new Map([...keys.map(k => [k, piece] as const), ['room_hero', room], ['room_entrance', room]]),
    ...extra,
  }
}
type Run = { str: string; x: number; y: number }
async function open(entries: BookEntry[]) {
  const pdf = await buildBook(entries, 'Test')
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise
  const pages: { runs: Run[]; links: { url?: string; dest?: unknown }[] }[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const { items } = await page.getTextContent()
    pages.push({
      runs: items.flatMap(i => 'str' in i && i.str.trim() ? [{ str: i.str, x: i.transform[4] as number, y: 595.275591 - (i.transform[5] as number) }] : []),
      links: (await page.getAnnotations()) as { url?: string; dest?: unknown }[],
    })
  }
  return { doc, pages, text: pages.map(p => p.runs.map(r => r.str).join('\n')) }
}

test('the words stand on the approved baselines, and every link leads somewhere', async () => {
  const { doc, pages, text } = await open([await collection('Wingback Channel', APPROVED)])
  assert.equal(doc.numPages, 3)
  const at = (page: number, str: string, x: number, y: number) => {
    const run = pages[page].runs.find(r => r.str === str)
    assert.ok(run && Math.abs(run.x - x) < 0.01 && Math.abs(run.y - y) < 0.01, `${str}: ${JSON.stringify(run)}`)
  }
  // From layout-spec.json and render_reference.py of the approved package.
  at(0, 'Wingback', 570, 110); at(0, 'Channel', 570, 150); at(0, 'King and twin room configurations', 570, 173)
  at(0, 'Sleep & living', 57, 477); at(0, 'Walnut veneer', 268, 528); at(0, '01 / 03', 32, 571)
  at(1, 'Sleep & living', 32, 53); at(1, 'King bed', 56, 332); at(1, 'Mattress: 72 × 78 in', 56, 346)
  at(2, 'Wardrobe', 56, 466); at(2, 'Study table', 316, 283.866); at(2, 'Construction: solid wood and plywood with wood veneer.', 32, 531)
  assert.match(text[0], /Items 01–06[\s\S]*Items 07–12/)
  const links = pages.flatMap(p => p.links)
  assert.equal(links.filter(l => l.url?.startsWith('mailto:info@bestofexports.com?subject=')).length, 12, 'an enquiry for every piece')
  assert.ok(links.some(l => l.url === 'https://bestofexports.com/'))
  for (const l of links.filter(x => x.dest)) assert.ok(await doc.getDestination(l.dest as string), String(l.dest))
})

test('the master catalogue: own pages anywhere, a contents page, and page numbers and links that agree', async () => {
  const own: BookEntry = { kind: 'page', image: () => colour(3508, 2480, '#123456') }
  const { doc, pages, text } = await open([
    own, await collection('Atlantis', piecesFor('resort').map(p => p.key)), own,
    await collection('Wingback Channel', APPROVED), await collection('Bed only', ['bed_king'], { rooms: [], finishes: [] }), own,
  ])
  // own 1 | contents 2 | Atlantis 3 to 6 | own 7 | Wingback 8 to 10 | Bed only 11, 12 | own 13
  assert.equal(doc.numPages, 13)
  assert.match(text[1], /^Contents/)
  assert.match(text[1], /03\nAtlantis[\s\S]*08\nWingback Channel[\s\S]*11\nBed only/)
  assert.match(text[7], /09\nSleep & living[\s\S]*10\nWork & storage[\s\S]*08 \/ 13/)
  for (const n of [0, 6, 12]) assert.equal(text[n], '', 'an own page carries nothing of ours')
  for (const [n, page] of pages.entries()) for (const l of page.links.filter(x => x.dest)) {
    const dest = await doc.getDestination(l.dest as string)
    assert.ok(dest, String(l.dest))
    const target = await doc.getPageIndex(dest[0])
    if (n === 1) assert.ok([2, 7, 10].includes(target))
  }
  // The bed alone: its picture stands in for the room views and is called what it is; nothing is made up.
  assert.match(text[10], /King bed/); assert.doesNotMatch(text[10], /Guest room view|F I N I S H|Work & storage/)
})

test('a real product code goes before the size and never touches the name; a very long one is cut', async () => {
  const code = 'BOE-HTL-WINGBACK-CHANNEL-2026-KING-0001-WALNUT-GREY'
  const { pages } = await open([await collection('Codes', APPROVED, { pieces: pieces(APPROVED).map(p => ({ ...p, code })) })])
  for (const page of pages.slice(1)) {
    const codes = page.runs.filter(r => r.str.startsWith('BOE-HTL'))
    assert.equal(codes.length, 6)
  }
  assert.ok(pages[1].runs.some(r => r.str.startsWith('BOE-HTL') && r.str.endsWith('…')))
})

test('product codes are only what was typed: empty ones leave, long and repeated ones are refused by name', () => {
  const start = startingSheet('Atlantis', 'resort', new Set(['bed_king']))
  const codes = (given: unknown, edition: 'resort' | 'business' = 'resort') => { const s = cleanSheet({ ...start, codes: given }, edition); return typeof s === 'string' ? s : s.codes }
  assert.deepEqual(codes({ bed_king: '  WBC-KB  01 ', sofa: ' ', bedside: 7, entrance_wall: 'X', __proto__x: 'Y' }), { bed_king: 'WBC-KB 01' })
  assert.deepEqual(codes('nonsense'), {})
  assert.equal((codes({ bed_king: 'A'.repeat(30) }) as Record<string, string>).bed_king.length, 30)
  assert.match(codes({ bed_king: 'A'.repeat(31) }) as string, /King bed under 31/)
  assert.match(codes({ bed_king: 'wbc-1', wardrobe: 'WBC-1' }) as string, /King bed and Wardrobe|Wardrobe and King bed/)
  assert.match(read('src/lib/hotelCatalog/masterServer.ts'), /code: c\.catalogue\?\.codes\?\.\[p\.key\]/)
})

test('a short code is shown whole under every picture, and goes in the enquiry', async () => {
  const { pages } = await open([await collection('Codes', APPROVED, { pieces: pieces(APPROVED).map((p, i) => ({ ...p, code: i === 3 ? undefined : `WBC-KB-${String(i + 1).padStart(2, '0')}` })) })])
  const shown = pages.flatMap(p => p.runs.map(r => r.str)).filter(s => s.startsWith('WBC-KB-'))
  assert.deepEqual(shown.sort(), APPROVED.flatMap((_, i) => i === 3 ? [] : [`WBC-KB-${String(i + 1).padStart(2, '0')}`]))
  const mails = pages.flatMap(p => p.links).flatMap(l => l.url?.includes('subject=') ? [decodeURIComponent(l.url)] : [])
  assert.equal(mails.length, 12)
  assert.equal(mails.filter(m => m.includes('WBC-KB-')).length, 11)
  assert.ok(mails.some(m => m.includes('Item 04')), 'a piece without a code keeps its number')
})

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const PAGES: SavedPage[] = [
  { id: id(1), label: 'Cover', place: 'intro', after: null }, { id: id(2), label: 'About', place: 'intro', after: null },
  { id: id(3), label: 'Finishes', place: 'middle', after: id(10) }, { id: id(4), label: 'Contact', place: 'end', after: null },
]
test('a catalogue starts with the saved pages in their places, a middle page behind its collection', () => {
  assert.deepEqual(arrange(PAGES, [id(11), id(10), id(12)]), { intro: [id(1), id(2)], middle: [id(11), id(10), id(3), id(12)], end: [id(4)] })
  assert.deepEqual(arrange(PAGES, [id(11), id(12)]).middle, [id(11), id(12), id(3)], 'its collection is not chosen: last, never lost')
  assert.deepEqual(arrange([], []), { intro: [], middle: [], end: [] })
})
test('an order chosen before is kept exactly, and two pages behind one collection keep their order', () => {
  const ids = [id(2), id(1), id(3), id(12), id(10), id(4)]
  assert.deepEqual(arrange(PAGES, ids), { intro: [id(2), id(1)], middle: [id(3), id(12), id(10)], end: [id(4)] })
  assert.deepEqual(arrange([...PAGES, { id: id(5), label: 'Care', place: 'middle', after: id(10) }], [id(10), id(11)]).middle, [id(10), id(3), id(5), id(11)])
})
test('saved pages: only whole ones, never twice, and an unknown place is the middle', () => {
  assert.deepEqual(cleanPages([...PAGES, PAGES[0], { id: '../x' }, null, 'x']), PAGES)
  assert.deepEqual(cleanPages([{ id: id(7), label: '  a   b ', place: 'top', after: 'nonsense' }, { id: id(8), place: 'end', after: id(1) }]), [
    { id: id(7), label: 'a b', place: 'middle', after: null }, { id: id(8), label: 'Page', place: 'end', after: null }])
  assert.deepEqual(cleanPages(undefined), [])
})
test('what is pending is named, the king bed among it, and it is never less than nothing', () => {
  const all = piecesFor('resort').map(p => p.key)
  assert.deepEqual(pendingPieces('resort', new Set(all)), [])
  assert.deepEqual(pendingPieces('resort', new Set(all.filter(k => k !== 'bench' && k !== 'bed_king'))), ['King bed', 'Bench'])
  assert.equal(pendingPieces('business', new Set(['wardrobe', 'room_hero'])).length, piecesFor('business').length, 'a piece of the other edition or a room picture does not count')
})

test('what the client reads is checked: a name, short finishes, close-ups inside the picture', () => {
  const start = startingSheet('Atlantis', 'resort', new Set(['bed_king', 'wardrobe']))
  assert.equal(start.wood.piece, 'wardrobe')
  assert.deepEqual(cleanSheet(start, 'resort'), { ...start, codes: {} }, 'a sheet saved before the codes is still good')
  assert.equal(typeof cleanSheet({ ...start, title: ' ' }, 'resort'), 'string')
  assert.equal(typeof cleanSheet({ ...start, wood: { ...start.wood, piece: 'entrance_wall' } }, 'resort'), 'string', 'a Business piece is not in a Resort collection')
  const moved = cleanSheet({ ...start, fabric: { ...start.fabric, x: 5, y: -1 } }, 'resort')
  assert.ok(typeof moved !== 'string' && moved.fabric.x === 1 - CROP_W && moved.fabric.y === 0)
  assert.equal(bookFileName('Atlantis / teal', new Date('2026-12-24T18:45:00Z')), 'BOE Atlantis teal - 2026-12-25 0015.pdf')
  assert.equal(catalogueSize('coffee_table_round', DEFAULT_SIZES), '24 (diameter) × 18 in')
  assert.equal(catalogueSize('bed_twin', DEFAULT_SIZES), 'Mattresses: 42 × 78 in each')
})

test('each route asks for its grant first, and only locked, client-safe data goes in', () => {
  const API = 'src/app/api/image-editor/catalog'
  const firstAwait = (file: string, method: string) => read(file).split(`export async function ${method}`)[1].split('\n').find(l => l.includes('await '))!
  assert.match(firstAwait(`${API}/master/route.ts`, 'GET'), /authorizeCatalogCaller\(req, 'view'\)/)
  assert.match(firstAwait(`${API}/master/route.ts`, 'PUT'), /authorizeCatalogCaller\(req, 'create'\)/)
  assert.match(firstAwait(`${API}/master/pages/route.ts`, 'POST'), /authorizeCatalogCaller\(req, 'create'\)/)
  assert.match(firstAwait(`${API}/master/pdf/route.ts`, 'POST'), /authorizeCatalogCaller\(req, 'create'\)/)
  assert.match(firstAwait(`${API}/collections/[id]/details/route.ts`, 'PUT'), /authorizeCatalogCaller\(req, 'approve'\)/)
  const server = read('src/lib/hotelCatalog/masterServer.ts')
  assert.match(server, /\.not\('locked_picture_id', 'is', null\)/)
  assert.match(server, /\.not\('locked_at', 'is', null\)/)
  assert.doesNotMatch(server, /design_theme|prompt'|instruction|created_by|spendCredits|callFal/)
  const config = read('next.config.ts')
  assert.match(config, /'\/api\/image-editor\/catalog\/master\/pdf': \[\s*'\.\/node_modules\/@img\/sharp-libvips-linux-x64\/\*\*\/\*',\s*'\.\/assets\/hotel-catalogue\/\*\*'/)
})
