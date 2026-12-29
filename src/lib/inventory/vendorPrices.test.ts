/**
 * Owner-only vendor prices (migration 20271075000000). Every figure here is made up: the repository is public.
 * Run: npm run test:file -- src/lib/inventory/vendorPrices.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { ratesText, shadeLowest } from './fabrics'
import { codesText, margin, priceRates, readPct, vendorRates, type VendorRules } from './vendorPrices'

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

describe('priceRates: one fabric priced on its own', () => {
  const p = { cut_rate: 1000, own_add_pct: null, own_sell: null, own_reduce_pct: null }
  it('nothing of its own follows the main percentages', () => assert.deepEqual(priceRates(p, rules()), vendorRates(1000, rules())))
  it('its own percentage is rounded like the rest; 0 is a real value', () => {
    assert.deepEqual(priceRates({ ...p, own_add_pct: 42 }, rules()), { sell: 1400, lowest: 1350 }) // 1420, 1330
    assert.equal(priceRates({ ...p, own_add_pct: 0 }, rules()).sell, 1000)
  })
  it('its own price is used as typed, with the main or its own limit for Sales', () => {
    assert.deepEqual(priceRates({ ...p, own_sell: 1333 }, rules()), { sell: 1333, lowest: 1275 }) // 1266.35
    assert.deepEqual(priceRates({ ...p, own_sell: 1333, own_reduce_pct: 0 }, rules()), { sell: 1333, lowest: 1333 })
  })
})

it('margin is over the purchase price, and a loss is negative', () => {
  assert.deepEqual(margin(800, 1000), { rupees: 200, pct: 25 })
  assert.equal(margin(1000, 900).rupees, -100)
})

it('a typed purchase price is the owner only, and never clears a shade price', () => {
  const sql = readFileSync('supabase/migrations/20271084000000_fabric_catalog_purchase_price.sql', 'utf8')
  assert.match(sql.split('$$')[1], /^\s*declare v_uid uuid := public\.fabric_vendor_owner\(\)/)
  assert.match(sql, /revoke all on function public\.fabric_vendor_save_catalog_price\([^)]*\) from public, anon;/)
  assert.match(sql, /own_rate is not null\) then\s+raise exception/)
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
    const own = readFileSync('supabase/migrations/20271076000000_fabric_vendor_own_pricing.sql', 'utf8')
    for (const fn of ['fabric_vendor_save_rules', 'fabric_vendor_save_own']) {
      assert.match(own.slice(own.indexOf(`function public.${fn}(`)).split('$$')[1], /^\s*declare v_uid uuid := public\.fabric_vendor_owner\(\)/, fn)
    }
    assert.doesNotMatch(own, /create policy|insert into public\.fabric_vendor_prices/)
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

it('the owner screen starts with what BOE pays hidden, and hides it again when the tab is left', () => {
  const screen = readFileSync('src/components/inventory/VendorPricesScreen.tsx', 'utf8')
  assert.match(screen, /const \[shown, setShown\] = useState\(false\)/)
  assert.match(screen, /document\.hidden\) setShown\(false\)/)
  assert.doesNotMatch(screen, /localStorage|sessionStorage/)
})
