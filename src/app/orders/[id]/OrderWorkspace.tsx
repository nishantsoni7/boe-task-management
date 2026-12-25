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
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, CircleCheck, CircleMinus, MapPin, Pencil, Phone } from 'lucide-react'
import { colors } from '@/lib/tokens'
import { formatMoney, formatPercent } from '@/lib/finance/piPaymentView'
import { type OrderFinancePosition } from '@/lib/finance/orderFinancePosition'
import { EDIT_PAYMENT_LABEL, PAYMENT_BAR_COLORS_SUBDUED, PiPaymentProgress } from '@/components/orders/PiPaymentCard'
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
import type { PaymentFact } from '@/lib/orders/orderPaymentFacts'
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
  SUMMARY_GROUP_TITLE,
  type OrderAttentionItem,
  type OrderFactRow,
  type OrderSummaryView,
  type WorkspaceTone,
} from '@/lib/orders/orderWorkspace'

// ── Shared chrome ─────────────────────────────────────────────────────────────

/** The compact header every section on this page uses: one line, no slack. */
export const SECTION_HEADER_STYLE: React.CSSProperties = { padding: '9px 16px' }

// ── Tones ─────────────────────────────────────────────────────────────────────

const TONE: Record<WorkspaceTone, { dot: string; text: string }> = {
  neutral: { dot: colors.muted, text: colors.primary },
  blue:    { dot: colors.blue,  text: colors.primary },
  green:   { dot: colors.green, text: '#276247' },
  amber:   { dot: colors.amber, text: '#805B0D' },
  red:     { dot: colors.red,   text: '#B42332' },
}

// ── The attention bar ─────────────────────────────────────────────────────────

/**
 * WHAT NEEDS SOMEBODY'S ATTENTION, as one banner per item, directly under the
 * order number. Each banner is tinted by its kind — amber for work waiting on
 * somebody, blue for a changed PI, red for a flagged PI, an overdue order or a
 * date that looks wrong — with a title, one sentence of reason and, where there
 * is one, the action on the right. The words carry the meaning; the tint only
 * agrees. Rendered only when there is something to say.
 *
 * ACTIONS, WHEN GIVEN, SIT ON THE RIGHT OF THE OPERATIONS-REVIEW BANNER (the
 * reviewer's decision on the PI version it names), or of the first banner when
 * that one is not showing. `id` lets the notification and action-queue links
 * land here.
 */
export function OrderAttentionBar({ items, actions, reviewThread, revision, id }: {
  items: readonly OrderAttentionItem[]
  actions?: React.ReactNode
  /** The PI review thread's link, drawn inside the operations-review notice (owner, 14 Nov 2026). */
  reviewThread?: React.ReactNode
  /** What was asked of Operations — who changed the PI, why, every change — full width under the same notice's title row (owner, 14 and 25 Dec 2026). */
  revision?: React.ReactNode
  id?: string
}) {
  if (items.length === 0) return null
  const actionHost = items.some(i => i.key === 'operations_review') ? 'operations_review' : items[0].key
  const icon = (tone: OrderAttentionItem['tone']) =>
    tone === 'blue' ? <Pencil size={16} strokeWidth={2.2} aria-hidden="true" />
      : tone === 'red' ? <CircleMinus size={16} strokeWidth={2.2} aria-hidden="true" />
      : <AlertTriangle size={16} strokeWidth={2.2} aria-hidden="true" />
  return (
    <section id={id} className="order-notices" aria-label={attentionAriaLabel(items)}>
      {items.map(item => (
        <div key={item.key} className={`order-notice order-notice--${item.tone}${item.key === 'operations_review' && revision ? ' order-notice--review' : ''}`}>
          <span className="order-notice-icon">{icon(item.tone)}</span>
          <div className="order-notice-text">
            <strong className="order-notice-title">{item.title ?? item.label}</strong>
            {item.detail && <span className="order-notice-detail">{item.detail}</span>}
            {item.sent && (
              <span className="order-notice-sent" data-sent-back="true">
                <strong className="order-notice-sent-head">
                  <CircleCheck size={14} strokeWidth={2.4} aria-hidden="true" />
                  {item.sent.head}
                </strong>
                <span className="order-notice-sent-comment">“{item.sent.comment}”</span>
              </span>
            )}
            {item.key === 'operations_review' && reviewThread}
          </div>
          {actions && item.key === actionHost && <div className="order-notice-actions">{actions}</div>}
          {item.key === 'operations_review' && revision}
        </div>
      ))}
    </section>
  )
}

// ── The Order Summary panel ───────────────────────────────────────────────────

/**
 * THREE GROUPS, READ LEFT TO RIGHT, IN THE ORDER A READER ASKS THEM.
 *
 *   1  who the client is, and what the order is worth
 *   2  who owns the sale, and whether production has been aligned
 *   3  the dates
 *
 * WHAT IT REPLACED. A flat row of six equal fact cells, plus a separate Record
 * information block below the payment section holding the salesperson, the lead
 * source and production. The two together meant a reader told "Production not
 * aligned" by the attention strip had to scroll past the money to find the
 * field that said so. The three operational facts are now in group 2, beside
 * the sale they belong to, and the block below the payment is gone.
 *
 * EVERY FIELD IS ONE ROW: the label on the left, the value on the right, and
 * the values of a group ending on one edge that can be scanned. The client's
 * name used to be an oversized paragraph and the total product value a tinted
 * panel of its own, which made one group three different kinds of thing and the
 * panel half again as tall as the facts in it need. Both are rows now; the
 * value keeps a half-step of extra weight and nothing more.
 *
 * THE HEADINGS CARRY THE HIERARCHY, and they are the only thing that does. A
 * section heading is dark, semibold and ruled off; a row label is small and
 * muted. Before, both were the same 10px uppercase grey, so a group title and
 * a field caption were indistinguishable at a glance.
 *
 * PRODUCTION IS A BADGE — the one value in the panel that is a STATUS rather
 * than a name — and its supporting line is drawn ONLY when the Order is
 * aligned. orderSummaryView has already made that line null otherwise, so there
 * is no empty "aligned on" row to read past.
 *
 * A MISSING VALUE IS DRAWN QUIETLY AND NEVER SUBSTITUTED. The two builders
 * behind this have already turned a null into `Not available` or `Not set`;
 * this only mutes it. The one field that raises its voice is a due date that
 * has passed, which is the page's existing overdue rule and not a new one.
 *
 * DESKTOP IS THREE COLUMNS, tablet two and mobile one — the groups stack whole,
 * and every value wraps inside its own cell rather than widening the page.
 */
export const ORDER_SUMMARY_TITLE = 'Order summary'

/**
 * ONE FIELD: THE LABEL ON THE LEFT, THE VALUE ON THE RIGHT, ONE LINE EACH.
 *
 * The pair used to stack — a small uppercase caption with its value underneath
 * — which cost two lines per field and left the values on a ragged left edge
 * that could not be scanned. They are a two-column row now: the labels form one
 * column, the values end on one right edge, and a group of four fields is four
 * lines rather than eight.
 *
 * THE VALUE COLUMN IS FLEXIBLE, NOT FIXED. A long client name or location wraps
 * inside its own cell and pushes the row taller; it never widens the panel and
 * never introduces a horizontal scroll. `min-width: 0` on both cells is what
 * lets that happen — see the rule in globals.css.
 */
function SummaryRow({ row }: { row: OrderFactRow }) {
  const tone = TONE[row.tone]
  const warning = row.tone === 'amber' || row.tone === 'red'
  return (
    <div className={[
      'order-sum-row',
      row.missing ? 'order-sum-row--missing' : '',
      row.emphasis ? 'order-sum-row--strong' : '',
      warning ? `order-sum-row--${row.tone}` : '',
    ].filter(Boolean).join(' ')}>
      <dt className="order-sum-label">{row.label}</dt>
      <dd className="order-sum-value">
        <span style={{ color: row.missing ? colors.muted : tone.text, fontWeight: warning ? 700 : undefined }}>
          {row.value}
        </span>
        {row.detail && <span className="order-sum-detail" style={{ color: tone.text }}>{row.detail}</span>}
      </dd>
    </div>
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

export function OrderSummaryPanel({ view, client = null, datesSlot = null, pendenciesSlot = null, groups = 'all' }: {
  view: OrderSummaryView
  /**
   * Which groups to draw. The Order page now draws only the client-and-sale group,
   * inside its folded "Client and sale" row (the dates and Pendencies have rows of
   * their own); every other caller keeps all three.
   */
  groups?: 'all' | 'client'
  /** The approved PI's client, or null while it has not been read. */
  client?: ClientDetails | null
  /** The dates group drawn as a timeline; the plain rows are the fallback. */
  datesSlot?: React.ReactNode
  /** The Pendencies card (Fabric / Finish approvals and Pending from client), drawn as the third column. */
  pendenciesSlot?: React.ReactNode
}) {
  const [addressesOpen, setAddressesOpen] = useState(false)
  return (
    <section className="order-facts" aria-label={ORDER_SUMMARY_TITLE}>
      <div className="order-sum-groups">

        {/* ── 1. Client and value ──
            FOUR ROWS AND NOTHING ELSE: the client, the contact, the location
            and what the products come to. The name was an oversized paragraph
            and the value a tinted panel, which between them made one group look
            like three different kinds of thing and made this card the tallest
            of the three for no reason a reader benefits from. */}
        <section className="order-sum-group" aria-label={SUMMARY_GROUP_TITLE.client}>
          <h3 className="order-sum-group-head">{SUMMARY_GROUP_TITLE.client}</h3>
          <dl className="order-sum-rows">
            {view.client.rows.map(row => <SummaryRow key={row.key} row={row} />)}
          </dl>
          <button type="button" className="order-sum-link" onClick={() => setAddressesOpen(true)}>
            {ORDER_ADDRESSES_LINK}
          </button>
          {addressesOpen && <OrderAddressesDialog client={client} onClose={() => setAddressesOpen(false)} />}
          {/* THE SALE, UNDER THE CLIENT (owner, 2026-10-26): who owns it and where it came from. */}
          <hr className="order-sum-divider" />
          <dl className="order-sum-rows" aria-label={SUMMARY_GROUP_TITLE.sales}>
            {view.sales.rows.map(row => <SummaryRow key={row.key} row={row} />)}
          </dl>
        </section>

        {/* ── 3. Important dates ── */}
        {groups === 'all' && (datesSlot ?? (
          <section className="order-sum-group" aria-label={SUMMARY_GROUP_TITLE.dates}>
            <h3 className="order-sum-group-head">{SUMMARY_GROUP_TITLE.dates}</h3>
            <dl className="order-sum-rows">
              {view.dates.map(row => <SummaryRow key={row.key} row={row} />)}
            </dl>
          </section>
        ))}

        {groups === 'all' && pendenciesSlot}

      </div>
    </section>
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
 * THE ONLY PAYMENT FIGURES ON THE PAGE, and now the only payment surface too.
 *
 * WHAT A READER CAME FOR, IN FIVE LINES. How much is verified, how much is
 * awaiting Finance, how much remains, and what percentage of the Order that
 * verified money covers. The section used to answer those four questions with a
 * headline, two metric blocks, a bar, a three-item legend naming the same
 * shares the metric blocks had just named, a second grid of three captioned
 * figures restating the order value and adding verified to awaiting under the
 * caption `Received`, and a permanently open table of every payment underneath.
 * The same rupees appeared up to three times, and the section was taller than
 * the product list.
 *
 * THE TWO METRICS ARE BUTTONS NOW. A figure that is the total of a set of real
 * payments should open that set; the alternative -- printing the whole set under
 * the figure, forever, on a page that also carries products, activity and a
 * commercial breakdown -- is what made this section the tallest on the screen.
 * The dialog is the same rows the table drew, with the columns nobody read
 * removed.
 *
 * NOTHING WAS DROPPED. Order value is stated in the line under the headline
 * ("X verified of Y order value"); `Received` was verified plus awaiting, and
 * both of its parts are named and clickable above it; the legend named the
 * three shares of a bar whose two coloured shares are the two buttons beside
 * it. Balance keeps its own line, because it is the one figure that is not the
 * total of anything shown.
 *
 * EVERY FIGURE IS buildOrderFinancePosition'S. Nothing here adds, subtracts or
 * percentages money, and no amount, percentage or status rule changed in this
 * pass.
 */
export function PaymentSummaryFigures({ finance, loaded, onOpenList, facts = [] }: {
  finance: OrderFinancePosition
  /** Supporting facts under the Balance line (lib/orders/orderPaymentFacts); none: nothing is drawn. */
  facts?: readonly PaymentFact[]
  /** False while the payment reads are still in flight. */
  loaded: boolean
  /**
   * Open the payments behind one of the two figures. Always offered, including
   * for an empty set: a figure of zero that cannot be opened leaves a reader
   * unable to tell a broken control from an empty list.
   */
  onOpenList: (kind: OrderPaymentListKind) => void
}) {
  if (!loaded) {
    return (
      <div role="status" aria-label="Loading payment summary">
        <SkeletonBlock w={152} h={28} />
        <div style={{ marginTop: 8 }}><SkeletonBlock w={240} h={12} /></div>
        <div className="order-pay-metrics" style={{ marginTop: 12 }}>
          {[0, 1].map(i => (
            <div key={i} className="order-pay-metric">
              <SkeletonBlock w={92} h={10} />
              <div style={{ marginTop: 7 }}><SkeletonBlock w={104} h={16} /></div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  /** The two parts of what has been received -- each one a door to its rows. */
  const metrics: {
    kind: OrderPaymentListKind; label: string; amount: string; meta: string; tone: WorkspaceTone
  }[] = [
    {
      kind: 'verified',
      label: 'Verified',
      amount: formatMoney(finance.verified),
      meta: finance.counts.verified > 0
        ? `${finance.counts.verified} payment${finance.counts.verified === 1 ? '' : 's'}`
        : 'no payments',
      tone: 'green',
    },
    {
      kind: 'awaiting',
      label: 'Waiting for Finance',
      amount: formatMoney(finance.awaitingVerification),
      meta: finance.counts.awaiting > 0
        ? `${finance.counts.awaiting} payment${finance.counts.awaiting === 1 ? '' : 's'}`
        : 'no payments',
      tone: finance.counts.awaiting > 0 ? 'amber' : 'neutral',
    },
  ]

  return (
    <>
      {/* THE HEADLINE -- the one percentage a reader came for, and the word it
          qualifies. The figure is buildOrderFinancePosition's and is
          deliberately not capped, so an overpaid Order reads over 100%. */}
      <div className="order-pay-headline">
        <span
          className="order-pay-percent"
          style={{ color: finance.fullyPaid ? TONE.green.text : colors.primary }}
        >
          {formatPercent(finance.verifiedPercent)}
        </span>
        <span className="order-pay-word">verified</span>
      </div>
      {/* THE BASE IS STATED HERE, and nowhere else in this section: the
          percentage above is a share of the Total before GST, the same base
          the 40% advance requirement is taken of. Where the Order has none
          derivable it says so rather than measuring against the GST-inclusive
          Order value. */}
      <div className="order-pay-of">
        {finance.advanceBase === null
          ? 'Total before GST not available'
          : `${formatMoney(finance.verified)} verified of ${formatMoney(finance.advanceBase)} Total before GST`}
      </div>

      <div className="order-pay-metrics">
        {metrics.map(metric => (
          <button
            key={metric.kind}
            type="button"
            className={`order-pay-metric order-pay-metric--${metric.kind}`}
            onClick={() => onOpenList(metric.kind)}
            aria-label={`${metric.label}: ${metric.amount}, ${metric.meta}. Show the payments.`}
          >
            <span className="order-pay-metric-label">{metric.label}</span>
            <span className="order-pay-metric-value" style={{ color: TONE[metric.tone].text }}>
              {metric.amount}
            </span>
            <span className="order-pay-metric-meta">{metric.meta}</span>
          </button>
        ))}
      </div>

      {/* THE SHARED TRACK, the Draft PI's own component -- green for money
          Finance verified, amber for the rest of what was received, the
          remainder for what has not arrived. Percentages in, pixels out: it
          computes no money. The Order shows no advance marker here, so it is
          passed none rather than being given an invented one.

          NO LEGEND. The two buttons above it name the two coloured shares, in
          the same words and the same order, and the bar's accessible label
          names all three -- a legend repeating them was a third statement of
          figures already made twice. */}
      {finance.verifiedPercent !== null && (
        <PiPaymentProgress
          confirmedPercent={Number(finance.verifiedPercent)}
          receivedPercent={Number(finance.receivedPercent ?? finance.verifiedPercent)}
          thresholdPercent={null}
          height={10}
          palette={PAYMENT_BAR_COLORS_SUBDUED}
          label={`Verified: ${formatPercent(finance.verifiedPercent)} of the Total before GST -- ${formatMoney(finance.verified)} verified, ${formatMoney(finance.awaitingVerification)} waiting for Finance, ${formatMoney(finance.pendingBalance)} not received`}
        />
      )}

      {/* THE ONE FIGURE THAT IS NOT THE TOTAL OF ANYTHING ABOVE: what is still
          owed, measured against VERIFIED money -- the business's own reading,
          unchanged, and the reason it keeps a line of its own. */}
      <div className="order-pay-balance">
        <span className="order-pay-balance-label">Balance</span>
        <span
          className="order-pay-balance-value"
          style={{
            color: finance.pendingBalance && finance.pendingBalance !== '0.00' && !finance.fullyPaid
              ? TONE.amber.text
              : colors.primary,
          }}
        >
          {formatMoney(finance.pendingBalance)}
        </span>
        <span className="order-pay-balance-hint">against verified</span>
      </div>

      {/* THE FACTS A READER ASKS NEXT, all from rows and readiness the page already holds. */}
      {facts.length > 0 && (
        <dl className="order-pay-facts">
          {facts.map(fact => (
            <div key={fact.key} className="order-pay-fact">
              <dt>{fact.label}</dt>
              <dd>
                <span className={`order-pay-fact-value order-pay-fact-value--${fact.tone}`}>{fact.value}</span>
                {fact.detail && <span className={`order-pay-fact-detail order-pay-fact-detail--${fact.tone}`}>{fact.detail}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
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
  canViewDetails, openId, detail, onOpen, onBack, onClose, onEdit, summary,
}: {
  kind: OrderPaymentListKind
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
              <span className="order-pay-sum-total">{formatMoney((totalPaise / 100).toFixed(2))}</span>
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
                  <div className="order-pay-list-amount">{formatMoney(row.allocated)}</div>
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

/** One event, already worded by the page: the label maps, the amendment lines
 *  and the date formatting all stay where they were. */
export type OrderActivityItem = {
  key: string
  label: string
  detail: string | null
  /** An amendment's before/after pairs; empty for every other event. */
  lines: readonly string[]
  actor: string | null
  when: string
  /** The page's own marker for this event, already coloured by its kind. */
  dot: React.ReactNode
  /** Written by the source PI's trail rather than the Order's own. */
  fromPi: boolean
  /**
   * This entry happened after the reader's last visit — see NEW_SINCE_LABEL.
   * False for every entry when the reader had nothing unread, which is the
   * ordinary case.
   */
  isNew?: boolean
  /**
   * A milestone worth jumping to (created, approved, amended, status, payment
   * decisions …). Listed in the navigation beside the trail.
   */
  important?: boolean
  /**
   * Bookkeeping rather than a decision or a change (an order number reserved,
   * product codes assigned …): left out of the list unless the reader asks.
   */
  minor?: boolean
  /** Approvals, Payments or PI edits (owner, 2026-10-27); absent or 'other' appears under All only. */
  category?: ActivityCategory
}

export const ACTIVITY_TITLE = 'Activity'
export const ACTIVITY_SHOW_MINOR = (count: number) => `Show ${count} minor event${count === 1 ? '' : 's'}`
export const ACTIVITY_HIDE_MINOR = 'Hide minor events'
export const ACTIVITY_NAV_TITLE = 'Key events'
export const ACTIVITY_EMPTY = 'No activity recorded yet.'

/**
 * WHAT CHANGED WHILE THEY WERE AWAY, marked in place.
 *
 * NOT A MODAL. Opening an Order is Product Orders → click → Order Detail, with
 * nothing in between: an "OK" somebody has to dismiss before they can read the
 * page is a toll on the most common action in the module. The trail already
 * holds the change history, so the unseen entries are simply marked where they
 * already are, and a reader who does not care scrolls past them.
 */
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
 * The complete trail, newest first, FULL WIDTH: what happened, who did it and
 * when, in three clear places on every row, with a navigation of the key events
 * on the right. Every entry, timestamp and actor is exactly what the page
 * handed over; this only decides how many are on screen at once and how they
 * are laid out. The latest five show until the reader asks for the rest; a key
 * event further back opens the rest and scrolls to itself.
 */
export function OrderActivityList({ items: allItems }: { items: readonly OrderActivityItem[] }) {
  const [expanded, setExpanded] = useState(false)
  // ONLY THE MAIN ACTIVITY by default (owner, 2026-10-27); the rest is one click away.
  const [showMinor, setShowMinor] = useState(false)
  // WHICH KIND OF EVENT (owner, 2026-10-27): Approvals, Payments and PI edits are
  // listed apart. A chosen category shows ALL of its events, minor ones included.
  const [filter, setFilter] = useState<(typeof ACTIVITY_FILTERS)[number]['key']>('all')
  const minorCount = allItems.filter(i => i.minor).length
  const items = filter !== 'all'
    ? allItems.filter(i => i.category === filter)
    : showMinor ? allItems : allItems.filter(i => !i.minor)
  // A key event further back than the window opens the rest first, then scrolls.
  const pendingRef = useRef<string | null>(null)
  const { shown, hidden } = activityWindow(items.length, expanded)
  const visible = items.slice(0, shown)
  const collapsible = items.length > shown || expanded
  // Counted over the WHOLE trail, not the visible window: a reader with six
  // unseen entries and five on screen must not be told there are five.
  const newCount = items.filter(i => i.isNew).length
  const keyEvents = items.filter(i => i.important)

  const scrollToEntry = (key: string) => {
    const el = document.getElementById(`activity-${key}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.add('is-flash')
    window.setTimeout(() => el.classList.remove('is-flash'), 1800)
  }

  const goTo = (key: string) => {
    if (items.findIndex(i => i.key === key) >= shown) {
      pendingRef.current = key
      setExpanded(true)
      return
    }
    scrollToEntry(key)
  }

  useEffect(() => {
    if (!expanded || !pendingRef.current) return
    const key = pendingRef.current
    pendingRef.current = null
    scrollToEntry(key)
  }, [expanded])

  return (
    <section className="order-activity-card" aria-label={ACTIVITY_TITLE}>
      <div className="order-activity-card-head">
        <h3 className="order-activity-card-title">{ACTIVITY_TITLE}</h3>
        {items.length > 0 && (
          <span className="order-activity-card-count">
            {newCount > 0 && (
              <span className="order-activity-new">
                {newCount} {NEW_SINCE_LABEL.toLowerCase()}
              </span>
            )}
            <span>
              {hidden > 0 ? `Latest ${shown} of ${items.length}` : `${items.length} event${items.length === 1 ? '' : 's'}`}
            </span>
          </span>
        )}
      </div>
      <div role="group" aria-label="Activity category" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '0 0 10px' }}>
        {ACTIVITY_FILTERS.map(f => (
          <button key={f.key} type="button" aria-pressed={filter === f.key}
            className={filter === f.key ? 'boe-btn boe-btn-primary' : 'boe-btn boe-btn-ghost'}
            style={{ padding: '4px 12px', fontSize: '12px' }}
            onClick={() => { setFilter(f.key); setExpanded(false) }}>
            {f.label}
          </button>
        ))}
      </div>
      {items.length === 0 ? (
        <div className="order-activity-empty">
          {filter !== 'all' ? `No ${ACTIVITY_FILTERS.find(f => f.key === filter)?.label.toLowerCase()} activity yet.`
            : minorCount > 0 ? 'No main activity yet.' : ACTIVITY_EMPTY}
        </div>
      ) : (
        <div className={keyEvents.length > 0 ? 'order-activity-layout order-activity-layout--nav' : 'order-activity-layout'}>
          <div className="order-activity-main">
            <div className="order-activity-cols" aria-hidden="true">
              <span>What happened</span><span>By</span><span>When</span>
            </div>
            <ol id="order-activity-list" className="order-activity">
              {visible.map((entry, idx) => (
                <li
                  key={entry.key}
                  className={[
                    'order-activity-item',
                    entry.isNew ? 'order-activity-item--new' : '',
                    entry.important ? 'order-activity-item--key' : '',
                  ].filter(Boolean).join(' ')}
                  id={`activity-${entry.key}`}
                >
                  <div className="order-activity-rail">
                    {entry.dot}
                    {idx < visible.length - 1 && <span className="order-activity-line" aria-hidden="true" />}
                  </div>
                  <div className="order-activity-body">
                    {/* WHAT HAPPENED: the title, the sentence under it, and every before / after line. */}
                    <div className="order-activity-title">
                      {activityTitle(entry.label)}
                      {entry.fromPi && <span className="order-activity-pi" title="From the source PI's trail">PI</span>}
                      {/* UNREAD IS A SMALL MARK AND A WORD FOR A SCREEN READER, not a
                          badge on every row: the count in the header says how many. */}
                      {entry.isNew && (
                        <>
                          <span className="order-activity-unread" aria-hidden="true" title={NEW_SINCE_LABEL} />
                          <span className="order-sr-only">{NEW_SINCE_LABEL}</span>
                        </>
                      )}
                    </div>
                    {entry.detail && <div className="order-activity-detail">{entry.detail}</div>}
                    {entry.lines.length > 0 && (
                      <ul className="order-activity-lines">
                        {entry.lines.map(line => <li key={line}>{line}</li>)}
                      </ul>
                    )}
                  </div>
                  <div className="order-activity-by">{entry.actor ?? '—'}</div>
                  <div className="order-activity-when">{entry.when}</div>
                </li>
              ))}
            </ol>
            {collapsible && (
              <button
                type="button"
                onClick={() => setExpanded(e => !e)}
                aria-expanded={expanded}
                aria-controls="order-activity-list"
                className="order-inline-link"
                style={{ marginTop: '8px' }}
              >
                {activityToggleLabel(items.length, expanded)}
                <ChevronDown
                  size={13}
                  strokeWidth={2.2}
                  aria-hidden="true"
                  style={{ transform: expanded ? 'rotate(180deg)' : 'none' }}
                />
              </button>
            )}
          </div>
          {keyEvents.length > 0 && (
            <nav className="order-activity-nav" aria-label={ACTIVITY_NAV_TITLE}>
              <h4 className="order-activity-nav-title">{ACTIVITY_NAV_TITLE}</h4>
              <ul>
                {keyEvents.map(e => (
                  <li key={e.key}>
                    <button type="button" className="order-activity-nav-link" onClick={() => goTo(e.key)}>
                      <span className="order-activity-nav-label">{activityTitle(e.label)}</span>
                      <span className="order-activity-nav-when">{e.when}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
      )}
      {minorCount > 0 && filter === 'all' && (
        <button type="button" className="order-inline-link order-activity-minor" aria-pressed={showMinor} onClick={() => setShowMinor(v => !v)}>
          {showMinor ? ACTIVITY_HIDE_MINOR : ACTIVITY_SHOW_MINOR(minorCount)}
        </button>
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

      {/* THE FACTS LINE and ONE CARD, as the page draws them, so nothing jumps (owner, 25 Nov 2026). */}
      <section className="order-stages order-stages--bar">
        {[96, 72, 80, 118, 140].map((w, i) => (
          <div key={i} className="order-stage">
            <SkeletonBlock w={52} h={12} />
            <SkeletonBlock w={w} h={14} radius={4} />
          </div>
        ))}
      </section>

      <div className="order-top">
        <div className="order-docs-row">
          <section className="order-docs">
            <div className="order-docs-head">
              <SkeletonBlock w={88} h={11} />
            </div>
            <div className="order-docs-main">
              <div className="order-pic">
                <div className="order-docs-side order-pic-strip">
                  {[0, 1].map(i => (
                    <div key={i} className="order-doc-prop">
                      <SkeletonBlock w={i === 0 ? 150 : 110} h={12} />
                      <SkeletonBlock w={i === 0 ? 280 : 250} h={32} radius={9} />
                    </div>
                  ))}
                  {[2, 3].map(i => (
                    <div key={i} className="order-doc-section">
                      <SkeletonBlock w={84} h={12} />
                      <SkeletonBlock w={110} h={14} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* The products with the terms and money joined to their foot, then the details card (two columns, then
          Activity): the page's own shapes, so nothing jumps when the data lands. */}
      {[[5], [6, 1]].map((bands, card) => {
        const sections = (
          <section key={card} className={card === 0 ? 'order-sections order-sections--attached' : 'order-sections'}>
            {bands.map((lines, band) => (
              <div key={band} className={`order-sections-band ${card === 1 && band === 1 ? 'order-sections-band--one' : 'order-sections-band--two'}`}>
                {(card === 1 && band === 1 ? [0] : [0, 1]).map(col => (
                  <div key={col} className="order-section">
                    <div className="order-section-head"><SkeletonBlock w={150} h={14} /></div>
                    {Array.from({ length: lines }, (_, i) => (
                      <div key={i} style={{ marginBottom: 12 }}><SkeletonBlock w={`${92 - (i % 3) * 14}%`} h={14} /></div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </section>
        )
        return card === 0 ? (
          <div key={card} className="order-products order-products--joined">
            <SectionSkeleton rows={4} label="Loading products" />
            {sections}
          </div>
        ) : sections
      })}
    </div>
  )
}
