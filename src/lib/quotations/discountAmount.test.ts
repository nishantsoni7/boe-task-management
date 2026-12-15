/**
 * The discount typed as a ₹ amount, not only as a % (owner, 15 Dec 2026: "Either percentage or number"; migration 20271022000000).
 * Totals, the save document, versions, the PI figures, the builder's switch and the migration's text. The migration itself runs in
 * supabase/tests/quotations_pglite.mjs.
 *
 * Run:
 *   npm run test:file -- src/lib/quotations/discountAmount.test.ts
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { computeTotals, discountShare, type QuoteArea, type QuoteLine, type QuoteMoney } from './math'
import { saveDoc, type Header } from './api'
import { compareDocs, type VersionDoc } from './versions'
import { piFigures } from './piWorkbook'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const areas: QuoteArea[] = [{ key: 'a', name: 'Deluxe room', style: '', multiplier: 10, unit_label: 'rooms' }]
const L = (over: Partial<QuoteLine>): QuoteLine => ({
  key: Math.random().toString(36).slice(2), area_key: 'a', name: 'Bed', size_text: '', spec: '', material: '', finish: '', category: '',
  qty_mode: 'fixed', qty: 1, unit_price: 0, tax_rate: 18, image_path: null, is_optional: false, client_note: '', internal_note: '', ...over,
})
// QT-D-01037's products total, ₹43,13,700, as one line
const lines = [L({ qty: 1, unit_price: 4313700 })]
const money = (over: Partial<QuoteMoney> = {}): QuoteMoney => ({ gst_mode: 'igst', discount_pct: 0, fabric_amount: 0, packing_amount: 132550, ...over })

describe('a ₹ discount: the totals', () => {
  test('a % stays as before: 11.2% of ₹43,13,700 is ₹4,83,134', () => {
    const t = computeTotals(money({ discount_pct: 11.2 }), areas, lines)
    assert.equal(t.discount, 483134)
    assert.equal(t.taxable, 4313700 - 483134 + 132550)
  })

  test('an amount replaces the %, whatever the % says', () => {
    const t = computeTotals(money({ discount_pct: 11.2, discount_amount: 500000 }), areas, lines)
    assert.equal(t.discount, 500000)
    assert.equal(t.taxable, 3946250)
    assert.equal(t.grand, 3946250 + 710325)
  })

  test('never more than the products, never below 0, whole rupees; null or absent = the %', () => {
    assert.equal(computeTotals(money({ discount_amount: 9999999 }), areas, lines).discount, 4313700)
    assert.equal(computeTotals(money({ discount_amount: -10 }), areas, lines).discount, 0)
    assert.equal(computeTotals(money({ discount_amount: 1000.6 }), areas, lines).discount, 1001)
    assert.equal(computeTotals(money({ discount_pct: 10, discount_amount: null }), areas, lines).discount, 431370)
    assert.equal(computeTotals(money({ discount_pct: 10, discount_amount: 0 }), areas, lines).discount, 0)
  })

  test('the share it comes to: 1 place for the screen, 2 for the database; 0 with no products', () => {
    assert.equal(discountShare({ subtotal: 4313700, discount: 500000 }), 11.6)
    assert.equal(discountShare({ subtotal: 4313700, discount: 500000 }, 2), 11.59)
    assert.equal(discountShare({ subtotal: 0, discount: 0 }), 0)
  })
})

describe('a ₹ discount: what is saved', () => {
  const h = { discount_pct: 11.2, discount_amount: 500000, fabric_amount: 0, packing_amount: 0, gst_mode: 'igst' } as unknown as Header
  test('an amount goes with the share it comes to, for the reports', () => {
    const doc = saveDoc(h, areas, lines, 'x')
    assert.equal(doc.header.discount_amount, 500000)
    assert.equal(doc.header.discount_pct, 11.59)
  })
  test('a % sends discount_amount null (so the database clears an old amount) and keeps the %', () => {
    const doc = saveDoc({ ...h, discount_amount: null }, areas, lines, 'x')
    assert.equal(doc.header.discount_amount, null)
    assert.equal(doc.header.discount_pct, 11.2)
    assert.ok('discount_amount' in saveDoc({ ...h, discount_amount: undefined }, areas, lines, 'x').header)
  })
})

describe('a ₹ discount: versions and the PI', () => {
  const v: VersionDoc = {
    client_name: 'Example Hotel', project_name: null, gst_mode: 'igst', discount_pct: 10, fabric_amount: 0, packing_amount: 0,
    transport_note: null, valid_days: 7, notes: null, areas: [],
    lines: [{ area_id: null, name: 'Bed', size_text: null, material: null, finish: null, qty_per_unit: null, qty_fixed: 10, unit_price: 10000, tax_rate: 18, image_path: null, is_optional: false, client_note: null }],
  } as unknown as VersionDoc
  test('a version compares % with ₹ as written, and its totals use the amount', () => {
    const c = compareDocs(v, { ...v, discount_amount: 5000 })
    assert.deepEqual(c.header, [{ label: 'Discount', from: '10%', to: '₹5,000' }])
    assert.equal(c.before.from, 90000)
    assert.equal(c.before.to, 95000)
  })
  test('a version frozen before the column (no discount_amount) stays a % discount', () => {
    assert.deepEqual(compareDocs(v, { ...v }).header, [])
  })
  test('the PI workbook takes the amount as its discount', () => {
    const f = piFigures({ money: money({ discount_pct: 50, discount_amount: 500000, packing_amount: 0 }), areas, lines, dimensionUnit: 'in' })
    assert.equal(f.discount, 500000)
    assert.equal(f.subtotal, 3813700)
  })
})

describe('a ₹ discount: the builder and the migration', () => {
  const SCREEN = read('src/components/quotations/BuilderScreen.tsx')
  test('the Discount field is a % | ₹ switch beside the box, in a div (a label would pass its clicks to the first button)', () => {
    const at = SCREEN.indexOf('<span id="q-disc-label">Discount</span>')
    assert.ok(at > 0)
    assert.equal(SCREEN.slice(SCREEN.lastIndexOf('\n', at - 30), at).includes('<label'), false)
    assert.match(SCREEN, /aria-pressed=\{!discIsAmount\} onClick=\{\(\) => discountAs\('pct'\)\}/)
    assert.match(SCREEN, /aria-pressed=\{discIsAmount\} onClick=\{\(\) => discountAs\('amount'\)\}/)
    assert.ok(SCREEN.includes("discount_amount: totals.discount }"), 'switching to ₹ keeps the same rupees off')
    assert.ok(SCREEN.includes('discount_amount: null, discount_pct: discountShare(totals, 2)'), 'switching back to % keeps the share')
  })

  const SQL = read('supabase/migrations/20271022000000_quotation_discount_amount.sql')
  test('the migration adds a non-negative column and keeps every existing fingerprint and client copy unchanged when there is no amount', () => {
    assert.match(SQL, /add column if not exists discount_amount bigint;/)
    assert.match(SQL, /check \(discount_amount is null or discount_amount >= 0\)/)
    assert.ok(SQL.includes("|| coalesce('|rs' || q.discount_amount, '') from"), 'the fingerprint gains the amount only when set')
    const strip = SQL.slice(SQL.indexOf('jsonb_strip_nulls', SQL.indexOf('function public.quotation_client_doc')))
    assert.ok(strip.indexOf("'discount_amount', q.discount_amount") > 0, 'the client copy carries the amount inside jsonb_strip_nulls')
  })
  test('the database uses the same rule as math.ts, and checks a ₹ discount by the share it works out itself', () => {
    assert.ok(SQL.includes('case when q.discount_amount is not null then least(q.discount_amount, s.sub) else round(s.sub * q.discount_pct / 100) end'))
    assert.ok(SQL.includes('v_pct := case when v_sub > 0 then round(least(q.discount_amount, v_sub) * 100.0 / v_sub, 2) else 0 end;'))
    assert.ok(SQL.includes("if st.max_discount_pct is not null and v_pct > st.max_discount_pct then"))
    assert.ok(SQL.includes("discount_amount = case when h ? 'discount_amount' then nullif(h->>'discount_amount', '')::bigint else discount_amount end,"))
  })
})
