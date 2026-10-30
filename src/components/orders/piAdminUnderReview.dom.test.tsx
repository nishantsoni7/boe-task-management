/**
 * A PI WITH MANAGEMENT IS LOCKED FOR SALES, NOT FOR AN ADMIN — behaviour, in a DOM.
 *
 * Owner, 2026-10-30. What matters is what a person can press: an admin can put a
 * PI right without sending it back, says why where a reason is asked, and changes
 * the files; a viewer who is not an admin sees exactly the locked page, with the
 * files still opening. The database half is proven against the real migration by
 * supabase/tests/order_submission_admin_edit_under_review_pglite.mjs.
 *
 * Run: npm run test:file -- src/components/orders/piAdminUnderReview.dom.test.tsx
 */
import { mount } from '@/lib/testing/domHarness'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { act } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PiOrderDetailsSection } from './PiOrderDetailsSection'
import { PiSupportingDetails } from './PiSupportingDetails'
import type { OrderDetailsRow } from '@/lib/orders/salesOrderDetails'
import type { PersistedDocumentSubmission } from '@/lib/orders/orderDocumentSubmissions'

const PO_PATH = 'pi-documents/pi/set-1/client_po/po.pdf'
const PLAN_PATH = 'pi-documents/pi/set-1/design_files/plan.pdf'

const SET = {
  id: 'set-1', stage: 'initial', status: 'pending_admin', order_id: null, pi_submission_id: 'pi',
  submitted_at: '2026-10-30T05:00:00Z', operations_reviewer: null,
  files: [
    { id: 'f1', category: 'client_po', storage_path: PO_PATH, file_name: 'PO.pdf', mime_type: 'application/pdf', size_bytes: 10 },
    { id: 'f2', category: 'design_files', storage_path: PLAN_PATH, file_name: 'Plan.pdf', mime_type: 'application/pdf', size_bytes: 10 },
  ],
} as unknown as PersistedDocumentSubmission

/** A client that answers reads with `rows` and records what is written. */
function fakeClient(rows: unknown[], over: { rpcError?: string; uploadError?: string } = {}) {
  const rpcs: { name: string; args: Record<string, unknown> }[] = []
  const uploads: string[] = []
  const query = () => {
    const q = {
      select: () => q, eq: () => q, order: () => q, limit: () => q,
      maybeSingle: async () => ({ data: { order_highlight_remark: null, sample_type: null }, error: null }),
      then: (done: (value: unknown) => unknown) => Promise.resolve(done({ data: rows, error: null })),
    }
    return q
  }
  const client = {
    from: query,
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args })
      return over.rpcError
        ? { data: null, error: { message: over.rpcError } }
        : { data: { row_version: 2 }, error: null }
    },
    storage: {
      from: () => ({
        upload: async (path: string) => {
          uploads.push(path)
          return over.uploadError ? { data: null, error: { message: over.uploadError } } : { data: {}, error: null }
        },
        createSignedUrl: async () => ({ data: { signedUrl: 'https://files.test/x' }, error: null }),
      }),
    },
  }
  return { client: client as unknown as SupabaseClient, rpcs, uploads }
}

let ui: ReturnType<typeof mount> | null = null
afterEach(() => { ui?.unmount(); ui = null })

const ROW = {
  status: 'submitted', order_confirmation_date: '2026-10-20', due_date: '2026-12-10',
  fabric_responsibility: 'boe', middleman_commission: 'no', billing_percentage: 100,
  lead_source: 'website', salesperson_id: null, internal_details_confirmed_at: '2026-10-30T05:00:00Z',
} as unknown as OrderDetailsRow

function details(over: Partial<Parameters<typeof PiOrderDetailsSection>[0]> = {}, client = fakeClient([])) {
  ui = mount(createElement(PiOrderDetailsSection, {
    supabase: client.client, submissionId: 'pi', row: ROW, rowVersion: 1, canEdit: true, requireReason: true,
    salesDetailsAvailable: true, people: [{ id: 'u1', name: 'Ashok' }], grandTotal: 1000, fabricCost: 0,
    focus: null, onSaved: () => {}, ...over,
  }))
  return { ui, ...client }
}

/** Change a date the way a person does. */
function moveDueDate(view: ReturnType<typeof mount>) {
  view.type(view.one<HTMLInputElement>('#od-due_date'), '2026-12-20')
}

describe('Internal order details, for an admin on a PI with management', () => {
  test('Edit details is a real button, and the form asks a reason', () => {
    const { ui } = details()
    const edit = ui.button('Edit details')
    assert.equal(edit.disabled, false)
    ui.click(edit)
    assert.ok(ui.one('#od-reason'))
    assert.match(ui.text(), /Reason for this change/)
  })

  test('nothing is sent until a reason is given, and the form says so', async () => {
    const { ui, rpcs } = details()
    ui.click(ui.button('Edit details'))
    moveDueDate(ui)
    ui.click(ui.button('Save details'))
    await ui.settle()
    assert.equal(rpcs.length, 0)
    assert.match(ui.text(), /Say why this is being changed\./)
  })

  test('with a reason, it reaches the door', async () => {
    const { ui, rpcs } = details()
    ui.click(ui.button('Edit details'))
    moveDueDate(ui)
    ui.type(ui.one<HTMLTextAreaElement>('#od-reason'), '  Client moved the date  ')
    ui.click(ui.button('Save details'))
    await ui.settle()
    assert.deepEqual(rpcs.map(r => r.name), ['save_order_submission_internal_details'])
    assert.equal(rpcs[0]?.args.p_reason, 'Client moved the date')
    assert.equal(rpcs[0]?.args.p_confirm, false)
  })

  test('saving with nothing changed asks for no reason and sends nothing', async () => {
    const { ui, rpcs } = details()
    ui.click(ui.button('Edit details'))
    ui.click(ui.button('Save details'))
    await ui.settle()
    assert.equal(rpcs.length, 0)
    assert.equal(ui.all('#od-reason').length, 0, 'the form closed')
  })

  test('the billing percentage is changed in the form, where a reason is asked', () => {
    const { ui } = details()
    assert.equal(ui.all('#od-billing_percentage').length, 0, 'no inline control beside the read view')
    ui.click(ui.button('Edit details'))
    assert.ok(ui.one('#od-billing_percentage'))
  })

  test('it does not promise that a change clears Sales\' confirmation', () => {
    const { ui } = details()
    assert.doesNotMatch(ui.text(), /A change clears the confirmation/)
  })
})

describe('Internal order details, for everybody else', () => {
  test('locked: the same muted control, no form', () => {
    const { ui } = details({ canEdit: false, locked: true, requireReason: false })
    const edit = ui.button('Edit details')
    assert.equal(edit.disabled, true)
    assert.equal(edit.title, 'Locked while this PI is with management.')
  })

  test('the owner on a draft is asked no reason, and keeps the inline billing control', () => {
    const { ui } = details({ requireReason: false, row: { ...ROW, status: 'draft' } as OrderDetailsRow })
    assert.ok(ui.one('#od-billing_percentage'))
    assert.match(ui.text(), /A change clears the confirmation/)
    ui.click(ui.button('Edit details'))
    assert.equal(ui.all('#od-reason').length, 0)
  })
})

function supporting(over: { canAmend: boolean; rows?: unknown[]; rpcError?: string; uploadError?: string }) {
  const fake = fakeClient(over.rows ?? [SET], { rpcError: over.rpcError, uploadError: over.uploadError })
  let saved = 0
  ui = mount(createElement(PiSupportingDetails, {
    supabase: fake.client, submissionId: '11111111-1111-1111-1111-111111111111', rowVersion: 1,
    canEditFiles: false, canEditHighlight: false, locked: true, canAmend: over.canAmend,
    submittedAt: '2026-10-30T05:00:00Z', onSaved: () => { saved += 1 }, onHighlightRead: () => {},
    supporting: { stagedReadable: true } as Parameters<typeof PiSupportingDetails>[0]['supporting'],
  }))
  return { ui, ...fake, saved: () => saved }
}

async function choose(view: ReturnType<typeof mount>, category: 'Client PO' | 'Design Files', files: File[]) {
  const input = view.one<HTMLInputElement>(`input[aria-label^="Add ${category}"]`)
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => { input.dispatchEvent(new window.Event('change', { bubbles: true })) })
  await view.settle()
}

describe('the Client PO and Design Files, for an admin', () => {
  test('each file has Remove and each column has Add', async () => {
    const { ui } = supporting({ canAmend: true })
    await ui.settle()
    assert.equal(ui.all('.pi-attach-remove').length, 2)
    assert.equal(ui.all('input[type="file"]').length, 2)
    assert.match(ui.text(), /Add another/)
  })

  test('Add uploads under a new id and sends the whole set, naming the one on show', async () => {
    const { ui, rpcs, uploads, saved } = supporting({ canAmend: true })
    await ui.settle()
    await choose(ui, 'Client PO', [new File(['x'], 'Revised PO.pdf', { type: 'application/pdf' })])
    assert.equal(uploads.length, 1)
    assert.match(uploads[0] ?? '', /^pi-documents\/11111111-1111-1111-1111-111111111111\/[0-9a-f-]{36}\/client_po\/[0-9a-f-]{36}\.pdf$/)
    assert.equal(rpcs.length, 1)
    const { name, args } = rpcs[0]!
    assert.equal(name, 'amend_order_submission_documents')
    assert.equal(args.p_replaces, 'set-1')
    assert.ok(uploads[0]?.includes(String(args.p_document_submission_id)), 'the upload sits under the id sent')
    assert.deepEqual(args.p_files, [
      { path: PO_PATH, file_name: 'PO.pdf' },
      { path: PLAN_PATH, file_name: 'Plan.pdf' },
      { path: uploads[0], file_name: 'Revised PO.pdf' },
    ])
    assert.equal(saved(), 1, 'the page re-reads, so the trail above it is current')
  })

  test('Remove sends what is left', async () => {
    const { ui, rpcs } = supporting({ canAmend: true })
    await ui.settle()
    ui.click(ui.one('[aria-label="Remove PO.pdf"]'))
    await ui.settle()
    assert.deepEqual(rpcs[0]?.args.p_files, [{ path: PLAN_PATH, file_name: 'Plan.pdf' }])
    assert.ok(rpcs[0]?.args.p_document_submission_id)
  })

  test('removing the last file sends an empty set and no id', async () => {
    const only = { ...SET, files: SET.files?.slice(0, 1) }
    const { ui, rpcs } = supporting({ canAmend: true, rows: [only] })
    await ui.settle()
    ui.click(ui.one('[aria-label="Remove PO.pdf"]'))
    await ui.settle()
    assert.deepEqual(rpcs[0]?.args.p_files, [])
    assert.equal(rpcs[0]?.args.p_document_submission_id, null)
  })

  test('a PI sent with no files can be given one', async () => {
    const { ui, rpcs } = supporting({ canAmend: true, rows: [] })
    await ui.settle()
    await choose(ui, 'Design Files', [new File(['x'], 'Plan.png', { type: 'image/png' })])
    assert.equal(rpcs[0]?.args.p_replaces, null)
  })

  test('a file of the wrong type is refused in the column, before anything is sent', async () => {
    const { ui, rpcs, uploads } = supporting({ canAmend: true })
    await ui.settle()
    await choose(ui, 'Client PO', [new File(['x'], 'notes.txt', { type: 'text/plain' })])
    assert.equal(uploads.length + rpcs.length, 0)
    assert.equal(ui.all('[aria-label="Client PO"] [role="alert"]').length, 1)
  })

  test('a failed upload changes nothing and says which file', async () => {
    const { ui, rpcs } = supporting({ canAmend: true, uploadError: 'denied' })
    await ui.settle()
    await choose(ui, 'Client PO', [new File(['x'], 'Revised PO.pdf', { type: 'application/pdf' })])
    assert.equal(rpcs.length, 0)
    assert.match(ui.one('[role="alert"]').textContent ?? '', /Revised PO\.pdf could not be uploaded\. Nothing was changed\./)
  })

  test('a screen that fell behind is told in words, and nothing else moves', async () => {
    const { ui, saved } = supporting({
      canAmend: true,
      rpcError: 'ORDER_DOCUMENT_STALE: these files changed while you were looking at them. Refresh and try again.',
    })
    await ui.settle()
    ui.click(ui.one('[aria-label="Remove PO.pdf"]'))
    await ui.settle()
    assert.match(ui.one('[role="alert"]').textContent ?? '', /^these files changed while you were looking at them/)
    assert.equal(saved(), 0)
  })

  test('the highlight and the sample choice are editable', async () => {
    const { ui } = supporting({ canAmend: true })
    await ui.settle()
    assert.ok(ui.one('#pi-highlight-remark'))
    assert.ok(ui.all('select').length >= 1)
  })
})

describe('the same section, locked', () => {
  test('nothing is offered to add, remove or type, and the files still open', async () => {
    const { ui } = supporting({ canAmend: false })
    await ui.settle()
    assert.equal(ui.all('input[type="file"]').length, 0)
    assert.equal(ui.all('.pi-attach-remove').length, 0)
    assert.equal(ui.all('textarea').length, 0)
    assert.equal(ui.all('select').length, 0)
    assert.equal(ui.all('.pi-attach-name').length, 2)
  })
})
