/**
 * The Confirmed Order pieces, rendered: the address and payment dialogs, the
 * status pill, the overflow menu and the customization cell. The page's own
 * sections are in orderPage.render.test.tsx.
 *
 * Every component is a function of its props; these check what they SAY, that
 * nothing depends on colour alone, and that no URL or storage key reaches the
 * markup.
 *
 * Run:
 *   npx tsx --test "src/app/orders/**\/orderWorkspace.render.test.tsx"
 */

import '@/lib/testing/cssModuleStub'
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { MoreActionsMenu, OrderPaymentListDialog, OrderAddressesDialog, OrderStatusPill } from './OrderWorkspace'
import {
  PAYMENT_DETAIL_BACK,
  PAYMENT_DETAIL_TITLE,
  PAYMENT_DETAIL_UNAVAILABLE,
  PAYMENT_DETAIL_VIEW,
  PAYMENT_LIST_EMPTY,
  PAYMENT_LIST_TITLE,
  orderPaymentList,
  paymentDetailFields,
} from '@/lib/orders/orderPaymentLists'
import { OrderCustomizationCell } from './OrderPiSections'
import { buildOrderFinancePosition, type OrderFinancePaymentRow } from '@/lib/finance/orderFinancePosition'

const text = (html: string): string =>
  html.replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')

describe('the shipping and billing details', () => {
  test('the dialog states billing and shipping separately, verbatim', () => {
    const html = renderToStaticMarkup(<OrderAddressesDialog onClose={() => {}} client={{
      name: 'Acme', city: 'Jaipur', phone: null, phoneText: null,
      billTo: { name: 'Acme Billing', address: '1 Bill Road, Jaipur' },
      shipTo: { name: null, address: '9 Dock Lane, Nashik' },
    }} />)
    const body = text(html)
    assert.ok(body.includes('Billing details Copy Acme Billing 1 Bill Road, Jaipur'))
    assert.ok(body.includes('Shipping details Copy Not provided 9 Dock Lane, Nashik'))
    assert.match(html, /role="dialog"/)
  })

  test('with no client read the dialog still opens and says Not provided', () => {
    const body = text(renderToStaticMarkup(<OrderAddressesDialog onClose={() => {}} client={null} />))
    // The client strip (name, place, contact) and the two empty address cards.
    assert.equal((body.match(/Not provided/g) ?? []).length, 5)
    assert.equal(body.includes('Copy'), false, 'nothing to copy from an empty card')
  })
})

describe('the status pill', () => {
  test('says the status in words, in the tone it was given', () => {
    const html = renderToStaticMarkup(<OrderStatusPill label="In Production" tone="blue" />)
    assert.ok(text(html).includes('In Production'))
    assert.ok(html.includes('order-status-pill'))
  })

  test('every tone is paintable — no status can render without a colour', () => {
    for (const tone of ['neutral', 'blue', 'green', 'amber', 'red'] as const) {
      const html = renderToStaticMarkup(<OrderStatusPill label="X" tone={tone} />)
      assert.match(html, /background:/, tone)
    }
  })

  test('the WORD carries the meaning — colour is never the only signal', () => {
    // A reader who cannot tell amber from red still reads "Cancelled".
    assert.ok(text(renderToStaticMarkup(<OrderStatusPill label="Cancelled" tone="red" />)).includes('Cancelled'))
  })
})

// ── The payment section ───────────────────────────────────────────────────────

const payment = (over: Partial<OrderFinancePaymentRow>): OrderFinancePaymentRow => ({
  id: over.id ?? 'p1',
  client_name: 'Vittaazio', amount: 750000, payment_date: '2026-09-01', payment_mode: 'hdfc',
  order_number: '0524', status: 'approved_linked',
  allocatedAmount: 750000, source: 'allocation',
  exactAmount: '750000.00', exactAllocatedAmount: '750000.00',
  isPartialShare: false, attributionBasis: 'allocation',
  ...over,
} as OrderFinancePaymentRow)

describe('the payment figures', () => {
  test('the figures themselves are unchanged — same builder, same arithmetic', () => {
    // Nothing in this pass touched a money rule. The position is the one the
    // shared builder produces, and the section only rearranges its output.
    const finance = buildOrderFinancePosition([payment({})], 1564090, 1325500)
    assert.equal(finance.verified, '750000.00')
    assert.equal(finance.awaitingVerification, '0')
    assert.equal(finance.received, '750000.00')
    assert.equal(finance.pendingBalance, '814090.00')
    // The share is of the Total before GST (13,25,500), not the Order value.
    assert.equal(finance.verifiedPercent, '56.58')
    assert.equal(finance.advanceBase, '1325500')
  })
})

// ── The payments behind a figure ───────────────────────────────

/** What the lazy read returns for each payment, once it has been allowed. */
const FIELDS = {
  p1: paymentDetailFields({
    human_payment_id: 'PAY-2026-0311', received_in: 'company_account',
    proof_note: 'NEFT reference N260901.', sales_note: 'Advance on 0524.',
    approved_at: '2026-09-02T10:14:00Z',
  }),
  p2: paymentDetailFields({
    human_payment_id: 'PAY-2026-0402', admin_note: 'Which invoice is this against?',
    clarification_requested_at: '2026-09-15T04:00:00Z',
  }),
  /** Signed off by somebody the reader's RLS does show them. */
  p3: paymentDetailFields({
    human_payment_id: 'PAY-2026-0455',
    approved_at: '2026-09-04T09:00:00Z',
    approved_by_user: { full_name: 'Meera Raghunathan' },
  }),
}

const dialog = (
  rows: OrderFinancePaymentRow[],
  kind: 'verified' | 'awaiting',
  over: {
    openId?: string | null
    /** Finance module entry. DEFAULTS TO TRUE so the list tests are unchanged. */
    canViewDetails?: boolean
    detail?: Parameters<typeof OrderPaymentListDialog>[0]['detail']
  } = {},
) => renderToStaticMarkup(
  <OrderPaymentListDialog
    kind={kind}
    rows={orderPaymentList(rows, kind)}
    formatDate={iso => (iso === null ? '—' : `${iso} formatted`)}
    formatDateTime={iso => (iso === null ? '—' : `${iso} at`)}
    canViewDetails={over.canViewDetails ?? true}
    openId={over.openId ?? null}
    detail={over.detail ?? null}
    onOpen={() => {}}
    onBack={() => {}}
    onClose={() => {}}
  />,
)

const awaitingRow = payment({
  id: 'p2', status: 'pending_approval', amount: 100000, allocatedAmount: 100000,
  exactAmount: '100000.00', exactAllocatedAmount: '100000.00',
  payment_date: '2026-09-14', payment_mode: 'cash', client_name: 'Vittaazio',
})

describe('the payments behind a figure', () => {
  test('the VERIFIED dialog lists only payments Finance has confirmed', () => {
    const html = dialog([payment({}), awaitingRow], 'verified')
    const body = text(html)
    assert.ok(body.includes(PAYMENT_LIST_TITLE.verified))
    assert.ok(body.includes('₹7,50,000.00'), 'the verified payment')
    assert.equal(body.includes('₹1,00,000.00'), false, 'the awaiting one belongs to the other list')
    assert.equal((html.match(/order-pay-list-row/g) ?? []).length, 1)
  })

  test('the AWAITING dialog is the same dialog, filtered the other way', () => {
    const html = dialog([payment({}), awaitingRow], 'awaiting')
    const body = text(html)
    assert.ok(body.includes(PAYMENT_LIST_TITLE.awaiting))
    assert.ok(body.includes('₹1,00,000.00'))
    assert.equal(body.includes('₹7,50,000.00'), false)
  })

  test('a REJECTED payment is in neither list, exactly as it is in neither figure', () => {
    const rejected = payment({ id: 'p3', status: 'rejected' })
    for (const kind of ['verified', 'awaiting'] as const) {
      assert.equal(text(dialog([rejected], kind)).includes('₹7,50,000.00'), false, kind)
    }
  })

  test('each row says the useful things, and no more', () => {
    const body = text(dialog([payment({})], 'verified'))
    // The payer is named ONCE, in the header, when every row shares it (owner, 2026-10-26).
    for (const s of ['₹7,50,000.00', 'Date', '2026-09-01 formatted', 'Mode', 'Vittaazio', '1 payment']) {
      assert.ok(body.includes(s), s)
    }
    assert.equal(body.includes('Client'), false, 'not repeated on the row')
  })

  test('the status is stated only where it distinguishes anything', () => {
    // Every row in the verified list is verified; captioning each one so says
    // nothing. A row awaiting Finance may be pending or need clarification.
    assert.equal(text(dialog([payment({})], 'verified')).includes('Status'), false)
    // The shared tracker (20270506000000): Recorded, then the status word.
    const awaiting = text(dialog([awaitingRow], 'awaiting'))
    assert.ok(awaiting.includes('Status') && awaiting.includes('Recorded') && awaiting.includes('Waiting for Finance'))
  })

  test('A SPLIT PAYMENT SHOWS THIS ORDER’S SHARE, never the full amount as the figure', () => {
    const split = payment({
      id: 'p4', amount: 500000, allocatedAmount: 200000,
      exactAmount: '500000.00', exactAllocatedAmount: '200000.00', isPartialShare: true,
    })
    const body = text(dialog([split], 'verified'))
    const amount = body.indexOf('₹2,00,000.00')
    const full = body.indexOf('₹5,00,000.00')
    assert.ok(amount > 0, "this Order's allocated share leads the row")
    assert.ok(full > amount, 'and the full payment is stated only underneath it')
    assert.ok(body.includes('allocated from ₹5,00,000.00 received'))
    // And the summary counts the SAME share, so the two cannot disagree.
    assert.equal(buildOrderFinancePosition([split], 1564090).verified, '200000.00')
  })

  test('an ordinary payment does NOT explain itself — that line is for splits only', () => {
    assert.equal(text(dialog([payment({})], 'verified')).includes('allocated from'), false)
  })

  test('the AWAITING zero state opens and says so', () => {
    const html = dialog([payment({})], 'awaiting')
    assert.ok(text(html).includes(PAYMENT_LIST_EMPTY.awaiting))
    assert.equal(PAYMENT_LIST_EMPTY.awaiting, 'No payments awaiting verification.')
    // It is still a dialog: the reader gets an answer, not a dead control.
    assert.match(html, /role="dialog"/)
    assert.equal((html.match(/order-pay-list-row/g) ?? []).length, 0)
  })

  test('the VERIFIED zero state does the same', () => {
    assert.ok(text(dialog([], 'verified')).includes(PAYMENT_LIST_EMPTY.verified))
  })

  test('THE DOOR TO THE REST OF THE RECORD OPENS HERE, not in Finance', () => {
    // It was a link into the Finance module — a different layout, and the Order
    // lost behind it. It is a button now, and everything it used to go for is
    // on the row this dialog already holds.
    const html = dialog([payment({})], 'verified')
    assert.equal(/<a |href=/.test(html), false, 'nothing in the dialog navigates')
    assert.equal(/Finance record/.test(text(html)), false)
    assert.ok(text(html).includes(PAYMENT_DETAIL_VIEW))
    assert.match(html, /<button[^>]*class="boe-btn boe-btn-secondary order-pay-list-link"/)
  })

  test('the list can be reached from either figure and says which it is', () => {
    assert.ok(text(dialog([payment({})], 'verified')).includes(PAYMENT_LIST_TITLE.verified))
    assert.ok(text(dialog([awaitingRow], 'awaiting')).includes(PAYMENT_LIST_TITLE.awaiting))
  })

  test('it is a proper dialog: labelled, modal, and closable', () => {
    const html = dialog([payment({})], 'verified')
    assert.match(html, /role="dialog"/)
    assert.match(html, /aria-modal="true"/)
    assert.match(html, new RegExp(`aria-label="${PAYMENT_LIST_TITLE.verified}"`))
    assert.match(html, /aria-label="Close"/)
  })

  test('the allocation semantics are stated, not assumed', () => {
    assert.ok(text(dialog([payment({})], 'verified')).includes("Amounts are this Order's allocated share"))
  })
})

// ── One payment's own record, in the same dialog ──────────────────────────────

describe('the payment detail', () => {
  const detail = (rows = [payment({})], kind: 'verified' | 'awaiting' = 'verified', openId = 'p1') =>
    dialog(rows, kind, {
      openId,
      detail: { state: 'ready', paymentId: openId, fields: FIELDS[openId as 'p1' | 'p2'] ?? FIELDS.p1 },
    })

  test('it is the SAME dialog, retitled — not a second one stacked on the first', () => {
    const html = detail()
    assert.equal((html.match(/role="dialog"/g) ?? []).length, 1)
    assert.match(html, new RegExp(`aria-label="${PAYMENT_DETAIL_TITLE}"`))
    assert.match(html, /aria-label="Close"/)
    // And the list it came from is not also on screen.
    assert.equal(html.includes('order-pay-list-row'), false)
  })

  test('Back returns to the list INSIDE the dialog, never through the browser', () => {
    const html = detail()
    assert.ok(text(html).includes(PAYMENT_DETAIL_BACK))
    assert.match(html, /<button[^>]*class="boe-btn boe-btn-text order-pay-detail-back"/)
    assert.equal(/history\.back|<a |href=/.test(html), false)
  })

  test('IT DOES NOT NAVIGATE TO FINANCE, or anywhere else', () => {
    assert.equal(/<a |href=|\/finance/.test(detail()), false)
  })

  test('states the useful fields of the payment it was opened for', () => {
    const body = text(detail())
    for (const s of ['Allocated to this Order', '₹7,50,000.00',
                     'Payment date', '2026-09-01 formatted',
                     'Mode', 'Payer', 'Vittaazio',
                     'Payment reference', 'PAY-2026-0311',
                     'Verification', 'Verified',
                     'Received in', 'Company account',
                     'Verified on', '2026-09-02T10:14:00Z at']) {
      assert.ok(body.includes(s), s)
    }
  })

  test('and the notes somebody actually wrote, each only where it exists', () => {
    const body = text(detail())
    assert.ok(body.includes('Reference / UTR'))
    assert.ok(body.includes('NEFT reference N260901.'))
    assert.ok(body.includes('Sales note'))
    // No Finance note on this payment, so no empty heading for one.
    assert.equal(body.includes('Finance note'), false)
  })

  test('a clarification carries its note and its moment', () => {
    const body = text(detail([awaitingRow], 'awaiting', 'p2'))
    assert.ok(body.includes('Clarification asked'))
    assert.ok(body.includes('Finance note'))
    assert.ok(body.includes('Which invoice is this against?'))
  })

  test('A SPLIT PAYMENT SHOWS BOTH FIGURES, and says which is which', () => {
    const split = payment({
      id: 'p1', amount: 500000, allocatedAmount: 200000,
      exactAmount: '500000.00', exactAllocatedAmount: '200000.00', isPartialShare: true,
    })
    const body = text(detail([split]))
    const share = body.indexOf('Allocated to this Order ₹2,00,000.00')
    const full = body.indexOf('Full payment ₹5,00,000.00')
    assert.ok(share > 0, "this Order's share is named and stated")
    assert.ok(full > share, 'and the whole payment after it, never in its place')
    assert.ok(body.includes('Only the share allocated to this Order is counted'))
    // The summary counts the SAME share, so the two cannot disagree.
    assert.equal(buildOrderFinancePosition([split], 1564090).verified, '200000.00')
  })

  test('an ordinary payment states one figure, not the same figure twice', () => {
    const body = text(detail())
    assert.equal(body.includes('Full payment'), false)
    assert.equal((body.match(/₹7,50,000\.00/g) ?? []).length, 1)
  })

  test('a field the record has not got is absent, never blank or invented', () => {
    // p5's fetched record carries nothing: no reference, no received-in, no notes.
    const bare = payment({ id: 'p5' })
    const body = text(dialog([bare], 'verified', {
      openId: 'p5', detail: { state: 'ready', paymentId: 'p5', fields: paymentDetailFields({}) },
    }))
    for (const absent of ['Payment reference', 'Received in', 'Verified on', 'Reference / UTR', 'Finance note']) {
      assert.equal(body.includes(absent), false, absent)
    }
    // What it does have is still stated.
    assert.ok(body.includes('Allocated to this Order'))
    assert.ok(body.includes('Verification'))
  })

  test('an id nothing matches falls back to the list rather than an empty pane', () => {
    const html = dialog([payment({})], 'verified', { openId: 'nope' })
    assert.match(html, new RegExp(`aria-label="${PAYMENT_LIST_TITLE.verified}"`))
    assert.ok(html.includes('order-pay-list-row'))
  })

  test('while the record is still coming, the dialog says so', () => {
    const html = dialog([payment({})], 'verified', {
      openId: 'p1', detail: { state: 'loading', paymentId: 'p1' },
    })
    assert.match(html, /role="status"/)
    const body = text(html)
    // The Order's own facts are already there; Finance's are not claimed yet.
    assert.ok(body.includes('Allocated to this Order'))
    assert.equal(body.includes('Payment reference'), false)
  })

  test('a refused record says so, and is never drawn as an empty one', () => {
    const html = dialog([payment({})], 'verified', {
      openId: 'p1', detail: { state: 'error', paymentId: 'p1', message: PAYMENT_DETAIL_UNAVAILABLE },
    })
    assert.match(html, /role="alert"/)
    assert.ok(text(html).includes(PAYMENT_DETAIL_UNAVAILABLE))
  })

  // ── Who signed it off ──

  test('WHO VERIFIED IT IS NAMED, beside when it was verified', () => {
    const body = text(dialog([payment({})], 'verified', {
      openId: 'p1', detail: { state: 'ready', paymentId: 'p1', fields: FIELDS.p3 },
    }))
    assert.ok(body.includes('Verified by'))
    assert.ok(body.includes('Meera Raghunathan'))
  })

  test('and where the reader may not see that person, the line is ABSENT — never a uuid', () => {
    // approved_by_user comes back null when the reader's RLS does not show
    // them the approver. The record still states WHEN it was verified.
    const fields = paymentDetailFields({
      approved_at: '2026-09-04T09:00:00Z', approved_by_user: null,
    })
    const body = text(dialog([payment({})], 'verified', {
      openId: 'p1', detail: { state: 'ready', paymentId: 'p1', fields },
    }))
    assert.equal(body.includes('Verified by'), false)
    assert.ok(body.includes('Verified on'))
    // Nothing that looks like an id reaches the screen.
    assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(body), false)
  })

  // ── A record belongs to ONE payment ──

  test('A RECORD FETCHED FOR ANOTHER PAYMENT IS NOT DRAWN UNDER THIS ONE', () => {
    // The state is a single slot, and a detail read is asynchronous: this is
    // the shape a late response for a payment the reader LEFT would arrive in.
    // It must read as "still loading", never as this payment's record.
    const body = text(dialog([payment({}), payment({ id: 'p2' })], 'verified', {
      openId: 'p1', detail: { state: 'ready', paymentId: 'p2', fields: FIELDS.p2 },
    }))
    assert.equal(body.includes('PAY-2026-0402'), false, "another payment's reference was drawn")
    assert.equal(body.includes('Which invoice is this against?'), false)
    // And the payment actually open still states its own facts.
    assert.ok(body.includes('Allocated to this Order'))
  })

  test('nor is another payment’s REFUSAL or SPINNER shown as this one’s', () => {
    const refused = dialog([payment({}), payment({ id: 'p2' })], 'verified', {
      openId: 'p1', detail: { state: 'error', paymentId: 'p2', message: PAYMENT_DETAIL_UNAVAILABLE },
    })
    assert.equal(refused.includes('role="alert"'), false)
    assert.equal(text(refused).includes(PAYMENT_DETAIL_UNAVAILABLE), false)

    const loading = dialog([payment({}), payment({ id: 'p2' })], 'verified', {
      openId: 'p1', detail: { state: 'loading', paymentId: 'p2' },
    })
    assert.equal(loading.includes('role="status"'), false)
  })
})

// ── Two audiences ─────────────────────────────────────────────────────────────

describe('a reader who may see the Order but NOT enter Finance', () => {
  const noFinance = (over: Parameters<typeof dialog>[2] = {}) =>
    dialog([payment({}), payment({ id: 'p5', isPartialShare: true, amount: 500000,
      exactAmount: '500000.00', exactAllocatedAmount: '200000.00', allocatedAmount: 200000 })],
      'verified', { ...over, canViewDetails: false })

  test('still gets the brief list the Order is built from', () => {
    const body = text(noFinance())
    for (const s of ['₹7,50,000.00', 'Date', 'Mode', 'Vittaazio']) {
      assert.ok(body.includes(s), s)
    }
    // And the allocation fact, which is the Order's own, not Finance's.
    assert.ok(body.includes('allocated from ₹5,00,000.00 received'))
  })

  test('IS OFFERED NO View details CONTROL AT ALL', () => {
    const html = noFinance()
    assert.equal(text(html).includes(PAYMENT_DETAIL_VIEW), false)
    assert.equal(html.includes('order-pay-list-link'), false)
  })

  test('CANNOT REACH THE DETAIL VIEW even with an openId and a fetched record', () => {
    // The capability decides, not the state. A leftover or forced openId draws
    // the list, and the fields handed in are drawn nowhere.
    const html = noFinance({
      openId: 'p1', detail: { state: 'ready', paymentId: 'p1', fields: FIELDS.p1 },
    })
    assert.match(html, new RegExp(`aria-label="${PAYMENT_LIST_TITLE.verified}"`))
    assert.equal(html.includes('order-pay-detail'), false)
    assert.equal(text(html).includes(PAYMENT_DETAIL_BACK), false)
  })

  test('IS NOT INVITED TO OPEN WHAT IT CANNOT OPEN', () => {
    // The allocation rule is the same sentence for everybody; the invitation
    // that follows it is not.
    const body = text(noFinance())
    assert.ok(body.includes("Amounts are this Order's allocated share"))
    assert.equal(body.includes('Open a payment to see the whole of it'), false)
    // And a Finance reader still gets it.
    assert.ok(text(dialog([payment({})], 'verified')).includes('Open a payment to see the whole of it'))
  })

  test('SEES NONE OF FINANCE\'S OWN RECORD, in any state', () => {
    for (const detail of [
      null,
      { state: 'loading', paymentId: 'p1' } as const,
      { state: 'ready', paymentId: 'p1', fields: FIELDS.p1 } as const,
      { state: 'error', paymentId: 'p1', message: PAYMENT_DETAIL_UNAVAILABLE } as const,
    ]) {
      const body = text(noFinance({ openId: 'p1', detail }))
      for (const secret of ['PAY-2026-0311', 'Company account', 'NEFT reference N260901.',
                            'Advance on 0524.', 'Payment reference', 'Received in',
                            'Verified on', 'Reference / UTR', 'Sales note', 'Finance note']) {
        assert.equal(body.includes(secret), false, secret + ' reached a non-Finance reader')
      }
    }
  })
})

describe('a reader who holds Finance module entry', () => {
  test('is offered View details and can open the record in the same dialog', () => {
    const list = dialog([payment({})], 'verified')
    assert.ok(text(list).includes(PAYMENT_DETAIL_VIEW))
    assert.match(list, /<button[^>]*class="boe-btn boe-btn-secondary order-pay-list-link"/)

    const open = dialog([payment({})], 'verified', {
      openId: 'p1', detail: { state: 'ready', paymentId: 'p1', fields: FIELDS.p1 },
    })
    assert.match(open, new RegExp(`aria-label="${PAYMENT_DETAIL_TITLE}"`))
    const body = text(open)
    assert.ok(body.includes('PAY-2026-0311'))
    assert.ok(body.includes('Company account'))
    assert.ok(body.includes('NEFT reference N260901.'))
  })

  test('and it is still ONE dialog, on this page', () => {
    const html = dialog([payment({})], 'verified', {
      openId: 'p1', detail: { state: 'ready', paymentId: 'p1', fields: FIELDS.p1 },
    })
    assert.equal((html.match(/role="dialog"/g) ?? []).length, 1)
    assert.equal(/<a |href=|\/finance/.test(html), false)
  })
})

// ── The overflow menu ─────────────────────────────────────────────────────────

describe('the overflow menu', () => {
  test('renders nothing when it would hold nothing', () => {
    assert.equal(renderToStaticMarkup(<MoreActionsMenu items={[]} onSelect={() => {}} />), '')
  })

  test('is a labelled menu button, closed by default', () => {
    const html = renderToStaticMarkup(
      <MoreActionsMenu items={[{ key: 'cleanup', label: 'Clean Up Test Transaction' }]} onSelect={() => {}} />,
    )
    assert.match(html, /aria-label="More actions"/)
    assert.match(html, /aria-haspopup="menu"/)
    assert.match(html, /aria-expanded="false"/)
    assert.ok(!html.includes('role="menu"'), 'the panel is not in the document until it opens')
  })
})

// ── The customization cell ────────────────────────────────────────────────────

describe('the customization cell on the Order', () => {
  test('keeps the instruction fully readable in dark text, with no word of its own', () => {
    const html = renderToStaticMarkup(
      <OrderCustomizationCell text="Charcoal weave, brass caps" thumbnails={[]} compact={false} />,
    )
    // The owner removed the CUSTOM mark: the column's head already says it.
    assert.equal(text(html).trim(), 'Charcoal weave, brass caps')
    assert.ok(html.includes('order-custom'))
    assert.ok(!/color:#9B1C25|color:#B42332;font-weight:600/.test(html), 'the words are not printed in red')
  })

  test('a phone card shows its one label above the instruction', () => {
    const html = renderToStaticMarkup(
      <OrderCustomizationCell label="Customization" text="Charcoal weave" thumbnails={[]} compact />,
    )
    assert.equal(text(html).trim(), 'Customization Charcoal weave')
  })

  test('a line with nothing custom is quiet: no ground', () => {
    const html = renderToStaticMarkup(<OrderCustomizationCell text={null} thumbnails={[]} compact={false} />)
    assert.ok(!html.includes('class="order-custom"'))
  })
})

describe('the payment list header and rows (owner, 2026-10-26)', () => {
  test('the header states the payer once, the count and the sum of this Order\'s shares', () => {
    const rows = [payment({}), payment({ id: 'p2', exactAmount: '250000.00', exactAllocatedAmount: '250000.00' })]
    const html = dialog(rows, 'verified')
    const body = text(html)
    assert.ok(body.includes('Vittaazio · 2 payments'))
    assert.ok(body.includes('₹10,00,000.00'), 'the sum of ₹7,50,000.00 and ₹2,50,000.00')
    assert.match(html, /class="order-pay-sum-total"/)
  })

  test('a payer that differs from the header is named on its own row', () => {
    const body = text(dialog([payment({}), payment({ id: 'p2', client_name: 'Someone Else' })], 'verified'))
    assert.ok(body.includes('Client Someone Else'))
  })

  test('the footnote is pinned under the list, once, in the dialog footer', () => {
    const html = dialog([payment({})], 'verified')
    assert.equal((html.match(/class="order-modal-foot"/g) ?? []).length, 1)
    assert.ok(text(html.slice(html.indexOf('order-modal-foot'))).includes("Amounts are this Order's allocated share"))
  })
})

describe('the shipping and billing dialog (owner, 2026-10-26)', () => {
  const dialogFor = (client: Parameters<typeof OrderAddressesDialog>[0]['client']) =>
    renderToStaticMarkup(<OrderAddressesDialog onClose={() => {}} client={client} />)
  const PORTAL = 'Building No./Flat No.: 160 Name Of Premises/Building: Tiverton Bungalow Road/Street: Coonoor Road City/Town/Village: Ooty State: Tamil Nadu PIN Code: 643001'

  test('who first (client, place, contact), then billing and shipping side by side', () => {
    const html = dialogFor({
      name: 'Hotel Alankar', city: 'Ooty', phone: { label: '+91 98765 43210', tel: '+919876543210' }, phoneText: null,
      billTo: { name: 'Hotel Alankar', address: PORTAL }, shipTo: { name: null, address: null },
    })
    assert.ok(html.indexOf('order-addr-who') < html.indexOf('order-addr-grid'))
    assert.ok(text(html).includes('+91 98765 43210'))
    assert.equal(/href=/.test(html), false, 'the content area carries no links')
    assert.ok(html.indexOf('Billing details') < html.indexOf('Shipping details'))
  })

  test('the portal text is broken into labelled lines; text that is not that shape is shown as stored', () => {
    const split = dialogFor({ name: 'A', city: null, phone: null, phoneText: null, billTo: { name: 'A', address: PORTAL }, shipTo: { name: null, address: '9 Dock Lane, Nashik' } })
    const t = text(split)
    assert.ok(t.includes('Flat / building 160') && t.includes('Road Coonoor Road') && t.includes('PIN 643001'))
    assert.ok(t.includes('9 Dock Lane, Nashik'), 'shown exactly as stored')
  })

  test('an absent shipping address is a quiet dashed card; an identical one says Same as billing', () => {
    const none = dialogFor({ name: 'A', city: null, phone: null, phoneText: null, billTo: { name: 'A', address: '1 Road' }, shipTo: { name: null, address: null } })
    assert.match(none, /order-addr-block order-addr-block--empty/)
    const same = dialogFor({ name: 'A', city: null, phone: null, phoneText: null, billTo: { name: 'A', address: '1 Road' }, shipTo: { name: 'A', address: '1  road' } })
    assert.ok(text(same).includes('Same as billing'))
    assert.equal(text(none).includes('Same as billing'), false)
  })
})
