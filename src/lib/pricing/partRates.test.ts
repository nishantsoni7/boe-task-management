// Pricing > Rates, the chair's own rates (28 Nov 2026): the chair recipe worked from them, what a price rise does to it, and
// the pieces the page and the server must agree on. The numbers are the owner's: Chair #3 = 1,900 + 450 + 1.5 sq ft x 350
// + 350 + 200 = 3,425, then 20% overhead and 20% margin each on the cost = Rs 4,795 (case #3, 28 Nov 2026).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chairRecipe, followRates, partKey, rateBook, rateText, recipeEffect, recipeTotal, type PartRate } from './partRates'
import { buildUp, emptyBoxes, withPct } from './training/boxes'
import { saveDoc, emptyForm, emptyLine, toLine, workCase, type Line } from './training/doc'
import { dueRates, REVIEW_DAYS } from './rateReview'

const NOW = Date.parse('2026-11-29T10:00:00Z')
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString()
const R = (key: string, name: string, detail: string, unit: string, grp: PartRate['grp'], rate: number | null, days = 5): PartRate =>
  ({ key, name, detail, unit, grp, seeded: true, rate, updated_at: ago(days), updated_by_name: null })
const SEED: PartRate[] = [
  R('struct_le40', 'Chair without arms', 'up to 40 pieces', 'each', 'structure', 1900), R('struct_gt40', 'Chair without arms', 'above 40 pieces', 'each', 'structure', 1700),
  R('struct_arm', 'Armchair', '', 'each', 'structure', 2200), R('cane', 'Cane weaving', 'by area', 'per sq ft', 'parts', 350, 75),
  R('cushion', 'Seat cushion', 'chair', 'each', 'parts', 350), R('polish', 'Polish', 'chair without arms', 'each', 'parts', 450),
  R('misc', 'Miscellaneous', '', 'per chair', 'parts', 200), R('oh', 'Overhead', '', '%', 'percent', 20), R('mg', 'Margin', '', '%', 'percent', 20),
]

describe('a chair filled from the rates', () => {
  test('is your Chair #3: five rows, 3,425 of cost, then 20% and 20% on the cost = 4,795', () => {
    const r = chairRecipe(SEED, 'upto40')
    assert.deepEqual(r.lines.map(l => [l.element, l.quantity, l.unit, l.rate]), [
      ['Wooden structure', '1', 'frame', '1900'], ['Finish', '1', 'chair', '450'], ['Cane weaving', '1.5', 'sq ft', '350'], ['Seat cushion', '1', 'chair', '350'], ['Miscellaneous', '1', 'chair', '200']])
    assert.deepEqual(r.lines.map(l => l.kind), ['structure', 'material', 'material', 'material', 'other'])
    assert.equal(r.overhead, '20'); assert.equal(r.margin, '20'); assert.deepEqual(r.missing, [])
    let b = emptyBoxes(); b = { overhead: withPct(b.overhead, r.overhead!), margin: withPct(b.margin, r.margin!) }
    const size = { width: null, depth: null, height: null }
    const up = buildUp(r.lines, b, size)
    assert.equal(up.cost, 3425); assert.equal(up.overhead, 685); assert.equal(up.margin, 685); assert.equal(up.total, 4795)
    assert.equal(recipeTotal(rateBook(SEED)), 4795)
  })

  test('above 40 pieces the structure is the cheaper rate', () => {
    const r = chairRecipe(SEED, 'above40')
    assert.equal(r.lines[0].rate, '1700')
    assert.equal(recipeTotal(rateBook(SEED), 'above40'), 4515)
  })

  test('every row follows its Rates entry, and a rate that was never entered is named and followed by nothing', () => {
    const r = chairRecipe(SEED, 'upto40')
    assert.deepEqual(r.lines.map(l => l.rate_key), ['struct_le40', 'polish', 'cane', 'cushion', 'misc'])
    assert.equal(chairRecipe(SEED, 'above40').lines[0].rate_key, 'struct_gt40')
    const gap = chairRecipe(SEED.map(x => (x.key === 'cane' ? { ...x, rate: null } : x)), 'upto40')
    assert.equal(gap.lines[2].rate, ''); assert.equal(gap.lines[2].rate_key, '')
    assert.deepEqual(gap.missing, ['Cane weaving (by area)'])
    assert.equal(recipeTotal(rateBook(SEED.filter(x => x.key !== 'oh'))), null)
  })

  test('what is saved is the same as for a typed case, plus the rate each row follows', () => {
    const r = chairRecipe(SEED, 'upto40')
    const doc = saveDoc({ ...emptyForm(), name: 'Chair' }, r.lines)
    assert.deepEqual(doc.lines.map(l => l.rate_key), ['struct_le40', 'polish', 'cane', 'cushion', 'misc'])
    assert.deepEqual(doc.lines.map(l => [l.quantity, l.rate, l.amount]), [[1, 1900, 1900], [1, 450, 450], [1.5, 350, 525], [1, 350, 350], [1, 200, 200]])
    assert.equal(workCase(r.lines, { width: null, depth: null, height: null }).reduce((s, w) => s + w.amount, 0), 3425)
  })
})

describe('what a price rise does to that chair', () => {
  test('cane from 350 to 380 makes it 4,858, 63 more', () => {
    assert.deepEqual(recipeEffect(rateBook(SEED), { cane: 380 }), { before: 4795, after: 4858, diff: 63 })
  })
  test('overhead from 20 to 25 percent, and the two rates together', () => {
    assert.deepEqual(recipeEffect(rateBook(SEED), { oh: 25 }), { before: 4795, after: 4966.25, diff: 171.25 })
    assert.equal(recipeEffect(rateBook(SEED), { cane: 380, cushion: 400 })?.after, 4858 + 70)
  })
  test('a rate the recipe does not use changes nothing; one it cannot work out is null', () => {
    assert.equal(recipeEffect({ ...rateBook(SEED), caps: 100 }, { caps: 120 })?.diff, 0)
    assert.equal(recipeEffect({ cane: 350 }, { cane: 380 }), null)
  })
})

describe('the pieces the page and the server must agree on', () => {
  test('a new rate gets the key the server derives from its name', () => {
    assert.equal(partKey('Foam, per cushion'), 'x_foam_per_cushion')
    assert.equal(partKey('  Brass  Caps! '), 'x_brass_caps')
    assert.equal(partKey('a'.repeat(50)).length, 2 + 36)
    const sql = readFileSync('supabase/migrations/20270829000000_pricing_part_rates.sql', 'utf8')
    assert.match(sql, /'x_' \|\| trim\(both '_' from left\(regexp_replace\(lower\(v_name\), '\[\^a-z0-9\]\+', '_', 'g'\), 36\)\)/)
  })
  test('a rate reads as the owner writes it', () => {
    const inr = (n: number) => `₹${n}`
    assert.equal(rateText({ unit: 'per sq ft', rate: 350 }, inr), '₹350 per sq ft')
    assert.equal(rateText({ unit: '%', rate: 20 }, inr), '20%')
    assert.equal(rateText({ unit: 'each', rate: null }, inr), 'Not entered yet')
  })
  test('the chair rates are reviewed every 60 days, with the wood and metal reminders', () => {
    assert.equal(REVIEW_DAYS.part, 60)
    const due = dueRates([], [], NOW, [{ name: 'Cane weaving (by area)', rate: 350, updated_at: ago(75) }, { name: 'Seat cushion (chair)', rate: 350, updated_at: ago(59) }, { name: 'Brass caps', rate: null, updated_at: ago(1) }])
    assert.deepEqual(due.map(d => [d.kind, d.name, d.days]), [['part', 'Brass caps', null], ['part', 'Cane weaving (by area)', 75]])
  })
})

describe('the migration (20270829000000) only adds, and closes what it adds', () => {
  const sql = readFileSync('supabase/migrations/20270829000000_pricing_part_rates.sql', 'utf8')
  test('creates two closed tables and four functions, and changes no existing object', () => {
    assert.equal((sql.match(/^create table /gm) ?? []).length, 2)
    assert.equal((sql.match(/^alter table public\.pricing_part_rate/gm) ?? []).length, 2) // only to enable row level security on its own tables
    assert.doesNotMatch(sql, /alter table public\.(pricing_woods|pricing_metals|pricing_rate_history|pricing_training)/)
    assert.doesNotMatch(sql, /^\s*drop /im) // the only drops are in the rollback comment
    assert.doesNotMatch(sql, /create or replace function public\.(pricing_woods|pricing_metals|pricing_training|pricing_rate_history_)/)
    for (const t of ['pricing_part_rates', 'pricing_part_rate_history']) assert.match(sql, new RegExp(`revoke all on public\\.${t} from public, anon, authenticated`))
    for (const f of ['pricing_part_rates_list()', 'pricing_part_rate_save(text, text, text, text, numeric)', 'pricing_part_rate_remove(text)', 'pricing_part_rate_history_list()'])
      assert.ok(sql.includes(`revoke all on function public.${f} from public, anon;`) && sql.includes(`grant execute on function public.${f} to authenticated;`), f)
  })
  test('every function checks Pricing access; changing needs create; a rate the recipe reads cannot be removed', () => {
    assert.equal((sql.match(/pricing_training_actor\(\)/g) ?? []).length, 4)
    assert.equal((sql.match(/if not a\.p_create then/g) ?? []).length, 2)
    assert.match(sql, /PRICING_RATES_INVALID: this rate is read by the chair recipe/)
  })
  test('starts with the owner\'s twelve rates, and each starts its history', () => {
    for (const row of ["'struct_le40'", "'struct_gt40'", "'struct_arm'", "'cane'", "'cushion'", "'uph_arm'", "'polish'", "'polish_arm'", "'caps'", "'misc'", "'oh'", "'mg'"]) assert.ok(sql.includes(`(${row},`), row)
    assert.match(sql, /\('cane',\s+'Cane weaving',\s+'by area of the panel',\s+'per sq ft', 'parts',\s+10, true, 350\)/)
    assert.match(sql, /create trigger pricing_part_rates_history after insert or update of rate on public\.pricing_part_rates/)
    assert.match(sql, /expected 12 seeded rates and 12 history rows/)
  })
})

describe('"Start from Rates" in the Training form (source pins; the form needs a router and a session to run)', () => {
  const src = readFileSync('src/components/pricing/training/TrainingCase.tsx', 'utf8')
  test('is offered only on a case with no rows, so nothing typed is lost, and reads the rates the page reads', () => {
    assert.match(src, /editable && lines\.length === 0 && partRates\.isSuccess && partRates\.data\.length > 0/)
    assert.match(src, /queryKey: trainingKeys\.partRates, queryFn: \(\) => fetchPartRates\(supabase\)/)
  })
  test('fills the rows and the two percentage boxes, and names a rate that is not entered', () => {
    assert.match(src, /chairRecipe\(partRates\.data \?\? \[\], order\)/)
    assert.match(src, /setLines\(r\.lines\)/)
    assert.match(src, /overhead: follows\('overhead', b, r\.overhead\), margin: follows\('margin', b, r\.margin\)/)
    assert.match(src, /No rate is entered yet for \$\{r\.missing\.join\(', '\)\}/)
  })
  test('the Rates page and the For you reminder read the same list, and a failed chair-rate read keeps the wood and metal reminders', () => {
    const hook = readFileSync('src/hooks/queries/useForYouWork.ts', 'utf8')
    assert.match(hook, /s\.rpc\('pricing_part_rates_list'\)/)
    assert.match(hook, /parts\.error \? \[\] : parts\.data/)
    const page = readFileSync('src/components/pricing/training/WoodRates.tsx', 'utf8')
    assert.match(page, /<PartRates ready=\{access\.isSuccess\} may=\{may\} \/>/)
    assert.match(page, /<h1 className=\{t\.h1\}>Rates<\/h1>/)
  })
})

// ── Rows follow Rates (29 Nov 2026) ──
const plain = (o: Partial<Line>): Line => ({ ...emptyLine(), ...o })
const pct = (o: Partial<Line> & { pct: string }): Line => ({ ...emptyLine(), kind: 'overhead', element: 'Overhead', calc: { type: 'percent', pct: o.pct, of: 'cost' }, ...o })

describe('a row that follows a Rates entry is worked at today\'s rate', () => {
  const book = { cane: 380, polish_arm: 750, oh: 25 }
  test('a quantity x rate row takes today\'s rate and says what changed', () => {
    const cane = plain({ element: 'Cane weaving', quantity: '1.5', unit: 'sq ft', rate: '350', rate_key: 'cane' })
    const r = followRates([cane], book)
    assert.equal(r.lines[0].rate, '380'); assert.equal(r.lines[0].quantity, '1.5')
    assert.deepEqual(r.changes, [{ key: 'cane', element: 'Cane weaving', was: 350, now: 380, percent: false }])
    assert.equal(workCase(r.lines, { width: null, depth: null, height: null })[0].amount, 570)
  })
  test('an overhead or margin percentage takes today\'s percentage', () => {
    const r = followRates([pct({ pct: '20', rate_key: 'oh' })], book)
    assert.equal(r.lines[0].calc?.type === 'percent' && r.lines[0].calc.pct, '25')
    assert.deepEqual(r.changes, [{ key: 'oh', element: 'Overhead', was: 20, now: 25, percent: true }])
  })
  test('a row that follows nothing, a key with no rate today, a worked-out row and a row with no quantity stay as they were', () => {
    const rows = [
      plain({ element: 'A', quantity: '1', rate: '100' }),
      plain({ element: 'B', quantity: '1', rate: '100', rate_key: 'gone' }),
      plain({ element: 'C', quantity: '1', rate: '100', rate_key: 'cane', calc: { type: 'area', faces: 'top', rate: '100' } }),
      plain({ element: 'D', amount: '900', rate_key: 'cane' }),
    ]
    const r = followRates(rows, book)
    assert.deepEqual(r.lines, rows); assert.deepEqual(r.changes, [])
  })
  test('your overhead and margin follow Rates by their kind alone, when the list asks (7 Dec 2026)', () => {
    const b = { oh: 25, mg: 30, cane: 380 }
    const rows = [pct({ pct: '20' }), pct({ pct: '20', kind: 'margin', element: 'Margin' })]
    // A quotation's taught price does NOT ask, so a percentage someone typed on purpose stays as taught.
    assert.deepEqual(followRates(rows, b).changes, [])
    const on = followRates(rows, b, { impliedPercents: true })
    assert.deepEqual(on.changes, [
      { key: 'oh', element: 'Overhead', was: 20, now: 25, percent: true },
      { key: 'mg', element: 'Margin', was: 20, now: 30, percent: true },
    ], 'the key is recorded, so the list can ask when that rate was last saved')
    assert.deepEqual(on.lines.map(l => (l.calc?.type === 'percent' ? l.calc.pct : null)), ['25', '30'])
    assert.equal(on.lines[0].rate_key, '', 'a link nobody asked for is never written onto the row')
  })
  test('nothing else is implied: another kind of percentage, a picked key, a quantity x rate row', () => {
    const b = { oh: 25, cane: 380 }
    // A percentage of another kind means nothing in Rates.
    assert.deepEqual(followRates([pct({ pct: '20', kind: 'other', element: 'Packing' })], b, { impliedPercents: true }).changes, [])
    // A row that was linked by hand keeps following what it was told to.
    assert.deepEqual(followRates([pct({ pct: '20', rate_key: 'cane' })], b, { impliedPercents: true }).changes,
      [{ key: 'cane', element: 'Overhead', was: 20, now: 380, percent: true }])
    // A quantity x rate row is never implied: nothing on it says which rate it is.
    assert.deepEqual(followRates([plain({ element: 'Finish', quantity: '1', rate: '450' })], b, { impliedPercents: true }).changes, [])
    // Already at the figure Rates gives today, so there is nothing to report.
    assert.deepEqual(followRates([pct({ pct: '25' })], b, { impliedPercents: true }).changes, [])
  })
  test('a row already at today\'s rate is not a change', () => {
    const r = followRates([plain({ element: 'Cane weaving', quantity: '1.5', rate: '380', rate_key: 'cane' })], book)
    assert.deepEqual(r.changes, [])
  })
  test('your Chair #3 with cane at 380 is 4,858, the figure the Rates page promises', () => {
    const chair = chairRecipe(SEED, 'upto40')
    let b = emptyBoxes(); b = { overhead: { ...withPct(b.overhead, '20'), rate_key: 'oh' }, margin: { ...withPct(b.margin, '20'), rate_key: 'mg' } }
    const all = [...chair.lines, b.overhead, b.margin]
    const today = followRates(all, { ...rateBook(SEED), cane: 380 })
    const size = { width: null, depth: null, height: null }
    assert.equal(workCase(all, size).reduce((s, w) => s + w.amount, 0), 4795)
    assert.equal(workCase(today.lines, size).reduce((s, w) => s + w.amount, 0), 4858)
    assert.deepEqual(today.changes.map(c => c.element), ['Cane weaving'])
  })
})

describe('the link is saved and read back', () => {
  const size = { width: null, depth: null, height: null }
  test('a plain row and a percentage keep their key; a worked-out row never saves one', () => {
    const doc = saveDoc({ ...emptyForm(), name: 'Chair' }, [
      plain({ element: 'Cane', quantity: '1', rate: '350', rate_key: 'cane' }),
      plain({ element: 'Top', quantity: '1', rate: '100', rate_key: 'cane', calc: { type: 'area', faces: 'top', rate: '100' } }),
      plain({ element: 'Typed', quantity: '1', rate: '10' }),
      pct({ pct: '20', rate_key: 'oh' }),
    ])
    assert.deepEqual(doc.lines.map(l => l.rate_key), ['cane', null, null, 'oh'])
    assert.ok(workCase([plain({ quantity: '1', rate: '350' })], size).length === 1)
  })
  test('a saved row comes back with its key, and an old row with none follows nothing', () => {
    const saved = { element: 'Cane', kind: 'material', material: null, quantity: 1.5, unit: 'sq ft', rate: 350, amount: 525, reasoning: null, from_ai: false }
    assert.equal(toLine({ ...saved, rate_key: 'cane' }).rate_key, 'cane')
    assert.equal(toLine({ ...saved, rate_key: null }).rate_key, '')
    assert.equal(toLine(saved).rate_key, '')
  })
})

describe('the migration (20270830000000) adds one column and re-creates one function', () => {
  const sql = readFileSync('supabase/migrations/20270830000000_pricing_training_rate_key.sql', 'utf8')
  test('adds only a nullable, shaped rate_key to the lines, and touches no other table', () => {
    assert.equal((sql.match(/^alter table /gm) ?? []).length, 1)
    assert.match(sql, /alter table public\.pricing_training_lines\s+add column rate_key text constraint pricing_training_lines_rate_key_check check \(rate_key is null or rate_key ~ '\^\[a-z\]\[a-z0-9_\]\{1,59\}\$'\)/)
    assert.doesNotMatch(sql, /^\s*(drop|truncate) /im)
    assert.equal((sql.match(/^\s*delete from /gim) ?? []).length, 1) // save's own "replace the case's rows"; no migration step deletes anything
    assert.doesNotMatch(sql, /^(insert|update) /im)
    assert.equal((sql.match(/^create or replace function /gm) ?? []).length, 1)
  })
  test('save is the 20270823000000 one plus the key, and keeps its grants and its checks', () => {
    const old = readFileSync('supabase/migrations/20270823000000_pricing_calculators.sql', 'utf8')
    const body = (s: string) => s.slice(s.indexOf('create or replace function public.pricing_training_save'), s.indexOf('revoke all on function public.pricing_training_save'))
    const strip = (s: string) => s.replace(/, rate_key\)/, ')').replace(/,\s*nullif\(btrim\(coalesce\(l->>'rate_key', ''\)\), ''\)\);/, ');')
    assert.equal(strip(body(sql)).replace(/\s+/g, ' '), body(old).replace(/\s+/g, ' '))
    assert.match(sql, /revoke all on function public\.pricing_training_save\(uuid, jsonb\) from public, anon;\s+grant execute on function public\.pricing_training_save\(uuid, jsonb\) to authenticated;/)
    assert.match(sql, /pricing_training_lines: every existing row must follow nothing/)
  })
  test('the route reads the key and the Rates, and passes today\'s rates to the rework', () => {
    const route = readFileSync('src/app/api/pricing/taught/rework/route.ts', 'utf8')
    assert.match(route, /wood_amount, calc, rate_key'/)
    assert.match(route, /from\('pricing_part_rates'\)\.select\('key, rate'\)/)
    assert.match(route, /rework\(c, \{ size: a\.size, wood: a\.wood \}, book, learned, partRates\)/)
  })
})
