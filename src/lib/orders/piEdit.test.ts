/**
 * ONE "EDIT PI" — the pure rules (20270115000000).
 *
 * Offline: no database, no React. What the database does with a proposal
 * (pending → authorized → accepted, V1 kept in force meanwhile) is proved in
 * supabase/tests/order_pi_edit_revisions_assertions.sql.
 *
 * Run:
 *   npx tsx --test src/lib/orders/piEdit.test.ts
 */

import { test, describe, mock } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describePiEditFailure } from './piEditServer'
import {
  buildEditProposal,
  DIFF_FIELD_LABELS,
  PI_EDIT_TERMS_FIELDS,
  diffPi,
  editChangesSomething,
  editProductFigures,
  editStateFromProposal,
  initialEditState,
  newEditItem,
  normalizePi,
  normalizeProposal,
  parseAmount,
  piSaveFailureText,
  priceEdit,
  retiredSequenceProblems,
  summarizeChanges,
  validateEdit,
  withFabricResponsibility,
  withTypedCosts,
  type PiContent,
  type PiEditState,
} from './piEdit'

const SUB = '11111111-1111-4111-8111-111111111111'
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SHA = 'c'.repeat(64)

/** A PI whose workbook arithmetic is deliberately NOT our formula. */
const current = (): PiContent => ({
  submission: {
    client_name: 'Meridian Hotels', client_city: 'Coimbatore', contact_number: '9000000001',
    bill_to_name: 'Meridian Hotels Pvt Ltd', billing_address: '1 Invented Road, Coimbatore',
    ship_to_name: 'Site office', shipping_address: '2 Fictional Lane',
    creation_date: '2026-02-26', order_confirmation_date: '2026-03-01', due_date: '2026-05-01',
    dispatch_commitment: 'Within 60 days',
    payment_terms: '50% advance', billing_terms: null, commercial_terms_note: 'Ex-factory.',
    fabric_responsibility: 'client', billing_percentage: null,
    gross_product_amount: 300000, discount_amount: 0, subtotal_after_discount: 300000,
    fabric_cost: null, fabric_cost_meaning: 'notApplicable', fabric_cost_text: null,
    packing_cost: 5000, packing_cost_meaning: 'numeric', packing_cost_text: null,
    transportation_amount: null, transportation_text: 'as applicable',
    total_before_gst: 305000, gst_amount: 54900, grand_total: 359901, // ₹1 off, as a real workbook might be
    source_workbook_path: `submissions/${SUB}/original/v1.xlsx`, source_workbook_name: 'PI.xlsx',
    source_workbook_sha256: SHA, source_created_by: 'Dhruv', boe_gst: 'GSTIN', source_order_number: '0412',
  },
  items: [
    { id: A, source_row: 32, item_sequence: 'B001', source_product_code: '407-B001', product_name: 'Lounge chair',
      quantity: 10, dimensions: '30x30', material: 'Teak', customization: null, cost_per_piece: 20000,
      total_amount: 200000, sort_order: 0 },
    { id: B, source_row: 33, item_sequence: 'B002', source_product_code: '407-B002', product_name: 'Coffee table',
      quantity: 5, dimensions: null, material: 'Oak', customization: 'Round top', cost_per_piece: 20000,
      total_amount: 100000, sort_order: 1 },
  ],
  images: [
    { item_id: A, role: 'representative', position: 0, storage_path: `submissions/${SUB}/images/${A}/representative/0-${SHA}.png`,
      mime_type: 'image/png', sha256: SHA, anchor_row: 32 },
    { item_id: B, role: 'customization', position: 1, storage_path: `submissions/${SUB}/images/${B}/customization/1-${SHA}.png`,
      mime_type: 'image/png', sha256: SHA, anchor_row: 33 },
  ],
})

let n = 0
const build = (state: PiEditState, content = current()) => buildEditProposal({
  current: content, state, priced: priceEdit(content, state), baseVersionId: 'v1',
  newId: () => `dddddddd-dddd-4ddd-8ddd-${String(++n).padStart(12, '0')}`,
  fingerprint: json => `fp-${json.length}`,
})

describe('the editor opens on the version in force', () => {
  test('every field, every line, in order', () => {
    const s = initialEditState(current())
    assert.equal(s.header.client_name, 'Meridian Hotels')
    assert.equal(s.header.client_city, 'Coimbatore')
    assert.equal(s.terms.fabric_responsibility, 'client')
    assert.deepEqual(s.items.map(i => i.product_name), ['Lounge chair', 'Coffee table'])
    assert.equal(s.items[0].quantity, '10')
    assert.equal(s.commercial.gst_percent, '18', 'GST % is read off the stored figures')
    assert.equal(s.commercial.fabric_cost, '', 'a worded cost is not turned into a number')
  })
  test('an untouched edit validates and changes nothing', () => {
    const s = initialEditState(current())
    assert.deepEqual(validateEdit(s), [])
    const diff = diffPi(normalizePi(current()), normalizeProposal(build(s)))
    assert.equal(editChangesSomething(diff), false)
    assert.deepEqual(summarizeChanges(diff), ['No changes'])
  })
})

describe('billing terms are no longer offered, and a stored value is never lost', () => {
  test('the editable terms are payment terms and the commercial note only', () => {
    assert.deepEqual(PI_EDIT_TERMS_FIELDS.map(f => f.key), ['payment_terms', 'commercial_terms_note'])
  })
  test('a value already on the PI is carried through a save unchanged, so it is neither blanked nor shown as a change', () => {
    const base = current()
    const stored = { ...base, submission: { ...base.submission, billing_terms: '50% on dispatch' } } as PiContent
    const s = initialEditState(stored)
    assert.equal(s.terms.billing_terms, '50% on dispatch')
    const proposal = build(s, stored)
    assert.equal((proposal as { terms?: Record<string, unknown> }).terms?.billing_terms, '50% on dispatch')
    assert.equal(editChangesSomething(diffPi(normalizePi(stored), normalizeProposal(proposal))), false)
  })
})

describe('what changes money, and what does not', () => {
  test('renaming a product and correcting an address keep every stored figure', () => {
    const s = initialEditState(current())
    s.items[0].product_name = 'Lounge chair (walnut)'
    s.header.billing_address = '1 Invented Road, Coimbatore 641001'
    const priced = priceEdit(current(), s)
    assert.equal(priced.moneyChanged, false)
    assert.equal(priced.commercial.grand_total, 359901, 'the workbook’s own ₹1 is not "corrected"')
    assert.equal(priced.lines[0].total_amount, 200000)
  })

  test('a changed quantity re-prices with the one stated formula', () => {
    const s = initialEditState(current())
    s.items[0].quantity = '12'
    const c = priceEdit(current(), s).commercial
    assert.equal(c.gross_product_amount, 340000)
    assert.equal(c.subtotal_after_discount, 340000)
    assert.equal(c.total_before_gst, 345000, 'packing 5,000 kept; worded fabric and transport count as 0')
    assert.equal(c.gst_amount, 62100)
    assert.equal(c.grand_total, 407100)
    assert.equal(c.transportation_text, 'as applicable', 'the words are kept')
  })

  test('"1,200" is a number and "twelve" is not', () => {
    assert.equal(parseAmount('1,200'), 1200)
    assert.equal(parseAmount('₹ 1,20,000.50'), 120000.5)
    assert.equal(parseAmount(''), null)
    assert.ok(Number.isNaN(parseAmount('twelve') as number))
  })
})

describe('adding, removing and changing products', () => {
  test('an added line gets a new id and the next source row; a removed one is gone', () => {
    const s = initialEditState(current())
    s.items[1].removed = true
    s.items.push({ ...newEditItem('new-1'), product_name: 'Side table', quantity: '2', cost_per_piece: '7500' })
    const p = build(s)
    const items = p.payload.items as { id: string; source_row: number; product_name: string; total_amount: number }[]
    assert.deepEqual(items.map(i => i.product_name), ['Lounge chair', 'Side table'])
    assert.notEqual(items[1].id, B)
    assert.equal(items[1].source_row, 34)
    assert.equal((items[1] as unknown as { item_sequence: string }).item_sequence, 'BE0003',
      'an added line takes the next free sequence, so the PI stays submittable')
    assert.equal(items[1].total_amount, 15000)
    assert.equal((p.payload.commercial as { gross_product_amount: number }).gross_product_amount, 215000)
    const images = p.payload.item_images as { item_id: string }[]
    assert.ok(!images.some(m => m.item_id === B), 'the removed line takes its pictures with it')
  })

  test('a replaced photo becomes the representative image, and the legacy fields follow', () => {
    const s = initialEditState(current())
    const path = `submissions/${SUB}/images/${A}/representative/0-${'e'.repeat(64)}.jpg`
    s.items[0].photo = { kind: 'new', storage_path: path, sha256: 'e'.repeat(64), mime_type: 'image/jpeg' }
    s.items[1].photo = { kind: 'keep' }
    const p = build(s)
    const images = p.payload.item_images as { item_id: string; role: string; storage_path: string }[]
    assert.equal(images.find(m => m.item_id === A && m.role === 'representative')?.storage_path, path)
    assert.ok(images.some(m => m.item_id === B && m.role === 'customization'), 'customization pictures are kept')
    assert.equal((p.payload.items as { image_storage_path: string }[])[0].image_storage_path, path)
    assert.ok(p.change_summary.includes('1 photo changed'))
  })

  test('a removed photo leaves the line without one', () => {
    const s = initialEditState(current())
    s.items[0].photo = { kind: 'remove' }
    const p = build(s)
    assert.ok(!(p.payload.item_images as { item_id: string; role: string }[])
      .some(m => m.item_id === A && m.role === 'representative'))
  })
})

describe('the proposal keeps its origins honest', () => {
  test('the original workbook stays the source of record, and no workbook warning rides along', () => {
    const p = build(initialEditState(current()))
    assert.equal((p.payload.source as { workbook_path: string }).workbook_path, `submissions/${SUB}/original/v1.xlsx`)
    assert.deepEqual(p.payload.parse, { warnings: [], blocking_issues: [] })
    assert.ok(typeof p.payload.fingerprint === 'string')
    assert.deepEqual(Object.keys(p.payload.seed_terms as object).sort(), ['client_city', 'commercial_terms_note', 'fabric_responsibility'])
  })
  test('terms travel with the proposal, to be applied at acceptance', () => {
    const s = initialEditState(current())
    s.terms.fabric_responsibility = 'boe'
    s.terms.payment_terms = '30% advance, 70% before dispatch'
    const p = build(s)
    assert.equal(p.terms.fabric_responsibility, 'boe')
    assert.equal(p.terms.payment_terms, '30% advance, 70% before dispatch')
  })
})

describe('validation', () => {
  test('what makes an edit unsendable is named', () => {
    const s = initialEditState(current())
    s.header.client_name = ' '
    s.items[0].quantity = '0'
    s.items[1].cost_per_piece = 'abc'
    s.terms.fabric_responsibility = ''
    s.commercial.gst_percent = '40'
    const messages = validateEdit(s).map(p => p.message)
    assert.ok(messages.includes('Client name is required.'))
    assert.ok(messages.includes('Product 1: quantity must be more than 0.'))
    assert.ok(messages.includes('Product 2: price must be more than 0.'))
    assert.ok(messages.includes('Choose who provides the fabric.'))
    assert.ok(messages.includes('GST % must be a number from 0 to 28.'))
  })
  test('removing every product is refused', () => {
    const s = initialEditState(current())
    s.items.forEach(i => { i.removed = true })
    assert.ok(validateEdit(s).some(p => p.message === 'A PI needs at least one product.'))
  })
})

describe('the comparison an Admin reads', () => {
  test('changed fields with old and new values; product deltas; the grand total delta', () => {
    const s = initialEditState(current())
    s.header.client_city = 'Chennai'
    s.items[0].cost_per_piece = '21000'
    s.items.push({ ...newEditItem('new-2'), product_name: 'Bench', quantity: '1', cost_per_piece: '9000' })
    s.items[1].removed = true
    const diff = diffPi(normalizePi(current()), normalizeProposal(build(s)))
    assert.deepEqual(diff.fields.map(f => [f.label, f.before, f.after]).filter(([l]) => l === 'Client city'),
      [['Client city', 'Coimbatore', 'Chennai']])
    assert.deepEqual(diff.added.map(l => l.name), ['Bench'])
    assert.deepEqual(diff.removed.map(l => l.name), ['Coffee table'])
    const chair = diff.changed.find(c => c.name === 'Lounge chair')!
    assert.equal(chair.rateDelta, 1000)
    assert.equal(chair.totalDelta, 10000)
    assert.equal(chair.quantityDelta, null)
    assert.ok(diff.grandTotalDelta !== null && diff.grandTotalDelta < 0, 'a removed table outweighs a dearer chair')
    const summary = summarizeChanges(diff, x => `₹${x}`)
    assert.ok(summary.includes('1 product added') && summary.includes('1 product removed'))
    assert.ok(summary.some(l => l.startsWith('Grand total −₹')))
    // The summary STORED with a proposal is written in rupees, as screens show them.
    const stored = summarizeChanges(diff)
    assert.ok(stored.some(l => /^Grand total −₹\d{1,3}(,\d{2})*(,\d{3})?$/.test(l)), stored.join(' | '))
  })
})

describe('an item number once used on an Order is never handed out again (20270116000000)', () => {
  // V1 had B001 B002 B003; V2 removed B003. The Order remembers all three.
  const everUsed = ['B001', 'B002', 'B003']

  test('an added line skips every number the Order ever used, not only the current ones', () => {
    const s = initialEditState(current())
    s.items.push({ ...newEditItem('new-1'), product_name: 'Side table', quantity: '1', cost_per_piece: '5000' })
    const content = current()
    const p = buildEditProposal({
      current: content, state: s, priced: priceEdit(content, s), baseVersionId: 'v2',
      newId: () => 'eeeeeeee-eeee-4eee-8eee-000000000001', fingerprint: json => `fp-${json.length}`,
      retiredSequences: everUsed,
    })
    const items = p.payload.items as { item_sequence: string; product_name: string }[]
    assert.equal(items[2].item_sequence, 'BE0004', 'not B003, which a removed product held')
  })

  test('typing a removed product\'s number on an added line is refused while editing', () => {
    const s = initialEditState(current())
    s.items.push({ ...newEditItem('new-1'), item_sequence: 'b003', product_name: 'Lamp', quantity: '1', cost_per_piece: '4000' })
    const problems = retiredSequenceProblems(s, current(), everUsed)
    assert.equal(problems.length, 1)
    assert.match(problems[0].message, /already belonged to another product/)
  })

  test('a continuing line keeps its own number — renamed or not — but cannot take another\'s', () => {
    const s = initialEditState(current())
    s.items[0].product_name = 'Lounge chair, renamed'
    assert.deepEqual(retiredSequenceProblems(s, current(), everUsed), [], 'B001 stays with its own line')
    s.items[0].item_sequence = 'B002'
    assert.equal(retiredSequenceProblems(s, current(), everUsed).length, 1, 'but may not move to B002')
    s.items[0].item_sequence = 'B009'
    assert.deepEqual(retiredSequenceProblems(s, current(), everUsed), [], 'a never-used number is fine')
  })

  test('a removed line is not checked, and a blank number is left to the server to fill', () => {
    const s = initialEditState(current())
    s.items[1].removed = true
    s.items.push({ ...newEditItem('new-1'), product_name: 'Lamp', quantity: '1', cost_per_piece: '4000' })
    assert.deepEqual(retiredSequenceProblems(s, current(), everUsed), [])
  })
})
describe('Edit PI states Product value as the PI Draft does — after the discount', () => {
  const discounted = (): PiContent => {
    const c = current()
    // Gross 3,00,000 less 20,000; the stored figures are the workbook's own.
    Object.assign(c.submission, { discount_amount: 20000, subtotal_after_discount: 280000, total_before_gst: 285000, gst_amount: 51300, grand_total: 336300 })
    return c
  }

  test('no discount: one figure, Product value, the stored subtotal', () => {
    const priced = priceEdit(current(), initialEditState(current()))
    assert.deepEqual(editProductFigures(priced.commercial), [{ key: 'productValue', label: 'Product value', amount: 300000 }])
    assert.equal(priced.commercial.total_before_gst, 305000, 'Total before GST is untouched')
  })

  test('a discount, money unchanged: the stored subtotal, then the gross named as before the discount', () => {
    const priced = priceEdit(discounted(), initialEditState(discounted()))
    assert.equal(priced.moneyChanged, false)
    assert.deepEqual(editProductFigures(priced.commercial), [
      { key: 'productValue', label: 'Product value', amount: 280000 },
      { key: 'beforeDiscount', label: 'Product value before discount', amount: 300000 },
    ])
    assert.equal(priced.commercial.total_before_gst, 285000, 'the stored Total before GST, not recomputed')
    assert.equal(priced.commercial.grand_total, 336300)
  })

  test('a discount, re-priced: priceEdit’s own subtotal, and its Total before GST as before', () => {
    const s = initialEditState(discounted())
    s.items[0].quantity = '12'
    const priced = priceEdit(discounted(), s)
    assert.equal(priced.moneyChanged, true)
    assert.deepEqual(editProductFigures(priced.commercial).map(f => [f.label, f.amount]), [
      ['Product value', 320000], ['Product value before discount', 340000],
    ])
    assert.equal(priced.commercial.total_before_gst, 325000, 'subtotal + packing, the same formula as before')
  })

  test('a PI with no stored subtotal says so rather than showing the gross', () => {
    const c = current()
    c.submission.subtotal_after_discount = null
    const priced = priceEdit(c, initialEditState(c))
    assert.deepEqual(editProductFigures(priced.commercial), [{ key: 'productValue', label: 'Product value', amount: null }])
  })

  test('the comparison names the gross as the figure before the discount', () => {
    assert.equal(DIFF_FIELD_LABELS.gross_product_amount, 'Product value before discount')
  })

  test('the Edit PI dialog prints these figures, and no gross under "Product value"', () => {
    const editor = readFileSync('src/components/orders/PiEditor.tsx', 'utf8')
    assert.ok(editor.includes('editProductFigures(priced.commercial).map('))
    assert.ok(!/Product value <strong>\{formatInr\(priced\.commercial\.gross_product_amount\)/.test(editor))
  })
})

describe('a PI that is not yet an Order is always numbered 1…n in order', () => {
  const run = (s: ReturnType<typeof initialEditState>) => {
    const content = current()
    const p = buildEditProposal({
      current: content, state: s, priced: priceEdit(content, s), baseVersionId: null, renumber: true,
      newId: (() => { let n = 0; return () => `eeeeeeee-eeee-4eee-8eee-${String(++n).padStart(12, '0')}` })(),
      fingerprint: json => `fp-${json.length}`,
    })
    return (p.payload.items as { item_sequence: string; product_name: string }[]).map(i => [i.item_sequence, i.product_name])
  }

  test('removing a line from the middle closes the gap', () => {
    const s = initialEditState(current())
    s.items.splice(1, 0, { ...newEditItem('mid'), product_name: 'Middle', quantity: '1', cost_per_piece: '100' })
    s.items[0].removed = true
    assert.deepEqual(run(s).map(r => r[0]), ['BE0001', 'BE0002'])
  })

  test('a product inserted in the middle takes its place and pushes the rest down', () => {
    const s = initialEditState(current())
    s.items.splice(1, 0, { ...newEditItem('mid'), product_name: 'Middle', quantity: '1', cost_per_piece: '100' })
    assert.deepEqual(run(s), [['BE0001', 'Lounge chair'], ['BE0002', 'Middle'], ['BE0003', s.items[2].product_name]])
  })
})

// ── A failed save must be explainable (owner screenshot, 2026-11-10: a bare 500) ──

describe('a refused save says what failed', () => {
  test('a server fault carries the route\'s code after the sentence', () => {
    assert.equal(
      piSaveFailureText(500, { error: 'EDIT_FAILED', message: 'The PI could not be saved just now. Nothing was changed. Please try again.' }),
      'The PI could not be saved just now. Nothing was changed. Please try again. (Reference: EDIT_FAILED)',
    )
  })

  test('a 500 the platform answered (no JSON) still gives a reference', () => {
    assert.equal(piSaveFailureText(500, null), 'The PI could not be saved just now. (Reference: HTTP 500)')
    assert.equal(piSaveFailureText(504, {}), 'The PI could not be saved just now. (Reference: HTTP 504)')
  })

  test('a refusal the person can fix is left exactly as the route worded it', () => {
    assert.equal(piSaveFailureText(409, { error: 'STALE', message: 'Reload and edit again.' }), 'Reload and edit again.')
    assert.equal(piSaveFailureText(400, null), 'The PI could not be saved just now.')
  })
})

describe('the Edit PI route logs what it cannot explain', () => {
  const quiet = () => mock.method(console, 'error', () => {})

  test('an unrecognised database error is logged with the function that raised it, and answered 500', () => {
    const log = quiet()
    try {
      const f = describePiEditFailure({ code: '23514', message: 'new row violates check constraint "x"' }, 'propose_order_pi_edit_revision')
      assert.deepEqual([f.status, f.code], [500, 'EDIT_FAILED'])
      assert.equal(log.mock.callCount(), 1)
      const [label, detail] = log.mock.calls[0].arguments as [string, { where: string; code: string; message: string }]
      assert.match(label, /pi-edits/)
      assert.deepEqual(detail, { where: 'propose_order_pi_edit_revision', code: '23514', message: 'new row violates check constraint "x"' })
    } finally { log.mock.restore() }
  })

  test('a refusal the rules recognise is answered as before and is not logged', () => {
    const log = quiet()
    try {
      assert.equal(describePiEditFailure({ message: 'ORDER_PI_REVISION_PENDING' }, 'propose_order_pi_edit_revision').status, 409)
      // 2026-12-15: an under-review PI saved without a reason was a bare 500 EDIT_FAILED.
      assert.deepEqual(describePiEditFailure({ code: 'P0001',
        message: 'ORDER_SUBMISSION_WORKBOOK_REASON_REQUIRED: replacing the PI of a submitted record needs a reason' }, 'replace_order_submission_parse'),
      { status: 400, code: 'REASON_REQUIRED', message: 'This PI is under review: say why it is changing, in Reason.' })
      assert.equal(log.mock.callCount(), 0)
    } finally { log.mock.restore() }
  })

  const route = readFileSync('src/app/api/orders/pi-edits/route.ts', 'utf8').replace(/\r/g, '')

  test('a crash is answered as JSON with a code, and logged', () => {
    assert.match(route, /export async function POST\(req: NextRequest\) \{\s+try \{\s+return await save\(req\)\s+\} catch \(error\) \{\s+console\.error\('\[orders\/pi-edits\] unexpected error', error\)\s+return fail\(500, 'UNEXPECTED'/)
    assert.doesNotMatch(route.slice(route.indexOf("'UNEXPECTED'"), route.indexOf('async function save')), /Nothing was changed/,
      'a throw after the write must not claim nothing changed')
  })

  test('every save logs its step timings and sends them as Server-Timing (2026-12-15)', () => {
    assert.ok(route.includes("console.info('[orders/pi-edits] timing'"))
    assert.ok(route.includes("res.headers.set('Server-Timing'"))
    for (const step of ['sign_in', 'read_pi', 'costs', 'lock', 'products', 'terms', 'unlock', 'propose']) {
      assert.ok(route.includes(`mark('${step}')`), `the ${step} step is timed`)
    }
  })

  test('every database refusal passes the name of the function that raised it', () => {
    const calls = route.match(/describePiEditFailure\([^)]*\)/g) ?? []
    assert.equal(calls.length, 5)
    for (const call of calls) assert.match(call, /'[a-z_]+'\)$/, `${call} names its database function`)
  })

  test('the other 500 exits are logged too', () => {
    for (const label of ['not configured; missing:', 'order_item_sequences_ever_used failed', 'apply_order_submission_pi_edit_terms failed']) {
      assert.ok(route.includes(`'[orders/pi-edits] ${label}`), label)
    }
    assert.match(readFileSync('src/lib/orders/piEditServer.ts', 'utf8'), /\[orders\/pi-edits\] PI read failed/)
  })

  test('the editor shows the reference for a server fault', () => {
    const editor = readFileSync('src/components/orders/PiEditor.tsx', 'utf8')
    assert.ok(editor.includes('setFailure(piSaveFailureText(res.status, body))'))
  })
})

describe('customization pictures in Edit PI', () => {
  const SHA2 = 'd'.repeat(64)
  const pic = (item: string, position: number) => ({
    storage_path: `submissions/${SUB}/images/${item}/customization/${position}-${SHA2}.jpg`,
    sha256: SHA2, mime_type: 'image/jpeg', position,
  })
  type Row = { item_id: string; role: string; position: number; storage_path: string; anchor_row: number; source_media_path: string | null }
  const customization = (p: ReturnType<typeof build>, item: string) =>
    (p.payload.item_images as Row[]).filter(m => m.item_id === item && m.role === 'customization')

  test('the editor opens on the stored pictures, in order', () => {
    const s = initialEditState(current())
    assert.deepEqual(s.items[0].pictures, [])
    assert.deepEqual(s.items[1].pictures?.map(p => p.position), [1])
    assert.equal(s.items[1].pictures?.[0].storage_path, `submissions/${SUB}/images/${B}/customization/1-${SHA}.png`)
  })

  test('an edit saved before pictures were editable keeps the stored ones', () => {
    const s = initialEditState(current())
    delete s.items[1].pictures
    assert.deepEqual(customization(build(s), B).map(m => m.position), [1])
  })

  test('added pictures are carried in slot order and a stored one keeps its own row', () => {
    const s = initialEditState(current())
    s.items[1].pictures = [...(s.items[1].pictures ?? []), pic(B, 3)]
    const rows = customization(build(s), B)
    assert.deepEqual(rows.map(m => m.position), [1, 3])
    assert.equal(rows[0].anchor_row, 33)
    assert.equal(rows[1].source_media_path, null)
    assert.equal(rows[1].anchor_row, 33, 'a new picture anchors to its own line')
  })

  test('a line with no pictures stored takes its first one', () => {
    const s = initialEditState(current())
    s.items[0].pictures = [pic(A, 0), pic(A, 1)]
    assert.deepEqual(customization(build(s), A).map(m => m.position), [0, 1])
  })

  test('a removed picture is dropped from the proposal', () => {
    const s = initialEditState(current())
    s.items[1].pictures = []
    assert.deepEqual(customization(build(s), B), [])
  })

  test('a change to the pictures alone is a change, and says so', () => {
    const s = initialEditState(current())
    s.items[0].pictures = [pic(A, 0)]
    const diff = diffPi(normalizePi(current()), normalizeProposal(build(s)))
    assert.equal(editChangesSomething(diff), true, 'otherwise the save is refused as "nothing changed"')
    assert.deepEqual(diff.changed[0].changes, [{ label: 'Customization pictures', before: '0', after: '1' }])
  })

  test('at most 8 pictures a product, each in its own slot', () => {
    const s = initialEditState(current())
    s.items[0].pictures = Array.from({ length: 9 }, (_, i) => pic(A, i))
    assert.match(validateEdit(s)[0].message, /at most 8 customization pictures/)
    s.items[0].pictures = [pic(A, 2), pic(A, 2)]
    assert.match(validateEdit(s)[0].message, /could not be read/)
    s.items[0].pictures = Array.from({ length: 8 }, (_, i) => pic(A, i))
    assert.deepEqual(validateEdit(s), [])
  })

  test('the upload route stores a customization slot and the save route checks every picture key', () => {
    const upload = readFileSync('src/app/api/orders/pi-edits/photo/route.ts', 'utf8').replace(/\r/g, '')
    assert.match(upload, /form\.get\('role'\) === 'customization' \? 'customization' : 'representative'/)
    assert.match(upload, /images\/\$\{itemId\}\/\$\{role\}\/\$\{position\}-\$\{sha256\}/)
    const save = readFileSync('src/app/api/orders/pi-edits/route.ts', 'utf8').replace(/\r/g, '')
    assert.match(save, /for \(const picture of item\.pictures \?\? \[\]\)[\s\S]*?role: 'customization'/)
  })
})

describe('notes on customization pictures', () => {
  const SHA2 = 'e'.repeat(64)
  const pic = (item: string, position: number, note?: string | null) => ({
    storage_path: `submissions/${SUB}/images/${item}/customization/${position}-${SHA2}.jpg`,
    sha256: SHA2, mime_type: 'image/jpeg', position, ...(note === undefined ? {} : { note }),
  })
  type Row = { position: number; note: string | null }
  const rows = (s: ReturnType<typeof initialEditState>, item: string) =>
    ((build(s).payload.item_images as (Row & { item_id: string; role: string })[]).filter(m => m.item_id === item && m.role === 'customization'))

  test('a note is trimmed, empty means none, and it travels with its picture', () => {
    const s = initialEditState(current())
    s.items[0].pictures = [pic(A, 0, '  fabric: Sula 102 '), pic(A, 1, '   '), pic(A, 2)]
    assert.deepEqual(rows(s, A).map(m => m.note), ['fabric: Sula 102', null, null])
  })

  test('an edit saved before notes existed keeps the stored note', () => {
    const s = initialEditState(current())
    const stored = s.items[1].pictures![0]
    s.items[1].pictures = [{ storage_path: stored.storage_path, sha256: stored.sha256, mime_type: stored.mime_type, position: stored.position }]
    const before = rows(initialEditState(current()), B)[0].note
    assert.equal(rows(s, B)[0].note, before)
  })

  test('changing only a note is a change, and says so', () => {
    const s = initialEditState(current())
    s.items[1].pictures = s.items[1].pictures!.map(p => ({ ...p, note: 'legs 4 in taller' }))
    const diff = diffPi(normalizePi(current()), normalizeProposal(build(s)))
    assert.equal(editChangesSomething(diff), true)
    assert.deepEqual(diff.changed[0].changes, [{ label: 'Customization picture notes', before: '0 notes', after: '1 note' }])
  })

  test('a note over 200 characters is refused before saving', () => {
    const s = initialEditState(current())
    s.items[0].pictures = [pic(A, 0, 'x'.repeat(201))]
    assert.match(validateEdit(s)[0].message, /at most 200 characters/)
    s.items[0].pictures = [pic(A, 0, 'x'.repeat(200))]
    assert.deepEqual(validateEdit(s), [])
  })
})

describe('costs typed over the Fabric & Finish sheet', () => {
  const sheet = { fabric: 48000, packing: 5000 }
  const boe = () => {
    const c = current()
    Object.assign(c.submission, { fabric_responsibility: 'boe', fabric_cost: 48000, fabric_cost_meaning: 'numeric' })
    return c
  }

  test('the sheet wins until a figure is typed over it', () => {
    const c = boe()
    const s = initialEditState(c)
    s.commercial.fabric_cost = '100'
    assert.equal(priceEdit(c, s, sheet).commercial.fabric_cost, 48000)
    s.commercial.fabric_cost_typed = true
    const priced = priceEdit(c, s, sheet)
    assert.equal(priced.commercial.fabric_cost, 100)
    assert.equal(priced.commercial.packing_cost, 5000)
    assert.equal(priced.moneyChanged, true)
  })

  test('client sends the fabric: cost 0, kept by the next edit, restored on going back', () => {
    const c = boe()
    const first = initialEditState(c)
    const client = withFabricResponsibility(first, 'client', first)
    const priced = priceEdit(c, client, sheet)
    assert.equal(priced.commercial.fabric_cost, 0)
    const proposal = buildEditProposal({ current: c, state: client, priced, baseVersionId: 'v1',
      newId: () => A, fingerprint: () => 'fp' })
    assert.deepEqual(proposal.typed_costs, { fabric: true, packing: false })
    Object.assign(c.submission, { fabric_responsibility: 'client', fabric_cost: 0 })
    const next = withTypedCosts(initialEditState(c), proposal.typed_costs)
    assert.equal(priceEdit(c, next, sheet).commercial.fabric_cost, 0)
    assert.equal(priceEdit(c, next, sheet).moneyChanged, false)
    assert.equal(withFabricResponsibility(client, 'boe', first).commercial.fabric_cost, '48000')
  })
})

describe('the editor opens on a revised PI that still waits (20271088000000)', () => {
  const NEW = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  const photo = (id: string, sha: string) => ({ kind: 'new' as const, sha256: sha, mime_type: 'image/png',
    storage_path: `submissions/${SUB}/images/${id}/representative/0-${sha}.png` })
  // V5: the chair's material and photo change, the table goes, a bench with a photo comes, the city and discount change.
  const waiting = () => {
    const s = initialEditState(current())
    s.header.client_city = 'Chennai'
    s.commercial.discount_amount = '1000'
    s.commercial.fabric_cost = '700'
    s.commercial.fabric_cost_typed = true
    s.items[0] = { ...s.items[0], material: 'Marble', photo: photo(A, 'd'.repeat(64)) }
    s.items[1] = { ...s.items[1], removed: true }
    s.items.push({ key: NEW, id: null, removed: false, source_product_code: '', item_sequence: '', product_name: 'Bench', dimensions: '',
      material: '', customization: '', quantity: '2', cost_per_piece: '1500', photo: photo(NEW, 'e'.repeat(64)), pictures: [] })
    return build(s)
  }

  test('saved as it is, it proposes exactly the waiting version again', () => {
    const v5 = waiting()
    const state = editStateFromProposal(current(), v5)
    assert.deepEqual(validateEdit(state), [])
    const again = build(state)
    assert.deepEqual(again.payload, v5.payload)
    assert.deepEqual(again.terms, v5.terms)
    assert.deepEqual(again.typed_costs, v5.typed_costs)
  })
  test('a further change carries the waiting ones, all measured from the PI in force', () => {
    const state = editStateFromProposal(current(), waiting())
    state.items[0].customization = 'Umbrella hole'
    const diff = diffPi(normalizePi(current()), normalizeProposal(build(state)))
    assert.deepEqual(diff.added.map(l => l.name), ['Bench'])
    assert.deepEqual(diff.removed.map(l => l.name), ['Coffee table'])
    assert.deepEqual(diff.changed[0].changes.map(c => c.label), ['Material', 'Customization', 'Photo'])
    assert.ok(diff.fields.some(f => f.key === 'client_city') && diff.fields.some(f => f.key === 'discount_amount'))
  })
  test('a product the waiting version removed can be put back, a photo it removed stays removed', () => {
    const s = initialEditState(current())
    s.items[0].photo = { kind: 'remove' }
    s.items[1].removed = true
    const state = editStateFromProposal(current(), build(s))
    assert.deepEqual(state.items.map(i => [i.id, i.removed, i.photo.kind]), [[A, false, 'remove'], [B, true, 'keep']])
    state.items[1].removed = false
    assert.deepEqual(diffPi(normalizePi(current()), normalizeProposal(build(state))).removed, [])
  })
})

describe('an export PI is edited in dollars and stored in rupees', () => {
  const RATE = 93
  const usdPi = (): PiContent => {
    const pi = current()
    Object.assign(pi.submission, { usd_rate: RATE, gross_product_amount: 200 * RATE, discount_amount: 0, subtotal_after_discount: 200 * RATE,
      packing_cost: null, packing_cost_meaning: 'notApplicable', total_before_gst: 200 * RATE, gst_amount: 0, grand_total: 200 * RATE })
    Object.assign(pi.items[0], { cost_per_piece: 10 * RATE, total_amount: 100 * RATE })
    Object.assign(pi.items[1], { cost_per_piece: 20 * RATE, total_amount: 100 * RATE })
    return pi
  }
  const save = (change: (s: PiEditState) => void) => {
    const pi = usdPi()
    const state = initialEditState(pi)
    change(state)
    assert.deepEqual(validateEdit(state), [])
    return build(state, pi)
  }

  test('the editor shows $10, and an untouched save changes nothing', () => {
    const state = initialEditState(usdPi())
    assert.equal(state.items[0].cost_per_piece, '10')
    assert.equal(state.commercial.usd_rate, '93')
    assert.equal(editChangesSomething(diffPi(normalizePi(usdPi()), normalizeProposal(save(() => {})))), false)
  })

  test('a new dollar price is stored in rupees and read back in dollars', () => {
    const p = save(s => { s.items[0].cost_per_piece = '12.50' })
    const c = p.payload.commercial as Record<string, unknown>
    assert.equal(c.grand_total, 225 * RATE)
    assert.equal(c.usd_rate, RATE)
    assert.equal(normalizeProposal(p).grandTotal, 225)
  })

  test('a new rate re-values the rupees; the dollars stay', () => {
    const p = save(s => { s.commercial.usd_rate = '90' })
    assert.equal((p.payload.commercial as Record<string, unknown>).grand_total, 200 * 90)
    assert.equal(normalizeProposal(p).grandTotal, 200)
    const bad = initialEditState(usdPi())
    bad.commercial.usd_rate = '0'
    assert.ok(validateEdit(bad).some(x => x.where === 'Rupees per dollar'))
  })
})
