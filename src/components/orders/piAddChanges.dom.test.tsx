/**
 * ADDING CHANGES TO A REVISED PI THAT STILL WAITS (20271088000000), on screen:
 * the editor opens on the waiting version's changes, sends the new version as
 * its replacement, and the Order says what passing it does to the version
 * Operations has not answered.
 *
 * Run:
 *   npm run test:file -- src/components/orders/piAddChanges.dom.test.tsx
 */

import { mount } from '@/lib/testing/domHarness'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import type { SupabaseClient } from '@supabase/supabase-js'
import { buildEditProposal, initialEditState, priceEdit, type PiContent } from '@/lib/orders/piEdit'
import { describePiVersionHistory, type PersistedPiVersion } from '@/lib/orders/orderPiVersions'
import { mainPiCard } from '@/lib/orders/orderMainPi'
import type { PersistedOperationsHandoff } from '@/lib/orders/operationsHandoff'
import { OrderDocumentsPanel } from '@/app/orders/[id]/OrderStatusWorkspace'
import { PiEditor } from './PiEditor'
import { piHistoryCards, type PiVersionRow } from './PiVersionsPanel'

const LINE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const inForce: PiContent = {
  submission: { status: 'approved', client_name: 'Kalyan', client_city: 'Jodhpur', contact_number: '9000000001', creation_date: '2026-12-01',
    bill_to_name: 'Kalyan', billing_address: 'A', ship_to_name: 'Kalyan', shipping_address: 'A', order_confirmation_date: '2026-12-01', due_date: '2027-02-01',
     gross_product_amount: 1000, discount_amount: 0, subtotal_after_discount: 1000,
    total_before_gst: 1000, gst_amount: 180, grand_total: 1180, fabric_responsibility: 'boe' },
  items: [{ id: LINE, source_row: 32, item_sequence: 'BE0001', source_product_code: null, product_name: 'Outdoor Table', quantity: 1, dimensions: null,
    material: 'Marble', customization: null, cost_per_piece: 1000, total_amount: 1000, sort_order: 0 }],
  images: [],
}
const v5State = initialEditState(inForce)
v5State.items[0].customization = 'Umbrella hole'
const waiting = { id: 'v5', version: 5, reason: 'The tabletop needs a hole.', proposal: buildEditProposal({
  current: inForce, state: v5State, priced: priceEdit(inForce, v5State), baseVersionId: 'v4', newId: () => LINE, fingerprint: () => 'fp' }) }

const tables: string[] = []
const answer = (data: unknown) => { const q: object = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: (v: unknown) => void) => ok({ data, error: null }) : () => q) }); return q }
const supabase = {
  from: (t: string) => { tables.push(t); return answer(t === 'order_submissions' ? inForce.submission : t === 'order_submission_items' ? inForce.items
    : t === 'order_pi_edit_drafts' ? { edit: initialEditState(inForce), reason: 'old draft', updated_at: '2026-12-01' } : []) },
  rpc: () => answer(null),
} as unknown as SupabaseClient

// next/link reads `self`, which this DOM does not define.
Object.assign(globalThis, { self: globalThis.window })
const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch; tables.length = 0 })

async function open(savesStraight: boolean) {
  const sent: Record<string, unknown>[] = []
  const done: string[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url === '/api/orders/pi-edits') sent.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify({ ok: true, auto_approved: savesStraight }), { status: 200 })
  }) as typeof fetch
  const ui = mount(createElement(AppRouterContext.Provider, { value: { push() {}, replace() {}, prefetch() {} } as unknown as AppRouterInstance },
    createElement(PiEditor, { supabase, mode: 'propose', submissionId: 's', orderId: 'o', backHref: '/orders/o', context: 'Order 0551', waiting, savesStraight,
      onDone: (o: string) => { done.push(o) },
      attachments: { designFiles: '', clientPo: '', uploadDocumentsHref: null, uploadWorkbookHref: null, note: null } })))
  await ui.settle(); await ui.settle()
  return { ui, sent, done }
}
const area = (ui: ReturnType<typeof mount>, value: string) => {
  const el = ui.all<HTMLTextAreaElement | HTMLInputElement>('textarea, input').find(e => e.value === value)
  assert.ok(el, `nothing holds "${value}"`)
  return el
}

describe('Add changes to V5', () => {
  test('Sales: V5 is filled in, an old unsent draft is not offered, and the new version replaces V5', async () => {
    const { ui, sent, done } = await open(false)
    assert.ok(!tables.includes('order_pi_edit_drafts'))
    assert.ok(!ui.text().includes('Continue them') && !ui.text().includes('Save and continue later'))
    assert.ok(ui.text().includes('Nothing added to V5 yet'))
    assert.equal(ui.button('Review changes').disabled, true)
    ui.type(area(ui, 'Umbrella hole'), 'Umbrella hole, 50 mm')
    ui.type(area(ui, 'The tabletop needs a hole.'), 'The tabletop needs a hole of 50 mm.')
    ui.click(ui.button('Review changes'))
    ui.click(ui.button('Submit for approval'))
    await ui.settle(); await ui.settle()
    assert.equal(sent.length, 1)
    assert.equal(sent[0].replacesVersionId, 'v5')
    assert.equal(sent[0].reason, 'The tabletop needs a hole of 50 mm.')
    assert.deepEqual(done, ['proposed'])
    ui.unmount()
  })
  test('an approver is told the saved version goes straight to Operations', async () => {
    const { ui } = await open(true)
    ui.type(area(ui, 'Umbrella hole'), 'Two holes')
    ui.click(ui.button('Review changes'))
    assert.ok(ui.button('Save and send to Operations'))
    ui.unmount()
  })
})

const row = (over: Partial<PersistedPiVersion>): PersistedPiVersion => ({ id: 'v4', order_id: 'o', submission_id: 's', version_number: 4, status: 'approved',
  workbook_path: null, workbook_name: null, uploaded_by: null, uploaded_at: '2026-12-25', revision_reason: 'r', decided_by: 'a', decided_at: '2026-12-25',
  decision_reason: null, superseded_at: null, source_kind: 'edit', ...over })

describe('what the Order says', () => {
  const box = (status: string) => {
    const ui = mount(createElement(OrderDocumentsPanel, {
      mainPi: mainPiCard(describePiVersionHistory([row({ id: 'v5', version_number: 5, status: 'pending', decided_by: null, decided_at: null }), row({})], new Map(), d => d ?? '')),
      onDownload: () => {}, onHistory: () => {}, onOpenPdf: () => {}, downloading: false,
      handoffs: { live: { pi_version_id: 'v4', version_number: 4, status, superseded_at: null } as PersistedOperationsHandoff, history: [] },
    }))
    const t = ui.text(); ui.unmount(); return t
  }
  test('V4 unanswered: V5 says both sets of changes go together; V4 accepted: nothing extra', () => {
    assert.match(box('awaiting'), /Operations has not answered V4 yet\. Passing V5 closes V4: Operations then reviews V5 only, with the changes of V4 included\./)
    assert.doesNotMatch(box('accepted'), /Passing V5 closes/)
  })
  test('PI history says V5 was merged, not rejected', () => {
    const v = { ...row({ id: 'v5', version_number: 5, status: 'rejected', decision_reason: 'Merged into PI V6' }), operations_reason: null, proposal: null } as unknown as PiVersionRow
    const [card] = piHistoryCards([v], {})
    assert.deepEqual([card.statusLabel, card.merged, card.rejection], ['Merged into V6', true, null])
  })
})
