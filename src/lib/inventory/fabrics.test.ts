/**
 * Fabric Library logic that needs no database: reading a code from a photo's file name, and the rate plan the
 * "Change rate" panel shows (it must match fabric_set_rates in 20271019000000), plus the migration's contract.
 *
 * Run: npx tsx --test src/lib/inventory/fabrics.test.ts
 */
import { describe, it, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { addedByText, codeFromFileName, fetchShades, needsVerify, fitsUse, planRates, rateSummary, shadeRate } from './fabrics'
import { classifyInventoryError } from './errors'

const cat = { rate: 650 }
const shades = [
  { id: 'a', own_rate: null },
  { id: 'b', own_rate: 720 },
  { id: 'c', own_rate: 600 },
  { id: 'd', own_rate: null },
]

describe('codeFromFileName', () => {
  it('reads a code, and a colour after it', () => {
    assert.deepEqual(codeFromFileName('F18.jpg'), { code: 'F18', colour: '' })
    assert.deepEqual(codeFromFileName('F04 navy.jpeg'), { code: 'F04', colour: 'Navy' })
    assert.deepEqual(codeFromFileName('Oslo-12a.PNG'), { code: 'Oslo-12a', colour: '' })
    assert.deepEqual(codeFromFileName('L07 dusty_rose.webp'), { code: 'L07', colour: 'Dusty rose' })
  })
  it('gives nothing for a camera name or a long number', () => {
    assert.equal(codeFromFileName('IMG_20261214_1043.jpg'), null)
    assert.equal(codeFromFileName('WhatsApp Image 2026-12-14.jpeg'), null)
    assert.equal(codeFromFileName('20261214104355.jpg'), null)
    assert.equal(codeFromFileName('.jpg'), null)
  })
})

describe('planRates matches fabric_set_rates', () => {
  it('whole catalog, set: own rates stay unless included', () => {
    const p = planRates(cat, shades, { shadeIds: null, mode: 'set', value: 700, includeOwn: false })
    assert.equal(p.catalogRate, 700)
    assert.equal(p.own.get('b'), 720)
    const q = planRates(cat, shades, { shadeIds: null, mode: 'set', value: 700, includeOwn: true })
    assert.equal(q.own.get('b'), null)
    assert.equal(q.own.get('c'), null)
  })
  it('whole catalog, percent: own rates move by the same percent only when included', () => {
    const p = planRates(cat, shades, { shadeIds: null, mode: 'percent', value: 10, includeOwn: true })
    assert.equal(p.catalogRate, 715)
    assert.equal(p.own.get('b'), 792)
    assert.equal(p.own.get('c'), 660)
    assert.equal(planRates(cat, shades, { shadeIds: null, mode: 'percent', value: 10, includeOwn: false }).own.get('b'), 720)
  })
  it('chosen shades: an own rate equal to the catalog rate is cleared; percent starts from the rate in force', () => {
    const p = planRates(cat, shades, { shadeIds: ['a', 'b'], mode: 'set', value: 650, includeOwn: false })
    assert.equal(p.catalogRate, 650)
    assert.equal(p.own.get('a'), null)
    assert.equal(p.own.get('b'), null)
    const q = planRates(cat, shades, { shadeIds: ['a', 'b'], mode: 'percent', value: -10, includeOwn: false })
    assert.equal(q.own.get('a'), 585)
    assert.equal(q.own.get('b'), 648)
    assert.equal(q.own.get('d'), null, 'an unpicked shade is untouched')
    assert.equal(planRates(cat, shades, { shadeIds: ['b'], mode: 'clear', value: 0, includeOwn: false }).own.get('b'), null)
  })
  it('summarises the moves', () => {
    const s = rateSummary(cat, shades, { shadeIds: null, mode: 'set', value: 700, includeOwn: false })
    assert.deepEqual(s.moves, [{ from: 650, to: 700, count: 2 }])
    assert.equal(s.kept, 2)
    assert.equal(shadeRate({ own_rate: null }, cat), 650)
  })
})

describe('errors', () => {
  it('reads FABRIC_ messages like INVENTORY_ ones', () => {
    assert.deepEqual(classifyInventoryError({ message: 'FABRIC_INVALID: Code F03 already exists in this catalog' }),
      { kind: 'invalid', message: 'Code F03 already exists in this catalog' })
    assert.equal(classifyInventoryError({ message: 'FABRIC_FORBIDDEN: no', code: '42501' }).kind, 'forbidden')
  })
})

describe('migration 20271019000000 contract', () => {
  const sql = readFileSync('supabase/migrations/20271019000000_fabric_library.sql', 'utf8')
  it('registers manage_fabrics deny-by-default and keeps writes behind definer functions', () => {
    assert.match(sql, /values \('manage_fabrics', 'Manage Fabrics', false\)/)
    assert.match(sql, /revoke all on public\.fabric_catalogs, public\.fabric_shades, public\.fabric_events from anon, authenticated, public;/)
    assert.match(sql, /grant select on public\.fabric_catalogs, public\.fabric_shades, public\.fabric_events to authenticated;/)
    for (const fn of ['fabric_save_catalog', 'fabric_remove_catalog', 'fabric_add_shades', 'fabric_update_shade', 'fabric_change_shades', 'fabric_set_rates']) {
      assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\(`), fn)
      assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon;`), `${fn} revoked from anon`)
    }
    assert.match(sql, /revoke all on function public\.fabric_manager\(\) from public, anon, authenticated;/)
  })
  it('keeps every key inventory_my_access had', () => {
    assert.match(sql, /'create', a\.p_create, 'edit', a\.p_edit, 'delete', a\.p_delete, 'approve', a\.p_approve,/)
  })
})

describe('Indoor / Outdoor (20271020000000)', () => {
  it('the filter lets a "both" catalog through either way', () => {
    assert.equal(fitsUse('indoor', 'all'), true)
    assert.equal(fitsUse('indoor', 'outdoor'), false)
    assert.equal(fitsUse('outdoor', 'indoor'), false)
    assert.equal(fitsUse('both', 'indoor'), true)
    assert.equal(fitsUse('both', 'outdoor'), true)
  })
  it('the column is required and fabric_save_catalog refuses a missing choice', () => {
    const sql = readFileSync('supabase/migrations/20271020000000_fabric_indoor_outdoor.sql', 'utf8')
    assert.match(sql, /add column use_for text not null default 'indoor' check \(use_for in \('indoor', 'outdoor', 'both'\)\)/)
    assert.match(sql, /if v_use is null or v_use not in \('indoor', 'outdoor', 'both'\) then/)
    assert.match(sql, /revoke all on function public\.fabric_save_catalog\(uuid, jsonb\) from public, anon;/)
    assert.match(sql, /use_for = v_use/)
  })
})

it('rub count and care are mandatory on a catalog, in the form and in the database (owner, 27 Dec 2026)', () => {
  const sql = readFileSync('supabase/migrations/20271074000000_fabric_catalog_specs.sql', 'utf8')
  assert.match(sql, /p_data \? 'martindale' and v_martindale is null\) or \(p_data \? 'care' and v_care is null\)/)
  // a page opened before the change sends neither key and must not wipe them
  assert.match(sql, /care = case when p_data \? 'care' then v_care else care end/)
  const form = readFileSync('src/components/inventory/FabricSheets.tsx', 'utf8')
  assert.match(form, /martindale\.trim\(\) !== '' && care\.trim\(\) !== ''/)
  const view = readFileSync('src/components/inventory/FabricCatalogScreen.tsx', 'utf8')
  assert.match(view, /Care and maintenance/)
})

describe('fetchShades', () => {
  it('reads past the server limit of 1000 rows', async () => {
    const rows = Array.from({ length: 1039 }, (_, i) => ({ id: String(i) }))
    const q = { select: () => q, eq: () => q, order: () => q, range: async (a: number, b: number) => ({ data: rows.slice(a, Math.min(b + 1, a + 1000)), error: null }) }
    assert.equal((await fetchShades({ from: () => q } as never, 'all')).length, 1039)
  })
})

test('verification: a draft or a new shade waits for the owner, and only the owner verifies', () => {
  assert.equal(needsVerify({ verified_at: null }, []), true)
  assert.equal(needsVerify({ verified_at: '2026-12-29T00:00:00Z' }, [{ needs_verify: false }]), false)
  assert.equal(needsVerify({ verified_at: '2026-12-29T00:00:00Z' }, [{ needs_verify: true }]), true)
  assert.equal(addedByText({ added_by_name: 'Asha', via_claude: true, created_at: '2026-12-27T20:00:00Z' }), 'Added by Asha via Claude · 28 Dec')
  const sql = readFileSync('supabase/migrations/20271083000000_fabric_verification.sql', 'utf8')
  assert.match(sql, /function public\.fabric_verify_catalog[\s\S]*?is_orders_owner\(\)[\s\S]*?FABRIC_FORBIDDEN/)
  assert.match(sql, /A new catalog stays hidden until the owner verifies it/)
  assert.match(sql, /create trigger fabric_shades_verify_guard before insert or update/)
})
