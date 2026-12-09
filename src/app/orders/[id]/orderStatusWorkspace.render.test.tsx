/**
 * The area above the product list, rendered: the Fabric & Finish strip, the
 * Documents card (Main PI first) and the PI history modal.
 *
 * Every component is a function of its props; these check what they SAY, that
 * nothing depends on colour alone, that no storage URL reaches the markup, and
 * that the dialog is a real dialog.
 *
 * Run:
 *   npx tsx --test "src/app/orders/**\/orderStatusWorkspace.render.test.tsx"
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ProductPicturesState } from '@/lib/orders/productPictures'
import { MAIN_PI_ORIGINAL_EXCEL_LABEL } from '@/lib/orders/orderMainPi'
import {
  OrderDesignFilesDialog,
  OrderFabricFinishCard,
  OrderDocumentsPanel,
  OrderDocumentsRow,
  OrderEvidenceDialog,
  PiHistoryModal,
} from './OrderStatusWorkspace'
import { OrderApprovalModal } from './OrderApprovalModal'
import {
  DOCUMENTS_TITLE,
  DOC_CLIENT_PO_TITLE,
  DOC_DESIGN_FILES_TITLE,
  DOC_MAIN_PI_TITLE,
  DOC_VIEW_PI_LABEL,
  DOCUMENTS_HISTORY_LABEL,
  DOC_NOT_ATTACHED,
  clientPoDocument,
  designFilesDocument,
  type ClientPoDocument,
  type DesignFilesDocument,
} from '@/lib/orders/orderDocumentsPanel'
import {
  EVIDENCE_FIELD_LABEL,
  EVIDENCE_NOT_VERIFIED_NOTE,
  EVIDENCE_SAME_FILE_MESSAGE,
  FABRIC_FINISH_READ_ONLY,
  FABRIC_FINISH_UPDATE_LABEL,
  approvalStanding,
  type PersistedApprovalEvent,
} from '@/lib/orders/orderApprovals'
import {
  MAIN_PI_APPROVED_LABEL,
  MAIN_PI_AWAITING,
  MAIN_PI_NONE,
  MAIN_PI_UPLOADED_LABEL,
  PI_HISTORY_MODAL_TITLE,
  REMARK_NOT_RECORDED,
  mainPiCard,
  piVersionTimeline,
} from '@/lib/orders/orderMainPi'
import {
  describePiVersionHistory,
  type PersistedPiVersion,
} from '@/lib/orders/orderPiVersions'

const text = (html: string): string =>
  html.replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')

const NAMES = new Map([['u1', 'Nishant Soni'], ['u2', 'Ravi Menon']])
const when = (iso: string | null) => (iso ? iso.slice(0, 10) : '—')

function row(over: Partial<PersistedPiVersion> = {}): PersistedPiVersion {
  return {
    id: 'v1', order_id: 'o1', submission_id: 's1', version_number: 1, status: 'approved',
    workbook_path: 'submissions/s1/original/secret-key.xlsx', workbook_name: 'PI.xlsx',
    uploaded_by: 'u1', uploaded_at: '2026-09-02T05:34:00Z', revision_reason: null,
    decided_by: 'u2', decided_at: '2026-09-08T06:00:00Z', decision_reason: null,
    superseded_at: null,
    ...over,
  }
}
const history = (rows: PersistedPiVersion[]) => describePiVersionHistory(rows, NAMES, when)

const noop = () => {}

/** The compiled-from stylesheet, for the assertions about layout and space. */
const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8').replace(/\r\n/g, '\n')

/**
 * NOTHING THAT COULD OUTLIVE THE READER'S RIGHT TO IT is in the markup.
 *
 * Deliberately NOT a blanket `http` search: every lucide icon renders an SVG
 * carrying the SVG namespace URI, which is a constant in this bundle and not a
 * reference to anything. What must never appear is a storage key, a signed
 * Supabase URL or an anchor pointing at either.
 */
function assertNoFileReference(html: string, where: string) {
  for (const forbidden of [/secret-key/, /submissions\//, /supabase\.co/,
                           /storage\/v1/, /token=/, /<a\s/]) {
    assert.equal(forbidden.test(html), false, where + ' leaks ' + String(forbidden))
  }
}

/** The Documents box, rendered around whichever states the test names. */
const docs = (over: {
  rows?: PersistedPiVersion[]
  design?: DesignFilesDocument
  clientPo?: ClientPoDocument
  pictures?: ProductPicturesState
} = {}) => renderToStaticMarkup(
  <OrderDocumentsPanel
    mainPi={mainPiCard(history(over.rows ?? [row()]))}
    design={over.design ?? designFilesDocument(
      { kind: 'ready', counts: { representative: 6, customization: 3 } }, 6,
    )}
    clientPo={over.clientPo ?? clientPoDocument()}
    onView={noop} onDownload={noop} onHistory={noop} onManageDesign={noop}
    viewing={false} downloading={false}
    pictures={over.pictures ? { state: over.pictures, onView: noop, onDownloadAll: noop, downloading: false, message: null } : undefined}
  />,
)

/**
 * Just the PI's own markup, for the assertions about it. THERE IS NO "MAIN PI" HEADING ROW any more (owner,
 * 25 Nov 2026): a PI in force is the first column of the strip, labelled "PI · V1"; an Order with no PI (or
 * one still loading) keeps the "Main PI" row that says so.
 */
const card = (rows: PersistedPiVersion[] = [row()]) => {
  const html = docs({ rows })
  const col = html.indexOf('order-pic-pi')
  const at = col >= 0 ? col : html.indexOf('aria-label="' + DOC_MAIN_PI_TITLE + '"')
  return html.slice(at, html.indexOf('aria-label="' + DOC_DESIGN_FILES_TITLE + '"'))
}

// ── The Main PI card ──────────────────────────────────────────────────────────

describe('the Main PI card', () => {
  test('states the version, ONE status and both dates', () => {
    const body = text(card())
    for (const s of ['PI · V1', 'Current',
                     MAIN_PI_UPLOADED_LABEL, '2026-09-02',
                     MAIN_PI_APPROVED_LABEL, '2026-09-08']) {
      assert.ok(body.includes(s), s)
    }
    // One status for the current PI, not a stack of badges.
    assert.equal((card().match(/class="order-pic-state"/g) ?? []).length, 1)
    assert.equal(card().includes('Main PI'), false, 'no Main PI heading')
  })

  test('the original Excel is one labelled download; the card header carries no History link', () => {
    const html = card()
    // The workbook Sales uploaded is DOWNLOADED as the file it is — a browser
    // cannot "view" an .xlsx, so the old View / icon-only Download pair is one button.
    // Since 2026-10-20 the button reads "Excel"; the full name is its tooltip.
    assert.ok(text(html).includes('Excel') && html.includes(MAIN_PI_ORIGINAL_EXCEL_LABEL))
    assert.equal(text(html).includes(DOC_VIEW_PI_LABEL), false)
    assert.equal(text(docs()).includes(DOCUMENTS_HISTORY_LABEL), false)
  })

  test('the Main PI ⋯ menu is retired: the PDF is in the Download toolbar (owner, 2026-10-20)', () => {
    const html = renderToStaticMarkup(
      <OrderDocumentsPanel
        mainPi={mainPiCard(history([row()]))}
        design={{ kind: 'loading' }}
        onView={noop} onDownload={noop} onHistory={noop} onManageDesign={noop}
        viewing={false} downloading={false}
        mainPiMenu={<button type="button" aria-label="More PI actions">⋯</button>}
      />,
    )
    assert.equal(html.includes('More PI actions'), false)
  })

  test('NO STORAGE PATH OR URL REACHES THE MARKUP', () => {
    // The file is signed on the press, through the reader's own session. A key
    // rendered into the page is a key that outlives the reader's right to it.
    assertNoFileReference(card(), 'the Main PI card')
  })

  test('a version with no stored file cannot be downloaded', () => {
    const html = card([row({ workbook_path: null })])
    // The one file action is disabled; nothing else is.
    assert.equal((html.match(/disabled/g) ?? []).length, 1)
    assert.match(html, /disabled=""[^>]*Download original Excel/)
  })

  test('while a file is being signed, both file actions say so and are held', () => {
    const html = renderToStaticMarkup(
      <OrderDocumentsPanel
        mainPi={mainPiCard(history([row()]))}
        design={{ kind: 'loading' }}
        clientPo={clientPoDocument()}
        onView={noop} onDownload={noop} onHistory={noop} onManageDesign={noop}
        viewing downloading
      />,
    )
    assert.ok(text(html).includes('Preparing…'))
    assert.equal((html.match(/disabled/g) ?? []).length, 1, 'no double submission')
  })

  test('A PENDING REVISION IS A CHANGE, NEVER THE CURRENT ROW', () => {
    const html = docs({ rows: [
      row(),
      row({ id: 'v2', version_number: 2, status: 'pending',
            revision_reason: 'Client added 6 chairs', decided_by: null, decided_at: null }),
    ] })
    const rows = text(html.slice(html.indexOf('class="order-docs-main"')))
    const changes = text(html.slice(html.indexOf('class="order-doc-changes'), html.indexOf('class="order-docs-main"')))
    assert.ok(rows.includes('PI · V1'), 'the approved version is still the current one')
    assert.equal(rows.includes('V2'), false)
    // SINCE 20270113000000 the proposal is NAMED — but only in the changes
    // panel, above the rows, with its stage and its owner.
    assert.ok(changes.includes('New PI · V2 Waiting for Admin'))
    assert.ok(changes.includes('With: Admin'))
    assert.ok(changes.includes('V1 stays current'))
  })

  test('an Order with no PI says so and substitutes no other document', () => {
    const body = text(card([]))
    assert.ok(body.includes(MAIN_PI_NONE))
    // No version reference at all. (Not a bare `PI V` search: the card's own
    // title sits next to "View history", which spells those characters.)
    assert.equal(/PI V\d/.test(body), false)
  })

  test('an Order whose only version is pending reports the outstanding decision', () => {
    const body = text(card([row({ status: 'pending', decided_by: null, decided_at: null })]))
    assert.ok(body.includes(MAIN_PI_AWAITING))
    assert.equal(/PI V\d/.test(body), false, 'a pending upload is never shown as in force')
  })

  test('the PI column is a labelled group for a reader who is not seeing it', () => {
    const html = docs()
    assert.match(html, /class="order-doc-prop order-pic-cell order-pic-pi" role="group" aria-label="[^"]+"/)
    assert.ok(text(card()).includes('PI · V1'))
  })
})


// ── THE ADVANCE RECEIVED CARD IS GONE ──
//
// Every figure it drew — the verified share of the Order value, over the Order
// value — is stated by the Payment section below the products, which is the one
// place on the page money is stated. Its builder and its own unit tests are
// untouched; this removed a second display of one answer.

describe('Advance Received is not drawn on this page', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/orders/[id]/page.tsx'), 'utf8')
  const source = readFileSync(join(process.cwd(), 'src/app/orders/[id]/OrderStatusWorkspace.tsx'), 'utf8')

  test('the card no longer exists and the page does not draw it', () => {
    assert.equal(/export function OrderAdvanceCard/.test(source), false)
    const code = page.replace(/\/\*[\s\S]*?\*\//g, ' ')
      .split('\n').filter(line => !line.trim().startsWith('//')).join('\n')
    assert.equal(code.includes('OrderAdvanceCard'), false)
    assert.equal(code.includes('advanceStanding'), false)
    assert.equal(/Advance Received/i.test(code), false)
  })

  test('BUT ITS BUILDER AND ITS RULES ARE UNTOUCHED', () => {
    // A display was removed, not a calculation. orderAdvance.ts still states
    // the classification rule and its own suite still holds it.
    const lib = readFileSync(join(process.cwd(), 'src/lib/orders/orderAdvance.ts'), 'utf8')
    assert.ok(lib.includes('export function advanceStanding'))
    assert.ok(readFileSync(join(process.cwd(), 'src/lib/orders/orderAdvance.test.ts'), 'utf8').length > 0)
  })
})

// ── The Documents box ─────────────────────────────────────────────────────────

describe('the Documents box holds all three kinds of paperwork', () => {
  test('one card, three subsections, in the agreed order', () => {
    const html = docs()
    assert.match(html, new RegExp('aria-label="' + DOCUMENTS_TITLE + '"'))
    assert.match(html, /<h2 class="order-docs-title">Documents<\/h2>/)
    const body = text(html)
    assert.ok(body.indexOf('PI · V1') < body.indexOf(DOC_DESIGN_FILES_TITLE))
    assert.ok(body.indexOf(DOC_DESIGN_FILES_TITLE) < body.indexOf(DOC_CLIENT_PO_TITLE))
    // Design Files and Client PO are labelled sections of their own, so a screen reader can jump to them;
    // the PI is the labelled group before them (there is no Main PI heading).
    for (const title of [DOC_DESIGN_FILES_TITLE, DOC_CLIENT_PO_TITLE]) {
      assert.ok(html.includes('aria-label="' + title + '"'), title)
    }
    assert.ok(html.includes('order-pic-pi'))
  })

  test('the columns are not outlined boxes: ONE outer card, and the strip cells have no border or fill', () => {
    const html = docs()
    assert.equal((html.match(/class="order-docs"/g) ?? []).length, 1)
    // Design Files and Client PO are the two sections left (the PI is a column, not a section).
    assert.equal((html.match(/class="order-doc-section[ "]/g) ?? []).length, 2)
    const block = css.slice(css.indexOf('CONFIRMED ORDER: THE TOP OF THE PAGE'), css.indexOf('PHONE PHASE 3 — FINANCE'))
    assert.match(block, /\.order-pic-strip > \.order-doc-section \{\s*display: flex;[^}]*background: transparent; border: 0;/)
  })

  test('THE FABRIC AND FINISH APPROVALS ARE NOT RESTATED HERE', () => {
    // The Design Files card used to summarise them, a column away from the card
    // that states them in full. One home each.
    const body = text(docs())
    assert.equal(/Fully Approved|Partially Approved|Not Approved/.test(body), false)
    assert.equal(/screenshot on file/i.test(body), false)
  })

  test('THE PI PICTURES ARE NOT DESIGN FILES', () => {
    // Design Files are production references (drawings, plans, site files).
    // The PI's own product pictures live under the Main PI, never here.
    const html = docs({ pictures: { kind: 'ready', available: 9, unavailable: 0 } })
    const design = text(html.slice(
      html.indexOf('aria-label="' + DOC_DESIGN_FILES_TITLE + '"'),
      html.indexOf('aria-label="' + DOC_CLIENT_PO_TITLE + '"')))
    assert.equal(/picture/i.test(design), false)
    assert.equal(/Manage|Upload|Replace|Delete/i.test(design), false,
      'the row must not promise an action the Order cannot perform')
    const main = text(html.slice(0, html.indexOf('aria-label="' + DOC_DESIGN_FILES_TITLE + '"')))
    assert.ok(main.includes('Product pictures') && main.includes('View all (9)') && main.includes('Download ZIP'))
  })

  test('Design Files with no supporting-document read says only that nothing is attached', () => {
    const body = text(docs())
    const design = body.slice(body.indexOf(DOC_DESIGN_FILES_TITLE), body.indexOf(DOC_CLIENT_PO_TITLE))
    assert.ok(design.includes(DOC_NOT_ATTACHED))
    assert.equal(/\d+ files|representative/.test(design), false)
  })

  test('an EMPTY design record says so quietly, and offers no action', () => {
    const html = docs({
      design: designFilesDocument({ kind: 'ready', counts: { representative: 0, customization: 0 } }, 4),
    })
    const design = html.slice(html.indexOf('aria-label="' + DOC_DESIGN_FILES_TITLE + '"'))
    assert.ok(design.includes('order-doc-empty'), 'drawn in the muted empty style')
    // No View files control on a list with nothing in it.
    assert.equal(design.slice(0, design.indexOf('aria-label="' + DOC_CLIENT_PO_TITLE + '"'))
      .includes('PI product pictures'), false)
    // And it is not an alarm: no red, no warning word.
    assert.equal(/order-doc-unavailable/.test(design), false)
  })

  test('the picture states cannot be confused with one another', () => {
    const state = (p: ProductPicturesState) => text(docs({ pictures: p }))
    assert.ok(state({ kind: 'loading' }).includes('Loading pictures'))
    assert.ok(state({ kind: 'unreadable' }).includes('could not be read'))
    assert.ok(state({ kind: 'none' }).includes('No product pictures on this PI.'))
    assert.ok(state({ kind: 'missing', recorded: 16 }).includes('16 pictures recorded, but the files are no longer in storage.'))
    assert.ok(state({ kind: 'ready', available: 12, unavailable: 4 }).includes('12 of 16 pictures available'))
    // Only a usable set offers View all and the ZIP.
    for (const p of [{ kind: 'loading' }, { kind: 'unreadable' }, { kind: 'none' }, { kind: 'missing', recorded: 3 }] as ProductPicturesState[]) {
      assert.equal(state(p).includes('Download ZIP'), false, p.kind)
      assert.equal(state(p).includes('View all'), false, p.kind)
    }
    assert.ok(state({ kind: 'ready', available: 2, unavailable: 0 }).includes('Download ZIP'))
    assert.ok(state({ kind: 'ready', available: 2, unavailable: 0 }).includes('View all (2)'))
    // Only the problems are drawn as problems.
    assert.ok(docs({ pictures: { kind: 'missing', recorded: 3 } }).includes('order-doc-pictures-line--warn'))
    assert.equal(docs({ pictures: { kind: 'none' } }).includes('order-doc-pictures-line--warn'), false)
  })

  test('Client PO states its absence and offers no control it cannot honour', () => {
    const html = docs()
    const po = html.slice(html.indexOf('aria-label="' + DOC_CLIENT_PO_TITLE + '"'))
    assert.ok(text(po).includes(DOC_NOT_ATTACHED))
    // NO UPLOAD BUTTON. There is nowhere to keep a file, and a control that
    // could not keep what it took would be worse than none.
    assert.equal(/<button|<input|<form/.test(po), false)
  })

  test('NO ACTION IN THE BOX NAVIGATES ANYWHERE', () => {
    // Every control is a button; the two that hand over a file do it through a
    // URL signed on the press, which the page mints and this never renders.
    const html = docs()
    assert.equal(/<a |href=/.test(html), false)
  })
})

describe('Fabric & Finish, then Documents — full width, stacked', () => {
  test('the row keeps its children in the order given', () => {
    const html = renderToStaticMarkup(
      <OrderDocumentsRow><div>fabric</div><div>docs</div></OrderDocumentsRow>,
    )
    assert.match(html, /class="order-docs-row"/)
    const body = text(html)
    assert.ok(body.indexOf('fabric') < body.indexOf('docs'))
  })

  test('one column at every width, aligned to the top, no fixed heights', () => {
    assert.match(css, /\.order-docs-row \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\);/)
    assert.equal(/\.order-docs-row \{[^}]*2fr/.test(css), false, 'the two-thirds split is gone')
    assert.match(css.slice(css.indexOf('.order-docs-row {')), /align-items: start/)
    assert.equal(/\.order-docs-row \{[^}]*overflow-x/.test(css), false)
    // NO FIXED OR MINIMUM HEIGHT on the card or its rows: content decides.
    // (Sliced to the card itself — the dialog rules and the phone tap sizes
    // below it are not the card's height.)
    const box = css.slice(css.indexOf('.order-docs {'), css.indexOf("/* ── The dialogs' file lists"))
    assert.ok(box.length > 100)
    assert.equal(/min-height|(^|[^-])height:\s*\d/.test(box), false,
      'the card must take its content height')
  })
})

// ── Fabric & Finish ───────────────────────────────────────────────────────────

const ORDER = '11111111-2222-3333-4444-555555555555'

const approvalEvent = (over: Partial<PersistedApprovalEvent> = {}): PersistedApprovalEvent => ({
  id: 'e1', order_id: ORDER, approval_kind: 'fabric', status: 'partially_approved',
  evidence_path: `orders/${ORDER}/fabric/secret-proof.png`,
  actor_id: 'u1', created_at: '2026-09-10T05:00:00Z',
  ...over,
})

const approvals = (events: PersistedApprovalEvent[]) =>
  approvalStanding({ events, formatWhen: (iso: string) => iso.slice(0, 10) })

const fabricCard = (events: PersistedApprovalEvent[], canUpdate = false) =>
  renderToStaticMarkup(
    <OrderFabricFinishCard
      standing={approvals(events)}
      canUpdate={canUpdate}
      onUpdate={noop}
      onViewEvidence={noop}
      busyEvidence={null}
    />,
  )

describe('the Fabric & Finish card', () => {
  test('is called Pendencies on the Order page, and still states both approvals (owner, 2026-10-26)', () => {
    const html = fabricCard([])
    assert.match(html, /aria-label="Pendencies"/)
    assert.ok(text(html).includes('Pendencies'))
    assert.equal(text(html).includes('Fabric & Finish'), false)
    assert.ok(text(html).includes('Fabric') && text(html).includes('Finish') && text(html).includes('Not Approved'))
  })

  test('states both kinds, each with its status in words', () => {
    const body = text(fabricCard([]))
    for (const s of ['Fabric', 'Finish', 'Not Approved']) assert.ok(body.includes(s), s)
  })

  test('NOT APPROVED CARRIES NO DATE', () => {
    const html = fabricCard([])
    assert.equal(/order-status-approval-at/.test(html), false)
  })

  test('a Partial and a Full status each carry their date', () => {
    const html = fabricCard([
      approvalEvent(),
      approvalEvent({ id: 'e2', approval_kind: 'finish', status: 'fully_approved',
                      evidence_path: `orders/${ORDER}/finish/b.png` }),
    ])
    const body = text(html)
    assert.ok(body.includes('Partially Approved'))
    assert.ok(body.includes('Fully Approved'))
    assert.equal((html.match(/order-status-approval-at/g) ?? []).length, 2)
  })

  test('THE UPDATE CONTROL IS DRAWN ONLY FOR SOMEBODY WHO MAY PRESS IT', () => {
    assert.equal(text(fabricCard([])).includes(FABRIC_FINISH_UPDATE_LABEL), false)
    assert.ok(text(fabricCard([], true)).includes(FABRIC_FINISH_UPDATE_LABEL))
  })

  test('a read-only reader is told why, rather than shown a dead button', () => {
    assert.ok(text(fabricCard([])).includes(FABRIC_FINISH_READ_ONLY))
    assert.equal(text(fabricCard([], true)).includes(FABRIC_FINISH_READ_ONLY), false)
  })

  test('NO EVIDENCE PATH REACHES THE MARKUP — a proof is signed on the press', () => {
    assertNoFileReference(fabricCard([approvalEvent()]), 'the Fabric & Finish card')
    assert.equal(fabricCard([approvalEvent()]).includes('secret-proof'), false)
  })

  test('EVERY REQUIRED FACT IS ON THE CARD for an approved kind', () => {
    const body = text(fabricCard([
      approvalEvent({ status: 'fully_approved', actor_name: 'Nishant Soni' }),
      approvalEvent({ id: 'e2', approval_kind: 'finish', status: 'partially_approved',
                      actor_name: 'Ravi Menon',
                      evidence_path: `orders/${ORDER}/finish/b.png` }),
    ]))
    for (const required of [
      'Fabric', 'Fully Approved',          // status, in Partial/Full wording
      'Finish', 'Partially Approved',
      '2026-09-10',                        // the approval date
      'by Nishant Soni', 'by Ravi Menon',  // the approver
      'View proof',                        // evidence access
    ]) {
      assert.ok(body.includes(required), required)
    }
  })

  test('THE PERMANENT TRAIL IS VISIBLE when a kind has more than one event', () => {
    const html = fabricCard([
      approvalEvent({ id: 'e1', status: 'partially_approved', actor_name: 'Nishant Soni',
                      created_at: '2026-09-10T05:00:00Z',
                      evidence_path: `orders/${ORDER}/fabric/one.png` }),
      approvalEvent({ id: 'e2', status: 'fully_approved', actor_name: 'Ravi Menon',
                      created_at: '2026-09-20T05:00:00Z',
                      evidence_path: `orders/${ORDER}/fabric/two.png` }),
    ])
    // A native disclosure: keyboard-operable and announced, no script.
    assert.match(html, /<details class="order-approval-history"/)
    const body = text(html)
    assert.ok(body.includes('Earlier changes (1)'))
    assert.ok(body.includes('Partially Approved'), 'the superseded status is still readable')
    assert.ok(body.includes('Nishant Soni'), 'and still names who recorded it')
    // Two proofs are now reachable: the current one and the one it replaced.
    assert.equal((html.match(/View proof/g) ?? []).length, 2)
  })

  test('and there is NO trail to show when a kind has only one event', () => {
    assert.equal(/order-approval-history/.test(fabricCard([approvalEvent()])), false)
    assert.equal(/order-approval-history/.test(fabricCard([])), false)
  })

  test('NO EARLIER EVIDENCE PATH REACHES THE MARKUP either', () => {
    assertNoFileReference(fabricCard([
      approvalEvent({ id: 'e1', created_at: '2026-09-10T05:00:00Z' }),
      approvalEvent({ id: 'e2', status: 'fully_approved', created_at: '2026-09-20T05:00:00Z',
                      evidence_path: `orders/${ORDER}/fabric/secret-proof-two.png` }),
    ]), 'the Fabric & Finish trail')
  })

  test('but a proof that exists is offered', () => {
    assert.ok(text(fabricCard([approvalEvent()])).includes('View proof'))
    assert.equal(text(fabricCard([])).includes('View proof'), false)
  })
})

// ── The update dialog ────────────────────────────────────────────

const approvalModal = (events: PersistedApprovalEvent[] = [], over: Partial<{
  saving: boolean; failure: string | null
}> = {}) => renderToStaticMarkup(
  <OrderApprovalModal
    standing={approvals(events)}
    saving={over.saving ?? false}
    failure={over.failure ?? null}
    onClose={noop}
    onConfirm={noop}
  />,
)

describe('the Fabric & Finish update dialog', () => {
  test('is a real dialog, labelled and closable', () => {
    const html = approvalModal()
    assert.match(html, /role="dialog"/)
    assert.match(html, /aria-modal="true"/)
    assert.match(html, /aria-label="Update Fabric &amp; Finish"/)
    assert.match(html, /aria-label="Close"/)
  })

  test('SEPARATE SELECTORS, one per kind, each labelled and pre-filled', () => {
    const html = approvalModal([approvalEvent({ status: 'fully_approved' })])
    assert.match(html, /id="approval-fabric"/)
    assert.match(html, /id="approval-finish"/)
    assert.match(html, /for="approval-fabric"/)
    assert.match(html, /for="approval-finish"/)
    // Pre-filled with where each kind actually stands.
    // React marks the controlled value with selected on the matching option.
    const fabric = html.slice(html.indexOf('id="approval-fabric"'), html.indexOf('</select>'))
    assert.match(fabric, /<option value="fully_approved" selected="">/)
  })

  test('NO EVIDENCE INPUT UNTIL A CHANGE NEEDS ONE', () => {
    // Nothing has been changed yet, so neither kind is asking for a file.
    assert.equal(/type="file"/.test(approvalModal()), false)
  })

  test('SAVE IS DISABLED WHILE NOTHING HAS CHANGED', () => {
    const html = approvalModal()
    assert.match(html, /aria-disabled="true"/)
  })

  test('while saving, every control is held and the button says so', () => {
    const html = approvalModal([], { saving: true })
    assert.ok(text(html).includes('Saving…'))
    assert.ok((html.match(/disabled/g) ?? []).length >= 3, 'no double submission')
  })

  test('a server refusal is one quiet line, announced', () => {
    const html = approvalModal([], { failure: EVIDENCE_SAME_FILE_MESSAGE })
    assert.match(html, /role="alert"/)
    assert.ok(text(html).includes(EVIDENCE_SAME_FILE_MESSAGE))
  })

  test('THE FILE FIELD ASKS FOR AN ERP APPROVAL SCREENSHOT, and says what is NOT checked', () => {
    // Fabric is already Fully Approved here, so moving Finish to Partially
    // Approved is the change that asks for a file. The dialog opens pre-filled,
    // so drive it through a standing where Finish is behind.
    const html = renderToStaticMarkup(
      <OrderApprovalModal
        standing={approvals([
          approvalEvent({ status: 'partially_approved' }),
        ])}
        saving={false} failure={null} onClose={noop} onConfirm={noop}
      />,
    )
    // Nothing has changed yet, so no input is drawn — that is the rule tested
    // above. What must be true is that the WORDS the field would use are the
    // ones the business asked for.
    assert.equal(EVIDENCE_FIELD_LABEL, 'ERP approval screenshot')
    assert.match(EVIDENCE_NOT_VERIFIED_NOTE, /not checked against the ERP/i)
    assert.equal(/type="file"/.test(html), false)
  })

  test('THERE IS NO MANDATORY REASON BOX — no existing rule asks for one', () => {
    const html = approvalModal()
    assert.equal(/<textarea/.test(html), false)
  })
})

// ── The workspace ─────────────────────────────────────────────────────────────

describe('the design-file dialog', () => {
  const items = [
    { key: 'r-1', row: 1, role: 'representative' as const, roleLabel: 'Representative image',
      sequence: '1', name: 'Chair', url: 'https://example.test/a.png?token=x', label: 'Representative image of 1 Chair' },
  ]
  const dialog = (rows = items) =>
    renderToStaticMarkup(<OrderDesignFilesDialog items={rows} onOpen={noop} onClose={noop} />)

  test('opens over the page as a real dialog', () => {
    const html = dialog()
    assert.match(html, /role="dialog"/)
    assert.match(html, /aria-modal="true"/)
    assert.match(html, /aria-label="Design files"/)
    assert.match(html, /aria-label="Close"/)
  })

  test('IT DOES NOT NAVIGATE. Every picture is a button, not a link', () => {
    const html = dialog()
    assert.equal(/<a /.test(html), false)
    assert.match(html, /<button[^>]*class="order-file-thumb"/)
  })

  test('each picture says what it is, and carries its own accessible name', () => {
    const html = dialog()
    assert.ok(text(html).includes('Representative image'))
    assert.match(html, /aria-label="Representative image of 1 Chair"/)
    // The alt is empty because the button already names it.
    assert.match(html, /alt=""/)
  })

  test('thumbnails are lazy, so a long list does not fetch what nobody scrolls to', () => {
    assert.match(dialog(), /loading="lazy"/)
  })

  test('IT IS READ-ONLY, AND SAYS WHERE THE FILES COME FROM', () => {
    // These are the approved PI's own product images, inherited at conversion;
    // the PI screen is where one is added or removed. Order-level design
    // documents do not exist, so nothing here offers to manage one.
    const html = dialog()
    assert.ok(text(html).includes('These files come from the approved PI'))
    for (const control of ['<input', '<form', 'Upload', 'Replace', 'Delete']) {
      assert.equal(html.includes(control), false, control + ' is offered by a read-only dialog')
    }
  })

  test('an empty list says so rather than showing an empty grid', () => {
    const body = text(dialog([]))
    assert.ok(body.includes('No design files are recorded against this Order.'))
    assert.equal(dialog([]).includes('order-file-grid'), false)
  })
})

describe('the approval-evidence dialog', () => {
  test('shows the picture over this page instead of in a new tab', () => {
    const html = renderToStaticMarkup(
      <OrderEvidenceDialog url="https://example.test/proof.png?token=x" failure={null} onClose={noop} />,
    )
    assert.match(html, /role="dialog"/)
    assert.match(html, /class="order-evidence-frame"/)
    assert.equal(/<a |target="_blank"/.test(html), false)
  })

  test('says it is opening before the URL exists, and says so plainly if it fails', () => {
    const pending = renderToStaticMarkup(<OrderEvidenceDialog url={null} failure={null} onClose={noop} />)
    assert.match(pending, /role="status"/)
    assert.equal(/<img/.test(pending), false, 'nothing is fetched until there is a URL')

    const failed = renderToStaticMarkup(
      <OrderEvidenceDialog url={null} failure="That file is not available to you right now." onClose={noop} />,
    )
    assert.match(failed, /role="alert"/)
    assert.ok(text(failed).includes('not available'))
  })
})

// ── The PI history modal ──// ── The PI history modal ──────────────────────────────────────────────────────

const modal = (rows: PersistedPiVersion[], over: Partial<{
  canPropose: boolean; canDecide: boolean; busyId: string | null; error: string | null
}> = {}) => renderToStaticMarkup(
  <PiHistoryModal
    entries={piVersionTimeline(history(rows))}
    onClose={noop} onView={noop} onDownload={noop}
    busyId={over.busyId ?? null}
    canPropose={over.canPropose ?? false}
    onPropose={noop}
    canDecide={over.canDecide ?? false}
    onApprove={noop} onReject={noop}
    error={over.error ?? null}
  />,
)

const FOUR = [
  row({ status: 'superseded', superseded_at: '2026-09-10T05:00:00Z' }),
  row({ id: 'v2', version_number: 2, status: 'rejected',
        revision_reason: null, decision_reason: 'Figures did not match' }),
  row({ id: 'v3', version_number: 3, status: 'approved',
        revision_reason: 'Client changed chair quantity from 30 to 36' }),
  row({ id: 'v4', version_number: 4, status: 'pending',
        revision_reason: 'Delivery address updated', decided_by: null, decided_at: null }),
]

describe('the PI history modal', () => {
  test('is a real dialog: labelled, modal, and closable', () => {
    const html = modal(FOUR)
    assert.match(html, /role="dialog"/)
    assert.match(html, /aria-modal="true"/)
    assert.match(html, new RegExp(`aria-label="${PI_HISTORY_MODAL_TITLE}"`))
    assert.match(html, /aria-label="Close"/)
  })

  test('lists every version, newest first', () => {
    const body = text(modal(FOUR))
    for (const s of ['PI V4', 'PI V3', 'PI V2', 'PI V1']) assert.ok(body.includes(s), s)
    assert.ok(body.indexOf('PI V4') < body.indexOf('PI V3'))
    assert.ok(body.indexOf('PI V3') < body.indexOf('PI V2'))
    assert.ok(body.indexOf('PI V2') < body.indexOf('PI V1'))
  })

  test('each row states its status, who uploaded it and when', () => {
    const body = text(modal(FOUR))
    for (const s of ['Approved', 'Pending approval', 'Rejected', 'Superseded',
                     'Nishant Soni', '2026-09-02']) {
      assert.ok(body.includes(s), s)
    }
  })

  test('the current version is marked ONCE, quietly', () => {
    const html = modal(FOUR)
    assert.equal((html.match(/order-history-row--current/g) ?? []).length, 1)
    assert.ok(text(html).includes('Current'))
  })

  test('a recorded remark is printed and a missing one says `Not recorded`', () => {
    const body = text(modal(FOUR))
    assert.ok(body.includes('Client changed chair quantity from 30 to 36'))
    assert.ok(body.includes(REMARK_NOT_RECORDED))
    assert.match(modal(FOUR), /order-history-remark-missing/)
  })

  test('the initial PI is labelled as such rather than as a missing remark', () => {
    const body = text(modal([row()]))
    assert.ok(body.includes('Initial PI'))
    assert.ok(!body.includes(REMARK_NOT_RECORDED))
  })

  test('a refusal reason is shown on the version it refused', () => {
    assert.ok(text(modal(FOUR)).includes('Figures did not match'))
  })

  test('NO STORAGE PATH OR URL REACHES THE MARKUP, for any version', () => {
    // Four versions, four stored keys, none of them rendered.
    assertNoFileReference(modal(FOUR), 'the PI history modal')
  })

  test('the upload control appears only for somebody who may press it', () => {
    assert.ok(!text(modal(FOUR)).includes('Upload revised PI'))
    assert.ok(text(modal(FOUR, { canPropose: true })).includes('Upload revised PI'))
  })

  test('the decision controls appear only on the PENDING version, and only for a decider', () => {
    assert.ok(!text(modal(FOUR)).includes('Review changes'))
    const html = modal(FOUR, { canDecide: true })
    const body = text(html)
    assert.ok(body.includes('Review changes'))
    assert.ok(!body.includes('Approve revision') && !body.includes('Reject revision'))
    // One pending row, so one door.
    assert.equal((html.match(/Review changes/g) ?? []).length, 1)
  })

  test('the row being signed is held, and no other row is', () => {
    const html = modal(FOUR, { busyId: 'v3' })
    assert.ok(text(html).includes('Opening…'))
    // Two controls on the busy row; every other row's pair stays live.
    assert.equal((html.match(/Opening…/g) ?? []).length, 1)
  })

  test('a failure is one quiet line, announced', () => {
    const html = modal(FOUR, { error: 'That file is not available to you right now.' })
    assert.match(html, /role="alert"/)
    assert.ok(text(html).includes('That file is not available to you right now.'))
  })

  test('an Order with no versions says so', () => {
    assert.ok(text(modal([])).includes('No PI versions are recorded for this Order.'))
  })
})

// ── What the page must keep doing ─────────────────────────────────────────────

describe('/orders/[id] wires the workspace the way the module intends', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/orders/[id]/page.tsx'), 'utf8')

  test('the Main PI card is fed by mainPiCard, and the modal by the timeline', () => {
    // Loading until the first version read answers — never 'this Order has no PI'.
    assert.ok(page.includes("const mainPi: MainPiCard = piVersionsRead ? mainPiCard(piHistory) : { kind: 'loading', message: MAIN_PI_LOADING }"))
    assert.ok(page.includes('const piTimeline = piVersionTimeline(piHistory)'))
    assert.ok(page.includes('mainPi={mainPi}'))
    assert.ok(page.includes('entries={piTimeline}'))
  })

  test('every version file is signed ON THE PRESS, never at load', () => {
    const at = page.indexOf('const openVersionFile')
    assert.ok(at > 0)
    assert.ok(page.slice(at, at + 1200).includes('createSignedUrl('))
    assert.ok(page.includes('ORDER_PI_WORKBOOK_URL_TTL_SECONDS'))
    assert.equal(page.includes('getPublicUrl'), false)
  })

  test('the history modal is mounted only while it is open', () => {
    assert.ok(page.includes('{historyOpen && ('))
  })

  test('THE GENERIC DOCUMENTS SECTION DID NOT COME BACK', () => {
    for (const gone of ['OrderDocumentsCard', 'buildOrderDocumentsView',
                        'order_document_versions', 'mayGenerateDocuments']) {
      assert.equal(page.includes(gone), false, gone)
    }
  })

  test('the PI history is stated ONCE — in the modal, not also in Order records', () => {
    assert.equal(page.includes('<OrderPiHistoryCard'), false)
    assert.equal((page.match(/<PiHistoryModal/g) ?? []).length, 1)
  })
})
