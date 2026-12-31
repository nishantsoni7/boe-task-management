/**
 * THE APPROVER'S OWN PRICES ON A WAITING REVISION (owner, 2026-12-25): the rule,
 * and the approve and notify routes actually run against an in-memory database.
 *
 * Run:
 *   npm run test:file -- src/lib/orders/piReprice.test.ts
 */

import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describeOrderEvent } from './orderHistory'
import { NextRequest } from 'next/server'
import { normalizeProposal, priceChangeLines, pricesSetAtApproval, repriceProposal, type PiPricesChanged, type StoredProposal } from './piEdit'

const SUB = '11111111-1111-4111-8111-111111111111'
const VER = '22222222-2222-4222-8222-222222222222'
const ORD = '33333333-3333-4333-8333-333333333333'
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const [OWNER, SALES, PERSON] = ['approver', 'uploader', 'salesperson']
const BOOK = `submissions/${SUB}/original/${VER}.xlsx`

const item = (id: string, name: string, quantity: number, rate: number, n: number) => ({
  id, source_row: 30 + n, item_sequence: `B00${n}`, source_product_code: null, product_name: name, quantity,
  dimensions: '60x30', material: 'Marble', customization: null, cost_per_piece: rate, total_amount: quantity * rate, sort_order: n,
})
const sent = (): StoredProposal => ({
  payload: {
    header: { client_name: 'Meridian Hotels' },
    commercial: {
      gross_product_amount: 438000, discount_amount: 8000, subtotal_after_discount: 430000,
      fabric_cost: null, fabric_cost_meaning: 'inclusive', fabric_cost_text: 'inclusive',
      packing_cost: 5000, packing_cost_meaning: 'numeric', packing_cost_text: null,
      transportation_amount: null, transportation_text: 'as applicable',
      total_before_gst: 435000, gst_amount: 78300, grand_total: 513300,
    },
    source: { workbook_path: BOOK },
    items: [item(A, 'Outdoor Table', 10, 30600, 4), item(B, 'Round Table', 5, 26400, 5)],
    item_images: [], seed_terms: {}, fingerprint: 'sent-by-sales',
  },
  terms: { client_city: 'Jodhpur' }, change_summary: ['1 product changed'],
})

describe('repriceProposal', () => {
  test('the rate moves, and only the figures that follow from it', () => {
    const before = sent()
    const { proposal, changes } = repriceProposal(before, { [A]: 29000 })
    assert.deepEqual(changes, [{ item_id: A, name: 'Outdoor Table', from: 30600, to: 29000 }])
    assert.deepEqual(proposal.payload.commercial, {
      ...before.payload.commercial as object,
      gross_product_amount: 422000, subtotal_after_discount: 414000,
      total_before_gst: 419000, gst_amount: 75420, grand_total: 494420,
    }, 'discount, packing, worded fabric and transport stay; GST stays 18%')
    const [a, b] = proposal.payload.items as Record<string, unknown>[]
    assert.deepEqual(a, { ...item(A, 'Outdoor Table', 10, 29000, 4) })
    assert.deepEqual(b, item(B, 'Round Table', 5, 26400, 5))
    assert.deepEqual(before, sent(), 'what Sales sent is not touched')
    assert.equal(normalizeProposal(proposal).grandTotal, 494420)
    assert.deepEqual(priceChangeLines(changes), ['Outdoor Table ₹30,600 → ₹29,000'])
  })
  test('the same rate is no change; a zero rate or a foreign product is refused', () => {
    assert.deepEqual(repriceProposal(sent(), { [A]: 30600 }).changes, [])
    assert.throws(() => repriceProposal(sent(), { [A]: 0 }), RangeError)
    assert.throws(() => repriceProposal(sent(), { [A]: 0.001 }), RangeError)
    assert.throws(() => repriceProposal(sent(), { [VER]: 5 }), RangeError)
  })
})

// ── The routes, run ──────────────────────────────────────────────────────────

type Row = Record<string, unknown>
const db: { tables: Record<string, Row[]>; may: boolean; approveError: { code: string; message: string } | null; approvals: Row[] } =
  { tables: {}, may: true, approveError: null, approvals: [] }

/** Just enough of supabase-js: filtered reads, updates, inserts and three RPCs. */
function table(name: string) {
  let rows = db.tables[name] ?? []
  let patch: Row | null = null
  const run = () => {
    if (patch) for (const r of rows) Object.assign(r, structuredClone(patch))
    return { data: structuredClone(rows), error: null }
  }
  const q = {
    select: () => q, order: () => q, gte: () => q,
    limit: () => q,
    eq: (k: string, v: unknown) => { rows = rows.filter(r => r[k] === v); return q },
    neq: (k: string, v: unknown) => { rows = rows.filter(r => r[k] !== v); return q },
    in: (k: string, v: unknown[]) => { rows = rows.filter(r => v.includes(r[k])); return q },
    update: (p: Row) => { assert.ok(!('proposal' in p), 'a proposal is permanent: the live database refuses this'); patch = p; return q },
    insert: (p: Row | Row[]) => { (db.tables[name] ??= []).push(...[p].flat().map(r => ({ created_at: new Date().toISOString(), ...r }))); return Promise.resolve({ error: null }) },
    maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
  }
  return q
}
const client = {
  auth: { getUser: async () => ({ data: { user: { id: OWNER } } }) },
  from: table,
  rpc: async (fn: string, args: Row) => {
    if (fn === 'user_holds_permission') return { data: db.may, error: null }
    if (fn === 'approve_order_pi_revision') {
      if (db.approveError) return { data: null, error: db.approveError }
      db.approvals.push(structuredClone(args))
      Object.assign(db.tables.order_pi_versions[0], { status: 'approved', decided_at: new Date().toISOString() })
      return { data: { status: 'approved' }, error: null }
    }
    return { data: null, error: null }
  },
}
const load = createRequire(import.meta.url)
const stub = (id: string, exports: object) => {
  const path = load.resolve(id)
  load.cache[path] = { id: path, filename: path, loaded: true, exports } as unknown as NodeJS.Module
}
stub('../supabase/server.ts', { createClient: async () => client })
stub('../supabase/admin.ts', { adminClient: () => ({ ok: true, client }) })
stub('@supabase/supabase-js', { createClient: () => client })
const approveRoute = load('../../app/api/orders/pi-revisions/approve/route.ts') as { POST: (r: NextRequest) => Promise<Response> }
const notifyRoute = load('../../app/api/orders/submissions/notify/route.ts') as { POST: (r: NextRequest) => Promise<Response> }

const call = async (route: typeof approveRoute, body: object) => {
  const res = await route.POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }))
  return { status: res.status, body: await res.json() as Row }
}
const version = () => db.tables.order_pi_versions[0]
const applied = () => db.approvals[0].p_payload as { commercial: { grand_total: number }; fingerprint: string }
const recorded = () => db.tables.order_activity_log

beforeEach(() => {
  db.may = true; db.approveError = null; db.approvals = []
  db.tables = {
    users: [{ id: OWNER, role: 'admin', is_active: true, is_deleted: false }],
    order_pi_versions: [{ id: VER, order_id: ORD, submission_id: SUB, version_number: 4, status: 'pending', workbook_path: BOOK,
      revision_reason: 'Client asked', source_kind: 'edit', uploaded_by: SALES, proposal: sent() }],
    order_submissions: [{ id: SUB, status: 'approved', order_id: ORD, source_workbook_path: BOOK, client_name: 'Meridian Hotels',
      submitted_by: SALES, created_by: SALES, salesperson_id: PERSON, ...(sent().payload.commercial as object) }],
    order_submission_items: [item(A, 'Outdoor Table', 10, 30600, 4), item(B, 'Round Table', 5, 26400, 5)],
    order_submission_item_images: [], notifications: [], order_activity_log: [],
  }
})

describe('approving with new prices', () => {
  test('the database is given the new prices, Sales’ proposal stays, and both prices are recorded', async () => {
    const res = await call(approveRoute, { versionId: VER, prices: { [A]: 29000 } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.deepEqual(version().proposal, sent())
    assert.equal(applied().commercial.grand_total, 494420)
    assert.match(applied().fingerprint, /^[0-9a-f]{64}$/, 'a new print: the old one would read as an unchanged PI')
    const [event] = recorded()
    assert.deepEqual([recorded().length, event.order_id, event.actor_id], [1, ORD, OWNER])
    const kept = event.payload as PiPricesChanged
    assert.deepEqual(kept.price_changes, [{ item_id: A, name: 'Outdoor Table', from: 30600, to: 29000 }])
    assert.equal(kept.grand_total, 494420)
    assert.equal(describeOrderEvent(event as never), 'PI V4 · Outdoor Table ₹30,600 → ₹29,000')
    const events = recorded() as { payload: unknown; created_at: string }[]
    assert.deepEqual(pricesSetAtApproval({ id: VER, decided_at: '2020-01-01T00:00:00Z' }, events), kept)
    assert.equal(pricesSetAtApproval({ id: VER, decided_at: '2999-01-01T00:00:00Z' }, events), null, 'approved again later without them')
    assert.equal(pricesSetAtApproval({ id: VER, decided_at: null }, events), null, 'taken back')
  })
  test('without prices, Sales’ own proposal is approved untouched', async () => {
    assert.equal((await call(approveRoute, { versionId: VER })).status, 200)
    assert.deepEqual(db.approvals[0].p_payload, sent().payload)
    assert.equal(recorded().length, 0)
  })
  test('someone who may not approve changes nothing', async () => {
    db.may = false
    assert.equal((await call(approveRoute, { versionId: VER, prices: { [A]: 1 } })).status, 403)
    assert.equal(db.approvals.length, 0)
  })
  test('a bad price, a product of another PI, and a workbook revision are refused', async () => {
    for (const prices of [{ [A]: 0 }, { [A]: -5 }, { [A]: '29000' }, { nope: 5 }, { [VER]: 5 }, []]) {
      const res = await call(approveRoute, { versionId: VER, prices })
      assert.equal(res.status, 400, JSON.stringify(prices))
    }
    version().source_kind = 'workbook'
    assert.equal((await call(approveRoute, { versionId: VER, prices: { [A]: 5 } })).body.error, 'PRICES_NEED_EDIT_REVISION')
    assert.equal(db.approvals.length, 0)
  })
  test('when the database refuses, no price change is recorded', async () => {
    db.approveError = { code: 'P0001', message: 'ORDER_CLOSED: dispatched' }
    assert.equal((await call(approveRoute, { versionId: VER, prices: { [A]: 29000 } })).status, 409)
    assert.equal(recorded().length, 0)
  })
})

describe('what Sales is told', () => {
  test('the approval tells them itself, and the browser’s copy does not double it', async () => {
    await call(approveRoute, { versionId: VER, prices: { [A]: 29000 } })
    const sentByServer = structuredClone(db.tables.notifications)
    assert.deepEqual(sentByServer.map(n => n.user_id).sort(), [PERSON, SALES].sort())
    assert.match(String(sentByServer[0].title), /₹30,600 → ₹29,000/, 'after the prices are saved, so it can name them')
    assert.deepEqual(await tell(), sentByServer)
  })
  test('a notice that fails leaves the approval standing', async () => {
    db.tables.order_submissions[0].client_name = 5
    assert.equal((await call(approveRoute, { versionId: VER })).status, 200)
    assert.equal(db.tables.notifications.length, 0)
  })
  const tell = async () => {
    await call(notifyRoute, { event: 'pi_revision_approved', submissionId: SUB })
    return db.tables.notifications
  }
  test('old price, new price and new total, to the uploader and the salesperson', async () => {
    await call(approveRoute, { versionId: VER, prices: { [A]: 29000 } })
    const notes = await tell()
    assert.deepEqual(notes.map(n => n.user_id).sort(), [PERSON, SALES].sort())
    assert.match(String(notes[0].title), /Outdoor Table ₹30,600 → ₹29,000\. New grand total ₹4,94,420/)
  })
  test('an ordinary approval says what it always said', async () => {
    await call(approveRoute, { versionId: VER })
    const notes = await tell()
    assert.deepEqual(notes.map(n => n.user_id), [SALES])
    assert.match(String(notes[0].title), /was approved by an admin/)
  })
})
