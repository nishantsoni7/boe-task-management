import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  FRAMES, between, chunks, cm, cropAt, cropOf, cropState, cropStyle, extraSpecs, filterProducts, fitCrop, inGroup, missingDetails,
  photoIssues, placeIn, planBook, positionFor, printDpi, settingsOf, smallPath, stepPosition, toRow,
  type Group, type Photo, type Product, type Section,
} from './catalog'

const photo = (over: Partial<Photo> = {}): Photo => ({ id: 'ph', role: 'front', path: 'p/a.jpg', width: 2400, height: 1600, crop: {}, ...over })
const product = (over: Partial<Product>): Product => ({
  id: 'x', group_id: 'g1', position: 1, code: 'C-1', name: 'A', hero: false, visible: true,
  width_in: 22, depth_in: 23, height_in: 31, seat_height_in: null, weight_kg: null, stackable: null,
  frame: 'Mild steel', material: 'Rope', description: '', extra_spec: '', removed_at: null, catalog_photos: [photo()], ...over,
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
    assert.deepEqual(cropOf(photo({ crop: { card: { x: 0, y: 0, w: 0.5, h: 0.5 } } }), 'card'), { x: 0, y: 0, w: 0.5, h: 0.5 })
    assert.deepEqual(cropStyle({ x: 0.25, y: 0, w: 0.5, h: 1 }), { position: 'absolute', maxWidth: 'none', width: '200%', height: '100%', left: '-50%', top: '0%' })
  })

  test('a box of another shape takes the middle of the crop, narrower or shorter', () => {
    const p = photo({ width: 1000, height: 1000 })
    const square = { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }
    assert.deepEqual(fitCrop(square, p, 0.5), { x: 0.35, y: 0.2, w: 0.3, h: 0.6 })
    assert.deepEqual(fitCrop(square, p, 2), { x: 0.2, y: 0.35, w: 0.6, h: 0.3 })
    assert.deepEqual(fitCrop(square, p, 1), square)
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
      width_in: 22.5, depth_in: null, height_in: null, seat_height_in: null, weight_kg: null, stackable: false,
      frame: '', material: '', description: '', extra_spec: '',
    })
  })

  test('centimetres are worked out, extra specifications are read, gaps are named', () => {
    assert.equal(cm(22), 56)
    assert.deepEqual(extraSpecs('Arm height: 26 in; nonsense; Seat: deep: 19'), [['Arm height', '26 in'], ['Seat', 'deep: 19']])
    assert.deepEqual(missingDetails(product({})), [])
    assert.deepEqual(missingDetails(product({ hero: true, depth_in: null })), ['size', 'seat height', 'weight', 'stacking', 'description'])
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
      'opener', 'hero', 'range', 'range', 'range', // s1: g1 = highlight page, then 4 + 3; g2 = 2
      'opener', 'range',
      'order', 'codes', 'back',
    ])
    assert.equal(plan.ordered.length, 11)
    assert.deepEqual([plan.indexPage, plan.orderPage, plan.codesPage], [4, 12, 13])
  })

  test('hidden, removed and unplaced products are left out, and so is a section with nothing to print', () => {
    assert.deepEqual(plan.sections.map(s => [s.id, s.num, s.count, s.page, s.last]), [['s1', '01', 10, 5, 9], ['s2', '02', 1, 10, 11]])
    for (const id of ['hidden', 'gone', 'loose']) assert.equal(plan.pageOf[id], undefined)
  })

  test('every product knows its page, and a family the page it starts on', () => {
    assert.equal(plan.pageOf.star, 6)
    assert.equal(plan.pageOf['g1-0'], 7)
    assert.equal(plan.pageOf['g1-6'], 8)
    assert.equal(plan.pageOf['g2-0'], 9)
    assert.deepEqual(plan.sections[0].groups.map(g => [g.id, g.page]), [['g1', 6], ['g2', 9]])
    const codes = plan.pages.find(p => p.kind === 'codes')
    assert.equal(codes?.kind === 'codes' && codes.items[0].code, 'A-STAR') // the code index is in code order
  })

  test('an empty catalogue still has its fixed pages', () => {
    const empty = planBook([], [], [])
    assert.deepEqual(empty.pages.map(p => p.kind), ['cover', 'about', 'contents', 'order', 'back'])
    assert.deepEqual([empty.indexPage, empty.codesPage], [0, 0])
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
