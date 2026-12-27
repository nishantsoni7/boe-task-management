/**
 * Owner-only vendor prices (migration 20271075000000). Every figure here is made up: the repository is public.
 * Run: npm run test:file -- src/lib/inventory/vendorPrices.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { ratesText, shadeLowest } from './fabrics'
import { codesText, readPct, vendorRates, type VendorRules } from './vendorPrices'

const rules = (x: Partial<VendorRules> = {}): VendorRules => ({ add_pct: 20, reduce_pct: 5, round_to: 50, always_up: false, ...x })

describe('vendorRates', () => {
  it('rounds to the nearest step, a half going up', () => {
    assert.equal(vendorRates(1000, rules()).sell, 1200)
    assert.equal(vendorRates(1010, rules()).sell, 1200) // 1212
    assert.equal(vendorRates(1025, rules({ add_pct: 0 })).sell, 1050) // exactly half way
    assert.equal(vendorRates(1010, rules({ round_to: 25 })).sell, 1200)
    assert.equal(vendorRates(1015, rules({ round_to: 25 })).sell, 1225) // 1218
  })
  it('always up never goes under the percentage, and an exact step stays', () => {
    assert.equal(vendorRates(1010, rules({ always_up: true })).sell, 1250)
    assert.equal(vendorRates(1000, rules({ always_up: true })).sell, 1200)
    assert.equal(vendorRates(1000, rules({ add_pct: 10, always_up: true })).sell, 1100) // no float drift to 1150
  })
  it('never rounds a selling rate below what was paid', () => {
    assert.equal(vendorRates(1020, rules({ add_pct: 0 })).sell, 1050)
  })
  it('the lowest rate is a share of the selling rate, in 25s, never above it', () => {
    assert.deepEqual(vendorRates(1000, rules()), { sell: 1200, lowest: 1150 }) // 1140
    assert.deepEqual(vendorRates(1000, rules({ reduce_pct: 0 })), { sell: 1200, lowest: 1200 })
  })
  it('two costs with one selling rate give Sales the same two numbers', () => {
    assert.deepEqual(vendorRates(1000, rules()), vendorRates(1015, rules()))
  })
})

it('readPct takes up to two decimals inside the limit', () => {
  assert.equal(readPct('12.5', 90), 12.5)
  for (const bad of ['', '-1', '91', '1.234', 'abc']) assert.equal(readPct(bad, 90), null, bad)
})

it('codesText shortens runs', () => {
  assert.equal(codesText(['01', '02', '03', '05', 'Twill-01', 'Twill-02']), '01 to 03, 05, Twill-01 to 02')
  assert.equal(codesText(['A1', 'X']), 'A1, X')
})

it('what Sales read: a range for mixed catalogs, and a lowest rate only where one is set', () => {
  assert.equal(ratesText({ rate: 0 }, [{ own_rate: 700 }, { own_rate: 1200 }, { own_rate: null }]), '₹700 to ₹1,200')
  assert.equal(ratesText({ rate: 0 }, []), 'No rate yet')
  assert.equal(shadeLowest({ own_rate: null, own_lowest_rate: null }, { lowest_rate: 900 }), 900)
  assert.equal(shadeLowest({ own_rate: 700, own_lowest_rate: null }, { lowest_rate: 900 }), null)
})

describe('nothing private leaves the owner', () => {
  const sql = readFileSync('supabase/migrations/20271075000000_fabric_vendor_prices.sql', 'utf8')
  const read = (p: string) => readFileSync(p, 'utf8')
  it('every door asks for the owner first, and no price or percentage is in the migration', () => {
    for (const fn of ['fabric_vendor_book', 'fabric_vendor_save_rules', 'fabric_vendor_connect', 'fabric_vendor_disconnect']) {
      const body = sql.slice(sql.indexOf(`function public.${fn}(`)).split('$$')[1]
      assert.match(body, /^\s*(declare v_uid uuid := public\.fabric_vendor_owner\(\)|begin\s+perform public\.fabric_vendor_owner\(\))/, fn)
    }
    assert.doesNotMatch(sql, /create policy|insert into public\.fabric_vendor_prices/)
  })
  it('the history written for managers never carries the percentage or the vendor price', () => {
    const publish = sql.slice(sql.indexOf('function public.fabric_vendor_publish')).split('$$')[1]
    for (const m of publish.matchAll(/jsonb_build_object\(([^;]*?)p_uid/g)) assert.doesNotMatch(m[1], /cut_rate|roll_rate|add_pct|reduce_pct/)
  })
  it('the screens Sales use never read the private tables or functions', () => {
    for (const p of ['src/components/quotations/FabricPicker.tsx', 'src/components/inventory/FabricCatalogScreen.tsx', 'src/components/inventory/FabricLibraryScreen.tsx', 'src/lib/inventory/fabrics.ts']) {
      assert.doesNotMatch(read(p), /fabric_vendor_|vendorPrices/, p)
    }
  })
  it('the picker hands the quotation the selling rate only', () => {
    assert.match(read('src/components/quotations/FabricPicker.tsx'), /onPick\(\{ name: [^\n]*rate: shadeRate\(picked, pickedCat\) \}\)/)
  })
})
