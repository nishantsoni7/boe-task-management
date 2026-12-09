/**
 * Pricing > Rates, piece 2 step 3 (owner, 9 Dec 2026): his rates go into the list and 48 taught rows are linked to them
 * (20271004000000). The migration was rehearsed on the live database in a rolled-back transaction; this pins its text:
 * his figures, the 48 links, and that nothing but data changes.
 *
 * Run:
 *   npm run test:file -- src/lib/pricing/ratesLinkStep3.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { emptyLine } from '@/lib/pricing/training/doc'
import { followRates } from './partRates'

const sql = readFileSync('supabase/migrations/20271004000000_pricing_rates_link_taught_rows.sql', 'utf8').replace(/\r\n/g, '\n')
const code = sql.replace(/--.*$/gm, '')

/** The new rates: key, unit and figure, as the owner gave them. */
const rates = new Map([...code.matchAll(/\('(x_[a-z_]+)',\s*'[^']+',\s*'[^']*',\s*'([^']+)',\s*'(?:structure|parts)',\s*\d+,\s*false,\s*(\d+)\)/g)].map(m => [m[1], { unit: m[2], rate: Number(m[3]) }]))
/** The links: case number, row name, taught rate, rate followed, area. */
const links = [...code.matchAll(/\((\d+),\s*'([a-z ]+)',\s*(\d+),\s*'([a-z_0-9]+)',\s*(null|[\d.]+),\s*(null|'sq ft')\)/g)]
  .map(m => ({ caseNo: Number(m[1]), element: m[2], taught: Number(m[3]), key: m[4], qty: m[5] === 'null' ? null : Number(m[5]) }))

describe("the owner's figures", () => {
  test('armchair polish 600, metal finish 300 for a dining chair in powder coat', () => {
    assert.match(code, /set rate = 600, updated_at = now\(\) where key = 'polish_arm'/)
    assert.match(code, /set detail = 'dining chair, powder coat', rate = 300, updated_at = now\(\) where key = 'metal_finish'/)
  })

  test('the 14 new rates', () => {
    assert.deepEqual(Object.fromEntries([...rates].map(([k, v]) => [k, `${v.rate} ${v.unit}`])), {
      x_booth_base: '2000 per seat', x_booth_base_heavy: '2400 per seat', x_booth_back: '2400 per seat', x_booth_back_heavy: '2800 per seat',
      x_uph_chair: '350 each', x_seat_pad: '500 each', x_back_pad: '600 each',
      x_metal_finish_dining_plating: '700 each', x_metal_finish_lounge_powder: '500 each', x_metal_finish_lounge_plating: '1200 each',
      x_misc_table: '300 per table', x_top_laminate: '280 per sq ft', x_top_wood: '310 per sq ft', x_table_finish: '100 per sq ft',
    })
    assert.equal((code.match(/per seat of 22 in|22 in seat/g) ?? []).length, 4, 'one seat is 22 inches')
  })
})

describe('the 48 links', () => {
  test('48 rows, each a different row, each following a rate that exists', () => {
    assert.equal(links.length, 48)
    assert.equal(new Set(links.map(l => `${l.caseNo}|${l.element}|${l.taught}`)).size, 48)
    const known = new Set(['polish', 'polish_arm', 'metal_finish', 'struct_le40', 'struct_arm', 'uph_arm', 'cushion', 'cane', 'misc', ...rates.keys()])
    for (const l of links) assert.ok(known.has(l.key), l.key)
    assert.match(code, /if \(select count\(\*\) from rate_links\) <> 48 then/)
  })

  test('his picks: metal chair #22 is a lounge chair, #23 and #25 dining; the booths stay typed', () => {
    const key = (c: number, e: string) => links.find(l => l.caseNo === c && l.element === e)?.key
    assert.equal(key(22, 'finish'), 'x_metal_finish_lounge_powder')
    assert.equal(key(23, 'finish'), 'metal_finish')
    assert.equal(key(25, 'finish'), 'metal_finish')
    assert.ok(!links.some(l => l.caseNo === 9 || l.caseNo === 10), 'booth sofas #9 and #10 are not linked')
  })

  test('a row priced by area gets its area, so its amount does not move', () => {
    for (const l of links.filter(x => x.qty !== null)) {
      const rate = Math.round((l.taught / l.qty!) * 100) / 100
      assert.ok(Math.abs(rate * l.qty! - l.taught) < 1, `${l.caseNo} ${l.element}`)
    }
    assert.match(code, /rate = case when m\.qty is null then l\.rate else round\(l\.amount \/ m\.qty, 2\) end/)
    assert.match(code, /abs\(l\.quantity \* l\.rate - l\.amount\) >= 1/)
  })

  test('each link must find exactly one row, or nothing is applied', () => {
    assert.match(code, /if n <> 1 then\s+raise exception 'RATE_LINKS/)
  })

  test('a linked table top then follows today\'s rate: 6.25 sq ft taught at 300 goes to 280', () => {
    const top = { ...emptyLine(), element: 'Top', quantity: '6.25', unit: 'sq ft', rate: '300', rate_key: 'x_top_laminate' }
    const out = followRates([top], { x_top_laminate: 280 })
    assert.equal(out.lines[0].rate, '280')
    assert.deepEqual(out.changes.map(c => [c.was, c.now]), [[300, 280]])
  })
})

test('data only: no table, column, function, policy or grant changes', () => {
  for (const word of ['alter table', 'create table public', 'create or replace function', 'create policy', 'grant ', 'drop ']) {
    assert.ok(!code.toLowerCase().includes(word), word)
  }
})
