/**
 * The builder redesign (owner-approved 13 Nov 2026, migration 20270714000000): one dimensions unit per quotation, the new
 * client fields, GST out of the product line, "Note for the client" gone, and the "Needs you" strip. The picture pop-up's
 * keyboard is in pictureViewer.dom.test.tsx. The database side (columns, the note copy, the save and the client copy) is
 * run for real in supabase/tests/quotations_pglite.mjs.
 *
 * Run:
 *   npm run test:file -- src/components/quotations/builderRedesign.test.tsx
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { QuotationDocument, type DocData } from './QuotationDocument'
import { LineRow } from './ProductLine'
import { viewerItemsOf } from './PictureViewer'
import { AREA_SUGGESTIONS, AREA_TINTS, tintStyle } from './areaTint'
import { fetchQuotation, saveDoc, type Header, type Quotation } from '@/lib/quotations/api'
import { sizeWithUnit, toDimensionUnit, type QuoteArea, type QuoteLine } from '@/lib/quotations/math'
import { needsYou } from '@/lib/quotations/needsYou'
import { addToQuote, type ImportRow } from '@/lib/quotations/importBoq'
import { compareDocs, type VersionDoc } from '@/lib/quotations/versions'
import { piFigures } from '@/lib/quotations/piWorkbook'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const MIGRATION = read('supabase/migrations/20270714000000_quotation_builder_fields.sql')

const line = (over: Partial<QuoteLine> = {}): QuoteLine => ({
  key: 'l1', area_key: null, name: 'Beds', size_text: '83 × 68', spec: '', material: 'Acacia Wood', finish: '', category: '',
  qty_mode: 'fixed', qty: 14, unit_price: 38500, tax_rate: 18, image_path: null, is_optional: false, client_note: '', internal_note: '', ...over,
})
const doc = (over: Partial<DocData> = {}): DocData => ({
  quote_no: 'QT-S-01002', issued_at: '2026-11-13T04:30:00Z', valid_days: 7, client_name: 'Mr. Nayan K', project_name: null, contact_name: null,
  salesperson: 'Saksham', gst_mode: 'igst', discount_pct: 0, fabric_amount: 0, packing_amount: 0, transport_note: null, notes: null,
  areas: [], lines: [line()], ...over,
})
const text = (d: DocData) => renderToStaticMarkup(<QuotationDocument doc={d} pictureUrl={p => `https://img.example/${p}`} />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('one dimensions unit for the whole quotation', () => {
  test('a size typed without a unit gets the quotation unit; a size that carries its own is left as it is', () => {
    assert.equal(sizeWithUnit('83 × 68', 'in'), '83 × 68 in')
    assert.equal(sizeWithUnit('211 × 173', 'cm'), '211 × 173 cm')
    assert.equal(sizeWithUnit('Length - 42 Breadth - 24 Height - 18', 'in'), 'Length - 42 Breadth - 24 Height - 18 in')
    for (const own of [`6'0" × 6'6"`, '30x18x16 inches', '90 cm x 40 cm', '2 ft x 3 ft', '48"(Length) x 56"(Height)']) assert.equal(sizeWithUnit(own, 'cm'), own, own)
    assert.equal(sizeWithUnit('', 'cm'), '')
    assert.equal(sizeWithUnit(null, 'in'), '')
    // Real data: a size of "Standard" (no numbers) is a word, not a measurement: no unit after it.
    for (const word of ['Standard', 'As per sample', 'Custom']) assert.equal(sizeWithUnit(word, 'in'), word, word)
  })
  test('anything but cm reads as inches (a copy sent before the column existed has no unit)', () => {
    assert.equal(toDimensionUnit('cm'), 'cm')
    for (const v of ['in', undefined, null, '', 'm']) assert.equal(toDimensionUnit(v), 'in')
  })
  test('the printed quotation and the client link write the unit after a bare size, and the inches line only in inches', () => {
    const inches = text(doc())
    assert.ok(inches.includes('83 × 68 in'))
    const cm = text(doc({ dimension_unit: 'cm', lines: [line({ size_text: '211 × 173' })] }))
    assert.ok(cm.includes('211 × 173 cm'))
    assert.ok(!cm.includes('211 × 173 in'), 'a centimetre quotation never says inches for the same size')
    // feet and inches written out: the inches line stays in an inches quotation, and is not made up for a cm one
    assert.ok(text(doc({ lines: [line({ size_text: `6'0" × 6'6"` })] })).includes('72 × 78 in'))
    assert.ok(!text(doc({ dimension_unit: 'cm', lines: [line({ size_text: `6'0" × 6'6"` })] })).includes('72 × 78 in'))
  })
  test('company name and GSTIN print under "Prepared for" when set, and never when they are not; the email has no place on the document', () => {
    const t = text(doc({ company_name: 'Saksham Hospitality Pvt Ltd', client_gstin: '36AAAAA0000A1Z5' }))
    assert.ok(t.includes('Saksham Hospitality Pvt Ltd') && t.includes('GSTIN 36AAAAA0000A1Z5'))
    const plain = text(doc())
    assert.ok(!plain.includes('GSTIN'))
    assert.ok(!/client_email|[\w.]+@[\w.]+/.test(renderToStaticMarkup(<QuotationDocument doc={{ ...doc(), client_email: 'x@y.example' } as DocData} pictureUrl={p => p} />)))
  })
  test('a "note for the client" that an older copy still holds keeps printing (nothing is lost on an old version)', () => {
    assert.ok(text(doc({ lines: [line({ client_note: 'Decor, quoted separately' })] })).includes('Note Decor, quoted separately'), 'in a band of its own under the product, labelled Note (5 Dec 2026)')
  })
  test('the PI workbook keeps centimetres labelled, and leaves inches as typed', () => {
    const base = { money: { gst_mode: 'igst' as const, discount_pct: 0, fabric_amount: 0, packing_amount: 0 }, areas: [] as QuoteArea[], lines: [line({ size_text: '211 × 173' })] }
    assert.equal(piFigures({ ...base, dimensionUnit: 'cm' }).lines[0].dimensions, '211 × 173 cm')
    assert.equal(piFigures({ ...base, dimensionUnit: 'in' }).lines[0].dimensions, '211 × 173')
    assert.equal(piFigures(base).lines[0].dimensions, '211 × 173')
  })
  test('a version compare says when the unit, the company name or the GSTIN changed, and calls the specification Remarks', () => {
    const v = (over: Partial<VersionDoc> = {}): VersionDoc => ({
      client_name: 'X', project_name: null, gst_mode: 'igst', discount_pct: 0, fabric_amount: 0, packing_amount: 0, transport_note: null, valid_days: 7, notes: null,
      areas: [], lines: [{ area_id: null, name: 'Bed', size_text: null, spec: 'old', material: null, finish: null, qty_per_unit: null, qty_fixed: '1', unit_price: '100', tax_rate: '18', image_path: null, is_optional: false, client_note: null }], ...over,
    })
    const c = compareDocs(v(), v({ dimension_unit: 'cm', company_name: 'Acme', client_gstin: '36AAAAA0000A1Z5', lines: [{ ...v().lines[0], spec: 'new' }] }))
    assert.deepEqual(c.header.map(h => [h.label, h.from, h.to]), [['Dimensions in', 'Inches', 'Centimetres'], ['Company name', '—', 'Acme'], ['GSTIN', '—', '36AAAAA0000A1Z5']])
    assert.equal(c.changed[0].changes[0].label, 'Remarks / customization')
    assert.equal(compareDocs(v(), v({ dimension_unit: 'in' })).header.length, 0, 'an old copy (no unit) and an inches copy are the same')
  })
})

describe('the quotation reads and saves the new fields', () => {
  const fakeDb = (q: Record<string, unknown>) => ({ rpc: async () => ({ data: { quotation: { id: 'q', quote_no: 'QT-S-01002', status: 'draft', gst_mode: 'igst', valid_days: 7, ...q }, owner_name: 'Saksham', may_edit: true, areas: [], lines: [], events: [] }, error: null }) })
  test('the header carries email, company name, GSTIN and the unit; a quotation made before the migration reads as inches with blanks', async () => {
    const withFields = await fetchQuotation(fakeDb({ client_email: 'a@b.example', company_name: 'Acme', client_gstin: '36AAAAA0000A1Z5', dimension_unit: 'cm' }) as never, 'q')
    assert.deepEqual([withFields.header.client_email, withFields.header.company_name, withFields.header.client_gstin, withFields.header.dimension_unit], ['a@b.example', 'Acme', '36AAAAA0000A1Z5', 'cm'])
    const before = await fetchQuotation(fakeDb({}) as never, 'q')
    assert.deepEqual([before.header.client_email, before.header.company_name, before.header.client_gstin, before.header.dimension_unit], ['', '', '', 'in'])
  })
  test('save sends the new fields in the header, and no product note for the client from the screen', () => {
    const header = { client_name: 'X', client_email: 'a@b.example', company_name: 'Acme', client_gstin: '36AAAAA0000A1Z5', dimension_unit: 'cm' } as Header
    const d = saveDoc(header, [], [line()], '2026-11-13T00:00:00Z')
    assert.deepEqual([d.header.client_email, d.header.company_name, d.header.client_gstin, d.header.dimension_unit], ['a@b.example', 'Acme', '36AAAAA0000A1Z5', 'cm'])
    assert.equal(d.lines[0].client_note, '', 'a new product has no note for the client')
  })
  test('an Import puts the client file\'s own note into Remarks, joined to its specification, not into a note for the client', () => {
    const row = (over: Partial<ImportRow>): ImportRow => ({ id: 'r', include: true, room: '', rooms: null, name: 'Bed', size: '', material: '', finish: '', spec: 'Teak', qty: 1, qtyMode: 'fixed', price: null, note: 'Pair per room', internalNote: '', picture: null, doubtful: [], source: 'Row 2', ...over })
    const [a, b, c] = addToQuote([row({}), row({ spec: '', note: 'Only a note' }), row({ spec: 'Only spec', note: '' })], []).lines
    assert.deepEqual([a.spec, a.client_note], ['Teak\nPair per room', ''])
    assert.deepEqual([b.spec, b.client_note], ['Only a note', ''])
    assert.deepEqual([c.spec, c.client_note], ['Only spec', ''])
    assert.equal(addToQuote([row({ spec: 's'.repeat(1000), note: 'n'.repeat(500) })], []).lines[0].spec.length, 1501)
  })
})

describe('a product line (layout B)', () => {
  const noop = () => {}
  const draw = (l: QuoteLine, extra: { unit?: 'in' | 'cm'; editable?: boolean } = {}) => renderToStaticMarkup(
    <LineRow l={l} n={4} area={null} unit={extra.unit ?? 'in'} editable={extra.editable ?? true} qty={14} total={539000} first last url={p => `https://img.example/${p}`} choicesOpen={false} onChoicesOpen={noop}
      onChange={noop} onUpload={noop} onImprove={noop} onView={noop} onRemove={noop} onMove={noop} onDuplicate={noop} />)
  test('it has Remarks / customization and a Material box of the same height, no GST box and no note for the client', () => {
    const html = draw(line())
    assert.match(html, /<textarea[^>]*aria-label="Material"[^>]*rows="3"/)
    assert.match(html, /<textarea[^>]*aria-label="Remarks \/ customization"[^>]*rows="3"/)
    assert.ok(!/Specification and customization|Note for the client|GST rate|aria-label="GST/i.test(html))
    assert.ok(html.includes('Price before GST'), 'the rupee sign is drawn inside the price box, not in the label')
    assert.match(html, /<span class="clientTag" title="The client reads this">[\s\S]*?<span class="clientTagText">The client reads this<\/span>/, 'Remarks says the client reads it')
  })
  test('the unit sits only inside the dimensions box (version 2: not in the label) and follows the quotation', () => {
    const inches = draw(line())
    assert.ok(inches.includes('<span>Dimensions</span>') && !inches.includes('Dimensions ('))
    assert.ok(inches.includes('<span class="unitTag" aria-hidden="true">in</span>'))
    const cm = draw(line(), { unit: 'cm' })
    assert.ok(cm.includes('<span class="unitTag" aria-hidden="true">cm</span>') && !cm.includes('Dimensions ('))
  })
  test('feet and inches typed in an inches quotation are read back in inches under the box; a centimetre quotation reads nothing back', () => {
    assert.match(draw(line({ size_text: `6'0" × 6'6"` })), /= (<!-- -->)?72 × 78(<!-- -->)? in/)
    assert.ok(!/= (<!-- -->)?72 × 78/.test(draw(line({ size_text: `6'0" × 6'6"` }), { unit: 'cm' })))
  })
  test('the picture tile carries the product\'s running number', () => {
    assert.match(draw(line({ image_path: 'u/p.jpg' })), /<span class="plNo" aria-hidden="true">4<\/span>/)
    assert.match(draw(line()), /<button type="button" class="plPicEmpty" aria-label="Add a picture for Beds"><span class="plNo" aria-hidden="true">4<\/span>/)
  })
  test('the total shows the pieces; an optional product says it is not in the total', () => {
    assert.ok(draw(line()).includes('14 pieces'))
    assert.ok(draw(line({ is_optional: true })).includes('not in the total'))
  })
  test('a picture opens the pop-up; Improve, Replace and Remove are ONE row of icon buttons with Improve standing out; a product without one offers Add picture', () => {
    const withPic = draw(line({ image_path: 'u/p.jpg' }))
    assert.match(withPic, /aria-label="View the picture of Beds"/)
    const acts = withPic.match(/<div class="plActs" role="group" aria-label="Picture">[\s\S]*?<\/div>/)?.[0] ?? ''
    const labels = [...acts.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map(m => m[1])
    assert.deepEqual(labels, ['Improve picture', 'Replace picture', 'Remove picture'])
    assert.match(acts, /<button type="button" class="plAct plActMain"[^>]*aria-label="Improve picture"/)
    assert.ok(!/class="(improve|plRm)"/.test(withPic), 'the old text links are gone')
    const none = draw(line())
    assert.ok(none.includes('Add picture') && none.includes('or paste (Ctrl+V)') && !none.includes('View the picture') && !none.includes('plActs'))
    assert.ok(!draw(line({ image_path: 'u/p.jpg' }), { editable: false }).includes('plActs'), 'read-only: no picture tools')
  })
  test('the pop-up steps through the pictures in the order given, and skips products without one', () => {
    const items = viewerItemsOf([line({ key: 'a', name: 'Beds', image_path: 'x/1.jpg' }), line({ key: 'b', name: 'Lamp' }), line({ key: 'c', name: ' Table ', image_path: 'x/2.jpg', material: 'Acacia' })], 'cm')
    assert.deepEqual(items.map(i => i.key), ['a', 'c'])
    assert.equal(items[1].name, 'Table')
    assert.equal(items[1].detail, '83 × 68 cm · Acacia')
  })
})

describe('the "Needs you" strip', () => {
  const q = (over: Partial<Pick<Quotation, 'status' | 'may_edit' | 'request' | 'price'>>) => ({ status: 'draft' as const, may_edit: true, request: null, price: null, ...over })
  const request = (over = {}) => ({ id: 't', title: 'Quote', status: 'working', created_by: 'u1', assigned_to: 'u2', created_at: '', last_update_at: null, asked_by: 'Saksham', may_send: true, ...over })
  const price = (state: string, over = {}) => ({ needed: true, reasons: [], state, blocked: true, note: null, by: null, at: null, may_decide: false, ...over }) as Quotation['price']
  test('a quotation request needs no strip: its card is the first thing on the page (owner, 18 Nov 2026)', () => {
    assert.equal(needsYou(q({ request: request() })).length, 0)
  })
  test('prices: the salesperson is told to ask or that they were sent back, the desk that they are waiting; each leaves when the state changes', () => {
    assert.deepEqual(needsYou(q({ price: price('to_ask') })).map(n => n.key), ['price_ask'])
    assert.deepEqual(needsYou(q({ price: price('returned') })).map(n => n.key), ['price_returned'])
    assert.deepEqual(needsYou(q({ price: price('requested', { may_decide: true }), may_edit: false })).map(n => n.key), ['price_decide'])
    for (const state of ['requested', 'approved', 'not_needed']) assert.equal(needsYou(q({ price: price(state) })).length, 0, state)
    assert.equal(needsYou(q({ price: price('to_ask'), status: 'confirmed' })).length, 0, 'a locked quotation asks for nothing')
    assert.equal(needsYou(q({ price: price('to_ask'), may_edit: false })).length, 0, 'a reader is not asked')
  })
})

describe('the builder page', () => {
  const SCREEN = read('src/components/quotations/BuilderScreen.tsx')
  test('the right-hand column is gone: the quotation request and status on top, products, totals, the client (below the totals since 25 Nov 2026), terms beside history, then the cards', () => {
    const at = (needle: string) => SCREEN.indexOf(needle)
    const order = ['<RequestCard', '<TopPanel', 'aria-label="Products and costing"', 'id="q-extra"', '<ClientCard', 'className={s.pair}', 'id="q-terms"', '<h2>History</h2>', 'className={s.bottom}'].map(at)
    assert.ok(order.every(i => i > 0), 'every section is on the page')
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'in that order')
    assert.ok(!/\bs\.split\b|\bs\.sticky\b|Valid for \(days\)/.test(SCREEN), 'no side column, no Valid for box')
  })
  test('the Products card\'s head IS the two tabs, with the counts on them, and the tools on its right (version 2)', () => {
    const head = SCREEN.slice(SCREEN.indexOf('className={s.tabHead}'), SCREEN.indexOf('id="q-tabpanel"'))
    assert.match(head, /role="tablist" aria-label="Products and costing"/)
    assert.match(head, /Products <span className=\{`\$\{s\.chip\} \$\{s\.tabChip\}`\}>\{lines\.length\} lines · \{totals\.pieces\.toLocaleString\('en-IN'\)\} pieces<\/span>/)
    assert.match(head, /Fabric and packing\{costSums\.waiting\.length > 0 && <span[^>]*>\{costSums\.waiting\.length\} to price<\/span>\}/)
    for (const w of ['Dimensions in', 'DIMENSION_UNITS.map', ' Add area', ' Import client message or file']) assert.ok(head.includes(w), w)
    assert.ok(!SCREEN.includes('s.cpTabs') && !SCREEN.includes('id="q-products"') && !SCREEN.includes('Room type'), 'no separate tab strip, no second "Products" heading, no "Room type"')
    const panel = SCREEN.slice(SCREEN.indexOf('id="q-tabpanel"'), SCREEN.indexOf('</section>', SCREEN.indexOf('id="q-tabpanel"')))
    assert.ok(panel.includes('<CostingPage') && panel.includes('<ProductRow'), 'Fabric and packing is drawn inside the same card')
  })
  test('the two tabs never scroll: .tabs2 has no overflow (its overflow-x made scroll bars appear on both axes)', () => {
    const rule = read('src/components/quotations/quotations.module.css').match(/^\.tabs2 \{([^}]*)\}/m)
    assert.ok(rule, '.tabs2 rule exists')
    assert.ok(!/overflow/.test(rule[1]), '.tabs2 must not set overflow')
  })
  test('areas (were room types) are optional, named "Area <n>" when added, tinted one by one, and each has its band, total and foot', () => {
    assert.match(SCREEN, /name: `Area \$\{p\.length \+ 1\}`/)
    for (const w of ['aria-label="Area name" list="q-area-names"', 'aria-label="Style"', '<span>Area total</span>', 'aria-label={`Remove area ${g.area.name}`}', 'Not in an area', 'Add product to {g.area.name.trim() || \'this area\'}', ' Add another area', ' Add product</button>', '<span>Products total</span>', '<datalist id="q-area-names">{AREA_SUGGESTIONS.map(']) assert.ok(SCREEN.includes(w), w)
    assert.match(SCREEN, /className=\{g\.area \? s\.agroup : undefined\} style=\{g\.area \? tintStyle\(areas\.findIndex\(a => a\.key === g\.area!\.key\)\) : undefined\}/)
    assert.match(SCREEN, /areas\.length\s*\? <button[^>]*onClick=\{addArea\}>[\s\S]*?Add another area<\/button>\s*: <button[^>]*onClick=\{\(\) => addLine\(null\)\}>/, 'the list foot adds an area once there are areas, a product while there are none')
  })
  test('each area gets the next light tint, round and round; the suggestions name common areas', () => {
    assert.deepEqual(tintStyle(0), { '--area-tint': AREA_TINTS[0].tint, '--area-line': AREA_TINTS[0].line, '--area-strong': AREA_TINTS[0].strong })
    assert.deepEqual(tintStyle(AREA_TINTS.length + 1), tintStyle(1))
    assert.deepEqual(tintStyle(-1), tintStyle(AREA_TINTS.length - 1), 'never undefined, even for an area not found')
    for (const n of ['Indoor', 'Outdoor', 'Private dining area']) assert.ok((AREA_SUGGESTIONS as readonly string[]).includes(n), n)
  })
  test('the Advanced client details are closed until opened and hold the fields the owner named', () => {
    assert.match(SCREEN, /const \[advOpen, setAdvOpen\] = useState\(false\)/)
    const CLIENT = read('src/components/quotations/ClientCard.tsx')
    const adv = CLIENT.slice(CLIENT.indexOf('id="q-advanced"'), CLIENT.indexOf('</section>', CLIENT.indexOf('id="q-advanced"')))
    // the project type (its box lives in LeadTime.tsx) and the delivery state moved down on 18 Nov 2026; the city took the state's place on top
    for (const id of ['q-company', 'q-type', '<ProjectTypeField', 'q-project', 'q-contact', 'q-role', 'q-email', 'q-state', 'q-gst"', 'q-gstin']) assert.ok(adv.includes(id), id)
    const basic = CLIENT.slice(CLIENT.indexOf('className={s.fgrid}'), CLIENT.indexOf('{advOpen && ('))
    for (const id of ['q-client-name', 'q-phone', 'q-city', '<LeadTime']) assert.ok(basic.includes(id), id)
    assert.ok(!/q-company|q-gstin|q-type|q-project|q-contact|q-role|q-email|q-state|ProjectTypeField/.test(basic), 'nothing from Advanced on top: the contact person and the email moved down (13 Nov list, items 5 and 7), the state and the project type on 18 Nov')
  })
  test('everything is billed at 18%: no GST rate picker in the totals (owner, 18 Nov 2026)', () => {
    assert.ok(!SCREEN.includes('q-gst-rate') && !SCREEN.includes('Mixed rates') && !SCREEN.includes('GST_RATES'))
  })
  test('Save stays manual: the Unsaved changes badge, the leave warning and Ctrl+S are still there', () => {
    assert.ok(SCREEN.includes('Unsaved changes') && SCREEN.includes('beforeunload') && /ctrlKey \|\| e\.metaKey/.test(SCREEN))
    assert.match(SCREEN, /disabled=\{!dirty \|\| saving\}/)
  })
  test('every class the quotation screens use is in the module stylesheet (a missing one fails silently, with no styling)', () => {
    const css = read('src/components/quotations/quotations.module.css')
    const defined = new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map(m => m[1]))
    const files = ['BuilderScreen', 'TopPanel', 'LeadCard', 'AskCard', 'ClientCard', 'LeadTime', 'ProductLine', 'ChoicesPanel', 'LeadBrief', 'PictureViewer', 'RequestCard', 'PricingDesk', 'VersionsCard', 'ListScreen', 'ReportsScreen', 'ImportDialog', 'StudioDialog', 'QuotationLinks', 'RequestsScreen']
    for (const f of files) {
      const used = [...new Set([...read(`src/components/quotations/${f}.tsx`).matchAll(/\bs\.([A-Za-z_]\w*)/g)].map(m => m[1]))]
      assert.deepEqual(used.filter(c => !defined.has(c)), [], `${f}.tsx uses a class that quotations.module.css does not define`)
    }
  })
})

describe('the migration', () => {
  test('adds the four columns, copies the note into Remarks, and keeps what is stored when a save does not send a field', () => {
    assert.match(MIGRATION, /add column client_email\s+text/)
    assert.match(MIGRATION, /add column company_name\s+text/)
    assert.match(MIGRATION, /add column client_gstin\s+text/)
    assert.match(MIGRATION, /add column dimension_unit text not null default 'in' check \(dimension_unit in \('in', 'cm'\)\)/)
    assert.match(MIGRATION, /char_length\(spec\) <= 1600/)
    assert.match(MIGRATION, /client_note = null\s+where/)
    assert.match(MIGRATION, /case when h \? 'client_email' then/)
    assert.ok(!/drop column/i.test(MIGRATION), 'nothing is dropped')
  })
  test('the client copy has no email and no phone', () => {
    const fn = MIGRATION.slice(MIGRATION.indexOf('function public.quotation_client_doc'))
    assert.ok(!/client_email|contact_phone|internal_note/.test(fn.slice(0, fn.indexOf('revoke all'))))
  })
})
