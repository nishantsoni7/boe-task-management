/**
 * Order document submissions (20270112000000), rendered: the Files row and the
 * separation between what is CURRENT (the row) and what is only PROPOSED (the
 * lines above it, drawn only when something is pending or rejected).
 *
 * Run:
 *   npx tsx --test "src/app/orders/**\/orderDocumentSubmissions.render.test.tsx"
 */

import '@/lib/testing/cssModuleStub'
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ProductPicturesState } from '@/lib/orders/productPictures'
import { OrderDocumentsPanel } from './OrderStatusWorkspace'
import { SubmissionHistoryList, uploadAvailability } from './OrderDocumentSubmissions'
import { mainPiCard } from '@/lib/orders/orderMainPi'
import { describePiVersionHistory, type PersistedPiVersion } from '@/lib/orders/orderPiVersions'
import { orderInternalDetailRows } from '@/lib/orders/orderInternalDetailsView'
import {
  documentChanges,
  supportingRow,
  type DocumentViewer,
  type PersistedDocumentSubmission,
} from '@/lib/orders/orderDocumentSubmissions'

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ')
const noop = () => {}
const when = (iso: string | null) => (iso ? iso.slice(0, 10) : '—')
const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8').replace(/\r\n/g, '\n')

const sub = (over: Partial<PersistedDocumentSubmission>): PersistedDocumentSubmission => ({
  id: 's1', stage: 'amendment', order_id: 'o1', pi_submission_id: null, includes_design_files: false, includes_client_po: true, design_mode: null, note: null,
  status: 'pending_admin', snapshot_sha256: 'a'.repeat(64), file_count: 1, resubmission_of: null,
  submitted_by: 'sales', submitted_at: '2026-09-20T10:00:00Z',
  admin_decided_by: null, admin_decided_at: null, admin_reason: null,
  operations_reviewer: null, operations_decided_by: null, operations_decided_at: null, operations_reason: null,
  files: [{ id: 'f1', category: 'client_po', storage_path: 'order-documents/o1/s1/client_po/x.pdf', file_name: 'PO-771.pdf', mime_type: 'application/pdf', size_bytes: 2048 }],
  ...over,
})
const viewer = (over: Partial<DocumentViewer> = {}): DocumentViewer =>
  ({ viewerId: 'sales', isAdmin: false, canSubmit: true, viewingAs: false, ...over })
const NAMES = new Map([['sales', 'Asha'], ['ops', 'Ravi'], ['admin', 'Nishant']])
const api = (rows: PersistedDocumentSubmission[]) => ({ rows, state: 'ready' as const, names: NAMES })
const nameOf = (id: string | null) => (id ? NAMES.get(id) ?? null : null)

const V1: PersistedPiVersion = {
  id: 'v1', order_id: 'o1', submission_id: 's', version_number: 1, status: 'approved',
  workbook_path: 'k1', workbook_name: 'PI-771.xlsx', uploaded_by: 'sales', uploaded_at: '2026-09-01T00:00:00Z',
  revision_reason: null, decided_by: 'admin', decided_at: '2026-09-02T00:00:00Z', decision_reason: null, superseded_at: null,
  operations_reviewer: null, operations_decided_by: null, operations_decided_at: null, operations_reason: null,
}

/** The whole row, as the page composes it, for one viewer and one set of rows. */
const card = (rows: PersistedDocumentSubmission[], v = viewer(), over: Partial<React.ComponentProps<typeof OrderDocumentsPanel>> & { state?: ProductPicturesState } = {}) => {
  const { state = { kind: 'ready', available: 2, unavailable: 0 }, ...props } = over
  return renderToStaticMarkup(
    <OrderDocumentsPanel
      mainPi={mainPiCard(describePiVersionHistory([V1], NAMES, when))}
      onDownload={noop} onOpenPdf={noop} downloading={false}
      supporting={{ design: supportingRow(api(rows), 'design_files', null), clientPo: supportingRow(api(rows), 'client_po', null) }}
      changes={documentChanges(rows, v, nameOf, when)}
      onReviewChange={noop} onResubmitChange={noop} onOpenFile={noop} onDownloadFile={noop}
      pictures={{ state, onView: noop, onDownloadAll: noop, downloading: false, message: null }}
      {...props}
    />,
  )
}
/** Only the row of CURRENT files. */
const rowsOf = (html: string) => text(html.slice(html.indexOf('class="fileRow"')))
/** Only what waits for a decision, above it. */
const changesOf = (html: string) => text(html.slice(0, html.lastIndexOf('<', html.indexOf('class="fileRow"'))))

describe('the Files row', () => {
  const accepted = sub({ id: 'a', status: 'accepted', admin_decided_by: 'admin', admin_decided_at: '2026-09-21T00:00:00Z', operations_decided_by: 'ops', operations_decided_at: '2026-09-22T00:00:00Z' })

  test('one row: the PI downloads, Pictures, Design files, Client PO, each a labelled group', () => {
    const html = card([accepted])
    assert.ok(html.includes('id="documents"'), 'the anchor the queue links to')
    assert.match(rowsOf(html), /PI V1 Excel PDF Pictures \(2\) View ZIP Design files None yet Client PO PO-771\.pdf/)
    for (const name of ['Download', 'Design files', 'Client PO']) assert.ok(html.includes(`aria-label="${name}"`), name)
    assert.equal(/PI history|Edit PI|Uploaded|Approved|Current/.test(rowsOf(html)), false, 'the versions and dates are said elsewhere')
  })

  test('Edit PI is in the page header, once, with its reason when it is held', () => {
    const page = readFileSync('src/app/orders/[id]/page.tsx', 'utf8')
    assert.ok(page.includes('onEdit: () => { setPiNotice(null); router.push(editPiPageHref(order.id)) }'), 'it opens the Edit PI page')
    assert.ok(page.includes("label: addToVersion !== null ? ADD_CHANGES_LABEL(addToVersion) : 'Edit PI'"), 'while an in-app revision waits it adds to that one (20271088000000)')
    assert.ok(page.includes('blockedNote: piRevisionOpen && addToVersion === null ? EDIT_PI_BLOCKED_NOTE : null'), 'and is held, with the reason, while any other revision is open')
    const header = page.slice(page.indexOf('<div className="order-command-actions">'), page.indexOf('actions.secondary.filter'))
    assert.match(header, /editPiAction && \(\s*<button[\s\S]*?disabled=\{!!editPiAction\.blockedNote\}[\s\S]*?\{editPiAction\.label\}\s*<\/button>/)
    assert.equal((page.match(/\{editPiAction\.label\}/g) ?? []).length, 1, 'one Edit PI on the page')
  })

  test('Excel is the workbook Sales uploaded; a PI edited in the app has none', () => {
    assert.match(card([accepted]), /title="Download original Excel: PI-771\.xlsx"/)
    const edited = card([accepted], viewer(), { mainPi: mainPiCard(describePiVersionHistory([{ ...V1, source_kind: 'edit', workbook_path: null, workbook_name: null }], NAMES, when)) })
    assert.ok(!text(edited).includes('Excel') && text(edited).includes('PDF'))
  })

  test('a file\'s name opens it and the icon saves it; the rest are behind "N more"', () => {
    const html = card([accepted])
    assert.match(html, /<button type="button"[^>]*title="View PO-771\.pdf"/)
    assert.match(html, /<button type="button"[^>]*aria-label="Download PO-771\.pdf"/)
    assert.equal(/<a |href=|order-documents\//.test(html), false, 'no URL or storage key reaches the markup')
    const three = sub({ ...accepted, files: [1, 2, 3].map(n => ({ ...accepted.files![0], id: `f${n}`, file_name: `PO-${n}.pdf` })) })
    assert.match(card([three]), /<details><summary>2 more<\/summary>/)
  })

  test('nothing waiting: nothing above the row', () => assert.equal(changesOf(card([accepted])).trim(), ''))

  test('a missing file is "None yet", and the recorded confirmation is not drawn', () => {
    const html = card([], viewer(), { supporting: { design: supportingRow(api([]), 'design_files', null), clientPo: supportingRow(api([]), 'client_po', 'Not provided — Asha confirmed sending the PI without a client PO.') } })
    assert.equal(rowsOf(html).split('None yet').length - 1, 2)
    assert.equal(/Not provided|confirmed sending/.test(rowsOf(html)), false)
  })

  test('the PI\'s pictures are never among the Design files', () => {
    const html = card([accepted])
    const design = text(html.slice(html.indexOf('aria-label="Design files"'), html.indexOf('aria-label="Client PO"')))
    assert.equal(/picture|View|ZIP/i.test(design), false)
  })

  test('the picture states cannot be confused, and only a usable set offers View and ZIP', () => {
    const state = (s: ProductPicturesState) => rowsOf(card([accepted], viewer(), { state: s }))
    assert.ok(state({ kind: 'loading' }).includes('Loading pictures'))
    assert.ok(state({ kind: 'unreadable' }).includes('could not be read'))
    assert.ok(state({ kind: 'none' }).includes('No product pictures on this PI.'))
    assert.ok(state({ kind: 'missing', recorded: 16 }).includes('16 pictures recorded, but the files are no longer in storage.'))
    assert.ok(state({ kind: 'ready', available: 12, unavailable: 4 }).includes('12 of 16 pictures available'))
    for (const s of [{ kind: 'loading' }, { kind: 'unreadable' }, { kind: 'none' }, { kind: 'missing', recorded: 3 }] as ProductPicturesState[]) {
      assert.equal(/ZIP|View/.test(state(s)), false, s.kind)
    }
  })

  test('no upload control on the row, for anybody', () => {
    for (const v of [viewer(), viewer({ canSubmit: false })]) assert.equal(/Update documents|Upload/.test(text(card([accepted], v))), false)
  })
})

describe('proposed is never drawn as current', () => {
  test('a pending upload is only above the row, with its stage', () => {
    const html = card([sub({ status: 'pending_admin' })])
    assert.ok(rowsOf(html).includes('Client PO None yet'))
    assert.equal(rowsOf(html).includes('PO-771.pdf'), false, 'the proposed file is not a current one')
    const c = changesOf(html)
    for (const s of ['New Client PO', 'Waiting for Admin', 'Would be the first client PO (1 file)', 'PO-771.pdf']) assert.ok(c.includes(s), s)
  })

  test('awaiting Operations says so and is still not current', () => {
    const html = card([sub({ status: 'awaiting_operations', admin_decided_by: 'admin', admin_decided_at: '2026-09-21T00:00:00Z', operations_reviewer: 'ops' })])
    assert.ok(changesOf(html).includes('Waiting for Operations'))
    assert.ok(rowsOf(html).includes('Client PO None yet'))
  })

  test('the accepted file stays current and usable while a newer proposal is reviewed', () => {
    const accepted = sub({ id: 'a', status: 'accepted', admin_decided_at: 't', operations_decided_at: '2026-09-22T00:00:00Z' })
    const pending = sub({ id: 'p', status: 'pending_admin', files: [{ id: 'f2', category: 'client_po', storage_path: 'k', file_name: 'PO-772.pdf', mime_type: 'application/pdf', size_bytes: 10 }] })
    const html = card([pending, accepted])
    assert.ok(rowsOf(html).includes('PO-771.pdf') && !rowsOf(html).includes('PO-772.pdf'))
    assert.ok(changesOf(html).includes('PO-772.pdf') && changesOf(html).includes('Would replace the current client PO with 1 file'))
  })

  test('a submission covering both categories is ONE entry, not one per category', () => {
    const both = sub({ includes_design_files: true, design_mode: 'replace', files: [
      { id: 'd', category: 'design_files', storage_path: 'k1', file_name: 'front.png', mime_type: 'image/png', size_bytes: 10 },
      { id: 'p', category: 'client_po', storage_path: 'k2', file_name: 'PO.pdf', mime_type: 'application/pdf', size_bytes: 10 },
    ] })
    const c = changesOf(card([both]))
    assert.equal((c.match(/New Design Files \+ Client PO/g) ?? []).length, 1)
  })
})

describe('who is offered what', () => {
  const pending = sub({ status: 'pending_admin' })
  const awaiting = sub({ status: 'awaiting_operations', admin_decided_at: 't', operations_reviewer: 'ops' })

  test('Admin gets Review files on a submission awaiting Admin; Sales does not', () => {
    assert.equal(changesOf(card([pending])).includes('Review files'), false, 'not for Sales')
    assert.ok(changesOf(card([pending], viewer({ viewerId: 'admin', isAdmin: true }))).includes('Review files'))
    assert.ok(changesOf(card([pending], viewer({ viewerId: 'admin', isAdmin: true }))).includes('Waiting for you'))
    assert.equal(changesOf(card([pending], viewer({ viewerId: 'admin', isAdmin: true, viewingAs: true }))).includes('Review files'), false, 'never under View As')
  })

  test('only the assigned Operations reviewer gets Review files at the Operations stage', () => {
    assert.ok(changesOf(card([awaiting], viewer({ viewerId: 'ops' }))).includes('Review files'))
    assert.equal(changesOf(card([awaiting], viewer({ viewerId: 'admin', isAdmin: true }))).includes('Review files'), false, 'an admin is not the reviewer')
    // Sales sees where it stands, headed as changes — not as their action.
    const s = changesOf(card([awaiting]))
    assert.ok(s.includes('Waiting for Operations') && !s.includes('Waiting for you'))
  })

  test('a rejection shows its reason and Correct and resubmit to Sales', () => {
    const t = changesOf(card([sub({ status: 'rejected_operations', admin_decided_at: 't', operations_decided_by: 'ops', operations_decided_at: '2026-09-22T00:00:00Z', operations_reason: 'Wrong revision of the PO' })]))
    assert.ok(t.includes('Rejected by Operations'))
    assert.ok(t.includes('Reason: Wrong revision of the PO — Ravi (Operations), 2026-09-22'))
    assert.ok(t.includes('Correct and resubmit'))
  })

  test('a rejection is not shown to an unrelated reader, and a corrected one is gone', () => {
    const rejected = sub({ id: 'r', status: 'rejected_admin', admin_decided_by: 'admin', admin_decided_at: 't', admin_reason: 'unsigned' })
    assert.equal(card([rejected], viewer({ viewerId: 'ops' })).includes('class="wait"'), false)
    const corrected = sub({ id: 'c', status: 'pending_admin', resubmission_of: 'r' })
    assert.equal(changesOf(card([corrected, rejected])).includes('unsigned'), false)
  })

  test('documents sent with the PI are ON FILE at once — not a "document change" (owner, 2026-10-19)', () => {
    const initial = sub({ stage: 'initial', pi_submission_id: 'pi', status: 'awaiting_operations', operations_reviewer: 'ops', admin_decided_at: 't', includes_design_files: true, includes_client_po: true, design_mode: 'add',
      files: [
        { id: 'f', category: 'design_files', storage_path: 'k', file_name: 'drawing.pdf', mime_type: 'application/pdf', size_bytes: 10 },
        { id: 'g', category: 'client_po', storage_path: 'k2', file_name: 'Vitazzio PO.pdf', mime_type: 'application/pdf', size_bytes: 10 },
      ] })
    for (const v of [viewer(), viewer({ viewerId: 'ops' }), viewer({ viewerId: 'admin', isAdmin: true })]) {
      const html = card([initial], v)
      assert.equal(html.includes('class="wait"'), false, 'no changes panel for the starting documents')
      const rows = rowsOf(html)
      assert.ok(rows.includes('drawing.pdf') && rows.includes('Vitazzio PO.pdf'), 'each file in its own row')
      assert.equal(/None yet/.test(rows), false, 'never "none" beside files that were sent')
    }
    // A rejected initial set (PI returned) is not drawn as a change either.
    assert.equal(card([sub({ stage: 'initial', status: 'rejected_operations', operations_reason: 'x' })], viewer({ viewerId: 'admin', isAdmin: true })).includes('class="wait"'), false)
    // An accepted amendment still wins over the starting set.
    const replaced = sub({ id: 'a', status: 'accepted', admin_decided_at: 't', operations_decided_at: '2026-09-22T00:00:00Z' })
    assert.ok(rowsOf(card([initial, replaced])).includes('PO-771.pdf'))
  })
})

describe('Internal order details (owner, 2026-10-19)', () => {
  test('Internal order details lists every value Sales filled, with commission kept restricted', () => {
    const rows = orderInternalDetailRows({
      fabric_responsibility: 'boe', billing_percentage: '65', billing_terms: null, payment_terms: '50% advance',
      middleman_commission: 'yes', middleman_recipient: 'Ramesh', middleman_commission_basis: 'amount',
      middleman_commission_amount: '50000', commission_restricted: false,
    })
    // The four rows the owner asked for (2026-10-26), in that order; payment terms follow when stated.
    // The Order page draws them under Terms (orderTermRows), with payment terms in the Payment card.
    const labels = ['Fabric responsibility', 'Bill / cash percentage', 'Middleman commission', 'Middleman name', 'Payment terms']
    assert.deepEqual(rows.map(x => x.label), labels, 'billing terms are absent when the PI states none')
    const byKey = (k: string) => rows.find(x => x.key === k)?.value
    assert.equal(byKey('middleman_commission'), '₹50,000.00')
    assert.equal(byKey('middleman_name'), 'Ramesh')
    assert.equal(byKey('billing_percentage'), 'Bill 65% · Cash 35%')
    assert.equal(byKey('payment_terms'), '50% advance')

    const restricted = orderInternalDetailRows({ middleman_commission: 'yes', commission_restricted: true })
    const r = restricted.find(x => x.key === 'middleman_commission')
    assert.ok(r?.value === 'Restricted' && r.muted, 'never a value, never a false "No"')
    assert.equal(restricted.find(x => x.key === 'middleman_name')?.value, 'Restricted')
  })

  test('the page reads the commission in the existing load group, through the reader rule', () => {
    const page = readFileSync('src/app/orders/[id]/page.tsx', 'utf8')
    const loader = page.slice(page.indexOf('const loadPiHandoff'), page.indexOf('const reloadActivity'))
    const group = loader.slice(loader.indexOf('await Promise.all(['), loader.indexOf('])', loader.indexOf('handoffsQuery(),')))
    assert.ok(group.includes(".from('order_submission_middleman_commissions')"))
    assert.ok(group.includes("supabase.rpc('can_read_order_submission_commission', { p_submission_id: submissionId })"))
    assert.ok(loader.includes('commissionReadable.data === true'), 'fails closed')
  })
})

describe('the permanent trail and the upload menu', () => {
  test('the history keeps every submission with who decided, when and why', () => {
    const rejected = sub({ id: 'r', status: 'rejected_admin', admin_decided_by: 'admin', admin_decided_at: '2026-09-21T00:00:00Z', admin_reason: 'PO number mismatch' })
    const accepted = sub({ id: 'a', status: 'accepted', admin_decided_by: 'admin', admin_decided_at: '2026-09-22T00:00:00Z', operations_decided_by: 'ops', operations_decided_at: '2026-09-23T00:00:00Z' })
    const t = text(renderToStaticMarkup(<SubmissionHistoryList api={api([rejected, accepted])} formatWhen={when} onOpenFile={noop} />))
    assert.ok(t.includes('Admin: rejected by Nishant, 2026-09-21 — PO number mismatch'))
    assert.ok(t.includes('Operations: accepted by Ravi, 2026-09-23'))
    assert.equal((t.match(/PO-771\.pdf/g) ?? []).length, 2, 'each submission keeps its own files')
  })

  test('a category with a submission under review is offered, disabled, with the reason', () => {
    const blocked = uploadAvailability('client_po', api([sub({})]), viewer())
    assert.equal(blocked.offered, true)
    assert.match(blocked.blockedReason ?? '', /already has a submission under review/)
    assert.deepEqual(uploadAvailability('client_po', api([]), viewer()), { offered: true, blockedReason: null })
    assert.equal(uploadAvailability('client_po', api([]), viewer({ canSubmit: false })).offered, false)
    assert.equal(uploadAvailability('client_po', api([]), viewer({ viewingAs: true })).offered, false)
  })
})

describe('the upload dialog names the files it will send', () => {
  test('each chosen file is listed under its field', () => {
    const src = readFileSync(join(process.cwd(), 'src/app/orders/[id]/OrderDocumentSubmissions.tsx'), 'utf8')
    assert.ok(src.includes('<ChosenFiles files={design} />'))
    assert.ok(src.includes('<ChosenFiles files={po} />'))
    assert.match(css, /.order-docsub-chosen {/)
  })
})
