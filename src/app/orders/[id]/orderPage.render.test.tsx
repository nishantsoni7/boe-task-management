/**
 * THE ORDER PAGE, SECTION BY SECTION (owner-approved mock-up, 29 Dec 2026), rendered: what each part SAYS, which
 * control each reader gets, and that nothing depends on colour or on a hover alone.
 *
 * Every component is a function of its props. How the page wires them is orderDetailArchitecture.test.ts.
 *
 * Run: npm run test:file -- "src/app/orders/?id?/orderPage.render.test.tsx"
 */

import '@/lib/testing/cssModuleStub'
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  ACTIVITY_EMPTY, OrderActivityList, OrderDetailSkeleton, OrderNeedsLine, PaymentSummaryFigures, activityTitle, type OrderActivityItem,
} from './OrderWorkspace'
import { OrderReferenceCard, OrderStatusStrip, GENERAL_TERMS_EMPTY } from './OrderRedesign'
import { OrderDetailSections } from './OrderDetailSections'
import { OrderPiChangesCard, type LivePi, type WaitingPi } from './OrderPiChangesCard'
import { OrderHighlightRemarkBanner } from '@/components/orders/PiHighlightRemark'
import { orderBarGates } from '@/lib/orders/orderBarGates'
import { orderAttentionItems, orderRecordFacts, orderSummaryFields, orderSummaryView, SUMMARY_NOT_AVAILABLE, SUMMARY_NOT_SET, SUMMARY_UNASSIGNED, type OrderAttentionInput } from '@/lib/orders/orderWorkspace'
import { orderDatesTimeline } from '@/lib/orders/orderDatesTimeline'
import { orderCommercialLines, orderStoredCommercialLines } from '@/lib/orders/orderCommercial'
import { orderInternalDetailRows } from '@/lib/orders/orderInternalDetailsView'
import { orderTermRows } from '@/lib/orders/orderPageLayout'
import { describePiVersionHistory, type PersistedPiVersion } from '@/lib/orders/orderPiVersions'
import { buildOrderFinancePosition, type OrderFinancePaymentRow } from '@/lib/finance/orderFinancePosition'
import type { AdvanceReadiness } from '@/lib/orders/advanceReadiness'
import type { PiAmountRow } from '@/lib/pi/previewView'

const noop = () => {}
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
const css = read('src/app/orders/[id]/orderPage.module.css')
const phone = css.slice(css.indexOf('@media (max-width: 767px)'))
const text = (html: string) => html.replace(/<[^>]*>/g, ' ')
  .replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
const inOrder = (s: string, words: string[]) => {
  const at = words.map(w => s.indexOf(w))
  assert.ok(at.every(i => i >= 0), `missing: ${words.filter((_, i) => at[i] < 0)}`)
  assert.deepEqual([...at].sort((a, b) => a - b), at, words.join(' < '))
}

const advance = (over: Partial<AdvanceReadiness> = {}): AdvanceReadiness => ({
  order_value: 1240000, advance_base: 1240000, value_known: true, verified: 645000, awaiting: 0, required: 496000,
  shortfall: 0, percent: 52, threshold_percent: 40, below: false, ready: true, exception: null, hold: null, ...over,
})

// ── The styles ────────────────────────────────────────────────────────────────

describe('the page styles', () => {
  test('every class the page asks for exists: a missing one would draw unstyled and nothing would say so', () => {
    for (const f of ['page', 'OrderWorkspace', 'OrderRedesign', 'OrderDetailSections', 'OrderPiChangesCard', 'OrderPendencies', 'OrderStatusWorkspace', '../../../components/orders/PiRevisionChanges', '../../../components/orders/AdvanceGatePanel']) {
      for (const [, name] of read(`src/app/orders/[id]/${f}.tsx`).matchAll(/\bstyles\.(\w+)/g)) {
        assert.match(css, new RegExp(`\\.${name}(?![\\w-])`), `${f}: .${name}`)
      }
    }
  })
  test('what somebody typed keeps its line breaks', () => {
    assert.match(css, /\.verText > p:first-child \{[^}]*white-space: pre-line/)
    assert.match(css, /\.verText small \{[^}]*white-space: pre-line/)
    assert.match(css, /\.said \{[^}]*white-space: pre-line/)
  })
  test('a phone: the number is 24px or less, the columns stack, and the touch targets are 44px', () => {
    assert.ok(Number(/\.number \{ font-size: (\d+)px/.exec(phone)?.[1]) <= 24)
    for (const one of ['.fileRow, .wait', '.ref', '.fileFoot']) assert.ok(phone.includes(`${one} { grid-template-columns: minmax(0, 1fr); }`), one)
    assert.match(phone, /\.icon \{ width: 44px; height: 44px; \}/)
    assert.match(phone, /\.tab \{ flex: 1; height: 44px/)
    assert.match(css, /@media \(max-width: 1100px\) \{\s*\.two \{ grid-template-columns: minmax\(0, 1fr\); \}/)
  })
})

// ── 1. The header ─────────────────────────────────────────────────────────────

describe('the facts line', () => {
  const strip = (gate: Partial<Parameters<typeof orderBarGates>[0]> = {}, over: { isSample?: boolean; fullNote?: string } = {}) => renderToStaticMarkup(
    <OrderStatusStrip
      erp={{ label: 'Not Aligned', tone: 'amber', line: 'Awaiting production alignment.' }}
      production={{ label: 'Running', tone: 'blue' }}
      isSample={over.isSample ?? false} sampleLabel={over.isSample ? 'Sample order only' : null} fullNote={over.fullNote}
      bar={{ ...orderBarGates({ advance: advance(), dueDate: '20 Dec 2026', daysToDue: 26, ...gate }), onOpen: noop }}
    />,
  )
  test('five facts in order; the Advance is the one button and says what it is in words', () => {
    const html = strip()
    inOrder(text(html), ['Production Running', 'ERP Not Aligned', 'Due 20 Dec 2026', 'Advance 52%', 'Order type Full order'])
    assert.equal((html.match(/<button/g) ?? []).length, 1)
    assert.match(html, /aria-label="Advance: 52% of the Total before GST, verified by Finance; the 40% requirement is met\. Open the details\."/)
    assert.match(html, /title="Awaiting production alignment\."/)
  })
  test('the due date counts down, says overdue in words, and says when it is not set', () => {
    assert.ok(strip().includes('26 days left'))
    const late = strip({ daysToDue: -3, dueDate: '1 Nov 2026' })
    assert.ok(late.includes('3 days overdue') && late.includes('data-tone="red"'))
    assert.ok(text(strip({ dueDate: null, daysToDue: null })).includes('Due Not set'))
  })
  test('a short advance is red, with the database\'s own threshold; before it is read there is a dash, not a claim', () => {
    const html = strip({ advance: advance({ percent: 25, below: true, ready: false }) })
    assert.ok(html.includes('below 40%'))
    assert.match(html, /<button[^>]*data-tone="red"/)
    const unread = strip({ advance: null })
    assert.ok(unread.includes('Not read yet') && unread.includes('—'))
  })
  test('a sample order is red and says so; sampling first is a quiet note on a full order', () => {
    const sample = strip({}, { isSample: true })
    assert.ok(text(sample).includes('Order type Sample order') && sample.includes('data-tone="red"') && sample.includes('title="Sample order only"'))
    assert.equal(strip().includes('data-tone="red"'), false)
    assert.ok(text(strip({}, { fullNote: 'sampling first' })).includes('Full order sampling first'))
  })
})

describe('what needs attention', () => {
  const calm: OrderAttentionInput = {
    status: 'running', productionAligned: true, hasSalesperson: true, hasDueDate: true, hasLeadSource: true, isOverdue: false,
    awaitingVerificationCount: 0, pendingChangeRequests: 0, pendingPiRevision: false, documentsFailed: false, documentsOutdated: false,
  }
  const line = (over: Partial<OrderAttentionInput>, held = false, actions?: React.ReactNode) =>
    renderToStaticMarkup(<OrderNeedsLine items={orderAttentionItems({ ...calm, ...over })} held={held} actions={actions} />)
  const below = { productionAligned: false, advanceBelowLabel: 'x', advanceBelowParts: { title: 'Production on hold', detail: 'Verified advance is below 40%.' } }
  test('nothing to say, nothing drawn', () => assert.equal(line({}), ''))
  test('every missing detail is one sentence, and every other problem is a line of its own', () => {
    const t = text(line({ hasDueDate: false, hasSalesperson: false, hasLeadSource: false, awaitingVerificationCount: 2, pendingChangeRequests: 1 }))
    assert.match(t, /^Needs attention .* are not set\. /)
    for (const s of ['ue date', 'alesperson', 'ead source', '2 payments awaiting Finance verification', '1 change request awaiting review']) assert.ok(t.includes(s), s)
  })
  test('a hold is said here with its reason; a short advance without a hold is only on the facts line and in Payment', () => {
    assert.ok(text(line(below, true)).includes('Production on hold. Verified advance is below 40%.'))
    assert.equal(line(below), '')
  })
  test('what the facts line or the PI changes card already says is not repeated', () => {
    assert.equal(line({ isOverdue: true, pendingPiRevision: true, operationsReview: { versionNumber: 1, status: 'awaiting', unassigned: false } }), '')
  })
  test('nobody to review the PI: the line says why, not only that nobody is assigned', () => {
    const review = { versionNumber: 1, status: 'awaiting' as const, unassigned: true }
    assert.ok(text(line({ operationsReview: review })).includes('No operations reviewer assigned'))
    const gone = text(line({ operationsReview: { ...review, reviewerLine: 'Operations reviewer is no longer active' } }))
    assert.ok(gone.includes('Operations reviewer is no longer active') && !gone.includes('No operations reviewer assigned'))
    assert.ok(read('src/app/orders/[id]/page.tsx').includes('reviewerLine: operationsView.reviewerLine,'))
  })
  test('the control that aligns production again is drawn when the page hands it over, even with nothing else to say', () => {
    assert.match(line({}, false, <button type="button">Align production again</button>), /<button type="button">Align production again/)
  })
})

// ── 2. PI changes ─────────────────────────────────────────────────────────────

const V: PersistedPiVersion = {
  id: 'v5', order_id: 'o', submission_id: 's', version_number: 5, status: 'pending', workbook_path: null, workbook_name: null,
  uploaded_by: 'sales', uploaded_at: '2026-12-29T00:00:00Z', revision_reason: 'Umbrella hole\nin the table top', decided_by: null, decided_at: null,
  decision_reason: null, superseded_at: null, source_kind: 'edit',
}
const pending = (over: Partial<PersistedPiVersion> = {}) => {
  const v = describePiVersionHistory([{ ...V, ...over }, { ...V, id: 'v2', version_number: 2, status: 'approved' }],
    new Map([['sales', 'Saksham'], ['admin', 'Meera'], ['ops', 'Kavya']]), iso => (iso ?? '').slice(0, 10)).pending
  assert.ok(v)
  return v
}
const waiting = (over: Partial<WaitingPi> = {}): WaitingPi => ({ version: pending(), warning: null, approverInactive: false, ...over })
const live = (over: Partial<LivePi> = {}): LivePi => ({
  versionNumber: 4, reason: 'New marble top', changedLine: 'Saksham, 25 Dec 2026', detail: null, sent: null,
  pill: { label: 'With Operations, 4 days', tone: 'neutral' }, thread: null, actions: null, ...over,
})
const changes = (p: Partial<Parameters<typeof OrderPiChangesCard>[0]> = {}) => renderToStaticMarkup(<OrderPiChangesCard standing={null} notice={null} {...p} />)

describe('the PI changes card', () => {
  test('when nothing waits it is the heading, where it stands and PI history: no row, no list', () => {
    const html = changes({ standing: 'V4 in force, accepted by Operations', history: { count: 3, onOpen: noop } })
    assert.equal(text(html), 'PI changes V4 in force, accepted by Operations PI history (3)')
    assert.equal(/data-pi-(waiting|live)/.test(html), false)
    assert.match(html, /aria-haspopup="dialog"/)
  })
  test('an Order with no versions has no PI history', () => assert.equal(text(changes()), 'PI changes'))
  test('what waits is above what is with Operations, and the list of changes is last', () => {
    const html = changes({ waiting: waiting(), live: live(), children: <p>THE LIST</p> })
    inOrder(html, ['data-pi-waiting', 'data-pi-live', 'THE LIST'])
    inOrder(text(html), ['V5', 'Umbrella hole', 'Saksham, 2026-12-29', 'V4', 'New marble top', 'Saksham, 25 Dec 2026', 'With Operations, 4 days'])
  })
  test('the approver gets one Review changes; everybody else sees who it waits for and no button', () => {
    const mine = changes({ waiting: waiting({ onReview: noop }) })
    assert.ok(text(mine).includes('Waiting for you') && mine.includes('>Review changes</button>'))
    assert.equal((mine.match(/<button/g) ?? []).length, 1)
    const sales = changes({ waiting: waiting() })
    assert.ok(text(sales).includes('Waiting for Admin') && !sales.includes('<button'))
  })
  test('once staged for Operations the approver\'s decision is over; only the reviewer is offered theirs', () => {
    const staged = pending({ status: 'admin_approved', decided_by: 'admin', decided_at: '2026-12-29T00:00:00Z', operations_reviewer: 'ops' })
    const approver = changes({ waiting: waiting({ version: staged, onReview: noop }) })
    assert.ok(text(approver).includes('Waiting for Operations') && !approver.includes('<button'))
    assert.ok(changes({ waiting: waiting({ version: staged, onOperationsReview: noop }) }).includes('Review PI V5 — Accept or Reject'))
  })
  test('passing V5 over an unanswered V4 is said on the row', () => {
    assert.ok(text(changes({ waiting: waiting({ warning: 'Passing V5 closes V4.' }) })).includes('Passing V5 closes V4.'))
  })
  test('an uploaded PI opens its own workbook; one edited in the app has none to open', () => {
    assert.ok(changes({ waiting: waiting({ version: pending({ workbook_name: 'PI-v5.xlsx', workbook_path: 'k', source_kind: 'upload' }), onOpenWorkbook: noop }) }).includes('PI-v5.xlsx'))
    assert.equal(changes({ waiting: waiting() }).includes('<button'), false)
  })
  test('nothing recorded is said, never invented', () => {
    assert.ok(text(changes({ waiting: waiting({ version: pending({ revision_reason: null }) }) })).includes('No reason was given.'))
    assert.ok(text(changes({ live: live({ versionNumber: 1, reason: null }) })).includes('First PI of this Order.'))
  })
  test('the approver\'s comment is apart from the reason, with who sent it; nothing sent, nothing drawn', () => {
    const html = changes({ live: live({ detail: 'Nitish cannot accept V4 yet.', sent: { head: 'Sent back to Ashok · 12 Nov 2026', comment: 'Check and resubmit.' }, actions: <button type="button">Send another comment</button> }) })
    inOrder(html, ['Nitish cannot accept V4 yet.', 'data-sent-back="true"', 'Sent back to Ashok · 12 Nov 2026', '“Check and resubmit.”', 'Send another comment'])
    assert.equal(changes({ live: live() }).includes('data-sent-back'), false)
  })
  test('the outcome of the last proposal is announced', () => {
    assert.match(changes({ notice: 'PI V5 sent to an Admin.' }), /<p role="status"[^>]*>PI V5 sent to an Admin\.<\/p>/)
  })
})

// ── 5. Payment ────────────────────────────────────────────────────────────────

const payment = (over: Partial<OrderFinancePaymentRow> = {}): OrderFinancePaymentRow => ({
  id: 'p1', client_name: 'Vittaazio', amount: 750000, payment_date: '2026-09-01', payment_mode: 'hdfc', order_number: '0524', status: 'approved_linked',
  allocatedAmount: 750000, source: 'allocation', exactAmount: '750000.00', exactAllocatedAmount: '750000.00', isPartialShare: false, attributionBasis: 'allocation', ...over,
} as OrderFinancePaymentRow)
const awaitingRow = payment({ id: 'p2', status: 'pending_approval', amount: 100000, allocatedAmount: 100000, exactAmount: '100000.00', exactAllocatedAmount: '100000.00' })
// The Order's value has GST in it (13,25,500 plus 18%); the percentage is a share of the Total before GST. Two
// different figures, so a card that measured against the wrong one is caught.
const pay = (rows: OrderFinancePaymentRow[], over: { value?: number | null; base?: number | null; loaded?: boolean; terms?: string } = {}) => renderToStaticMarkup(
  <PaymentSummaryFigures
    finance={buildOrderFinancePosition(rows, over.value === undefined ? 1564090 : over.value, over.base === undefined ? 1325500 : over.base)}
    loaded={over.loaded ?? true} onOpenList={noop} advance={advance({ required: 530200 })} terms={over.terms}
    gate={orderBarGates({ advance: advance(), dueDate: null, daysToDue: null }).advance}
  />,
)

describe('the payment figures', () => {
  test('received on the left, the balance on the right, and the bar runs on the whole Order value', () => {
    const html = pay([payment()])
    const t = text(html)
    inOrder(t, ['Received and verified ₹7,50,000', 'Balance to collect ₹8,14,090', '40% advance: ₹5,30,200', 'Order value ₹15,64,090'])
    assert.equal((html.match(/role="img"/g) ?? []).length, 1, 'one bar')
    assert.match(html, /aria-label="₹7,50,000 verified and ₹0 waiting for Finance, of the Order value ₹15,64,090"/)
    assert.match(html, /width:47\.95/, 'the filled part is the share of the Order value, so the empty part is the balance')
  })
  test('the advance is a share of the Total before GST, never of the Order value', () => {
    assert.ok(text(pay([payment()])).includes('56.58% of ₹13,25,500 before GST'))
    const none = text(pay([payment()], { base: null }))
    assert.ok(none.includes('Total before GST not available') && !none.includes('47.95%') && none.includes('₹8,14,090'))
  })
  test('money waiting for Finance has its own amount and is never added to verified; with none waiting there is no ₹0 box', () => {
    const html = pay([payment(), awaitingRow])
    assert.ok(text(html).includes('Waiting for Finance ₹1,00,000') && text(html).includes('Received and verified ₹7,50,000') && text(html).includes('Balance to collect ₹8,14,090'))
    assert.ok(html.includes('data-part="awaiting"'))
    assert.equal(text(pay([payment()])).includes('Waiting for Finance'), false)
    assert.equal(/approved/i.test(text(html)), false, 'verified is never called approved')
  })
  test('each set of payments is one real button that says what it does; an empty set says so', () => {
    const html = pay([payment(), awaitingRow])
    assert.match(html, /<button type="button"[^>]*aria-label="1 verified\. Show the payments\."/)
    assert.match(html, /<button type="button"[^>]*aria-label="1 waiting\. Show the payments\."/)
    const none = pay([])
    assert.ok(text(none).includes('None verified, none waiting') && !none.includes('<button'))
  })
  test('fully paid says so and drops the advance', () => {
    const t = text(pay([payment({ amount: 1564090, allocatedAmount: 1564090, exactAmount: '1564090.00', exactAllocatedAmount: '1564090.00' })]))
    assert.ok(t.includes('Balance Fully paid') && !t.includes('advance:') && !t.includes('before GST'))
  })
  test('the PI\'s own payment terms are shown beside the 40% rule when it states them', () => {
    assert.ok(text(pay([payment()], { terms: '50% advance' })).includes('Terms on the PI 50% advance'))
    assert.equal(text(pay([payment()])).includes('Terms on the PI'), false)
  })
  test('real paise are kept', () => assert.ok(text(pay([payment({ amount: 100.5, allocatedAmount: 100.5, exactAmount: '100.50', exactAllocatedAmount: '100.50' })])).includes('₹100.50')))
  test('a skeleton, not zeros, until the reads land; no address and no payment id in the markup', () => {
    const loading = pay([], { loaded: false })
    assert.ok(loading.includes('role="status"') && !loading.includes('₹'))
    assert.equal(/href=|p1/.test(pay([payment()])), false)
  })
})

// ── 5 to 8. The sections ──────────────────────────────────────────────────────

describe('the open sections', () => {
  const html = renderToStaticMarkup(
    <OrderDetailSections
      payment={{ link: <a>LINK</a>, actions: <button type="button">Add payment</button>, body: <p>PAY</p> }}
      approvals={<p>APPROVALS</p>} between={<p>PACKAGING</p>} reference={<p>REFERENCE</p>} activity={<p>ACTIVITY</p>}
    />,
  )
  test('what is worked on, then what is looked up, then the trail; all of it mounted and nothing folded', () => {
    inOrder(html, ['id="order-sec-pay"', 'LINK', 'Add payment', 'PAY', 'APPROVALS', 'PACKAGING', 'REFERENCE', 'ACTIVITY'])
    assert.equal(/aria-expanded| hidden/.test(html), false)
  })
  test('presentation only, and it scrolls: Advance to Payment, #order-pendencies to Approvals, calm for reduced motion', () => {
    const src = read('src/app/orders/[id]/OrderDetailSections.tsx')
    for (const banned of ['href=', 'next/link', 'localStorage', 'sessionStorage', 'supabase', 'fetch(', '.rpc(', '.from(']) assert.equal(src.includes(banned), false, banned)
    assert.ok(src.includes("{ '#order-pendencies': 'approvals' }") && src.includes('prefers-reduced-motion: reduce'))
    assert.ok(read('src/app/orders/[id]/OrderRedesign.tsx').includes("bar.onOpen('pay')"))
    assert.ok(read('src/app/orders/[id]/OrderStatusWorkspace.tsx').includes('id="order-sec-approvals"'))
  })
})

// ── 7. The reference card ─────────────────────────────────────────────────────

const lines = () => orderCommercialLines([
  { key: 'gross', label: 'Gross product amount', value: '₹11,70,000.00', kind: 'amount' },
  { key: 'discount', label: 'Discount', value: '₹20,000', kind: 'amount' },
  { key: 'subtotal', label: 'Subtotal after discount', value: '₹11,50,000', kind: 'amount' },
  { key: 'packing', label: 'Packing cost', value: 'Included', kind: 'included' },
  { key: 'beforeGst', label: 'Total before GST', value: '₹11,70,000', kind: 'amount', groupStart: true },
  { key: 'gst', label: 'GST', value: '₹2,10,600', kind: 'amount' },
  { key: 'grandTotal', label: 'Grand Total', value: '₹13,80,600', kind: 'amount', emphasis: 'total' },
] as PiAmountRow[])
const reference = (over: Partial<Parameters<typeof OrderReferenceCard>[0]> & { lead?: string | null; sales?: string | null; contact?: string | null; dueIn?: string; confirm?: string } = {}) => {
  const { lead = 'Reference', sales = 'Nishant Soni', contact = '+91 98290 12345', dueIn = '2026-11-12', confirm = '2026-09-26', ...props } = over
  return renderToStaticMarkup(
    <OrderReferenceCard
      lines={lines()}
      dates={{ confirm: '26 Sep 2026', upload: '26 Oct 2026, 05:54 pm', approved: '27 Oct 2026', due: '12 Nov 2026', inForce: null }}
      timeline={orderDatesTimeline({ confirmDate: confirm, uploadedAt: '2026-10-26T12:24:00Z', dueDate: dueIn, now: new Date('2026-10-26T12:00:00Z') })}
      overdue={false}
      terms={orderTermRows(orderInternalDetailRows({ fabric_responsibility: 'boe', billing_percentage: '65', payment_terms: '50% advance', middleman_commission: 'yes', commission_restricted: true }))}
      view={orderSummaryView({
        fields: orderSummaryFields({ clientName: 'Acme Exports', location: 'Jaipur', confirmDate: null, uploadDate: null, dueDate: null, isOverdue: false, totalProductValue: '₹1' }),
        facts: orderRecordFacts({ status: 'running', salespersonName: sales, leadSource: lead, productionAligned: true, productionLabel: 'Aligned', productionLine: null }),
        clientContact: contact, productionAligned: true,
      })}
      client={null} generalTerms={['Prices are ex-factory.', 'GST extra.']} {...props}
    />,
  )
}

describe('price, dates, terms and client', () => {
  test('a long note under a price wraps, and its amount stays whole', () => {
    assert.match(css, /\.row dt:has\(small\) \{ flex: 0 1 auto; min-width: 0; \}/)
    assert.match(css, /\.row dt:has\(small\) \+ dd \{ flex: none; white-space: nowrap; \}/)
  })
  test('exactly the price lines given, in order, ending large on the Order value; none is added', () => {
    const html = reference()
    const price = text(html.slice(html.indexOf('aria-label="Price breakdown"'), html.indexOf('aria-label="Dates and terms"')))
    inOrder(price, ['Product value', 'Discount', 'Subtotal after discount', 'Packing cost', 'Included', 'Total before GST', '₹2,10,600', 'Order value', '₹13,80,600'])
    assert.equal((html.match(/data-role="/g) ?? []).length, 6)
    assert.ok(price.includes('₹11,70,000') && !price.includes('.00') && !/net effect|\+18/i.test(price))
    assert.equal((html.match(/<strong/g) ?? []).length, 1)
  })
  test('a plus or a minus is spoken as well as drawn', () => {
    const html = reference()
    assert.match(html, /<span aria-hidden="true">−<\/span><span class="order-sr-only">less <\/span>/)
    assert.ok(html.includes('plus '))
  })
  test('an Order with no PI states its two stored figures and derives no third', () => {
    const t = text(reference({ lines: orderStoredCommercialLines({ productValue: '₹5,000.00', orderValue: '₹5,900.00' }) }))
    assert.ok(t.includes('Product value ₹5,000') && t.includes('Order value ₹5,900') && !t.includes('₹900'))
  })
  test('the dates run in order down to the due date, with the version in force only when it is not the first', () => {
    inOrder(text(reference()), ['Dates 17 days left', 'Confirmed', 'First PI uploaded', 'First PI approved', 'Due 12 Nov 2026'])
    assert.ok(text(reference({ dates: { confirm: null, upload: null, approved: null, due: null, inForce: { label: 'PI V4', approvedAt: '29 Dec 2026' } } })).includes('PI V4 approved 29 Dec 2026'))
    assert.equal(/V\d approved/.test(text(reference())), false)
  })
  test('what has not happened or is not recorded is said in words', () => {
    const t = text(reference({ dates: { confirm: null, upload: null, approved: null, due: null, inForce: null } }))
    for (const s of ['Confirmed Not available', 'First PI approved Awaiting', 'Due Not set']) assert.ok(t.includes(s), s)
  })
  test('a late upload is flagged beside its date; a prompt one is not; an overdue Order says so', () => {
    assert.ok(text(reference()).includes('30 days after the confirm date'))
    assert.equal(text(reference({ confirm: '2026-10-25' })).includes('after the confirm date'), false)
    const late = reference({ overdue: true, dueIn: '2026-10-20' })
    assert.ok(late.includes('data-step="late"') && /overdue/i.test(text(late)))
  })
  test('the terms: a restricted commission says Restricted, once; payment terms are the Payment card\'s', () => {
    const t = text(reference())
    inOrder(t, ['Fabric', 'Bill and cash Bill 65%, cash 35%', 'Middleman Restricted'])
    assert.equal(t.split('Restricted').length - 1, 1)
    assert.equal(t.includes('50% advance'), false)
  })
  test('the client and the sale, each under its label; a missing one keeps its own words', () => {
    inOrder(text(reference()), ['Client Acme Exports', 'Contact +91 98290 12345', 'Location Jaipur', 'Lead source Reference', 'Salesperson Nishant Soni'])
    const t = text(reference({ lead: null, sales: null, contact: null }))
    for (const s of [SUMMARY_NOT_SET, SUMMARY_UNASSIGNED, SUMMARY_NOT_AVAILABLE]) assert.ok(t.includes(s), s)
    assert.equal(/raised by|requested by|\bstatus\b/i.test(t), false)
  })
  test('the client\'s name opens the shipping and billing details, once the PI has been read', () => {
    assert.equal(reference().includes('<button'), false)
    assert.match(reference({ client: { name: 'Acme', city: null, phone: null, phoneText: null, billTo: { name: null, address: null }, shipTo: { name: null, address: null } } }),
      /<button type="button"[^>]*aria-haspopup="dialog" title="Shipping and billing details">Acme Exports<\/button>/)
  })
  test('general terms are points; none, or not read yet, is said and never mistaken for the other', () => {
    assert.ok(reference().includes('<li>Prices are ex-factory.</li><li>GST extra.</li>'))
    assert.ok(text(reference({ generalTerms: [] })).includes(GENERAL_TERMS_EMPTY))
    const loading = text(reference({ loading: true, generalTerms: [] }))
    assert.ok(loading.includes('Loading') && !loading.includes(GENERAL_TERMS_EMPTY))
  })
})

// ── 8. Activity ───────────────────────────────────────────────────────────────

const entry = (n: number, over: Partial<OrderActivityItem> = {}): OrderActivityItem => ({
  key: `e${n}`, label: `Event ${n}`, detail: null, lines: [], actor: 'Ravi Menon', atIso: `2026-09-${String(28 - n).padStart(2, '0')}T04:30:00Z`, tone: 'neutral', ...over,
})
const trail = (items: OrderActivityItem[]) => renderToStaticMarkup(<OrderActivityList items={items} />)
const many = (count: number) => Array.from({ length: count }, (_, i) => entry(i + 1))

describe('Activity', () => {
  test('grouped by day: the time, what happened with its details, then who; no right-hand bar', () => {
    const html = trail([entry(1, { label: 'Order amended', detail: 'Running → On Hold', lines: ['Due date: 1 Oct → 8 Oct'] })])
    inOrder(text(html), ['27 Sept 2026'.slice(0, 6), '10:00 am', 'Order amended', 'Running → On Hold', 'Due date: 1 Oct → 8 Oct', 'Ravi Menon'])
    assert.equal(/<nav|Key events/.test(html), false)
  })
  test('one action is one line; its records are one click away, not dropped', () => {
    const at = '2026-09-20T04:30:00Z'
    const html = trail([entry(1, { label: 'Order amended', atIso: at }), entry(2, { label: 'PI approved', atIso: at, important: true, tone: 'green' }), entry(3, { atIso: '2026-09-20T04:20:00Z' })])
    assert.ok(text(html).includes('PI approved 2 records') && !text(html).includes('Order amended'))
    assert.match(html, /aria-expanded="false"/)
    assert.ok(text(html).includes('2 events'))
  })
  test('five lines, then View all; five or fewer have no control', () => {
    const html = trail(many(13))
    assert.ok(text(html).includes('Event 5') && !text(html).includes('Event 6') && text(html).includes('View all 13 events'))
    assert.match(html, /aria-expanded="false" aria-controls="order-activity-list"/)
    const few = trail(many(5))
    assert.ok(text(few).includes('5 events') && !few.includes('aria-expanded'))
  })
  test('what is new since the last visit is counted and marked in words', () => {
    const html = trail([entry(1, { isNew: true }), entry(2, { isNew: true }), entry(3)])
    assert.ok(text(html).includes('2 new since your last visit'))
    assert.equal((html.match(/>New<\/span>/g) ?? []).length, 2)
    assert.equal(/new since/i.test(trail([entry(1)])), false)
  })
  test('small records are behind a toggle that says how many', () => {
    const t = text(trail([entry(1), entry(2, { minor: true }), entry(3, { minor: true })]))
    assert.ok(t.includes('1 event') && t.includes('Show 2 minor events') && !t.includes('Event 2'))
    assert.ok(text(trail([entry(2, { minor: true })])).includes('No main activity yet.'))
    assert.equal(text(trail([entry(1)])).includes('minor event'), false)
  })
  test('an empty trail says so; a snake_case event reads as a sentence and real labels are untouched', () => {
    assert.ok(text(trail([])).includes(ACTIVITY_EMPTY))
    assert.equal(activityTitle('document_submission_operations_accepted'), 'Document submission operations accepted')
    assert.equal(activityTitle('PI V2'), 'PI V2')
  })
})

// ── The loading shell and the Sales highlight ─────────────────────────────────

describe('the loading shell', () => {
  test('is announced as busy, has the page\'s own shape and invents no figure', () => {
    const html = renderToStaticMarkup(<OrderDetailSkeleton />)
    assert.match(html, /role="status" aria-busy="true"/)
    inOrder(html, ['order-command-header', 'class="facts"', 'piHead', 'fileRow', 'Loading products', 'class="two"'])
    assert.ok(!/\d/.test(text(html)))
  })
  test('it is static: no animation, no timer, no read', () => {
    const src = read('src/app/orders/[id]/OrderWorkspace.tsx')
    assert.equal(/setTimeout|setInterval|useEffect|animation|supabase/.test(src.slice(src.indexOf('export function OrderDetailSkeleton'))), false)
  })
})

describe('the Sales highlight under the files', () => {
  test('a label, the BOE-only tag and the text as typed, with no card of its own; nothing without a remark', () => {
    const html = renderToStaticMarkup(<OrderHighlightRemarkBanner bare remark={'Walnut finish\nmatch the swatch'} />)
    assert.ok(html.includes('aria-label="Internal highlight"') && html.includes('BOE only') && html.includes('Walnut finish\nmatch the swatch'))
    assert.equal(/style=/.test(html), false)
    assert.equal(renderToStaticMarkup(<OrderHighlightRemarkBanner bare remark={null} />), '')
    assert.ok(renderToStaticMarkup(<OrderHighlightRemarkBanner remark="x" />).includes('box-shadow:inset 4px 0 0 #C48A1A'), 'the card elsewhere is unchanged')
  })
})
