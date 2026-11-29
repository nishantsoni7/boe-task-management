// Pricing > Standards (28 Nov 2026; 20270829000100): the sizes BOE treats as standard, what a quotation line and a Training case take from
// them, and the migration that holds them. The sizes used below are EXAMPLES, not the owner's: his standards start empty.
// Run: npm run test:file -- src/lib/pricing/standards.test.ts
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dimensionsInches, planAreaOf } from './features'
import { columns, inches, isFilled, pickList, seatHeight, seatKey, sizeLine, sizesOf, sizeText, trainingSize, type Standard } from './standards'

const S = (key: string, grp: Standard['grp'], name: string, detail: string, a: number | null = null, b: number | null = null, c: number | null = null, seeded = true): Standard =>
  ({ key, grp, name, detail, seeded, a, b, c, updated_at: '2026-11-28T10:00:00Z', updated_by_name: null })
const ROWS: Standard[] = [
  S('dining_no', 'chairs', 'Dining chair', 'without arms', 20, 21, 33), S('dining_arm', 'chairs', 'Dining chair', 'with arms', 22, 23, 33),
  S('lounge', 'chairs', 'Lounge chair', ''), S('high_no', 'chairs', 'High chair', 'without arms', 17, 19, 42),
  S('bed_king', 'beds', 'King size bed', '', 72, 78, 42), S('sofa3', 'sofas', '3 seater sofa', '', 78, 34, 32),
  S('booth_all', 'booth', 'Every booth', 'depth and height', 24, 40), S('booth_6', 'booth', '6 seats', '', 144), S('booth_8', 'booth', '8 seats', ''),
  S('sh_chair', 'heights', 'Seat height', 'chair', 18), S('sh_high', 'heights', 'Seat height', 'high chair'), S('table_h', 'heights', 'Height of a dining table', '', 30),
]

describe('what each standard holds', () => {
  test('chairs are width, depth, height; beds width, length, headboard; sofas length, depth, height; heights one number', () => {
    assert.deepEqual(columns({ key: 'dining_no', grp: 'chairs' }), ['Width', 'Depth', 'Height'])
    assert.deepEqual(columns({ key: 'bed_king', grp: 'beds' }), ['Width', 'Length', 'Headboard height'])
    assert.deepEqual(columns({ key: 'sofa3', grp: 'sofas' }), ['Length', 'Depth', 'Height'])
    assert.deepEqual(columns({ key: 'table_h', grp: 'heights' }), ['Height'])
  })
  test('a booth has one depth and height for every booth, and a length for each seating capacity', () => {
    assert.deepEqual(columns({ key: 'booth_all', grp: 'booth' }), ['Depth', 'Height'])
    assert.deepEqual(columns({ key: 'booth_6', grp: 'booth' }), ['Length'])
    assert.deepEqual(sizesOf(ROWS.find(r => r.key === 'booth_all')!), [24, 40])
    assert.deepEqual(sizesOf(ROWS.find(r => r.key === 'sh_chair')!), [18])
  })
  test('filled means every size of the standard is entered', () => {
    assert.ok(isFilled(ROWS[0]) && !isFilled(ROWS[2]))
    assert.ok(isFilled(ROWS.find(r => r.key === 'sh_chair')!) && !isFilled(ROWS.find(r => r.key === 'sh_high')!))
    assert.ok(!isFilled(S('x', 'chairs', 'Half', '', 20, 21, null)))
  })
})

describe('the seat height is kept once, under Heights', () => {
  test('a chair reads its seat height from its own row of Heights', () => {
    assert.equal(seatKey({ key: 'dining_arm', grp: 'chairs' }), 'sh_chair')
    assert.equal(seatKey({ key: 'high_arm', grp: 'chairs' }), 'sh_high')
    assert.equal(seatKey({ key: 'lounge', grp: 'chairs' }), 'sh_lounge')
    assert.equal(seatKey({ key: 'bed_king', grp: 'beds' }), null)
    assert.equal(seatHeight(ROWS[0], ROWS), 18)
    assert.equal(seatHeight(ROWS.find(r => r.key === 'high_no')!, ROWS), null) // sh_high not entered
  })
})

describe('what a person can choose on a line or a case', () => {
  test('only standards with every size entered; a booth only once the depth and height of every booth is entered too', () => {
    assert.deepEqual(pickList(ROWS).map(p => p.key), ['dining_no', 'dining_arm', 'high_no', 'bed_king', 'sofa3', 'booth_6'])
    assert.deepEqual(pickList(ROWS.filter(r => r.key !== 'booth_all')).map(p => p.key), ['dining_no', 'dining_arm', 'high_no', 'bed_king', 'sofa3'])
    assert.deepEqual(pickList(ROWS.map(r => (r.key === 'booth_all' ? { ...r, b: null } : r))).map(p => p.key).includes('booth_6'), false)
    assert.deepEqual(pickList([]), [])
  })
  test('the order is width, depth, height: a sofa length is its width, a bed length its depth, a booth is length, depth, height', () => {
    const by = Object.fromEntries(pickList(ROWS).map(p => [p.key, p]))
    assert.deepEqual(by.dining_no.size, [20, 21, 33]); assert.equal(by.dining_no.label, 'Dining chair, without arms')
    assert.deepEqual(by.bed_king.size, [72, 78, 42]); assert.deepEqual(by.sofa3.size, [78, 34, 32])
    assert.deepEqual(by.booth_6.size, [144, 24, 40]); assert.equal(by.booth_6.label, 'Booth sofa, 6 seats')
  })
})

describe('the size written on a line, and on a case', () => {
  test('a line writes it in its own unit: inches as they are, centimetres to one decimal', () => {
    assert.equal(sizeText([20, 21, 33], 'in'), '20 × 21 × 33')
    assert.equal(sizeText([20, 21.5, 33], 'cm'), '50.8 × 54.6 × 83.8 cm')
    assert.equal(sizeLine([22.5, 18]), '22.5 × 18')
    assert.equal(inches(18), '18'); assert.equal(inches(17.60), '17.6'); assert.equal(inches(21.456), '21.46')
  })
  test('a Training case takes width, depth and height as the boxes hold them, in inches', () => {
    assert.deepEqual(trainingSize([20, 21, 33]), { width_in: '20', depth_in: '21', height_in: '33' })
    assert.deepEqual(trainingSize([22.5, 18, 32]), { width_in: '22.5', depth_in: '18', height_in: '32' })
  })
  test('what a line writes is read back as the same size by the estimator reader, in inches and in centimetres', () => {
    assert.deepEqual(dimensionsInches(sizeText([20, 21, 33], 'in')), [20, 21, 33])
    assert.equal(planAreaOf(sizeText([20, 21, 33], 'in')), 693)
    const cm = dimensionsInches(sizeText([20, 21, 33], 'cm'))!
    for (const [i, want] of [20, 21, 33].entries()) assert.ok(Math.abs(cm[i] - want) < 0.05, `${cm[i]} vs ${want}`)
    assert.ok(Math.abs(planAreaOf(sizeText([20, 21, 33], 'cm'))! - 693) < 5)
  })
})

describe('the pieces the screens must agree on (source pins; the builder and the form need a session to run)', () => {
  const read = (p: string) => readFileSync(p, 'utf8')
  test('a quotation line offers the choice only on a quotation that can be edited, and fills only Dimensions when chosen', () => {
    const line = read('src/components/quotations/ProductLine.tsx')
    assert.match(line, /editable && sizePicks && sizePicks\.length > 0/)
    assert.match(line, /onChange\(\{ size_text: sizeText\(p\.size, unit\) \}\)/)
    const builder = read('src/components/quotations/BuilderScreen.tsx')
    assert.match(builder, /queryKey: trainingKeys\.standards, queryFn: \(\) => fetchStandards\(supabase\), enabled: accessLoaded && !notSetUp && editable/)
    assert.match(builder, /sizePicks=\{editable \? sizePicks : undefined\}/)
  })
  test('the Training form (and so the Teach panel) fills width, depth and height only when one is chosen', () => {
    const form = read('src/components/pricing/training/TrainingCase.tsx')
    assert.match(form, /editable && sizePicks\.length > 0/)
    assert.match(form, /edit\(trainingSize\(p\.size\)\)/)
    assert.match(form, /queryKey: trainingKeys\.standards, queryFn: \(\) => fetchStandards\(supabase\)/)
  })
  test('Standards is a page of the Pricing module with its own route and sidebar entry, and the estimator is not touched', () => {
    assert.match(read('src/app/pricing/standards/page.tsx'), /<Standards \/>/)
    assert.match(read('src/components/layout/ComingSoonModule.tsx'), /\{ href: '\/pricing\/standards', label: 'Standards', icon: Ruler \}/)
    assert.doesNotMatch(read('src/lib/pricing/model.ts'), /standards/)
  })
})

describe('the migration (20270829000100) only adds, and closes what it adds', () => {
  const sql = readFileSync('supabase/migrations/20270829000100_pricing_standards.sql', 'utf8')
  test('creates two closed tables and four functions, and changes no existing object', () => {
    assert.equal((sql.match(/^create table /gm) ?? []).length, 2)
    assert.equal((sql.match(/^alter table public\.pricing_standard/gm) ?? []).length, 2) // only to enable row level security on its own tables
    assert.doesNotMatch(sql, /alter table public\.(pricing_woods|pricing_metals|pricing_part_rate|pricing_training|pricing_rate_history)/)
    assert.doesNotMatch(sql, /^\s*drop /im) // the only drops are in the rollback comment
    assert.doesNotMatch(sql, /create or replace function public\.(pricing_woods|pricing_metals|pricing_training|pricing_rate_history_|pricing_part_)/)
    for (const t of ['pricing_standards', 'pricing_standard_history']) assert.match(sql, new RegExp(`revoke all on public\\.${t} from public, anon, authenticated`))
    for (const f of ['pricing_standards_list()', 'pricing_standard_save(text, numeric, numeric, numeric, integer)', 'pricing_standard_remove(text)', 'pricing_standard_history_list()'])
      assert.ok(sql.includes(`revoke all on function public.${f} from public, anon;`) && sql.includes(`grant execute on function public.${f} to authenticated;`), f)
  })
  test('anyone who quotes may read the list; only Pricing create may change it; the history needs Pricing', () => {
    assert.match(sql, /not \(public\.module_entry_open\('quotations'\) or public\.module_entry_open\('pricing'\)\)/)
    assert.equal((sql.match(/if not a\.p_create then/g) ?? []).length, 2)
    assert.equal((sql.match(/pricing_training_actor\(\)/g) ?? []).length, 3) // save, remove, history
  })
  test('starts with the owner\'s nineteen standards and no sizes, and an empty history', () => {
    const keys = [...sql.matchAll(/^  \('([a-z0-9_]+)',\s+'(chairs|beds|sofas|booth|heights)'/gm)].map(m => m[1])
    assert.deepEqual(keys, ['dining_no', 'dining_arm', 'lounge', 'high_no', 'high_arm', 'bed_king', 'bed_queen', 'sofa2', 'sofa3', 'sofa4', 'booth_all', 'booth_2', 'booth_4', 'booth_6', 'booth_8', 'sh_chair', 'sh_high', 'sh_lounge', 'table_h'])
    assert.match(sql, /expected 19 standards with no sizes/)
    assert.match(sql, /the history must start empty/)
  })
})
