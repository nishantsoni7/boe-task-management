import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  FRAMES, benchOf, between, chunks, cm, cropAt, cropOf, cropState, cropStyle, extraSpecs, filterProducts, finishPages, fitCrop, fullPage, inGroup,
  mainFrame, missingDetails, photoIssues, placeIn, planBook, positionFor, printDpi, settingsOf, sizePhoto, sizesText, smallPath, stepPosition,
  tableSizes, toRow, toSizes, topText, widenCrop, widest,
  type Finish, type Group, type Pair, type Photo, type Product, type Section, type Size,
} from './catalog'

const photo = (over: Partial<Photo> = {}): Photo => ({ id: 'ph', role: 'front', path: 'p/a.jpg', width: 2400, height: 1600, crop: {}, ...over })
const product = (over: Partial<Product>): Product => ({
  id: 'x', group_id: 'g1', position: 1, code: 'C-1', name: 'A', hero: false, visible: true,
  width_in: 22, depth_in: 23, height_in: 31, seat_height_in: null, stackable: null,
  frame: 'Mild steel', material: 'Rope', description: '', extra_spec: '', sizes: [], removed_at: null, catalog_photos: [photo()], ...over,
})

describe('the order of products', () => {
  const list = [product({ id: 'a', position: 1 }), product({ id: 'b', position: 2 }), product({ id: 'c', position: 3 })]

  test('a move rewrites one row, between its new neighbours', () => {
    assert.equal(between(), 1)
    assert.equal(between(4), 5)
    assert.equal(between(undefined, 4), 3)
    assert.deepEqual(placeIn(list, 'c', 'g1', 'b'), [{ id: 'c', group_id: 'g1', position: 1.5 }])
    assert.deepEqual(placeIn(list, 'a', 'g1'), [{ id: 'a', group_id: 'g1', position: 4 }])
    assert.deepEqual(placeIn(list, 'a', 'g2'), [{ id: 'a', group_id: 'g2', position: 1 }])
    assert.equal(positionFor(list, '', 'g1'), 4)
  })

  test('neighbours that share a position get clean numbers, so the move is not lost', () => {
    const tied = [product({ id: 'a', code: 'C-1', position: 5 }), product({ id: 'b', code: 'C-2', position: 5 }), product({ id: 'c', code: 'C-3', position: 5 })]
    assert.deepEqual(inGroup(tied, 'g1').map(p => p.id), ['a', 'b', 'c']) // ties print in code order
    assert.deepEqual(placeIn(tied, 'c', 'g1', 'b'), [
      { id: 'a', position: 1 }, { id: 'c', group_id: 'g1', position: 2 }, { id: 'b', position: 3 },
    ])
  })

  test('one step up or down, and nothing past the ends', () => {
    assert.equal(stepPosition(list, 0, -1), null)
    assert.equal(stepPosition(list, 2, 1), null)
    assert.equal(stepPosition(list, 2, -1), 1.5)
    assert.equal(stepPosition(list, 0, 1), 2.5)
    assert.equal(stepPosition(list, 1, 1), 4)
  })
})

describe('a photo in its frame', () => {
  test('the frame shows as much as fits, from the middle, and is never stretched', () => {
    const p = photo({ width: 1248, height: 832 })
    const card = cropAt(p, 'card')
    assert.ok(Math.abs(card.h - 1) < 1e-9) // the whole height of a sideways photo
    // the part shown has the frame's own shape
    assert.ok(Math.abs((card.w * p.width) / (card.h * p.height) - FRAMES.card.w / FRAMES.card.h) < 1e-9)
    assert.ok(Math.abs(card.x + card.w / 2 - 0.5) < 1e-9)
    // a crop saved for the old, slightly wider card keeps its height and its middle, and takes the new card's shape
    const old = { x: 0.28, y: 0.1, w: (0.84 * 832 * (180 / 229)) / 1248, h: 0.84 }
    const now = cropOf({ ...p, crop: { card: old } }, 'card')
    assert.ok(Math.abs((now.w * p.width) / (now.h * p.height) - FRAMES.card.w / FRAMES.card.h) < 1e-9)
    assert.deepEqual([now.y, now.h], [0.1, 0.84])
    assert.ok(Math.abs(now.x + now.w / 2 - (old.x + old.w / 2)) < 1e-9)
    assert.deepEqual(cropStyle({ x: 0.25, y: 0, w: 0.5, h: 1 }), { position: 'absolute', maxWidth: 'none', width: '200%', height: '100%', left: '-50%', top: '0%' })
  })

  test('a box of another shape takes the middle of the crop, narrower or shorter', () => {
    const p = photo({ width: 1000, height: 1000 })
    const square = { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }
    assert.deepEqual(fitCrop(square, p, 0.5), { x: 0.35, y: 0.2, w: 0.3, h: 0.6 })
    assert.deepEqual(fitCrop(square, p, 2), { x: 0.2, y: 0.35, w: 0.6, h: 0.3 })
    assert.deepEqual(fitCrop(square, p, 1), square)
  })

  test('a wider box shows more backdrop at the same height, up to the edges of the photo', () => {
    const p = photo({ width: 1500, height: 1000 })
    const c = { x: 0.3, y: 0.1, w: 0.4, h: 0.8 }
    const wide = widenCrop(c, p, 1.2)
    assert.ok(Math.abs(wide.w - 0.64) < 1e-9 && Math.abs(wide.x - 0.18) < 1e-9)
    assert.deepEqual([wide.y, wide.h], [0.1, 0.8])
    assert.equal(widenCrop({ ...c, x: 0 }, p, 1.2).x, 0) // never past the photo's edge
    assert.equal(widest(c, p), 1.875)
    assert.ok(widest(cropAt(photo({ width: 1600, height: 2400 }), 'card'), { width: 1600, height: 2400 }) < 0.8) // an upright photo has no more to show
  })

  test('the framing tool opens where a saved crop was left', () => {
    const p = photo()
    const saved = cropAt(p, 'tall', 1.8, { x: 0.3, y: 0.9 })
    const { zoom, at } = cropState({ ...p, crop: { tall: saved } }, 'tall')
    assert.ok(Math.abs(zoom - 1.8) < 1e-9 && Math.abs(at.x - 0.3) < 1e-9 && Math.abs(at.y - 0.9) < 1e-9)
    assert.deepEqual(cropState(p, 'card'), { zoom: 1, at: { x: 0.5, y: 0.5 } })
  })

  test('a photo cut from the old PDF is sharp on a card and soft on a highlight page', () => {
    const old = photo({ width: 1248, height: 832 })
    assert.ok(printDpi(old, 'card') >= 150)
    assert.ok(printDpi(old, 'tall') < 150)
    assert.deepEqual(photoIssues(product({ catalog_photos: [old] })), [])
    assert.deepEqual(photoIssues(product({ hero: true, catalog_photos: [old] })), ['Front photo too small for a highlight page', 'No three-quarter photo'])
    assert.deepEqual(photoIssues(product({ catalog_photos: [] })), ['No front photo'])
    assert.equal(smallPath('p/a.jpg'), 'p/a-s.jpg')
  })
})

describe('words and filters', () => {
  test('the form becomes a row: blank numbers are null, Hidden is the opposite of visible', () => {
    const form = new FormData()
    for (const [k, v] of Object.entries({ code: ' BOE-CM-083 ', name: 'Alina', width_in: '22.5', depth_in: '', stackable: 'no', hidden: 'on' })) form.set(k, v)
    assert.deepEqual(toRow(form), {
      code: 'BOE-CM-083', name: 'Alina', group_id: null, hero: false, visible: false,
      width_in: 22.5, depth_in: null, height_in: null, seat_height_in: null, stackable: false, sizes: [],
      frame: '', material: '', description: '', extra_spec: '',
    })
  })

  test('centimetres are worked out, extra specifications are read, gaps are named', () => {
    assert.equal(cm(22), 56)
    assert.deepEqual(extraSpecs('Arm height: 26 in; nonsense; Seat: deep: 19'), [['Arm height', '26 in'], ['Seat', 'deep: 19']])
    assert.deepEqual(missingDetails(product({})), [])
    assert.deepEqual(missingDetails(product({ hero: true, depth_in: null })), ['size', 'seat height', 'description'])
  })

  test('every filter narrows, and removed products are a list of their own', () => {
    const list = [
      product({ id: 'a', code: 'C-1', name: 'Alina', hero: true }), product({ id: 'b', code: 'C-2', name: 'Merova', visible: false, group_id: null }),
      product({ id: 'c', code: 'C-3', name: 'Gone', removed_at: '2026-12-30' }),
    ]
    const ids = (status: string, q = '', group = '') => filterProducts(list, { q, group, status }).map(p => p.id)
    assert.deepEqual(ids(''), ['a', 'b'])
    assert.deepEqual(ids('removed'), ['c'])
    assert.deepEqual(ids('hero'), ['a'])
    assert.deepEqual(ids('hidden'), ['b'])
    assert.deepEqual(ids('unplaced'), ['b'])
    assert.deepEqual(ids('', 'mero'), ['b'])
    assert.deepEqual(ids('', '', 'g1'), ['a'])
  })

  test('settings fall back to the defaults, part by part', () => {
    const s = settingsOf({ settings: { title: 'Chairs', about: { markets: 'Hotels' } as never } })
    assert.equal(s.title, 'Chairs')
    assert.equal(s.draft, true)
    assert.equal(s.about.markets, 'Hotels')
    assert.deepEqual(s.about.stats, [])
    assert.equal(s.frame_colours.length, 6)
  })
})

describe('the plan of the pages', () => {
  test('full pages first, and never a page with one lonely product', () => {
    assert.deepEqual([0, 1, 9, 13, 14].map(n => chunks(Array(n).fill(0)).map(c => c.length)), [[], [1], [6, 3], [6, 4, 3], [6, 6, 2]])
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(n => chunks(Array(n).fill(0), 3).map(c => c.length)), [[1], [2], [3], [2, 2], [3, 2], [3, 3], [3, 2, 2]]) // chairs
  })

  const section = (id: string, position: number): Section => ({ id, name: id, intro: '', options: 'frame', photo_path: null, position })
  const group = (id: string, section_id: string, position: number): Group => ({ id, section_id, name: id, position })
  const sections = [section('s2', 2), section('s1', 1), section('empty', 3)]
  const groups = [group('g2', 's1', 2), group('g1', 's1', 1), group('g3', 's2', 1), group('g4', 'empty', 1)]
  const many = (n: number, group_id: string, from = 0) => Array.from({ length: n }, (_, i) => product({ id: `${group_id}-${i}`, code: `${group_id}-${String(i).padStart(2, '0')}`, group_id, position: from + i }))
  const products = [
    ...many(7, 'g1'), product({ id: 'star', code: 'A-STAR', group_id: 'g1', position: 99, hero: true }),
    ...many(2, 'g2'), ...many(1, 'g3'),
    product({ id: 'hidden', group_id: 'g4', visible: false }), product({ id: 'gone', group_id: 'g3', removed_at: '2026-12-30' }), product({ id: 'loose', group_id: null }),
  ]
  const plan = planBook(sections, groups, products)

  test('cover, about, contents, index, sections, how to order, codes, back', () => {
    assert.deepEqual(plan.pages.map(p => p.kind), [
      'cover', 'about', 'contents', 'index',
      'opener', 'hero', 'range', 'range', 'range', 'range', // s1: g1 = highlight page, then 3 + 2 + 2; g2 = 2
      'opener', 'range',
      'order', 'codes', 'back',
    ])
    assert.equal(plan.ordered.length, 11)
    assert.deepEqual([plan.indexPage, plan.orderPage, plan.codesPage], [4, 13, 14])
  })

  test('hidden, removed and unplaced products are left out, and so is a section with nothing to print', () => {
    assert.deepEqual(plan.sections.map(s => [s.id, s.num, s.count, s.page, s.last]), [['s1', '01', 10, 5, 10], ['s2', '02', 1, 11, 12]])
    for (const id of ['hidden', 'gone', 'loose']) assert.equal(plan.pageOf[id], undefined)
  })

  test('every product knows its page, and a family the page it starts on', () => {
    assert.equal(plan.pageOf.star, 6)
    assert.equal(plan.pageOf['g1-0'], 7)
    assert.equal(plan.pageOf['g1-6'], 9)
    assert.equal(plan.pageOf['g2-0'], 10)
    assert.deepEqual(plan.sections[0].groups.map(g => [g.id, g.page]), [['g1', 6], ['g2', 10]])
    const codes = plan.pages.find(p => p.kind === 'codes')
    assert.equal(codes?.kind === 'codes' && codes.items[0].code, 'A-STAR') // the code index is in code order
  })

  test('an empty catalogue still has its fixed pages', () => {
    const empty = planBook([], [], [])
    assert.deepEqual(empty.pages.map(p => p.kind), ['cover', 'about', 'contents', 'order', 'back'])
    assert.deepEqual([empty.indexPage, empty.codesPage], [0, 0])
  })
})

describe('a tables catalogue', () => {
  const size = (id: string, shape: Size['shape'], w: number, d = w, seats: number | null = 4): Size => ({ id, shape, w, d, h: shape === 'bench' ? 18 : null, seats })
  const kazan = product({ id: 'kazan', code: 'T-1', sizes: [size('aaaaaaa1', 'rect', 72, 36, 6), size('aaaaaaa2', 'round', 36)], height_in: 30 })
  const aries = product({ id: 'aries', code: 'T-2', sizes: [size('bbbbbbb1', 'rect', 72, 36, 6), size('bbbbbbb2', 'bench', 66, 16, 3)] })
  const cafe = product({ id: 'cafe', code: 'T-3', sizes: [size('ccccccc1', 'round', 30, 30, 2)] })

  test('the form\'s sizes are cleaned: a size needs a shape and a width, and a round or square top is as deep as it is wide', () => {
    const typed = [
      { id: 'aaaaaaa1', shape: 'rect', w: '72', d: '36', h: '', seats: '6' }, { id: 'aaaaaaa2', shape: 'round', w: '36', d: '99', h: '30', seats: '4.4' },
      { id: 'aaaaaaa3', shape: 'bench', w: '66', d: '16', h: '18', seats: '' }, { id: 'aaaaaaa4', shape: 'rect', w: '', d: '30' },
      { id: 'not an id', shape: 'rect', w: '48' }, { id: 'aaaaaaa5', shape: 'oval', w: '48' }, null,
    ]
    assert.deepEqual(toSizes(JSON.stringify(typed)), [
      { id: 'aaaaaaa1', shape: 'rect', w: 72, d: 36, h: null, seats: 6 }, { id: 'aaaaaaa2', shape: 'round', w: 36, d: 36, h: null, seats: 4 },
      { id: 'aaaaaaa3', shape: 'bench', w: 66, d: 16, h: 18, seats: null },
    ])
    assert.deepEqual([toSizes('not json'), toSizes('{}'), toSizes('[]')], [[], [], []])
    const form = new FormData()
    for (const [k, v] of [['code', 'T-9'], ['name', 'Kazan'], ['sizes', JSON.stringify(typed)]]) form.set(k, v)
    assert.equal(toRow(form).sizes.length, 3)
    assert.deepEqual(toRow(new FormData()).sizes, []) // a chair's form has no sizes
  })

  test('a size in words, and a table\'s sizes in a few', () => {
    assert.deepEqual(topText(kazan.sizes[0]), ['72 × 36 in', '183 × 91 cm'])
    assert.deepEqual(topText(kazan.sizes[1]), ['Ø 36 in', 'Ø 91 cm'])
    assert.deepEqual([sizesText(kazan), sizesText(cafe), sizesText(product({}))], ['72 × 36 in +1', 'Ø 30 in', ''])
    assert.equal(tableSizes(aries).length, 1) // the bench is not a size of the table
    assert.equal(benchOf(aries)?.w, 66)
  })

  test('a table uses the wide frame, and a size without its own photo shows the main one', () => {
    assert.deepEqual([mainFrame('tables'), mainFrame('tables', true), mainFrame('chairs'), mainFrame('chairs', true)], ['wide', 'wide', 'card', 'tall'])
    const own = photo({ id: 'own', role: 'size-aaaaaaa2' })
    const p = { ...kazan, catalog_photos: [photo(), own] }
    assert.equal(sizePhoto(p, p.sizes[1])?.id, 'own')
    assert.equal(sizePhoto(p, p.sizes[0])?.id, 'ph')
  })

  test('what a table still needs: a main photo sharp enough for the wide frame, sizes, seats and a height', () => {
    assert.deepEqual(photoIssues({ ...kazan, catalog_photos: [] }, 'tables'), ['No main photo'])
    assert.deepEqual(photoIssues(kazan, 'tables'), []) // 2400 px across 667 page px
    assert.deepEqual(photoIssues({ ...kazan, catalog_photos: [photo({ width: 800, height: 480 })] }, 'tables'), ['A photo is too small to print'])
    // a size's own photo is printed 104 px wide, so it needs far fewer pixels than the main photo
    const sized = (width: number) => ({ ...kazan, catalog_photos: [photo(), photo({ id: 'own', role: 'size-aaaaaaa2', width, height: width * 0.6 })] })
    assert.deepEqual(photoIssues(sized(300), 'tables'), [])
    assert.deepEqual(photoIssues(sized(120), 'tables'), ['A photo is too small to print'])
    assert.deepEqual([printDpi(photo({ width: 300, height: 180 }), 'wide'), printDpi(photo({ role: 'size-aaaaaaa2', width: 300, height: 180 }), 'wide')], [43, 277])
    assert.deepEqual(missingDetails(kazan, 'tables'), [])
    assert.deepEqual(missingDetails(product({ height_in: null }), 'tables'), ['sizes', 'height'])
    assert.deepEqual(missingDetails({ ...cafe, sizes: [size('ccccccc1', 'round', 30, 30, null)] }, 'tables'), ['seats'])
    assert.deepEqual(filterProducts([kazan, product({ id: 'bare', code: 'T-8' })], { q: '', group: '', status: 'details' }, 'tables').map(p => p.id), ['bare'])
  })

  test('a table with more than one size, or a bench, gets a page of its own; so does a highlight', () => {
    assert.deepEqual([kazan, aries, cafe, { ...cafe, hero: true }].map(p => fullPage(p, 'tables')), [true, true, false, true])
    assert.equal(fullPage(product({}), 'chairs'), false)
  })

  const swatches = (n: number, from = 0): Pair[] => Array.from({ length: n }, (_, i) => [`S${from + i}`, `p/${from + i}.jpg`])
  const finishes: Finish[] = [{ title: 'Wood', note: '', items: swatches(4) }, { title: 'Stone', note: '', items: swatches(8, 10) }, { title: 'Terrazzo', note: '', items: swatches(52, 100) }, { title: 'Empty', note: '', items: [] }]

  test('swatches: four to a row, nine rows to a page with a heading as one, and a long group runs on', () => {
    const pages = finishPages(finishes)
    assert.deepEqual(pages.map(page => page.map(b => [b.title, b.items.length, b.more])), [
      [['Wood', 4, false], ['Stone', 8, false], ['Terrazzo', 12, false]], // 2 + 3 + 4 rows
      [['Terrazzo', 32, true]], // 1 + 8 rows
      [['Terrazzo', 8, true]],
    ])
    assert.equal(pages.flat().reduce((n, b) => n + b.items.length, 0), 64) // none lost
    assert.deepEqual(finishPages([]), [])
  })

  test('its pages: a seating guide, a design page per full-page table, six small ones to a page, then the swatches', () => {
    const section: Section = { id: 's1', name: 'Metal', intro: '', options: 'frame', photo_path: null, position: 1 }
    const group: Group = { id: 'g1', section_id: 's1', name: 'Slab legs', position: 1 }
    const small = Array.from({ length: 7 }, (_, i) => ({ ...cafe, id: `c${i}`, code: `T-5${i}`, position: 10 + i }))
    const plan = planBook([section], [group], [kazan, aries, ...small], { kind: 'tables', finishes })
    assert.deepEqual(plan.pages.map(p => p.kind), [
      'cover', 'about', 'contents', 'guide', 'opener', 'design', 'design', 'tiles', 'tiles', 'finishes', 'finishes', 'finishes', 'order', 'codes', 'back',
    ])
    assert.deepEqual([plan.indexPage, plan.guidePage, plan.finishesPage, plan.orderPage], [0, 4, 10, 13])
    assert.deepEqual([plan.pageOf.kazan, plan.pageOf.aries, plan.pageOf.c0, plan.pageOf.c6], [6, 7, 8, 9])
    // a chairs catalogue is planned as before
    assert.deepEqual(planBook([section], [group], [kazan]).pages.map(p => p.kind), ['cover', 'about', 'contents', 'index', 'opener', 'range', 'order', 'codes', 'back'])
  })

  test('the migration adds the sizes, opens them to the people who write the other columns, and checks itself', () => {
    const sql = readFileSync('supabase/migrations/20271094000000_catalog_manager_tables.sql', 'utf8')
    assert.match(sql, /add column sizes jsonb not null default '\[\]'::jsonb/)
    assert.match(sql, /grant insert \(sizes\) on public\.catalog_products to authenticated/)
    assert.match(sql, /grant update \(sizes\) on public\.catalog_products to authenticated/)
    assert.match(sql, /role in \('front','angle'\) or role ~ '\^size-\[0-9a-f\]\{8\}\$'/)
    assert.equal((sql.match(/raise exception 'CHECK FAILED/g) ?? []).length, 3)
    assert.doesNotMatch(sql, /drop table|delete from|truncate/i)
  })
})

describe('the database keeps the access rules', () => {
  const sql = readFileSync('supabase/migrations/20271091000000_catalog_manager.sql', 'utf8')
  const registry = readFileSync('src/lib/permissions/modules.ts', 'utf8')

  test('private bucket, all five tables behind the module gate, the migration checks itself', () => {
    assert.match(sql, /'catalog-photos', 'catalog-photos', false/)
    assert.equal((sql.match(/as restrictive for all to authenticated/g) ?? []).length, 5)
    assert.equal((sql.match(/enable row level security/g) ?? []).length, 5)
    assert.equal((sql.match(/raise exception 'CHECK FAILED/g) ?? []).length, 4)
  })

  test('a product is never deleted, and nobody rewrites who created a row', () => {
    assert.doesNotMatch(sql, /grant delete on public\.catalog_products|for delete[^;]*catalog_products/)
    assert.doesNotMatch(sql, /grant (insert|update) \([^)]*created_by/)
  })

  test('the module is registered with the same words in the database and in the app', () => {
    const words = 'Product catalogues: products, photos, grouping and the print-ready PDF.'
    assert.equal(sql.split(words).length - 1, 2)
    assert.ok(registry.includes(`moduleKey: 'catalog_manager'`) && registry.includes(words))
  })
})
