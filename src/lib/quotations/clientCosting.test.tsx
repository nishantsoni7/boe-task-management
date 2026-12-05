/**
 * The client's copy shows the per-piece fabric and packing figures and the packing type (owner, 23 Nov 2026; migration 20270820000000).
 * Since 5 Dec 2026 they are printed in the SECOND PDF (the Fabric and packing sheet), not on a page of the quotation, and the owner chose to
 * show the working: metres per piece and the rate per metre print where the copy's view carries them. Since migration 20270914000000 that is the
 * staff print page AND the client link; a version sent before it carries only the per-piece figure and prints the short sum. The Excel is unchanged.
 * Run: npm run test:file -- src/lib/quotations/clientCosting.test.tsx
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import ExcelJS from 'exceljs'
import '@/lib/testing/cssModuleStub'
import { QuotationDocument, type DocData } from '@/components/quotations/QuotationDocument'
import { CostingDocument } from '@/components/quotations/CostingDocument'
import { choiceRowsOf, hasChoices, lineCostWords } from './choicesDoc'
import { buildClientWorkbook } from './clientWorkbook'
import { toLines } from './api'
import type { CostingView, QuoteArea, QuoteLine } from './math'

const AREAS: QuoteArea[] = [{ key: 'a', name: 'Lobby lounge', style: '', multiplier: 1, unit_label: 'rooms' }]
const L = (n: number, over: Partial<QuoteLine> = {}): QuoteLine => ({
  key: `l${n}`, area_key: 'a', name: `Chair ${n}`, size_text: '', spec: '', material: '', finish: '', category: '', qty_mode: 'fixed', qty: 3, unit_price: 1000,
  tax_rate: 18, image_path: null, is_optional: false, client_note: '', internal_note: 'INTERNAL-NOTE-NEVER', ...over,
})
const VIEW: CostingView = { fabric: { per: 1360 }, packing: { type: 'Carton with foam corners', per: 650 } }
const withView = (n: number, v: CostingView, over: Partial<QuoteLine> = {}) => L(n, { costingView: v, ...over })
const doc = (lines: QuoteLine[]): DocData => ({
  quote_no: 'QT-1', project_name: null, contact_name: null, issued_at: '2026-11-14T04:30:00Z', valid_days: 7, client_name: 'Aurora', salesperson: 'N S', gst_mode: 'igst',
  discount_pct: 0, fabric_amount: 4080, packing_amount: 1950, transport_note: null, notes: null, areas: AREAS, lines,
})
/** The second PDF (the Fabric and packing sheet), and the quotation alone. */
const html = (lines: QuoteLine[]) => renderToStaticMarkup(<CostingDocument doc={doc(lines)} pictureUrl={p => `/p/${p}`} />)
const quote = (lines: QuoteLine[]) => renderToStaticMarkup(<QuotationDocument doc={doc(lines)} pictureUrl={p => `/p/${p}`} />)
const plain = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const fabricChoice = { fabric: { source: 'catalog' as const, status: 'to_confirm' as const, name: 'Berlin velvet' } }

describe('which products are on the page', () => {
  test('a product with only packing figures gets a row; a product with nothing does not; with no costing the page is as before', () => {
    const rows = choiceRowsOf(AREAS, [L(1), withView(2, { packing: { per: 400 } }), withView(3, VIEW, { choices: fabricChoice })])
    assert.deepEqual(rows.map(r => r.line.key), ['l2', 'l3'])
    assert.equal(hasChoices([L(1)]), false)
    assert.equal(hasChoices([withView(1, { packing: { per: 400 } })]), true)
    assert.deepEqual(lineCostWords(L(1)), { fabric: '', packing: '' })
  })
})

describe('the Fabric and packing sheet (the second PDF)', () => {
  test('a copy without the metres (a version sent before 20270914000000) prints the short sum: per piece × pieces = amount, the packing type, the two totals and their sum', () => {
    const t = plain(html([withView(1, VIEW, { choices: fabricChoice })]))
    assert.match(t, /Fabric and packing, piece by piece\./)
    assert.match(t, /Fabric: Berlin velvet/)
    assert.match(t, /₹1,360 × 3 = ₹4,080/)
    assert.match(t, /Carton with foam corners ₹650 × 3 = ₹1,950/)
    assert.match(t, /Fabric total 3 ₹4,080/); assert.match(t, /Packing total 3 ₹1,950/)
    assert.match(t, /Fabric and packing together ₹6,030/)
    assert.match(t, /Both amounts are part of the total of quotation QT-1\. GST is added in the quotation\./)
    for (const s of ['Fabric considered', 'Rate / metre', 'per metre']) assert.ok(!t.includes(s), `a copy without the metres never prints "${s}"`)
  })
  test('a copy whose view carries the metres and the rate prints the working: metres per piece × pieces = fabric considered × rate per metre = amount (owner, 5 Dec 2026)', () => {
    // no `costing` on the line: a client copy never has it, the view alone is enough
    const t = plain(html([withView(1, { ...VIEW, fabric: { per: 1360, metres: 1.6, rate: 850 } }, { choices: fabricChoice })]))
    assert.match(t, /Fabric per piece × pieces = fabric considered × rate per metre = amount/)
    assert.match(t, /1\.6 m × 3 = 4\.8 m × ₹850 = ₹4,080 ₹1,360 per piece/)
    assert.match(t, /Fabric total 3 4\.8 m ₹4,080/)
    for (const s of ['INTERNAL-NOTE-NEVER', 'per_piece']) assert.ok(!t.includes(s), s)
  })
  test('no charge, waiting prices, a packing-only product and an optional product are worded plainly', () => {
    const t = plain(html([
      withView(1, { fabric: { free: true } }, { choices: { fabric: { source: 'client', status: 'to_confirm', name: 'Own linen' } } }),
      withView(2, { fabric: { wait: true }, packing: { type: 'Crate', wait: true } }, { choices: fabricChoice }),
      withView(3, { packing: { per: 400 } }),
      withView(4, VIEW, { is_optional: true }),
    ]))
    assert.match(t, /Fabric: Own linen No charge/)
    assert.match(t, /Fabric: Berlin velvet Price to be confirmed/)
    assert.match(t, /Crate Price to be confirmed/)
    assert.match(t, /₹400 × 3 = ₹1,200/)
    assert.match(t, /\(₹4,080\) Optional, not in the total/)
    assert.match(t, /Fabric total 6 ₹0/, 'the optional product is shown and not counted; the two without a price add nothing')
    assert.match(t, /Packing total 6 ₹1,200/)
    assert.match(t, /A price still to be confirmed is not counted yet\./)
  })
  test('the quotation itself keeps only the two totals, and points to the sheet', () => {
    const q = plain(quote([withView(1, VIEW, { choices: fabricChoice })]))
    assert.match(q, /Fabric worked out in the Fabric and packing sheet ₹4,080/)
    assert.match(q, /Packing worked out in the Fabric and packing sheet ₹1,950/)
    for (const s of ['per piece', 'Carton with foam corners', 'Berlin velvet', 'Client choices']) assert.ok(!q.includes(s), s)
    assert.ok(!plain(quote([L(1)])).includes('worked out in'), 'a quotation with no costing has no sheet to point to')
  })
  test('the choices follow the two tables on a page of their own, without the price words', () => {
    const h = html([withView(1, VIEW, { choices: fabricChoice })])
    const choices = plain(h.slice(h.indexOf('aria-label="Client choices"')))
    assert.match(choices, /Berlin velvet/); assert.match(choices, /For the client: name, date and signature/)
    assert.doesNotMatch(choices, /per piece|₹/)
  })
  test('a quotation with no costing has only the Client choices page; with no choices either there is no second PDF', () => {
    const t = plain(html([L(1, { choices: fabricChoice })]))
    assert.match(t, /What you chose, and what is still open\./)
    assert.doesNotMatch(t, /per piece|piece by piece/)
    assert.doesNotMatch(t, /to be confirmed/)
    assert.equal(html([L(1)]), '')
  })
})

describe('the Excel', () => {
  const head = { quoteNo: 'QT-1', clientName: 'Aurora', projectName: '', issuedOn: '1 Jan 2027', validUntilOn: '8 Jan 2027', unit: 'in', transportNote: '', notes: '', preparedBy: { name: 'N', title: '', phone: '', email: '' } }
  const money = { gst_mode: 'igst' as const, discount_pct: 0, fabric_amount: 4080, packing_amount: 1950 }
  const all = (ws: ExcelJS.Worksheet) => { const o: string[] = []; ws.eachRow(r => r.eachCell(c => o.push(typeof c.value === 'object' && c.value && 'richText' in c.value ? c.value.richText.map(x => x.text).join('') : String(c.value)))); return o.join('\n') }
  test('the same words are on the Client choices sheet, and never a rate', async () => {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await buildClientWorkbook({ head, money, areas: AREAS, lines: [withView(1, VIEW, { choices: fabricChoice }), withView(2, { packing: { per: 400 } })], pictures: new Map() }) as unknown as ArrayBuffer)
    const t = all(wb.getWorksheet('Client choices')!)
    for (const s of ['₹1,360 per piece', 'Packing: Carton with foam corners · ₹650 per piece', 'Packing · ₹400 per piece']) assert.ok(t.includes(s), s)
    assert.ok(!/metres|per metre/.test(t))
  })
})

describe('where the figures come from', () => {
  test('a client copy takes the database\'s view; a staff copy works it out, and only for a line that has costing', () => {
    const [fromDb] = toLines([{ area_id: null, name: 'A', size_text: null, material: null, finish: null, qty_per_unit: null, qty_fixed: 3, unit_price: 1000, tax_rate: 18, image_path: null, is_optional: false, client_note: null, costing_view: VIEW }])
    assert.deepEqual(fromDb.costingView, VIEW)
    const [staff] = toLines([{ area_id: null, name: 'A', size_text: null, material: null, finish: null, qty_per_unit: null, qty_fixed: 3, unit_price: 1000, tax_rate: 18, image_path: null, is_optional: false, client_note: null,
      client_choices: fabricChoice, costing: { fabric: { metres: 1.6, rate: 850 }, packing: { per_piece: 650 } } }])
    assert.deepEqual(staff.costingView, { fabric: { per: 1360, metres: 1.6, rate: 850 }, packing: { per: 650 } }, 'the same shape the database gives the client since 20270914000000')
    const [old] = toLines([{ area_id: null, name: 'A', size_text: null, material: null, finish: null, qty_per_unit: null, qty_fixed: 3, unit_price: 1000, tax_rate: 18, image_path: null, is_optional: false, client_note: null, client_choices: fabricChoice }])
    assert.equal(old.costingView, undefined, 'a version sent before the change, with a named fabric and no costing, shows nothing new')
  })
  test('20270914000000 replaces only quotation_costing_view: a priced fabric gains metres and rate, the other states and the client document are as before', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270914000000_quotation_costing_view_metres_rate.sql'), 'utf8').replace(/\r/g, '').replace(/--.*$/gm, '')
    assert.deepEqual([...sql.matchAll(/create or replace function public\.(\w+)/g)].map(m => m[1]), ['quotation_costing_view'])
    assert.ok(sql.includes("fab := jsonb_build_object('per', round(metres * rate, 2), 'metres', metres, 'rate', rate);"))
    assert.ok(sql.includes("revoke all on function public.quotation_costing_view(jsonb, jsonb) from public, anon, authenticated;"))
    assert.ok(!/\b(alter|drop|create)\s+table\b|\b(insert|update|delete)\b/i.test(sql), 'no table and no row is touched')
    const old = readFileSync(join(process.cwd(), 'supabase/migrations/20270820000000_quotation_client_costing_view.sql'), 'utf8').replace(/\r/g, '')
    const body = (s: string) => s.slice(s.indexOf('create or replace function public.quotation_costing_view'), s.indexOf('revoke all on function public.quotation_costing_view'))
    assert.equal(body(sql.replace(", 'metres', metres, 'rate', rate)", ')')), body(old.replace(/--.*$/gm, '')), 'the function differs from 20270820000000 in that one line only')
  })
  test('the migration of 23 Nov 2026 replaced only functions and never put the raw costing into the client document', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270820000000_quotation_client_costing_view.sql'), 'utf8').replace(/\r/g, '').replace(/--.*$/gm, '')
    assert.match(sql, /create or replace function public\.quotation_client_doc\(p_id uuid\)/)
    assert.match(sql, /jsonb_build_object\('costing_view', public\.quotation_costing_view\(l\.client_choices, l\.costing\)\)/)
    assert.ok(!/\b(alter|drop)\s+table\b|create\s+table/i.test(sql))
    assert.ok(!/'costing',/.test(sql), 'the raw costing is never put into the document')
  })
})
