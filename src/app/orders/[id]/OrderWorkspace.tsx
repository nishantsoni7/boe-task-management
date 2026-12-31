'use client'

// THE CONFIRMED ORDER WORKSPACE — the presentational pieces of /orders/[id].
//
// PAGE-OWNED, like OrderPiSections.tsx beside it: nothing else renders these.
// EVERY COMPONENT BELOW IS A FUNCTION OF ITS PROPS. Nothing here fetches,
// writes, authorizes or decides. What needs attention, how the health card
// reads, which action is primary and how much of the trail is shown are
// decided by ../../../lib/orders/orderWorkspace; the page decides which
// controls exist from the capabilities the database resolved. These draw the
// answers.
//
// THE VISUAL LANGUAGE IS THE EXISTING ONE. Cards are the shared PiCard the PI
// sections already use, buttons are the record-header actions the Assets and
// Order Request screens introduced, and every colour is a token.

import { PaymentCashLine } from '@/components/finance/PaymentCashLine'
import { isTrackedPaymentMode } from '@/lib/finance/cashJourney'
import { useState } from 'react'
import { AlertTriangle, MapPin, Phone } from 'lucide-react'
import { colors } from '@/lib/tokens'
import { formatMoney, formatPercent } from '@/lib/finance/piPaymentView'
import { formatInr } from '@/lib/pi/previewView'
import { countedOnPi, rupeesBeside, storedMoney } from '@/lib/pi/usdMoney'
import { PaymentUsdRate } from '@/components/orders/PaymentUsdRate'
import { type OrderFinancePosition } from '@/lib/finance/orderFinancePosition'
import { EDIT_PAYMENT_LABEL } from '@/components/orders/PiPaymentCard'
import { PAYMENT_MODE_LABEL, customerDisplayName } from '@/lib/finance/paymentEntry'
import { isCorrectablePayment, piPaymentStatusLabel } from '@/lib/finance/piPaymentView'
import {
  PAYMENT_DETAIL_BACK,
  PAYMENT_DETAIL_SPLIT_NOTE,
  PAYMENT_DETAIL_TITLE,
  PAYMENT_DETAIL_VIEW,
  paymentListCaption,
  PAYMENT_LIST_EMPTY,
  PAYMENT_LIST_TITLE,
  RECEIVED_IN_LABEL,
  orderPaymentById,
  paymentDetailFor,
  type OrderPaymentDetailState,
  type OrderPaymentListKind,
  type OrderPaymentListRow,
} from '@/lib/orders/orderPaymentLists'
import type { BarGate } from '@/lib/orders/orderBarGates'
import { percentText, type AdvanceReadiness } from '@/lib/orders/advanceReadiness'
import { activityDays, activityLines, activityTime, headerNeeds, paymentBar, withoutZeroPaise, type ActivityTone } from '@/lib/orders/orderPageLayout'
import styles from './orderPage.module.css'
import { commonPayer, paymentListSummary } from '@/lib/orders/orderPaymentListSummary'
import { addressForCopy, sameAddress, splitAddress } from '@/lib/orders/addressLines'
import { NOT_PROVIDED, type ClientDetails } from '@/app/orders/drafts/[submissionId]/piDetailView'
import { ACTIVITY_FILTERS, type ActivityCategory } from '@/lib/orders/orderActivityCategory'
import { OrderModalShell } from './OrderStatusWorkspace'
import { PaymentTracker } from '@/components/finance/PaymentTracker'
import {
  activityToggleLabel,
  activityWindow,
  attentionAriaLabel,
  ORDER_ADDRESSES_LINK,
  type OrderAttentionItem,
  type WorkspaceTone,
} from '@/lib/orders/orderWorkspace'

// ── Shared chrome ─────────────────────────────────────────────────────────────

/** The compact header every section on this page uses: one line, no slack. */
export const SECTION_HEADER_STYLE: React.CSSProperties = { padding: '9px 16px' }

// ── The header's "Needs attention" line ───────────────────────────────────────

/** Every missing detail in one sentence, then any other problem, under the facts line. Nothing to say: nothing drawn. */
export function OrderNeedsLine({ items, held, actions }: {
  items: readonly OrderAttentionItem[]
  /** Production is on hold for the advance: said here as well as in Payment. */
  held: boolean
  /** Aligning production again, when that is what the Order waits for. */
  actions?: React.ReactNode
}) {
  const lines = headerNeeds(items, held)
  if (lines.length === 0 && !actions) return null
  return (
    <section className={styles.needs} aria-label={attentionAriaLabel(items)}>
      <AlertTriangle size={16} strokeWidth={1.9} aria-hidden="true" />
      <b>Needs attention</b>
      <p>{lines.map(l => <span key={l.key}>{l.text}</span>)}</p>
      {actions}
    </section>
  )
}

/**
 * THE CLIENT'S BILLING AND SHIPPING DETAILS, in a dialog (redesigned 2026-10-26).
 *
 * WHO FIRST, THEN WHERE: a strip with the client, the place and the contact,
 * then billing and shipping side by side. Both parties are printed from the
 * PI's own columns and never merged — where an order is BILLED and where it is
 * SHIPPED are different questions, including when the answer is the same, which
 * a quiet "Same as billing" tag says. The stored address is one run of text; it
 * is broken into labelled lines where that is safe (lib/orders/addressLines)
 * and shown exactly as stored where it is not. Each address can be copied. An
 * absent value says `Not provided` rather than leaving a blank.
 */
function AddressBlock({ heading, party, sameAsBilling = false }: {
  heading: string
  party: { name: string | null; address: string | null }
  sameAsBilling?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const lines = splitAddress(party.address)
  const empty = !party.name && !party.address
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(addressForCopy(party.name, party.address))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch { /* no clipboard here: the text is on screen to select */ }
  }
  return (
    <section className={empty ? 'order-addr-block order-addr-block--empty' : 'order-addr-block'} aria-label={heading}>
      <h3 className="order-addr-head">
        <span>{heading}</span>
        {sameAsBilling && <span className="order-addr-same">Same as billing</span>}
        {!empty && (
          <button type="button" className="boe-btn boe-btn-text order-addr-copy" onClick={() => { void copy() }}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        )}
      </h3>
      {empty ? (
        <p className="order-addr-none"><strong>{NOT_PROVIDED}</strong></p>
      ) : (
        <>
          <p className="order-addr-name">{party.name ?? NOT_PROVIDED}</p>
          {party.address === null ? (
            <p className="order-addr-address order-addr-missing">{NOT_PROVIDED}</p>
          ) : lines ? (
            <dl className="order-addr-lines">
              {lines.map(line => (
                <div key={line.label} className="order-addr-line"><dt>{line.label}</dt><dd>{line.value}</dd></div>
              ))}
            </dl>
          ) : (
            <p className="order-addr-address">{party.address}</p>
          )}
        </>
      )}
    </section>
  )
}

export function OrderAddressesDialog({ client, onClose }: {
  client: ClientDetails | null
  onClose: () => void
}) {
  const bill = client?.billTo ?? { name: null, address: null }
  const ship = client?.shipTo ?? { name: null, address: null }
  return (
    <OrderModalShell title={ORDER_ADDRESSES_LINK} wide onClose={onClose}>
      <section className="order-addr-who" aria-label="Client contact">
        <p className="order-addr-client">{client?.name ?? NOT_PROVIDED}</p>
        <p className="order-addr-pill"><MapPin size={13} strokeWidth={2} aria-hidden="true" />{client?.city ?? NOT_PROVIDED}</p>
        <p className="order-addr-pill">
          <Phone size={13} strokeWidth={2} aria-hidden="true" />
          {client?.phone?.label ?? client?.phoneText ?? NOT_PROVIDED}
        </p>
      </section>
      <div className="order-addr-grid">
        <AddressBlock heading="Billing details" party={bill} />
        <AddressBlock heading="Shipping details" party={ship} sameAsBilling={sameAddress(bill.address, ship.address)} />
      </div>
    </OrderModalShell>
  )
}

// ── The status pill ───────────────────────────────────────────────────────────

/**
 * THE STATUS, BESIDE THE ORDER NUMBER — "ORDER BOE-147  IN PRODUCTION".
 *
 * It used to be the first of six equal facts in the band below, which made the
 * one thing every reader opens this page to check indistinguishable from the
 * lead source. It is now a filled pill on the same line as the number, in the
 * status's own colour, at a size that carries across the room.
 *
 * COLOUR IS NOT THE MESSAGE. The word is the message; the tint only agrees
 * with it. Nothing on this page depends on a reader telling amber from red.
 */
export const STATUS_PILL_TONE: Record<WorkspaceTone, { bg: string; fg: string; border: string }> = {
  neutral: { bg: colors.raised,    fg: colors.secondary, border: colors.border },
  blue:    { bg: colors.blueTint,  fg: colors.blue,      border: 'rgba(51,90,134,0.30)' },
  green:   { bg: colors.greenTint, fg: '#276247',        border: 'rgba(39,98,71,0.32)' },
  amber:   { bg: colors.amberTint, fg: '#805B0D',        border: 'rgba(196,138,26,0.30)' },
  red:     { bg: colors.redTint,   fg: '#B42332',        border: 'rgba(180,35,50,0.32)' },
}

export function OrderStatusPill({ label, tone }: { label: string; tone: WorkspaceTone }) {
  const t = STATUS_PILL_TONE[tone]
  return (
    <span
      className="order-status-pill"
      style={{ background: t.bg, color: t.fg, borderColor: t.border }}
    >
      {label}
    </span>
  )
}

// ── The payment section ───────────────────────────────────────────────────────

export const PAYMENT_SECTION_TITLE = 'Payment'

/** The one creating action in this section. Finance’s own form does the work;
 *  this page only opens it. Named here with the section it sits in. */
export const ADD_PAYMENT_ACTION_LABEL = 'Add payment'
/** Money already in the bank, put on this Order (20271025000000). */
export const ALREADY_IN_BANK_ACTION_LABEL = 'Already in the bank'

/**
 * THE ONLY PAYMENT FIGURES ON THE PAGE (owner-approved mock-up, 29 Dec 2026): received on the left, what is left to
 * collect on the right, and one bar measured on the whole Order value, so its empty part IS the balance. The 40%
 * rule is still a share of the Total before GST; the bar only marks where that amount falls.
 *
 * EVERY FIGURE IS buildOrderFinancePosition'S or the advance readiness's. Nothing here adds money up, and the
 * payments behind each figure are one click away, for an empty set too when something was recorded.
 */
export function PaymentSummaryFigures({ finance, usd = null, loaded, onOpenList, advance, gate, terms = null, children }: {
  finance: OrderFinancePosition
  /** An export Order: figures print in dollars at its PI's rate, with the verified rupees beside. */
  usd?: { rate: number; rupees: number } | null
  /** False while the payment reads are still in flight. */
  loaded: boolean
  onOpenList: (kind: OrderPaymentListKind) => void
  advance: AdvanceReadiness | null
  /** How the advance stands, worded once for the facts line and this card (orderBarGates). */
  gate: BarGate
  /** The payment terms the PI states, or null. */
  terms?: string | null
  /** The shortfall strip (AdvanceGatePanel), between the bar and the rows. */
  children?: React.ReactNode
}) {
  if (!loaded) {
    return (
      <div role="status" aria-label="Loading payment summary" style={{ marginTop: 14 }}>
        <SkeletonBlock w="60%" h={28} />
        <div style={{ margin: '12px 0' }}><SkeletonBlock w="100%" h={10} /></div>
        <SkeletonBlock w="100%" h={76} />
      </div>
    )
  }
  const { counts, fullyPaid } = finance
  const wholeRupees = (v: Parameters<typeof formatMoney>[0]) => (usd ? storedMoney(usd.rate)(v == null ? null : Number(v)) : withoutZeroPaise(formatMoney(v)))
  const required = advance && advance.value_known !== false ? advance.required : null
  const bar = paymentBar({ orderValue: finance.orderValue, verified: finance.verified, awaiting: finance.awaitingVerification, required: fullyPaid ? null : required })
  const threshold = advance ? percentText(advance.threshold_percent) : ''
  const list = (kind: OrderPaymentListKind, count: number, word: string) => (
    <button type="button" className={`${styles.link}${kind === 'awaiting' ? ` ${styles.linkAmber}` : ''}`} onClick={() => onOpenList(kind)} aria-label={`${count} ${word}. Show the payments.`}>
      {count} {word}
    </button>
  )
  return (
    <>
      <div className={styles.money}>
        <div data-tone={fullyPaid ? 'green' : undefined}><span>Received and verified</span><strong>{wholeRupees(finance.verified)}</strong></div>
        {counts.awaiting > 0 && <div data-tone="amber"><span>Waiting for Finance</span><strong>{wholeRupees(finance.awaitingVerification)}</strong></div>}
        <div data-tone={fullyPaid ? 'green' : undefined}>
          <span>{fullyPaid ? 'Balance' : 'Balance to collect'}</span>
          <strong>{fullyPaid ? 'Fully paid' : wholeRupees(finance.pendingBalance)}</strong>
        </div>
      </div>
      {bar && (
        <>
          <div className={styles.bar} role="img" aria-label={`${wholeRupees(finance.verified)} verified and ${wholeRupees(finance.awaitingVerification)} waiting for Finance, of the Order value ${wholeRupees(finance.orderValue)}`}>
            <i style={{ width: `${bar.verified}%` }} />
            {bar.awaiting > 0 && <i data-part="awaiting" style={{ left: `${bar.verified}%`, width: `${bar.awaiting}%` }} />}
            {bar.advance !== null && <u style={{ left: `${bar.advance}%` }} />}
          </div>
          <div className={styles.under}>
            {/* Under its mark, but never cut off at the left edge or running into the Order value. */}
            {bar.advance !== null && <span style={{ left: `min(${bar.advance}%, 100% - 260px)`, transform: bar.advance > 15 ? 'translateX(-50%)' : undefined }}>{threshold} advance: {wholeRupees(required)}</span>}
            Order value {wholeRupees(finance.orderValue)}
          </div>
        </>
      )}
      {children}
      <dl className={styles.rows}>
        {!fullyPaid && (
          <div className={styles.row}>
            <dt>Advance</dt>
            <dd>
              {finance.advanceBase === null ? 'Total before GST not available' : `${formatPercent(finance.verifiedPercent)} of ${wholeRupees(finance.advanceBase)} before GST`}
              {gate.chip && <span className={styles.pill} data-tone={gate.chip.tone}>{gate.chip.text}</span>}
            </dd>
          </div>
        )}
        {usd && (
          <div className={styles.row}>
            <dt>In rupees</dt>
            <dd>{formatInr(usd.rupees)} verified · Order value {rupeesBeside(finance.orderValue === null ? null : Number(finance.orderValue), usd.rate) ?? '—'}</dd>
          </div>
        )}
        <div className={styles.row}>
          <dt>Payments</dt>
          <dd>
            {counts.verified > 0 ? list('verified', counts.verified, 'verified') : 'None verified'},{' '}
            {counts.awaiting > 0 ? list('awaiting', counts.awaiting, 'waiting') : 'none waiting'}
          </dd>
        </div>
        {terms && <div className={styles.row}><dt>Terms on the PI</dt><dd>{terms}</dd></div>}
      </dl>
    </>
  )
}

// ── The payments behind a figure ──────────────────

/**
 * THE ROWS BEHIND ONE OF THE TWO SUMMARY FIGURES, IN A DIALOG.
 *
 * WHY A DIALOG AND NOT A TABLE ON THE PAGE. The table that used to sit here was
 * open whether or not anybody wanted it, carried six columns to say four things,
 * and restated each payment's status beside a summary that had just grouped the
 * payments BY status. A reader who wants to know which payments make up a figure
 * clicks the figure; everybody else gets a section four lines long.
 *
 * ── TWO AUDIENCES, TWO AMOUNTS OF RECORD ──
 *
 * THE LIST IS FOR EVERYBODY WHO MAY READ THE ORDER. Its amounts are the Order's
 * own — the share allocated to it, when it was paid, how, by whom, and whether
 * Finance has decided yet. Those are facts about the Order, the totals above are
 * built from them, and a reader who may see the Order may see them.
 *
 * THE DETAIL IS FOR A FINANCE READER. The proof note, the clarification Finance
 * asked for, where the money landed and who signed it off are Finance's record
 * of its own work. They sat behind a Finance-module door when this was a link
 * into Finance, and they sit behind the same door now: `canViewDetails` is that
 * capability, `View details` is drawn only for it, and the page fetches the
 * fields only when it is true. A reader without it is offered no control, shown
 * no field, and — because the page never asks — has none of it in their browser.
 *
 * ROW-LEVEL ACCESS IS NOT THE SAME PERMISSION. That a reader may see a payment's
 * amount on their Order does not mean they may read Finance's notes about it,
 * and this component does not treat the two as one answer.
 *
 * THE AMOUNT IS THIS ORDER'S SHARE. `allocated` is the exact figure the summary
 * above is built from — never the payment's full ledger amount — so the rows and
 * the total they belong to cannot disagree. A payment that is only partly this
 * Order's says so under its own amount, which is the one case where the full
 * amount is worth printing at all.
 */
export function OrderPaymentListDialog({
  kind, rows, formatDate, formatDateTime,
  canViewDetails, openId, detail, onOpen, onBack, onClose, onEdit, summary, usd = null,
}: {
  kind: OrderPaymentListKind
  /** An export Order: each payment prints its dollars, the rupees received and the rate. */
  usd?: { rate: number; onSaved?: () => void | Promise<void> } | null
  rows: readonly OrderPaymentListRow[]
  /** The page's own date formatting, so one date reads the same everywhere. */
  formatDate: (iso: string | null) => string
  /** The page's own timestamp formatting, for the moments Finance decided. */
  formatDateTime: (iso: string | null) => string
  /**
   * Finance module entry, resolved by the page — the same capability that used
   * to decide whether the Finance record link existed. False hides the control
   * AND the detail view; it is not a styling hint.
   */
  canViewDetails: boolean
  /** The payment whose detail is showing, or null for the list. */
  openId: string | null
  /** The lazily fetched record for that payment, or null before it is asked for. */
  detail: OrderPaymentDetailState | null
  onOpen: (paymentId: string) => void
  onBack: () => void
  onClose: () => void
  /**
   * An administrator's correction of one payment, from the list. Null for
   * everybody else, and then no row draws the control. It opens Finance's own
   * edit form; the database decides again.
   */
  onEdit?: ((paymentId: string) => void) | null
  /**
   * The Order's position, said once under the title of the VERIFIED list: the
   * share of the Total before GST those payments make up, as words and as a
   * bar. Absent: the header states the count and the sum only.
   */
  summary?: { context: string; percent: number | null } | null
}) {
  // BOTH CONDITIONS, NOT EITHER. An openId without the capability draws the
  // list, so a state left over from anything cannot become a detail view.
  const open = canViewDetails ? orderPaymentById(rows, openId) : null

  // ── THE DETAIL, IN THE SAME DIALOG ──
  //
  // Not a second dialog stacked on the first, and not a page in Finance. A
  // reader who came from a figure to a list to one payment is still on the
  // Order, one Escape from where they started, with a Back that returns them to
  // the list rather than to whatever the browser remembers.
  if (open) {
    // THE STATE MUST BELONG TO THE PAYMENT ON SCREEN.
    //
    // A detail read is asynchronous and a reader can leave one payment for
    // another while the first is still in flight. `detail` is one slot, so
    // without this the answer for a payment the reader has LEFT would be drawn
    // under the one they are looking at — the right-hand side of the dialog
    // describing a different payment from the left. paymentDetailFor compares
    // the id the state carries against the one open here and yields null on
    // any mismatch, which draws as "still loading" rather than as a wrong
    // record. The page invalidates the abandoned read as well; this is the
    // half that guarantees nothing stale can REACH the screen.
    const own = paymentDetailFor(detail, open.id)
    const d = own?.state === 'ready' ? own.fields : null

    // THE ORDER'S OWN FACTS, from the row the list already had.
    const facts: { key: string; label: string; value: string }[] = [
      { key: 'share', label: 'Allocated to this Order', value: formatMoney(open.allocated) },
      // Stated ONLY when it differs. Printing "Full payment" equal to the share
      // on every ordinary row would invite a reader to look for a difference
      // that is not there.
      ...(open.isPartialShare
        ? [{ key: 'full', label: 'Full payment', value: formatMoney(open.full) }]
        : []),
      { key: 'date', label: 'Payment date', value: formatDate(open.dateIso) },
      { key: 'mode', label: 'Mode', value: PAYMENT_MODE_LABEL[open.mode ?? ''] ?? open.mode ?? '\u2014' },
      { key: 'payer', label: 'Payer', value: customerDisplayName(open.client) },
      ...(open.reference ? [{ key: 'order', label: 'Order reference', value: open.reference }] : []),
      { key: 'status', label: 'Verification', value: piPaymentStatusLabel(open.status) },
    ]

    // FINANCE'S OWN RECORD, from the read the page made only because this
    // reader holds Finance module entry.
    const financeFacts: { key: string; label: string; value: string }[] = d ? [
      ...(d.humanId ? [{ key: 'ref', label: 'Payment reference', value: d.humanId }] : []),
      ...(d.receivedIn
        ? [{ key: 'in', label: 'Received in', value: RECEIVED_IN_LABEL[d.receivedIn] ?? d.receivedIn }]
        : []),
      ...(d.approvedAtIso
        ? [{ key: 'approved', label: 'Verified on', value: formatDateTime(d.approvedAtIso) }]
        : []),
      // WHO, where the record names somebody the reader may see. Absent rather
      // than guessed: no uuid, and no "Unknown user" under a heading that
      // promises a person.
      ...(d.approvedByName
        ? [{ key: 'approver', label: 'Verified by', value: d.approvedByName }]
        : []),
      ...(d.clarificationAtIso
        ? [{ key: 'clarify', label: 'Clarification asked', value: formatDateTime(d.clarificationAtIso) }]
        : []),
      ...(d.rejectedAtIso
        ? [{ key: 'rejected', label: 'Rejected on', value: formatDateTime(d.rejectedAtIso) }]
        : []),
    ] : []

    // WHAT SOMEBODY WROTE ABOUT IT. Each is drawn only where it exists; an
    // empty heading over nothing is worse than no heading.
    const notes: { key: string; label: string; value: string }[] = d ? [
      ...(d.proofNote ? [{ key: 'proof', label: 'Reference / UTR', value: d.proofNote }] : []),
      ...(d.salesNote ? [{ key: 'sales', label: 'Sales note', value: d.salesNote }] : []),
      ...(d.adminNote ? [{ key: 'admin', label: 'Finance note', value: d.adminNote }] : []),
    ] : []

    return (
      <OrderModalShell title={PAYMENT_DETAIL_TITLE} subtitle={customerDisplayName(open.client)} wide onClose={onClose}>
        <button type="button" className="boe-btn boe-btn-text order-pay-detail-back" onClick={onBack}>
          {PAYMENT_DETAIL_BACK}
        </button>

        <dl className="order-pay-detail">
          {[...facts, ...financeFacts].map(fact => (
            <div key={fact.key} className="order-pay-detail-row">
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>

        {/* THE REST IS STILL COMING, OR WAS REFUSED. Said either way, so a
            half-drawn record never reads as a complete one. */}
        {own?.state === 'loading' && (
          <p className="order-doc-loading" role="status">Loading the rest of this payment…</p>
        )}
        {own?.state === 'error' && (
          <p className="order-doc-unavailable" role="alert">{own.message}</p>
        )}

        {open.isPartialShare && (
          <p className="order-pay-list-note">{PAYMENT_DETAIL_SPLIT_NOTE}</p>
        )}

        {notes.length > 0 && (
          <dl className="order-pay-detail-notes">
            {notes.map(note => (
              <div key={note.key} className="order-pay-detail-note">
                <dt>{note.label}</dt>
                <dd>{note.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </OrderModalShell>
    )
  }

  const { count, totalPaise } = paymentListSummary(rows)
  const inDollars = (row: OrderPaymentListRow) => storedMoney(usd?.rate)(countedOnPi(Number(row.allocated), row.usdRate, usd?.rate))
  const total = usd
    ? storedMoney(usd.rate)(rows.reduce((sum, row) => sum + countedOnPi(Number(row.allocated), row.usdRate, usd.rate), 0))
    : formatMoney((totalPaise / 100).toFixed(2))
  const payer = commonPayer(rows)
  const subtitle = [payer, `${count} payment${count === 1 ? '' : 's'}`].filter(Boolean).join(' · ')

  return (
    <OrderModalShell
      title={PAYMENT_LIST_TITLE[kind]}
      subtitle={rows.length > 0 ? subtitle : null}
      footer={rows.length > 0 ? paymentListCaption(canViewDetails) : null}
      wide
      onClose={onClose}
    >
      {rows.length === 0 ? (
        /* AN EMPTY SET IS AN ANSWER, and it is given rather than withheld. */
        <p className="order-pay-list-empty">{PAYMENT_LIST_EMPTY[kind]}</p>
      ) : (
        <>
          {/* THE HEADLINE: the sum of this Order's shares, then — for the verified list — where that stands against the Total before GST. */}
          <div className="order-pay-sum">
            <div className="order-pay-sum-row">
              <span className="order-pay-sum-total">{total}</span>
              {summary?.context && <span className="order-pay-sum-context">{summary.context}</span>}
            </div>
            {summary?.percent != null && (
              <div className="order-pay-sum-bar" aria-hidden="true">
                <i style={{ width: `${Math.max(0, Math.min(100, summary.percent))}%` }} />
              </div>
            )}
          </div>

          <ul className="order-pay-list">
            {rows.map(row => (
              <li key={row.id} className="order-pay-list-row">
                <div className="order-pay-list-main">
                  <div className="order-pay-list-amount">{usd ? inDollars(row) : formatMoney(row.allocated)}</div>
                  {usd && <PaymentUsdRate paymentId={row.id} rupees={Number(row.allocated)} rate={row.usdRate ?? null} piRate={usd.rate} onSaved={usd.onSaved} />}
                  {/* ONLY WHEN THE TWO GENUINELY DIFFER. Saying "of X" under
                      every row would be noise on the ordinary case, where the
                      whole payment is this Order's. */}
                  {row.isPartialShare && (
                    <div className="order-pay-list-split">
                      allocated from {formatMoney(row.full)} received
                    </div>
                  )}
                </div>
                <dl className="order-pay-list-facts">
                  <div className="order-pay-list-fact">
                    <dt>Date</dt>
                    <dd>{formatDate(row.dateIso)}</dd>
                  </div>
                  <div className="order-pay-list-fact">
                    <dt>Mode</dt>
                    <dd><span className="order-pay-mode">{PAYMENT_MODE_LABEL[row.mode ?? ''] ?? row.mode ?? '\u2014'}</span></dd>
                  </div>
                  {/* THE PAYER, ONLY WHERE IT IS NOT THE ONE THE HEADER NAMED. */}
                  {(!payer || (row.client ?? '').trim() !== payer) && (
                    <div className="order-pay-list-fact">
                      <dt>Client</dt>
                      <dd>{customerDisplayName(row.client)}</dd>
                    </div>
                  )}
                  {/* THE STATUS, ONLY WHERE IT DISTINGUISHES ANYTHING. Every
                      row in the verified list is verified and captioning each
                      one so says nothing; a row awaiting Finance may be
                      pending or may need clarification, which is a real
                      difference to the person chasing it. */}
                  {kind === 'awaiting' && (
                    <div className="order-pay-list-fact">
                      <dt>Status</dt>
                      <dd><PaymentTracker status={row.status} /></dd>
                    </div>
                  )}
                </dl>
                {/* THE DOORS: View details (Finance entry) and Edit (an administrator). */}
                <div className="order-pay-list-actions">
                  {canViewDetails && (
                    <button
                      type="button"
                      className="boe-btn boe-btn-secondary order-pay-list-link"
                      onClick={() => onOpen(row.id)}
                    >
                      {PAYMENT_DETAIL_VIEW}
                    </button>
                  )}
                  {onEdit && isCorrectablePayment(row.status) && (
                    <button
                      type="button"
                      className="boe-btn boe-btn-text order-pay-list-link"
                      onClick={() => onEdit(row.id)}
                    >
                      {EDIT_PAYMENT_LABEL}
                    </button>
                  )}
                </div>
                {/* WHERE THE CASH IS (20270413000000): PNB, Paytm and Canara
                    payments travel until they reach the company; Accept is
                    offered here to the person it was handed to. */}
                {isTrackedPaymentMode(row.mode) && <div className="order-pay-list-cash"><PaymentCashLine paymentId={row.id} /></div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </OrderModalShell>
  )
}

// ── The activity trail ────────────────────────────────────────────────────────

/** One event, already worded by the page: the label maps and the amendment lines stay where they were. */
export type OrderActivityItem = {
  key: string
  label: string
  detail: string | null
  /** An amendment's before/after pairs; empty for every other event. */
  lines: readonly string[]
  actor: string | null
  atIso: string | null
  tone: ActivityTone
  /** Happened after the reader's last visit. */
  isNew?: boolean
  /** A decision or a change: it names the line when one action wrote several records. */
  important?: boolean
  /** Bookkeeping (an order number reserved, product codes assigned …): left out unless the reader asks. */
  minor?: boolean
  /** Approvals, Payments or PI edits (owner, 2026-10-27); absent or 'other' appears under All only. */
  category?: ActivityCategory
}

export const ACTIVITY_TITLE = 'Activity'
export const ACTIVITY_SHOW_MINOR = (count: number) => `Show ${count} minor event${count === 1 ? '' : 's'}`
export const ACTIVITY_HIDE_MINOR = 'Hide minor events'
export const ACTIVITY_EMPTY = 'No activity recorded yet.'

/** Unseen entries are marked where they are; nothing has to be dismissed before the page can be read. */
export const NEW_SINCE_LABEL = 'New since your last visit'

/**
 * An event type that reached the screen without a wording (snake_case) is read
 * as a sentence rather than as a column name. A label that already is words is
 * returned untouched.
 */
export function activityTitle(label: string): string {
  if (!/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(label)) return label
  const words = label.split('_').join(' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The complete trail, newest first, under its days (owner-approved mock-up, 29 Dec 2026: no right-hand bar). One
 * action is one line; the records it wrote are behind "N records", so nothing is dropped. Every entry, moment and
 * actor is exactly what the page handed over. The latest five lines show until the reader asks for the rest.
 */
export function OrderActivityList({ items: allItems }: { items: readonly OrderActivityItem[] }) {
  const [expanded, setExpanded] = useState(false)
  const [showMinor, setShowMinor] = useState(false)
  // A chosen category shows ALL of its events, minor ones included (owner, 2026-10-27).
  const [filter, setFilter] = useState<(typeof ACTIVITY_FILTERS)[number]['key']>('all')
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const minorCount = allItems.filter(i => i.minor).length
  const lines = activityLines(filter !== 'all'
    ? allItems.filter(i => i.category === filter)
    : showMinor ? allItems : allItems.filter(i => !i.minor))
  const { shown } = activityWindow(lines.length, expanded)
  // Counted over the WHOLE trail, not the visible window.
  const newCount = lines.filter(l => l.isNew).length
  const toggle = (key: string) => setOpened(prev => { const next = new Set(prev); if (!next.delete(key)) next.add(key); return next })
  const detail = (i: OrderActivityItem) => [i.detail, ...i.lines].filter(Boolean).join('. ')
  const filterLabel = ACTIVITY_FILTERS.find(f => f.key === filter)?.label ?? ''

  return (
    <section className={`${styles.card} ${styles.pad}`} id="order-sec-act" aria-label={ACTIVITY_TITLE}>
      <div className={styles.head}>
        <h2 className={styles.title}>{ACTIVITY_TITLE}</h2>
        {newCount > 0 && <span className={styles.pill} data-tone="blue">{newCount} {NEW_SINCE_LABEL.toLowerCase()}</span>}
        <div className={`${styles.right} ${styles.tabs}`} role="group" aria-label="Activity category">
          {ACTIVITY_FILTERS.map(f => (
            <button key={f.key} type="button" className={styles.tab} aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setExpanded(false) }}>{f.label}</button>
          ))}
        </div>
      </div>
      {lines.length === 0 ? (
        <p className={styles.quiet} style={{ marginTop: 11 }}>
          {filter !== 'all' ? `No ${filterLabel.toLowerCase()} activity yet.` : minorCount > 0 ? 'No main activity yet.' : ACTIVITY_EMPTY}
        </p>
      ) : (
        <div id="order-activity-list">
          {activityDays(lines.slice(0, shown)).map(({ day, lines: ofDay }) => (
            <div key={day}>
              <h3 className={styles.day}>{day}</h3>
              <ol>
                {ofDay.map(({ key, head, records, isNew }) => (
                  <li key={key} className={styles.event} data-tone={head.tone}>
                    <time dateTime={head.atIso ?? undefined}>{activityTime(head.atIso)}</time>
                    <div className={styles.told}>
                      <b>{activityTitle(head.label)}</b>
                      {isNew && <span className={styles.pill} data-tone="blue">New</span>}
                      {records.length > 1 && (
                        <button type="button" className={styles.link} aria-expanded={opened.has(key)} onClick={() => toggle(key)}>
                          {opened.has(key) ? 'Hide records' : `${records.length} records`}
                        </button>
                      )}
                      {detail(head) && <p>{detail(head)}</p>}
                      {opened.has(key) && (
                        <ul className={styles.records}>
                          {records.map(r => <li key={r.key}>{[activityTitle(r.label), detail(r)].filter(Boolean).join(': ')}</li>)}
                        </ul>
                      )}
                    </div>
                    <span className={styles.who}>{head.actor ?? '—'}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
      {(lines.length > 0 || minorCount > 0) && (
        <div className={styles.foot}>
          {lines.length > shown || expanded ? (
            <button type="button" className={styles.link} onClick={() => setExpanded(e => !e)} aria-expanded={expanded} aria-controls="order-activity-list">
              {activityToggleLabel(lines.length, expanded)}
            </button>
          ) : lines.length > 0 && <span>{lines.length} {filter === 'all' ? '' : `${filterLabel.toLowerCase()} `}event{lines.length === 1 ? '' : 's'}</span>}
          {minorCount > 0 && filter === 'all' && (
            <button type="button" className={`${styles.link} ${styles.linkQuiet}`} aria-pressed={showMinor} onClick={() => setShowMinor(v => !v)}>
              {showMinor ? ACTIVITY_HIDE_MINOR : ACTIVITY_SHOW_MINOR(minorCount)}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

// ── More actions ──────────────────────────────────────────────────────────────
// Moved to ./MoreActionsMenu so the Documents card can use it too; re-exported
// here so every existing import keeps working.
export { MoreActionsMenu, type MoreActionItem } from './MoreActionsMenu'

// ── Loading states ────────────────────────────────────────────────────────────

const BLOCK = '#ECE7E0'

export function SkeletonBlock({ w, h, radius = 4 }: { w: string | number; h: number; radius?: number }) {
  return <div style={{ width: w, height: h, borderRadius: radius, background: BLOCK, flexShrink: 0, maxWidth: '100%' }} />
}

/** A section that is still on its way: a card in the shape of a short table. */
export function SectionSkeleton({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} style={{
      background: colors.base, border: `1px solid ${colors.border}`, borderRadius: '8px', overflow: 'hidden',
    }}>
      <div style={{ padding: '10px 16px', borderBottom: `1px solid ${colors.border}` }}>
        <SkeletonBlock w={140} h={12} />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{
          display: 'flex', alignItems: 'center', gap: 14, padding: '11px 16px',
          borderBottom: i < rows - 1 ? '1px solid #F1EEE9' : 'none',
        }}>
          <SkeletonBlock w={36} h={36} radius={6} />
          <SkeletonBlock w="34%" h={11} />
          <SkeletonBlock w="14%" h={11} />
          <SkeletonBlock w="18%" h={11} />
        </div>
      ))}
    </div>
  )
}

/**
 * THE PAGE BEFORE THE ORDER ROW HAS LANDED, IN THE SHAPE THE ORDER ROW WILL
 * TAKE.
 *
 * IT WAS THE SHAPE OF A PAGE THAT NO LONGER EXISTS. This drew a flat row of six
 * fact cells with a commercial rail beside them — the summary band two passes
 * ago — under class names (.order-summary, .order-summary-facts, .order-fact,
 * .order-summary-commercial) whose rules were deleted along with the band. So it
 * rendered unstyled blocks at the wrong size in the wrong place, and the page
 * jumped the moment the data arrived, which is the one thing a skeleton exists
 * to prevent.
 *
 * IT USES THE REAL LAYOUT CLASSES NOW. The three-group panel, the Documents row
 * and the lower workspace are the same grids the loaded page uses, so the blocks
 * sit where the content will and the transition is a fill rather than a reflow.
 * A skeleton built from its own private geometry drifts the moment the page
 * moves; this one cannot, because it shares the page's.
 *
 * STATIC, AND IT FETCHES NOTHING. No animation, no timers, no reads — the same
 * treatment the Control Center uses.
 */
export function OrderDetailSkeleton() {
  return (
    <div className="order-detail-page" role="status" aria-busy="true" aria-label="Loading order">
      <div style={{ marginBottom: 10 }}><SkeletonBlock w={54} h={12} /></div>
      <div className="order-command-header" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <SkeletonBlock w={160} h={26} />
          <SkeletonBlock w={104} h={22} radius={999} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <SkeletonBlock w={110} h={34} radius={8} />
          <SkeletonBlock w={100} h={34} radius={8} />
          <SkeletonBlock w={150} h={34} radius={8} />
        </div>
      </div>

      {/* The page's own order and shapes, so nothing jumps when the data lands. */}
      <section className={styles.facts}>
        {[72, 72, 130, 110, 80].map((w, i) => (
          <div key={i} className={styles.fact}><SkeletonBlock w={52} h={11} /><div style={{ marginTop: 6 }}><SkeletonBlock w={w} h={14} /></div></div>
        ))}
      </section>
      <div className={`${styles.card} ${styles.piHead}`}><SkeletonBlock w={240} h={16} /></div>
      <div className={`${styles.card} ${styles.fileRow}`}>
        {[180, 190, 160, 140].map((w, i) => <div key={i} className={styles.cell}><SkeletonBlock w={w} h={20} /></div>)}
      </div>
      <SectionSkeleton rows={4} label="Loading products" />
      <div className={styles.two}>
        {[0, 1].map(i => <div key={i} className={`${styles.card} ${styles.pad}`}><SkeletonBlock w={150} h={16} /><div style={{ marginTop: 16 }}><SkeletonBlock w="100%" h={150} /></div></div>)}
      </div>
    </div>
  )
}
