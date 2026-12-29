/**
 * The PI column's PDF button (owner, 14 Dec 2026): while the version in force waits for Operations it offers that version
 * and the one Operations accepted, said in the app ("PI V2 · pending approval from Operations" / "PI V1 · accepted") and
 * never on the PDF; otherwise it opens the version in force at once.
 *
 * Run:
 *   npm run test:file -- "src/app/orders/?id?/orderClientPdfChoice.dom.test.tsx"
 */

import '@/lib/testing/cssModuleStub'
import { mount } from '@/lib/testing/domHarness'
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { OrderDocumentsPanel } from './OrderStatusWorkspace'
import { mainPiCard } from '@/lib/orders/orderMainPi'
import { describePiVersionHistory, type PersistedPiVersion } from '@/lib/orders/orderPiVersions'
import type { PersistedOperationsHandoff } from '@/lib/orders/operationsHandoff'

const noop = () => {}
const when = (iso: string | null) => (iso ? iso.slice(0, 10) : '—')
const base = {
  order_id: 'o1', submission_id: 's', workbook_path: 'k1', workbook_name: 'PI-551.xlsx', uploaded_by: 'sales', revision_reason: null,
  decided_by: 'admin', decision_reason: null, operations_reviewer: null, operations_decided_by: null, operations_decided_at: null, operations_reason: null,
}
const V1: PersistedPiVersion = { ...base, id: 'v1', version_number: 1, status: 'superseded', uploaded_at: '2026-12-01T00:00:00Z', decided_at: '2026-12-02T00:00:00Z', superseded_at: '2026-12-14T00:00:00Z' }
const V2: PersistedPiVersion = { ...base, id: 'v2', version_number: 2, status: 'approved', uploaded_at: '2026-12-13T00:00:00Z', decided_at: '2026-12-14T00:00:00Z', superseded_at: null }
const handoff = (over: Partial<PersistedOperationsHandoff>) => over as PersistedOperationsHandoff

function panel(live: PersistedOperationsHandoff['status'], opened: [string, boolean][]) {
  return mount(createElement(OrderDocumentsPanel, {
    mainPi: mainPiCard(describePiVersionHistory([V2, V1], new Map(), when)),
    onDownload: noop, downloading: false,
    onOpenPdf: (id: string, download: boolean) => { opened.push([id, download]) },
    handoffs: {
      live: handoff({ pi_version_id: 'v2', version_number: 2, status: live, superseded_at: null }),
      history: [handoff({ pi_version_id: 'v1', version_number: 1, status: 'accepted', superseded_at: '2026-12-14T00:00:00Z' })],
    },
  }))
}

describe('the PDF button', () => {
  test('V2 waits for Operations: PDF offers V2 (pending) and V1 (accepted), each opening its own version', () => {
    const opened: [string, boolean][] = []
    const ui = panel('awaiting', opened)
    ui.click(ui.button('PDF'))
    const items = ui.all('[role="menuitem"]').map(b => (b.textContent ?? '').trim())
    assert.deepEqual(items, ['PI V2 · pending approval from Operations', 'PI V1 · accepted'])
    ui.click(ui.button('PI V1 · accepted'))
    ui.click(ui.button('PDF'))
    ui.click(ui.button('PI V2 · pending approval from Operations'))
    assert.deepEqual(opened, [['v1', true], ['v2', true]])
    ui.unmount()
  })
  test('once Operations accepts V2 there is no choice: PDF opens V2', () => {
    const opened: [string, boolean][] = []
    const ui = panel('accepted', opened)
    ui.click(ui.button('PDF'))
    assert.equal(ui.all('[role="menuitem"]').length, 0)
    assert.deepEqual(opened, [['v2', true]])
    ui.unmount()
  })
  test('a staged V2 an admin approved, waiting for Operations: the same choice, V1 being the one in force', () => {
    const opened: [string, boolean][] = []
    const inForce: PersistedPiVersion = { ...V1, status: 'approved', superseded_at: null }
    const staged: PersistedPiVersion = { ...V2, status: 'admin_approved', operations_reviewer: 'ops' }
    const ui = mount(createElement(OrderDocumentsPanel, {
      mainPi: mainPiCard(describePiVersionHistory([staged, inForce], new Map(), when)),
      onDownload: noop, downloading: false,
      onOpenPdf: (id: string, download: boolean) => { opened.push([id, download]) },
      handoffs: { live: handoff({ pi_version_id: 'v1', version_number: 1, status: 'accepted', superseded_at: null }), history: [] },
    }))
    ui.click(ui.button('PDF'))
    assert.deepEqual(ui.all('[role="menuitem"]').map(b => (b.textContent ?? '').trim()), ['PI V2 · pending approval from Operations', 'PI V1 · accepted'])
    ui.click(ui.button('PI V2 · pending approval from Operations'))
    assert.deepEqual(opened, [['v2', true]])
    ui.unmount()
  })
})
