'use client'

// THE APPROVED PI, AS THE CONFIRMED ORDER SHOWS IT.
//
// PAGE-OWNED, for the same reason ../drafts/[submissionId]/piDetailSections.tsx
// is: nothing else renders these. What IS shared with the PI screens — the card,
// the card header, the product table head, the thumbnails, the customization
// cell, the commercial summary, the image viewer, the client dialog — is
// imported from where it already lives and is untouched.
//
// EVERY COMPONENT BELOW IS A FUNCTION OF ITS PROPS. Nothing here fetches,
// authorizes or decides, and the only write is the product list's own F&P
// editor, which the database re-checks. What may be SEEN is decided by
// can_view_order_submission_via_order (migration 20260924000000); what a figure
// MEANS is decided by the shared PI helpers; which figures are printed at all is
// decided by ../../../lib/orders/orderPiHandoff. These draw the answers.
//
// THE VISUAL LANGUAGE IS THE APPROVED ONE. Every class name here is a
// `.pi-detail-*` or `.pi-*` class already in globals.css, rendered by the
// approved PI screen. This adds no new design; it puts the agreed treatment on
// a second screen so the two cannot look like two different products.

import type { UseQueryResult } from '@tanstack/react-query'
import { openCount, type FinishRead } from '@/lib/orders/finishApprovals'
import { FinishApprovals } from '@/components/orders/finishes/FinishApprovals'
import { Fragment, useState } from 'react'
import { ChevronRight, Download, FileSpreadsheet, Truck, Upload } from 'lucide-react'
import {
  REVIEW_PI_CHANGES_LABEL,
  OPEN_VERSION_LABEL,
  PI_HISTORY_CURRENT_HEADING,
  PI_HISTORY_EMPTY,
  PI_HISTORY_PAST_HEADING,
  PI_HISTORY_PENDING_HEADING,
  PI_HISTORY_TITLE,
  UPLOAD_REVISION_BUTTON_LABEL,
  type PiVersionHistory,
  type PiVersionTone,
  type PiVersionView,
} from '@/lib/orders/orderPiVersions'
import { MultilineText } from '@/components/ui/MultilineText'
import {
  ProductViewBody,
  ProductViewTabs,
  WorkbookRefresh,
  type OrderProductView,
  type ProductViewRow,
} from '@/components/orders/ProductViews'
import { ProductFilesLink } from '@/components/orders/QuotationFiles'
import { OrderDispatchLedger, OrderDispatchRecords } from './OrderDispatch'
import { LineFlagBand } from './OrderLineReview'
import bandStyles from './lineFlags.module.css'
import type { LineFlag } from '@/lib/orders/lineFlags'
import type { DispatchData, DispatchLedger } from '@/lib/orders/dispatch'
import {
  PiCard,
  PiCardHeader,
  PiFieldRow,
  PiProductThumbnail,
  PI_CUSTOMIZATION_HEADER_RED,
  PI_CUSTOMIZATION_TINT,
  PI_PRODUCT_COLUMNS,
  PI_THUMBNAIL_SIZE,
  type PiThumbnailProps,
} from '@/components/orders/piPreview'
import { ProductListPdf } from '@/components/orders/ProductListPdf'
import { orderListRows } from '@/lib/productList'
import { PiGalleryToggle, PiProductGallery, type PiPictureNotes, type PiProductsMode } from '@/components/orders/PiProductGallery'
import { colors } from '@/lib/tokens'
import {
  ORDER_COMMERCIAL_TITLE,
  type CommercialLine,
} from '@/lib/orders/orderCommercial'
import { formatCustomization, formatInr, orDash } from '@/lib/pi/previewView'
import { SECTION_HEADER_STYLE } from './OrderWorkspace'
import type { PersistedProduct } from '@/lib/orders/draftsView'
import type { FabricFinishData } from '@/lib/orders/fabricFinishCost'
import {
  BILLING_LABEL,
  BILLING_VALUE_LABEL,
  type BillingSummary,
  type ClientDetails,
  type DateSummary,
  type SummaryFigure,
} from '../drafts/[submissionId]/piDetailView'
import {
  ORDER_PI_NO_SOURCE_BODY,
  ORDER_PI_NO_SOURCE_TITLE,
  ORDER_PI_UNAVAILABLE_BODY,
  ORDER_PI_UNAVAILABLE_TITLE,
  ORDER_PI_WORKBOOK_LABEL,
} from '@/lib/orders/orderPiHandoff'

/** The one heading the handoff sits under, said once so the card and its tests
 *  cannot word it differently. */
export const ORDER_PI_SECTION_TITLE = 'Approved PI'

/** The heading of the product table on this screen. Deliberately the PI
 *  screen's own word, because it is the PI's own table. */
export const ORDER_PI_PRODUCTS_TITLE = 'Products'

// ── The unavailable state ─────────────────────────────────────────────────────

/**
 * THE RESTRAINED ABSENCE.
 *
 * An Order says it came from a PI and the PI could not be read. In practice that
 * is a permission answer, and the honest thing is to say the detail is not
 * available WITHOUT elaborating on why, without a retry that will not help, and
 * — the part that actually matters — without a single figure.
 *
 * NO ZERO, ANYWHERE. A card that fell back to ₹0 for a total it could not read
 * would be a number somebody might act on. There are no numbers here at all.
 *
 * NOT AN ERROR, EITHER. The Order above it is perfectly readable and every
 * Order-owned section still works; this is one card reporting one absence.
 */
export function OrderPiUnavailable() {
  return (
    <PiCard>
      <PiCardHeader title={ORDER_PI_UNAVAILABLE_TITLE} />
      <div style={{ padding: '16px 18px', fontSize: '12.5px', color: colors.secondary, lineHeight: 1.55 }}>
        {ORDER_PI_UNAVAILABLE_BODY}
      </div>
    </PiCard>
  )
}

/**
 * The Order that came from somewhere other than a PI.
 *
 * Deliberately the same quiet card as the one above, because it answers the
 * same question a reader is asking — "where is the PI?" — and only the reason
 * differs. It carries no action: there is nothing here to retry, request or
 * be granted, and offering one would suggest otherwise.
 */
export function OrderPiNoSource() {
  return (
    <PiCard>
      <PiCardHeader title={ORDER_PI_NO_SOURCE_TITLE} />
      <div style={{ padding: '16px 18px', fontSize: '12.5px', color: colors.secondary, lineHeight: 1.55 }}>
        {ORDER_PI_NO_SOURCE_BODY}
      </div>
    </PiCard>
  )
}

// ── The summary card ──────────────────────────────────────────────────────────

/**
 * WHO THE CLIENT IS, WHEN IT MOVES, AND WHAT IT IS WORTH BEFORE TAX.
 *
 * The same two-column arrangement the approved PI card uses — everything ABOUT
 * the order on the left, the money on the right — and the same classes, so the
 * two screens are visibly one system.
 *
 * WHAT IS DELIBERATELY NOT HERE
 * -----------------------------
 *   * NO PAYMENT BLOCK. The Order's own Payment Summary above already states
 *     the verified position — received, pending, completion — computed from the
 *     Order's allocations by receivedFromPayments, which counts the two verified
 *     statuses and no others. A second payment surface here would be the same
 *     question answered twice, and the second answer would be the PI's, which
 *     stopped being the authority the moment the money moved onto the Order.
 *   * NO PRODUCT VALUE when the Order's own summary strip states it. That
 *     decision is handoffFigures', not this component's; whatever it hands over
 *     is printed.
 *   * NO ORDER NUMBER, NO STATUS, NO OWNERSHIP BAND. All three belong to the
 *     Order and are already at the top of the page.
 */
export function OrderPiSummaryCard({
  client, onOpenClient, dates, figures, billing,
  workbookName, onDownloadWorkbook, downloading, downloadError,
  onOpenPi,
}: {
  client: ClientDetails
  onOpenClient: () => void
  /**
   * Opens the approved PI this Order was created from.
   *
   * THE DOOR ALREADY EXISTS IN THE DATABASE and nothing used it.
   * can_view_order_submission_via_order (20260924000000 §3) was added precisely
   * so that "this submission became an Order the caller may see" is a way onto
   * the PI — separate from PI-REVIEW visibility, and false for every draft,
   * returned or rejected submission, because none of them has an Order. This is
   * the control that walks through it.
   *
   * IT AUTHORIZES NOTHING. The PI screen re-reads the submission under this
   * reader's own RLS and refuses anything they may not open; the id in the URL
   * is not a capability. Omitted when the Order has no source PI, in which case
   * there is nothing to open.
   */
  onOpenPi?: () => void
  dates: readonly DateSummary[]
  /** Whatever handoffFigures kept. May be empty, and that is a valid card. */
  figures: readonly SummaryFigure[]
  billing: BillingSummary
  /** Null when the PI names no workbook, or when this viewer may not have it. */
  workbookName: string | null
  onDownloadWorkbook: () => void
  downloading: boolean
  /** One quiet line. A refused download says so; it never throws the page. */
  downloadError: string | null
}) {
  return (
    <PiCard style={{ height: '100%' }}>
      <PiCardHeader
        title={ORDER_PI_SECTION_TITLE}
        style={SECTION_HEADER_STYLE}
        right={onOpenPi && (
          <button
            type="button"
            onClick={onOpenPi}
            className="boe-btn boe-btn-ghost"
            style={{ padding: '4px 10px', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap' }}
            title="Open the approved PI this Order was created from"
          >
            Open PI
          </button>
        )}
      />
      {/* The approved treatment, one notch denser: this band shares a row with
          the commercial breakdown on the Order, so it keeps to the height its
          facts need. Inline, because the .pi-detail-* rules are the PI
          screen's own and are pinned there. */}
      <div className="pi-detail-summary" style={{ padding: '10px 14px 12px', gap: '10px', gridTemplateColumns: 'minmax(0, 1fr)' }}>

        <div className="pi-detail-summary-left" style={{ gap: '12px' }}>

          {/* THE NAME IS THE CONTROL, and it still looks like the name — the
              approved treatment, unchanged. The contact number and both
              addresses are reference material and live in the dialog behind
              it, exactly as they do on the PI screen. */}
          <div className="pi-detail-summary-party">
            <button
              type="button"
              onClick={onOpenClient}
              className="pi-detail-summary-client"
              aria-haspopup="dialog"
              title="Contact number, billing and shipping details"
            >
              <MultilineText style={{
                fontSize: '16px', fontWeight: 650, color: colors.primary, margin: 0, lineHeight: 1.25,
              }}>
                {client.name}
              </MultilineText>
              <ChevronRight size={15} strokeWidth={2.2} className="pi-detail-summary-client-more" />
            </button>
          </div>

          {/* ONE SCHEDULE BAND, both dates, the PI's own. The Order's strip
              above states the Order's copies of these; what this band adds is
              the COMMITMENT under an absent due date — prose the Order has
              nowhere to carry, and the only thing the document said about when
              it is owed. */}
          <section className="pi-detail-summary-schedule">
            {dates.flatMap((date, i) => [
              i > 0
                ? <div key={`${date.key}-rule`} className="pi-detail-summary-sched-rule" role="presentation" />
                : null,
              (
                <div key={date.key} className="pi-detail-summary-sched-cell">
                  <div className="pi-detail-summary-metric-label">
                    {date.label}
                    {date.key === 'due' && (
                      <span className="pi-detail-summary-due-dot" aria-hidden="true" />
                    )}
                  </div>
                  {date.value ? (
                    <div className={date.key === 'due'
                      ? 'pi-detail-summary-metric-value pi-detail-summary-due-value'
                      : 'pi-detail-summary-metric-value'}>
                      {date.value}
                    </div>
                  ) : (
                    <div className="pi-detail-summary-metric-absent">{date.absent}</div>
                  )}
                  {date.note && <div className="pi-detail-summary-metric-note">{date.note}</div>}
                </div>
              ),
            ])}
          </section>

          {/* ── The workbook the whole thing was agreed on ──
              THE ONE CONTROL ON THIS CARD. It is at the foot of the left column
              for the same reason ownership is on the PI card: it is the last
              thing the document says about itself.

              THE BUCKET STAYS PRIVATE. This button asks the page for a
              short-lived signed URL through the reader's OWN session, so the
              storage policy decides again, per object, at the moment of the
              click. There is no public URL to build and none is built. A
              refusal produces the quiet line below and no download. */}
          {workbookName && (
            <>
              <div className="pi-detail-summary-hr pi-detail-summary-hr-foot" role="presentation" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-start' }}>
                <div className="pi-detail-summary-metric-label">{ORDER_PI_WORKBOOK_LABEL}</div>
                <button
                  type="button"
                  onClick={onDownloadWorkbook}
                  disabled={downloading}
                  className="boe-btn boe-btn-ghost"
                  style={{
                    padding: '6px 12px', fontSize: '12px', fontWeight: 600,
                    display: 'inline-flex', alignItems: 'center', gap: '7px',
                    maxWidth: '100%', minWidth: 0,
                    opacity: downloading ? 0.6 : 1,
                  }}
                  title={workbookName}
                >
                  {downloading
                    ? <FileSpreadsheet size={13} strokeWidth={1.9} style={{ flexShrink: 0 }} />
                    : <Download size={13} strokeWidth={2} style={{ flexShrink: 0 }} />}
                  <span className="pi-detail-summary-file-name">
                    {downloading ? 'Preparing…' : workbookName}
                  </span>
                </button>
                {downloadError && (
                  <div style={{ fontSize: '12px', color: colors.red, lineHeight: 1.45 }}>
                    {downloadError}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* ── The commercial surface ──
            The pre-GST total and the billing declaration measured against it.
            Label over value, in the approved figure treatment. */}
        <section className="pi-detail-summary-paycard" style={{ padding: '11px 14px' }}>
          <div className="pi-detail-summary-paybody">
            <div className="pi-detail-summary-values">
              {figures.map(figure => (
                <div key={figure.key} className="pi-detail-summary-value-row">
                  <div className="pi-detail-summary-metric-label">{figure.label}</div>
                  {/* MISSING IS NOT ZERO. A PI whose workbook never stated a
                      pre-tax total shows the card's own missing treatment. */}
                  <div className={figure.kind === 'missing'
                    ? 'pi-detail-summary-metric-absent'
                    : 'pi-detail-summary-money'}>
                    {figure.value}
                  </div>
                </div>
              ))}

              {/* ── The billing declaration ──
                  READ-ONLY HERE, and that is not an omission. A percentage is
                  declared on the PI while it can still be changed; by the time
                  an Order exists the PI is approved and
                  set_order_submission_billing_percentage refuses the write. An
                  Edit control would offer a door the database has closed. */}
              <div className="pi-detail-summary-value-row pi-detail-summary-billing">
                <div className="pi-detail-summary-billing-head">
                  <span className="pi-detail-summary-metric-label">{BILLING_LABEL}</span>
                </div>
                {/* UNDECLARED IS MUTED, and says so in words. Not 0%, not an em
                    dash — nobody decided. */}
                <div className={billing.declared
                  ? 'pi-detail-summary-money'
                  : 'pi-detail-summary-metric-absent'}>
                  {billing.percent}
                </div>
              </div>

              {/* Only where there is a percentage to measure. A missing pre-GST
                  total shows the missing treatment, never ₹0. */}
              {billing.declared && (
                <div className="pi-detail-summary-value-row">
                  <div className="pi-detail-summary-metric-label">{BILLING_VALUE_LABEL}</div>
                  <div className={billing.amountMissing
                    ? 'pi-detail-summary-metric-absent'
                    : 'pi-detail-summary-money'}>
                    {billing.amount}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

      </div>
    </PiCard>
  )
}

// ── The customization cell, as the Order shows it ─────────────────────────────

/**
 * WHAT THE FACTORY MUST DO DIFFERENTLY on this line, in dark readable text on
 * a pale ground with a red left rule.
 *
 * The PI screens print the instruction itself in dark red, which is right
 * where a reviewer is hunting for the lines that carry one. On the Order the
 * table is read all day beside the product, the quantity and the dimensions,
 * and a paragraph of red outshouts all three; red here is kept for the rule,
 * so the line is still found at a glance and the words are still the words.
 * The column's own head says what the cell is, so the cell repeats no word of
 * its own (owner, 2026-10-31). Pictures keep the shared thumbnail's red accent,
 * unchanged.
 *
 * Page-owned because piPreview.tsx is shared with both PI screens and pinned.
 */
export function OrderCustomizationCell({ text, thumbnails, compact, label }: {
  text: string | null
  thumbnails: readonly { key: string; props: PiThumbnailProps }[]
  compact: boolean
  /** Rendered above the value in the stacked (mobile) layout. */
  label?: string
}) {
  const hasText = !!text && text.trim() !== ''
  const hasImages = thumbnails.length > 0
  const marked = hasText || hasImages

  if (!marked) {
    return (
      <div style={{ minWidth: 0 }}>
        {label && <div className="order-custom-label">{label}</div>}
        <MultilineText style={{ fontSize: '12px', color: colors.muted, fontStyle: 'italic', margin: 0 }}>
          {formatCustomization(text)}
        </MultilineText>
      </div>
    )
  }

  return (
    <div className="order-custom" style={{ minWidth: 0 }}>
      {label && <div className="order-custom-label order-custom-head">{label}</div>}
      {hasText && (
        <MultilineText style={{ fontSize: '12px', margin: 0, color: colors.primary, fontWeight: 500, lineHeight: 1.45 }}>
          {text}
        </MultilineText>
      )}
      {hasImages && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: hasText ? '6px' : 0 }}>
          {thumbnails.map(t => (
            <PiProductThumbnail
              key={t.key}
              {...t.props}
              accent="customization"
              size={compact ? PI_THUMBNAIL_SIZE.customizationCompact : PI_THUMBNAIL_SIZE.customization}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// ── The commercial breakdown, as the Order shows it ───────────────────────────

/**
 * THE ONLY COMMERCIAL PRESENTATION ON THE PAGE, and a calculation rather than a
 * list of captioned figures.
 *
 * WHAT IT REPLACED. A `Product value` / `Order value` totals block sat directly
 * above this, restating the breakdown's own first and last lines under
 * different captions — the same rupees twice, four lines apart, which is how a
 * reader starts wondering whether they are two different numbers. That block is
 * gone and this section carries both figures, at the two ends of the working
 * that connects them.
 *
 * HOW IT READS. ONE LABEL COLUMN AND ONE VALUE COLUMN, and EVERY value ends on
 * the same right edge — the opening product value, each factor that moves it,
 * every running total, the tax, the final Order value, and a worded cell such
 * as `Not applicable`. A reader checks a column of figures by running an eye down
 * its right-hand edge, and that only works if the edge is straight.
 *
 * FACTORS USED TO SIT IN A SECOND, INSET MONEY COLUMN so that the outer edge
 * held totals alone. It cost more than it bought: `Not applicable` against the
 * fabric line stopped short of the Subtotal above it and read as a different
 * kind of value, and the final row — which set its own grid — ended on a third
 * edge again. What a line IS is now carried by its WEIGHT, its colour and its
 * sign, none of which needs a column of its own.
 *
 * THE FINAL ORDER VALUE IS THE LAST AND STRONGEST ROW, and nothing follows it.
 *
 * A `Net effect on product value` line used to. It was removed deliberately:
 * the section already opens on the product value and closes on the Order value,
 * so the difference between its first row and its last restated what the rows
 * had just shown.
 *
 * NO FIGURE HERE IS COMPUTED, and now none is derived either. Every amount is
 * the string the shared PI row builder produced; the roles and the signs are
 * orderCommercial's. See that module for what was removed and what was left
 * exactly as it was.
 */
export function OrderCommercialBreakdown({ lines, embedded = false }: {
  lines: readonly CommercialLine[]
  /** Drawn INSIDE the commercial column: a titled block with no card of its
   *  own, because that column is already one surface. */
  embedded?: boolean
}) {
  const body = (
    <div className="order-breakdown-lines">
      {lines.map(line => {
        const total = line.role === 'final'
        return (
          <div
            key={line.key}
            className={[
              'order-breakdown-line',
              `order-breakdown-line--${line.role}`,
              line.groupStart && !total ? 'order-breakdown-line--group' : '',
            ].filter(Boolean).join(' ')}
          >
            <div className="order-breakdown-label">
              {line.label}
              {line.note && <span className="order-breakdown-note">{line.note}</span>}
            </div>
            <div
              className="order-breakdown-value"
              style={{
                // A worded cell — `Included`, `Not applicable`, the text a
                // workbook typed where a number belongs — is not an amount and
                // is not dressed as one.
                whiteSpace: line.kind === 'text' ? 'normal' : 'nowrap',
                color: line.kind === 'text' || line.kind === 'missing' ? colors.secondary : undefined,
                fontStyle: line.kind === 'amount' || line.kind === 'missing' ? 'normal' : 'italic',
              }}
            >
              {line.sign && <span className="order-breakdown-sign" aria-hidden="true">{line.sign}</span>}
              {/* The sign is announced in words for a reader who is not seeing
                  the glyph beside the figure. */}
              {line.sign && (
                <span className="order-sr-only">
                  {line.sign === '−' ? 'less ' : 'plus '}
                </span>
              )}
              {line.value}
            </div>
          </div>
        )
      })}

    </div>
  )

  if (embedded) {
    return (
      <section className="order-breakdown" aria-label={ORDER_COMMERCIAL_TITLE}>
        <h3 className="order-record-title">{ORDER_COMMERCIAL_TITLE}</h3>
        {body}
      </section>
    )
  }

  return (
    <PiCard style={{ height: '100%' }}>
      <PiCardHeader title={ORDER_COMMERCIAL_TITLE} style={SECTION_HEADER_STYLE} />
      <div style={{ padding: '4px 16px 10px' }}>{body}</div>
    </PiCard>
  )
}

// ── The products ──────────────────────────────────────────────────────────────

/**
 * The PI's product lines and their photographs.
 *
 * THE IDENTICAL TABLE the import preview and the saved-PI screen render — the
 * same head, the same thumbnails, the same customization cell, the same
 * formatting of every figure. A product line must not look like a different
 * kind of thing depending on which screen a person opened.
 *
 * MOBILE IS A STACK OF CARDS, not a table in a horizontal scroller: the
 * approved treatment, unchanged.
 */
/**
 * THE ORDER'S PRODUCT PHOTOGRAPH, a quarter bigger than the PI screens' 84px so
 * a product can be told apart in the list (owner, 2026-10-31). Page-owned
 * because piPreview.tsx is pinned; the image columns in globals.css hold it.
 */
export const ORDER_PRODUCT_THUMBNAIL = 108

/**
 * THE ORDER'S OWN TABLE HEAD: the shared nine columns, with the first named for
 * what it holds here (owner, 2026-10-31). Page-owned for the same reason, and
 * because the import preview's rows carry no Order Product Code yet.
 */
function OrderProductTableHead() {
  return (
    <thead>
      <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
        {PI_PRODUCT_COLUMNS.map(column => {
          const marked = column.accent === 'customization'
          return (
            <th
              key={column.key}
              scope="col"
              style={{
                padding: '8px 14px',
                textAlign: column.align,
                fontSize: '12px', fontWeight: marked ? 700 : 600,
                background: marked ? PI_CUSTOMIZATION_TINT : 'transparent',
                color: marked ? PI_CUSTOMIZATION_HEADER_RED : colors.muted,
                whiteSpace: 'nowrap',
              }}
            >
              {column.key === 'sequence' ? 'Product Code' : column.label}
            </th>
          )
        })}
      </tr>
    </thead>
  )
}

export function OrderPiProducts({
  products, orderNumber, isMobile, representativeThumbnail, customizationThumbnails, unresolvedImages, views, lineFlags, pictureNotes, quotationFiles,
}: {
  /** Named on the product list PDF. */
  orderNumber?: string | null
  /** How many of the quotation's files each product has, by item id. */
  quotationFiles?: ReadonlyMap<string, number>
  /** Notes on the customization pictures, for the Gallery view. */
  pictureNotes?: PiPictureNotes
  products: readonly PersistedProduct[]
  /** Operations' flags on the live PI review, by item id (20270616000000). Drawn under each flagged row. */
  lineFlags?: ReadonlyMap<string, LineFlag>
  isMobile: boolean
  representativeThumbnail: (row: number) => PiThumbnailProps
  customizationThumbnails: (row: number) => { key: string; props: PiThumbnailProps }[]
  /** Pictures the record names that could not be signed. Reported, never faked. */
  unresolvedImages: number
  /** The F&P Cost and Approvals tabs, when this Order has a PI behind it (owner, 2026-10-30). */
  views?: {
    submissionId: string
    view: OrderProductView
    onChange: (view: OrderProductView) => void
    /** The sheet, read only once a tab has been opened. */
    data: FabricFinishData | null | undefined
    /** The client's fabric and finish approvals: the Approvals tab. */
    finishes: UseQueryResult<FinishRead>
    animate: boolean
    onChanged: () => void
    /** The Dispatch tab (20270520000000). Left out, this person has no sight of it. */
    dispatch?: {
      /** undefined while reading. */
      data: DispatchData | undefined
      ledger: DispatchLedger | null
      onRecord: () => void
      onEdit: (lotId: string) => void
      canChangeGoods: boolean
      onChangeGoods: () => void
    }
  }
}) {
  const [openLot, setOpenLot] = useState<string | null>(null)
  const [mode, setMode] = useState<PiProductsMode>('list')
  const sheetView = views && (views.view === 'cost' || views.view === 'approvals') ? views.view : null
  const open = sheetView ? views : null
  const dispatch = views?.view === 'dispatch' ? views.dispatch ?? null : null
  const openDispatch = (lotId: string) => {
    setOpenLot(lotId)
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    requestAnimationFrame(() => document.getElementById(`dispatch-${lotId}`)?.scrollIntoView({ behavior, block: 'center' }))
  }
  const pieces = products.reduce((sum, p) => sum + (p.quantity ?? 0), 0)
  const viewRows: ProductViewRow[] = products.map(p => ({
    id: p.id,
    itemSequence: p.itemSequence,
    label: p.productName?.trim() || 'this product line',
    code: <span className="order-product-code">{orDash(p.orderProductCode ?? p.itemSequence)}</span>,
    image: compact => (compact
      ? <PiProductThumbnail {...representativeThumbnail(p.row)} size={PI_THUMBNAIL_SIZE.representativeCompact} />
      : <PiProductThumbnail {...representativeThumbnail(p.row)} size={ORDER_PRODUCT_THUMBNAIL} />),
    product: (
      <MultilineText className="order-product-name" style={{ margin: 0, overflowWrap: 'anywhere' }}>
        {orDash(p.productName)}
      </MultilineText>
    ),
    quantity: p.quantity ?? '—',
  }))
  return (
    <>
    <PiCard>
      <span id="order-products" style={{ display: 'block', scrollMarginTop: '80px' }} />
      <PiCardHeader
        title={views ? (
          <span className="pv-title">
            {ORDER_PI_PRODUCTS_TITLE}
            <ProductViewTabs
              view={views.view}
              onChange={views.onChange}
              pending={views.finishes.data ? openCount(views.finishes.data) : null}
              dispatchPending={views.dispatch ? views.dispatch.ledger?.pending ?? null : undefined}
            />
          </span>
        ) : ORDER_PI_PRODUCTS_TITLE}
        style={views ? { ...SECTION_HEADER_STYLE, flexWrap: 'wrap' } : SECTION_HEADER_STYLE}
        right={dispatch ? (
          dispatch.data?.canRecord && !isMobile && (
            <button type="button" className="boe-btn boe-btn-primary" onClick={dispatch.onRecord}>
              <Truck aria-hidden="true" />Record dispatch
            </button>
          )
        ) : open ? (
          sheetView === 'cost' && open.data?.canEdit && <WorkbookRefresh submissionId={open.submissionId} onDone={open.onChanged} />
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {products.length > 0 && (
              <ProductListPdf
                reference={orderNumber ? `Order ${orderNumber}` : 'Confirmed Order'}
                rows={() => orderListRows(products, row => representativeThumbnail(row).url, row => customizationThumbnails(row).map(t => t.props.url))}
              />
            )}
            <PiGalleryToggle mode={mode} onChange={setMode} />
            {unresolvedImages > 0 && (
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: '5px',
                padding: '2px 8px', borderRadius: '6px',
                fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap',
                background: colors.redTint, color: colors.red,
                border: '1px solid rgba(180,35,50,0.25)',
              }}>
                {unresolvedImages} image{unresolvedImages === 1 ? '' : 's'} unavailable
              </span>
            )}
            <span style={{ fontSize: '12px', color: colors.muted, whiteSpace: 'nowrap' }}>
              {products.length} line{products.length !== 1 ? 's' : ''}
            </span>
          </div>
        )}
      />

      {products.length === 0 ? (
        <div style={{ padding: '20px', fontSize: '12px', color: colors.secondary }}>
          No product lines are stored against the approved PI.
        </div>
      ) : views?.view === 'dispatch' ? (
        dispatch?.data && dispatch.ledger ? (
          <OrderDispatchLedger
            rows={viewRows}
            ledger={dispatch.ledger}
            isMobile={isMobile}
            animate={views.animate}
            openLot={openLot}
            onOpen={openDispatch}
            canRecord={dispatch.data.canRecord}
            onRecord={dispatch.onRecord}
          />
        ) : (
          <p className="pv-note" role="status">{dispatch ? 'Reading the dispatches…' : 'The dispatches could not be read.'}</p>
        )
      ) : open && sheetView === 'approvals' ? (
        <FinishApprovals submissionId={open.submissionId} query={open.finishes} rows={viewRows} piData={open.data ?? null} />
      ) : open && sheetView ? (
        <ProductViewBody
          view={sheetView}
          rows={viewRows}
          data={open.data}
          isMobile={isMobile}
          variant="order"
          submissionId={open.submissionId}
          pieces={pieces}
          animate={open.animate}
          onChanged={open.onChanged}
        />
      ) : mode === 'gallery' ? (
        <PiProductGallery
          products={products}
          representativeThumbnail={representativeThumbnail}
          customizationThumbnails={customizationThumbnails}
          notes={pictureNotes}
        />
      ) : isMobile ? (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {products.map((p, i) => (
            <div
              key={p.id}
              style={{
                padding: '14px 16px',
                borderTop: i === 0 ? 'none' : `1px solid ${colors.border}`,
                display: 'flex', flexDirection: 'column', gap: '10px',
              }}
            >
              <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                <PiProductThumbnail
                  {...representativeThumbnail(p.row)}
                  size={PI_THUMBNAIL_SIZE.representativeCompact}
                />
                <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  {/* THE PRODUCT CODE IS THE IDENTIFIER. It is what production,
                      dispatch and the client all quote, and it used to be the
                      smallest, palest thing in the row. */}
                  <div className="order-product-code order-product-code--card">
                    {orDash(p.orderProductCode ?? p.itemSequence)}
                  </div>
                  <MultilineText className="order-product-name" style={{ margin: 0 }}>
                    {orDash(p.productName)}
                  </MultilineText>
                  <ProductFilesLink count={quotationFiles?.get(p.id)} product={p.productName} />
                  <div style={{ fontSize: '12px', color: colors.secondary }}>
                    {p.quantity ?? '—'} × {formatInr(p.costPerPiece)}
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <PiFieldRow label="Dimensions" value={orDash(p.dimensions)} />
                <PiFieldRow label="Material" value={orDash(p.material)} />
              </div>

              <OrderCustomizationCell
                label="Customization"
                text={p.customization}
                thumbnails={customizationThumbnails(p.row)}
                compact
              />

              <div style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
                borderTop: `1px solid ${colors.border}`, paddingTop: '8px',
              }}>
                <span style={{ fontSize: '12px', color: colors.muted }}>Line total</span>
                <span style={{ fontSize: '13px', fontWeight: 600, color: colors.primary }}>
                  {formatInr(p.lineTotal)}
                </span>
              </div>
              {lineFlags?.get(p.id) && <LineFlagBand flag={lineFlags.get(p.id)!} />}
            </div>
          ))}
        </div>
      ) : (
        <div className={`pv-scroll${views?.animate ? ' pv-animate' : ''}`}>
          {/* FIXED LAYOUT, so nine columns always fit the card and the prose
              columns wrap rather than widening the table. The narrow columns
              are sized in pixels for what they hold — an item code, a 108px
              photograph, a quantity, two money figures under the head's own
              labels — and the three descriptive columns take a
              share of the rest, with Customization taking everything left
              over so an instruction has the most room to wrap. */}
          <table className="order-products-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            {/* The widths live in CSS (.order-products-table col:nth-child)
                so they can tighten at 1440 and below with the cell padding. */}
            <colgroup>
              <col /><col /><col /><col /><col /><col /><col /><col /><col />
            </colgroup>
            <OrderProductTableHead />
            <tbody>
              {products.map(p => {
                const flag = lineFlags?.get(p.id)
                return (<Fragment key={p.id}>
                <tr style={{ borderBottom: flag ? 'none' : `1px solid ${colors.border}` }}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {/* THE COLUMN A READER SCANS DOWN. Heavier, darker and a
                        size up from the prose beside it, so a code can be found
                        in a forty-line table without reading the names. */}
                    <span className="order-product-code">
                      {orDash(p.orderProductCode ?? p.itemSequence)}
                    </span>
                  </td>
                  <td>
                    <PiProductThumbnail {...representativeThumbnail(p.row)} size={ORDER_PRODUCT_THUMBNAIL} />
                  </td>
                  <td>
                    {/* SECONDARY, NOT HIDDEN: every word of the name is still
                        here, one step quieter than the code. */}
                    <MultilineText className="order-product-name" style={{ margin: 0, overflowWrap: 'anywhere' }}>
                      {orDash(p.productName)}
                    </MultilineText>
                    <ProductFilesLink count={quotationFiles?.get(p.id)} product={p.productName} />
                  </td>
                  <td style={{ whiteSpace: 'nowrap', color: colors.primary, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    {p.quantity ?? '—'}
                  </td>
                  <td className="pv-swap">
                    <MultilineText style={{ fontSize: '12px', color: colors.secondary, margin: 0, overflowWrap: 'anywhere' }}>
                      {orDash(p.dimensions)}
                    </MultilineText>
                  </td>
                  <td className="pv-swap">
                    <MultilineText style={{ fontSize: '12px', color: colors.secondary, margin: 0, overflowWrap: 'anywhere' }}>
                      {orDash(p.material)}
                    </MultilineText>
                  </td>
                  <td className="pv-swap">
                    <OrderCustomizationCell
                      text={p.customization}
                      thumbnails={customizationThumbnails(p.row)}
                      compact={false}
                    />
                  </td>
                  <td className="pv-swap" style={{ whiteSpace: 'nowrap', textAlign: 'right', color: colors.secondary, fontVariantNumeric: 'tabular-nums' }}>
                    {formatInr(p.costPerPiece)}
                  </td>
                  <td className="pv-swap" style={{ whiteSpace: 'nowrap', textAlign: 'right', fontWeight: 600, color: colors.primary, fontVariantNumeric: 'tabular-nums' }}>
                    {formatInr(p.lineTotal)}
                  </td>
                </tr>
                {flag && (
                  <tr className={bandStyles.bandRow} style={{ borderBottom: `1px solid ${colors.border}` }}>
                    <td colSpan={9}><LineFlagBand flag={flag} /></td>
                  </tr>
                )}
                </Fragment>)
              })}
            </tbody>
          </table>
        </div>
      )}
    </PiCard>
    {dispatch?.data && dispatch.ledger && (
      <OrderDispatchRecords
        data={dispatch.data}
        ledger={dispatch.ledger}
        isMobile={isMobile}
        openLot={openLot}
        onToggle={lotId => setOpenLot(openLot === lotId ? null : lotId)}
        onRecord={dispatch.onRecord}
        onEdit={dispatch.onEdit}
        canChangeGoods={dispatch.canChangeGoods}
        onChangeGoods={dispatch.onChangeGoods}
      />
    )}
    </>
  )
}

// ── The PI history ────────────────────────────────────────────────────────────
//
// ONE ORDER, MANY PI VERSIONS (20261119000000). The current approved PI, the
// pending revision if there is one, and everything that came before. Every row
// offers Open, which signs the file on demand through the caller's own session
// — no URL is ever built into the markup. The three controls are drawn only
// for the people the database will let press them, and the database decides
// again when they do.

const VERSION_TONE: Record<PiVersionTone, { bg: string; color: string; border: string }> = {
  green:   { bg: colors.greenTint, color: colors.green, border: 'rgba(39,98,71,0.3)' },
  amber:   { bg: colors.amberTint, color: colors.amber, border: 'rgba(196,138,26,0.28)' },
  red:     { bg: colors.redTint,   color: colors.red,   border: 'rgba(180,35,50,0.3)' },
  neutral: { bg: colors.raised,    color: colors.secondary, border: colors.border },
}

function PiVersionRow({
  version, heading, opening, onOpen, actions,
}: {
  version: PiVersionView
  heading: string | null
  opening: boolean
  onOpen: ((version: PiVersionView) => void) | null
  actions?: React.ReactNode
}) {
  const tone = VERSION_TONE[version.tone]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {heading && (
        <div style={{
          fontSize: '12px', fontWeight: 700, color: colors.muted,
          textTransform: 'uppercase', letterSpacing: '0.05em',
        }}>
          {heading}
        </div>
      )}
      <div style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px',
        padding: '10px 12px', borderRadius: '8px',
        border: `1px solid ${colors.border}`, background: colors.base,
      }}>
        <span style={{ fontSize: '13px', fontWeight: 700, color: colors.primary }}>{version.label}</span>
        <span style={{
          display: 'inline-flex', alignItems: 'center', padding: '2px 9px', borderRadius: '6px',
          fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap',
          background: tone.bg, color: tone.color, border: `1px solid ${tone.border}`,
        }}>
          {version.statusLabel}
        </span>
        <span style={{ fontSize: '12px', color: colors.muted, flex: '1 1 200px', minWidth: 0 }}>
          Uploaded by {version.uploadedBy} · {version.uploadedAt}
          {version.decisionLine ? ` · ${version.decisionLine}` : ''}
        </span>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginLeft: 'auto' }}>
          {actions}
          {onOpen && version.workbookPath && (
            <button
              type="button"
              className="boe-btn boe-btn-ghost"
              onClick={() => onOpen(version)}
              disabled={opening}
              title={version.workbookName ?? version.label}
            >
              <FileSpreadsheet size={13} strokeWidth={2} />
              {opening ? 'Preparing…' : OPEN_VERSION_LABEL}
            </button>
          )}
        </div>
        {(version.revisionReason || version.decisionReason) && (
          <div style={{ flexBasis: '100%', display: 'flex', flexDirection: 'column', gap: '3px' }}>
            {version.revisionReason && (
              <div style={{ fontSize: '12px', color: colors.secondary, lineHeight: 1.5 }}>
                <span style={{ color: colors.muted }}>Reason: </span>
                <MultilineText>{version.revisionReason}</MultilineText>
              </div>
            )}
            {version.decisionReason && (
              <div style={{ fontSize: '12px', color: colors.red, lineHeight: 1.5 }}>
                <span style={{ color: colors.muted }}>Refused: </span>
                <MultilineText>{version.decisionReason}</MultilineText>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function OrderPiHistoryCard({
  history, canPropose, canDecide, onPropose, onApprove, onOpen,
  opening, busy, error, embedded = false,
}: {
  history: PiVersionHistory
  canPropose: boolean
  canDecide: boolean
  onPropose: () => void
  onApprove: (version: PiVersionView) => void
  onReject: (version: PiVersionView) => void
  onOpen: (version: PiVersionView) => void
  /** Which version's file is being signed, if any. */
  opening: string | null
  busy: boolean
  /** One quiet line. Never a stack trace. */
  error: string | null
  /** Drawn as a titled section inside a shared "Order records" card. Composition only. */
  embedded?: boolean
}) {
  const { current, pending, history: past } = history
  const empty = !current && !pending && past.length === 0

  const upload = canPropose ? (
          <button
            type="button"
            className="boe-btn boe-btn-ghost"
            onClick={onPropose}
            disabled={busy}
          >
            <Upload size={13} strokeWidth={2} />
            {UPLOAD_REVISION_BUTTON_LABEL}
          </button>
        ) : undefined

  const body = (
      <div style={{ padding: embedded ? 0 : '10px 16px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {empty && (
          <div style={{ fontSize: '12.5px', color: colors.secondary, lineHeight: 1.55 }}>
            {PI_HISTORY_EMPTY}
          </div>
        )}
        {current && (
          <PiVersionRow
            version={current}
            heading={PI_HISTORY_CURRENT_HEADING}
            opening={opening === current.id}
            onOpen={onOpen}
          />
        )}
        {pending && (
          <PiVersionRow
            version={pending}
            heading={PI_HISTORY_PENDING_HEADING}
            opening={opening === pending.id}
            onOpen={onOpen}
            actions={canDecide ? (
              <>
                <button
                  type="button"
                  className="boe-btn boe-btn-primary"
                  onClick={() => onApprove(pending)}
                  disabled={busy}
                  style={{ background: '#276247', borderColor: '#276247' }}
                >
                  {REVIEW_PI_CHANGES_LABEL}
                </button>
              </>
            ) : undefined}
          />
        )}
        {past.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{
              fontSize: '12px', fontWeight: 700, color: colors.muted,
              textTransform: 'uppercase', letterSpacing: '0.05em',
            }}>
              {PI_HISTORY_PAST_HEADING}
            </div>
            {past.map(version => (
              <PiVersionRow
                key={version.id}
                version={version}
                heading={null}
                opening={opening === version.id}
                onOpen={onOpen}
              />
            ))}
          </div>
        )}
        {error && (
          <div style={{ fontSize: '12px', color: colors.red, lineHeight: 1.5 }} role="alert">{error}</div>
        )}
      </div>
  )

  if (embedded) {
    return (
      <section className="order-record-section" aria-label={PI_HISTORY_TITLE}>
        <div className="order-record-head">
          <h3 className="order-record-title">{PI_HISTORY_TITLE}</h3>
          {upload}
        </div>
        {body}
      </section>
    )
  }

  return (
    <PiCard>
      <PiCardHeader title={PI_HISTORY_TITLE} style={SECTION_HEADER_STYLE} right={upload} />
      {body}
    </PiCard>
  )
}
