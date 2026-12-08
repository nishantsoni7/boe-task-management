// Pricing > Rates, part 2 (29 Nov 2026; 20270830000100): which taught cases are behind Rates, what re-pricing does (saved and submitted again, the
// reason written on the case), and "Keep as taught" until a rate changes again. The rupees are made up except the owner's Chair #3 figures
// (1,900 + 450 + 1.5 sq ft x 350 + 350 + 200 = 3,425, then 20% and 20% on the cost = 4,795; cane at 380 makes it 4,858).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { behindRates, changeText, followNow, keepCase, keepNote, notInRates, repriceCase, repriceNote } from './reprice'
import type { PartRate } from '@/lib/pricing/partRates'
import type { CaseFull, Follower, SavedLine } from './api'

const T0 = Date.parse('2026-11-20T10:00:00Z')
const day = (d: number) => new Date(T0 + d * 86_400_000).toISOString()
const R = (key: string, name: string, unit: string, rate: number, saved = day(0)): PartRate =>
  ({ key, name, detail: '', unit, grp: unit === '%' ? 'percent' : 'parts', seeded: true, rate, updated_at: saved, updated_by_name: null })
const RATES_OLD: PartRate[] = [R('struct_le40', 'Chair', 'each', 1900), R('polish', 'Polish', 'each', 450), R('cane', 'Cane weaving', 'per sq ft', 350), R('cushion', 'Seat cushion', 'each', 350), R('misc', 'Miscellaneous', 'per chair', 200), R('oh', 'Overhead', '%', 20), R('mg', 'Margin', '%', 20)]
const withCane = (rate: number, saved: string): PartRate[] => RATES_OLD.map(r => (r.key === 'cane' ? { ...r, rate, updated_at: saved } : r))

const row = (p: Partial<SavedLine> & { element: string }): SavedLine => ({ kind: 'material', material: null, quantity: null, unit: null, rate: null, amount: 0, reasoning: null, from_ai: false, wood_amount: null, calc: null, rate_key: null, ...p })
const CHAIR3: SavedLine[] = [
  row({ element: 'Wooden structure', kind: 'structure', quantity: 1, unit: 'frame', rate: 1900, amount: 1900, rate_key: 'struct_le40' }),
  row({ element: 'Finish', quantity: 1, rate: 450, amount: 450, rate_key: 'polish' }),
  row({ element: 'Cane weaving', quantity: 1.5, unit: 'sq ft', rate: 350, amount: 525, rate_key: 'cane' }),
  row({ element: 'Seat cushion', quantity: 1, rate: 350, amount: 350, rate_key: 'cushion' }),
  row({ element: 'Miscellaneous', quantity: 1, rate: 200, amount: 200, rate_key: 'misc' }),
  row({ element: 'Overhead', kind: 'overhead', amount: 685, calc: { type: 'percent', pct: 20, of: 'cost' }, rate_key: 'oh' }),
  row({ element: 'Margin', kind: 'margin', amount: 685, calc: { type: 'percent', pct: 20, of: 'cost' }, rate_key: 'mg' }),
]
const follower = (o: Partial<Follower> = {}): Follower => ({ id: 'c3', case_no: 3, name: 'Chair', variant: null, status: 'submitted', width_in: null, depth_in: null, height_in: null, rates_checked_at: null, updated_at: day(0), lines: CHAIR3, ...o })

describe('what a case comes to at today\'s rates', () => {
  test('your Chair #3 with cane at 380 is 4,858, 63 more, and only the cane row moves', () => {
    const w = followNow(follower(), { cane: 380 })
    assert.equal(w.before, 4795); assert.equal(w.after, 4858)
    assert.deepEqual(w.changes.map(c => [c.key, c.element, c.was, c.now, c.percent]), [['cane', 'Cane weaving', 350, 380, false]])
    assert.equal(w.lines[2].rate, '380'); assert.equal(w.lines[0].rate, '1900')
  })
  test('overhead from 20 to 25 percent changes the percentage row', () => {
    const w = followNow(follower(), { oh: 25 })
    assert.equal(w.after, 4966.25)
    assert.deepEqual(w.changes.map(c => [c.element, c.was, c.now, c.percent]), [['Overhead', 20, 25, true]])
  })
  test('rows that follow nothing never move, except your own percentages (7 Dec 2026)', () => {
    const typed = follower({ lines: CHAIR3.map(l => ({ ...l, rate_key: null })) })
    // Cane and polish are not this case's business: no row on it says it follows either.
    const w = followNow(typed, { cane: 380, polish: 999 })
    assert.equal(w.after, w.before); assert.deepEqual(w.changes, [])
    // An Overhead row IS the owner's overhead, by its kind, so the list may say the case is behind it.
    const withPct = followNow(typed, { cane: 380, oh: 25, polish: 999 })
    assert.deepEqual(withPct.changes.map(changeText), ['Overhead 20% → 25%'])
    assert.equal(withPct.before, 4795); assert.equal(withPct.after, 4966.25)
  })
})

describe('a case is behind Rates, or it is not', () => {
  test('behind when a followed rate differs from today\'s and the case was never kept', () => {
    const b = behindRates(follower(), withCane(380, day(5)))!
    assert.equal(b.case_no, 3); assert.equal(b.before, 4795); assert.equal(b.after, 4858)
    assert.deepEqual(b.changes.map(changeText), ['Cane weaving ₹350 → ₹380'])
  })
  test('not behind when every followed row is at today\'s rate', () => {
    assert.equal(behindRates(follower(), RATES_OLD), null)
  })
  test('kept as taught: not behind until the rate changes AGAIN', () => {
    const kept = follower({ rates_checked_at: day(6) })
    assert.equal(behindRates(kept, withCane(380, day(5))), null)                          // cane changed on day 5, kept on day 6
    const again = behindRates(kept, withCane(400, day(8)))!                               // changed again on day 8
    assert.equal(again.after, 4795 + Math.round(1.5 * 50 * 1.4 * 100) / 100)              // 1.5 sq ft x 50 more, then 40% on the cost
    assert.deepEqual(again.changes.map(changeText), ['Cane weaving ₹350 → ₹400'])
  })
  test('but YOUR percentage changing lists it, with nothing tagged (7 Dec 2026)', () => {
    // On the live database 37 of the 41 overhead and margin rows were never linked to a Rates entry, so a change
    // to the owner's percentages reached 2 of 21 products. An Overhead row IS the overhead, by its kind.
    const untagged = follower({ lines: CHAIR3.map(l => ({ ...l, rate_key: null })) })
    const rates = RATES_OLD.map(r => (r.key === 'oh' ? { ...r, rate: 25, updated_at: day(5) } : r))
    const b = behindRates(untagged, rates)!
    assert.deepEqual(b.changes.map(changeText), ['Overhead 20% → 25%'])
    assert.equal(b.before, 4795); assert.equal(b.after, 4966.25)
    // Keep as taught still silences it until that percentage moves again.
    assert.equal(behindRates({ ...untagged, rates_checked_at: day(6) }, rates), null)
    assert.ok(behindRates({ ...untagged, rates_checked_at: day(6) }, rates.map(r => (r.key === 'oh' ? { ...r, rate: 30, updated_at: day(8) } : r))))
  })
  test('a case with no rate it follows is not listed for a rate it does not use', () => {
    assert.equal(behindRates(follower({ lines: CHAIR3.map(l => ({ ...l, rate_key: null })) }), withCane(380, day(5))), null)
  })
  test('what it says reads as the owner writes it', () => {
    const w = followNow(follower(), { cane: 380, oh: 25 })
    assert.equal(repriceNote(w), "Re-priced to today's Rates: Cane weaving ₹350 → ₹380; Overhead 20% → 25%. Price ₹4,795 → ₹5,031.5.")   // cost 3,470 + 25% + 20%
    assert.match(keepNote(w.changes), /^Kept as taught, not re-priced: Cane weaving ₹350 → ₹380; Overhead 20% → 25%\./)
  })
})

// A browser stand-in: every call is kept, and the case is read as the database would give it.
function client(over: Partial<CaseFull> = {}, fail: Record<string, string> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const full = { id: 'c3', case_no: 3, name: 'Chair', variant: null, status: 'submitted', image_path: null, created_by: 'u', created_by_name: null, submitted_by_name: null, submit_count: 1, submitted_at: day(0), created_at: day(0), updated_at: day(0),
    sold_price: null, width_in: null, depth_in: null, height_in: null, notes: null, ai_reading: null, updated_by_name: null, may_edit: true, lines: CHAIR3, messages: [], events: [], rates_checked_at: null, ...over } as CaseFull
  const s = { rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args })
    if (fail[fn]) return { data: null, error: { message: fail[fn] } }
    return { data: fn === 'pricing_training_get' ? full : fn === 'pricing_training_save' ? 'c3' : null, error: null }
  } }
  return { s: s as never, calls }
}

describe('re-pricing one case', () => {
  const rates = withCane(380, day(5))
  test('saves it at today\'s rate with the links kept, submits it, then writes why, in that order', async () => {
    const { s, calls } = client()
    const r = await repriceCase(s, 'c3', rates)
    assert.deepEqual(calls.map(c => c.fn), ['pricing_training_get', 'pricing_training_save', 'pricing_training_submit', 'pricing_training_message'])
    const doc = calls[1].args.p_doc as { name: string; lines: { element: string; rate: number | null; amount: number; rate_key: string | null }[] }
    assert.equal(calls[1].args.p_id, 'c3'); assert.equal(doc.name, 'Chair')
    assert.deepEqual(doc.lines.map(l => l.rate_key), ['struct_le40', 'polish', 'cane', 'cushion', 'misc', 'oh', 'mg'])
    assert.deepEqual(doc.lines.map(l => l.amount), [1900, 450, 570, 350, 200, 694, 694])   // cost 3,470, then 20% and 20% of it
    assert.equal(calls[3].args.p_body, repriceNote(r))
    assert.equal(r.before, 4795); assert.equal(r.after, 4858)
  })
  test('a case that is a draft is refused before anything is written', async () => {
    const { s, calls } = client({ status: 'draft' })
    await assert.rejects(() => repriceCase(s, 'c3', rates), /Only a submitted case is re-priced/)
    assert.deepEqual(calls.map(c => c.fn), ['pricing_training_get'])
  })
  test('a case already at today\'s rates is refused, so nothing is saved for nothing', async () => {
    const { s, calls } = client()
    await assert.rejects(() => repriceCase(s, 'c3', RATES_OLD), /already follows today's Rates/)
    assert.deepEqual(calls.map(c => c.fn), ['pricing_training_get'])
  })
  test('a failed submit says the case is saved but not counting, and writes no reason', async () => {
    const { s, calls } = client({}, { pricing_training_submit: 'PRICING_TRAINING_FORBIDDEN: you may not submit cases' })
    await assert.rejects(() => repriceCase(s, 'c3', rates), /Saved at today's Rates but not submitted, so the estimator ignores it/)
    assert.deepEqual(calls.map(c => c.fn), ['pricing_training_get', 'pricing_training_save', 'pricing_training_submit'])
  })
  test('a reason that cannot be written does not undo the re-price', async () => {
    const { s } = client({}, { pricing_training_message: 'boom' })
    const r = await repriceCase(s, 'c3', rates)
    assert.equal(r.after, 4858)
  })
})

describe('keeping a case as taught', () => {
  test('remembers it on the case and says so, and touches nothing else', async () => {
    const { s, calls } = client()
    const w = followNow(follower(), { cane: 380 })
    await keepCase(s, 'c3', w.changes)
    assert.deepEqual(calls.map(c => c.fn), ['pricing_training_keep', 'pricing_training_message'])
    assert.equal(calls[0].args.p_id, 'c3'); assert.equal(calls[1].args.p_body, keepNote(w.changes))
  })
})

describe('the migration (20270830000100) adds one column and two functions', () => {
  const sql = readFileSync('supabase/migrations/20270830000100_pricing_training_reprice.sql', 'utf8')
  test('one nullable column on the cases, nothing dropped, deleted or updated', () => {
    assert.equal((sql.match(/^alter table /gm) ?? []).length, 1)
    assert.match(sql, /alter table public\.pricing_training_cases add column rates_checked_at timestamptz;/)
    assert.doesNotMatch(sql, /^\s*(drop|delete|truncate|insert) /im)
    assert.equal((sql.match(/^create or replace function /gm) ?? []).length, 2)
  })
  test('both functions check Pricing access; keeping needs create; both are closed to anon', () => {
    assert.equal((sql.match(/pricing_training_actor\(\)/g) ?? []).length, 2)
    assert.equal((sql.match(/if not a\.p_create then/g) ?? []).length, 1)
    for (const f of ['pricing_training_followers()', 'pricing_training_keep(uuid)'])
      assert.ok(sql.includes(`revoke all on function public.${f} from public, anon;`) && sql.includes(`grant execute on function public.${f} to authenticated;`), f)
  })
  test('keeping changes only rates_checked_at: the status, the rows, updated_at and the history stay', () => {
    const keep = sql.slice(sql.indexOf('create or replace function public.pricing_training_keep'), sql.indexOf('revoke all on function public.pricing_training_keep'))
    assert.match(keep, /update public\.pricing_training_cases set rates_checked_at = now\(\) where id = p_id;/)
    assert.doesNotMatch(keep, /status|updated_at|pricing_training_lines|pricing_training_events/)
  })
  test('lists only submitted cases that follow a rate, in case order', () => {
    const list = sql.slice(sql.indexOf('create or replace function public.pricing_training_followers'), sql.indexOf('revoke all on function public.pricing_training_followers'))
    assert.match(list, /where c\.status = 'submitted'/); assert.match(list, /l\.rate_key is not null/); assert.match(list, /order by c\.case_no/)
  })
  test('the ledger lists it in both places', () => {
    const t = readFileSync('src/lib/finance/participantAndOrderTotalSecurity.test.ts', 'utf8')
    assert.equal((t.match(/'20270830000100_pricing_training_reprice\.sql'/g) ?? []).length, 2)
  })
})

describe('the screens (source pins; the case page needs a router and a session to run)', () => {
  test('the case page shows the banner only for a submitted case with nothing unsaved, and offers the two buttons to people who may teach', () => {
    const src = readFileSync('src/components/pricing/training/TrainingCase.tsx', 'utf8')
    assert.match(src, /c && c\.status === 'submitted' && !dirty \? behindRates\(c, partRates\.data \?\? \[\]\) : null/)
    assert.match(src, /Rates have changed since this case was taught\./)
    assert.match(src, /editable\s*\? <div className=\{t\.row\}>/)
    assert.match(src, /repriceCase\(supabase, routeId, partRates\.data \?\? \[\]\)/)
    assert.match(src, /keepCase\(supabase, routeId, behind\.changes\)/)
  })
  test('the Rates page draws the card after the chair rates', () => {
    const page = readFileSync('src/components/pricing/training/WoodRates.tsx', 'utf8')
    assert.match(page, /<PartRates ready=\{access\.isSuccess\} may=\{may\} \/>\s*<RepriceList ready=\{access\.isSuccess\} may=\{may\} \/>/)
  })
  test('raising several woods/metals at once (6 Dec 2026) works out each new rate the same way as a single typed rate, and never touches an old price', () => {
    const page = readFileSync('src/components/pricing/training/WoodRates.tsx', 'utf8')
    assert.match(page, /picked\.push\(\{ key: `w:\$\{w\.name\}`, kind: 'wood', name: w\.name, before: Number\(w\.rate\), after: Math\.round\(Number\(w\.rate\) \* \(1 \+ pct \/ 100\) \* 100\) \/ 100 \}\)/)
    assert.match(page, /picked\.push\(\{ key: `m:\$\{m\.name\}`, kind: 'metal', name: m\.name, before: Number\(m\.rate\), after: Math\.round\(Number\(m\.rate\) \* \(1 \+ pct \/ 100\) \* 100\) \/ 100 \}\)/)
    assert.match(page, /if \(p\.kind === 'wood'\) await saveWood\(supabase, p\.name, p\.after\)/)
    assert.match(page, /else await saveMetal\(supabase, p\.name, null, p\.after\)/)
    assert.match(page, /Old prices already taught or ordered never change\./)
  })
})

// Piece 2 step 2 (owner, 8 Dec 2026): what the taught products price that the Rates list does not hold. The live
// measurement behind it: 84 of 143 rows follow nothing, using 64 name-and-price pairs; "Finish" alone is priced 8 ways.
describe('what the taught products price that Rates does not hold', () => {
  const priced = (element: string, rate: number, more: Partial<SavedLine> = {}) =>
    row({ element, quantity: 1, rate, amount: rate, ...more })

  test('a name priced one way becomes something to add; a name priced several ways becomes a question (8 Dec 2026)', () => {
    const g = notInRates([
      follower({ case_no: 1, lines: [priced('Hardware', 100), priced('Finish', 550)] }),
      follower({ case_no: 2, lines: [priced('Hardware', 100), priced('Finish', 2000)] }),
    ], RATES_OLD)
    // Hardware is 100 on both, so one rate can hold it. It is on two products, so it sorts first.
    assert.deepEqual(g.add, [{ name: 'Hardware', unit: '', rate: 100, cases: [1, 2] }])
    // Finish is 550 on one and 2,000 on the other: no single rate can hold that, so it is not offered as an Add.
    assert.deepEqual(g.spread, [{ name: 'Finish', prices: [550, 2000], cases: [1, 2] }])
  })

  test('a figure that IS already a saved rate is left out: it is typed by hand, not missing (8 Dec 2026)', () => {
    // Seat cushion at 350 is the entry 'cushion'; "Cane Weaving" at 350 is 'cane' under another spelling.
    const g = notInRates([follower({ case_no: 4, lines: [priced('Seat cushion', 350), priced('Cane Weaving', 350), priced('Hardware', 100)] })], RATES_OLD)
    assert.deepEqual(g.add.map(a => a.name), ['Hardware'])
    assert.deepEqual(g.spread, [])
    // Same money under a name that is NOT that rate is still missing: 350 is no "Edge banding" rate.
    const other = notInRates([follower({ case_no: 5, lines: [priced('Edge banding', 350)] })], RATES_OLD)
    assert.deepEqual(other.add, [{ name: 'Edge banding', unit: '', rate: 350, cases: [5] }])
  })

  test('only a quantity x rate row following nothing counts (8 Dec 2026)', () => {
    const g = notInRates([follower({ case_no: 6, lines: [
      priced('Cane weaving', 380, { rate_key: 'cane' }),            // already follows an entry
      row({ element: 'Polish', amount: 900 }),                      // one typed amount: no rate to follow
      row({ element: 'Overhead', kind: 'overhead', rate: 20, amount: 500 }), // the owner's own percentage
      priced('Legs', 500),
    ] })], RATES_OLD)
    assert.deepEqual(g.add, [{ name: 'Legs', unit: '', rate: 500, cases: [6] }])
    assert.deepEqual(g.spread, [])
  })

  test('the unit is kept, repeats are grouped, and the busiest name is first (8 Dec 2026)', () => {
    const g = notInRates([
      follower({ case_no: 7, lines: [priced('Back panel', 350, { unit: 'sq ft' }), priced('Weaving', 3000)] }),
      follower({ case_no: 8, lines: [priced('Back panel', 350, { unit: 'sq ft' })] }),
      follower({ case_no: 9, lines: [priced('back panel', 350)] }),  // the same name, typed in lower case
    ], RATES_OLD)
    assert.deepEqual(g.add, [
      { name: 'Back panel', unit: 'sq ft', rate: 350, cases: [7, 8, 9] },
      { name: 'Weaving', unit: '', rate: 3000, cases: [7] },
    ])
  })

  test('nothing taught, or nothing unlinked, says nothing (8 Dec 2026)', () => {
    assert.deepEqual(notInRates([], RATES_OLD), { add: [], spread: [] })
    assert.deepEqual(notInRates([follower()], RATES_OLD), { add: [], spread: [] })
  })
})
