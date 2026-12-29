'use client'

import { displayOrderNumber } from '@/lib/orderNumbering'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { OrderHighlightRemark } from '@/components/orders/PiHighlightRemark'
import { useRouter, useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { finishKey, readFinishes } from '@/lib/orders/finishApprovalsApi'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { callerModulePermissions, callerProfile } from '@/hooks/queries/usePermissionContext'
import {
  deriveOrdersCapabilities,
  NO_ORDERS_CAPABILITIES,
  type OrdersCapabilities,
} from '@/lib/permissions/orders'
import { colors } from '@/lib/tokens'
import { PiCard, PiCardHeader } from '@/components/orders/piPreview'
import {
  MoreActionsMenu,
  OrderActivityList,
  OrderAttentionBar,
  OrderDetailSkeleton,
  OrderPaymentListDialog,
  OrderSummaryPanel,
  ADD_PAYMENT_ACTION_LABEL,
  ALREADY_IN_BANK_ACTION_LABEL,
  PaymentSummaryFigures,
  SECTION_HEADER_STYLE,
  SectionSkeleton,
  SkeletonBlock,
  type MoreActionItem,
  type OrderActivityItem,
} from './OrderWorkspace'
import { OrderDatesTimelineCard, OrderInternalDetailsCard, OrderStatusStrip } from './OrderRedesign'
import { PackagingCard } from '@/components/orders/packaging/PackagingCard'
import { OrderDetailSections, OrderTermsAndMoney, type SectionKey, type SectionRequest } from './OrderDetailSections'
import { orderBarGates } from '@/lib/orders/orderBarGates'
import { orderDatesTimeline } from '@/lib/orders/orderDatesTimeline'
import { firstPiMilestones } from '@/lib/orders/orderPiMilestones'
import { isKeyActivityEvent, isMainActivityEvent } from '@/lib/orders/orderActivityImportance'
import { activityCategory } from '@/lib/orders/orderActivityCategory'
import { commercialTermsPoints, fabricResponsibilityStatement } from '@/lib/orders/piTerms'
import { ORDER_INTERNAL_DETAILS_TITLE } from '@/lib/orders/orderInternalDetailsView'
import { PiPaymentEditDialog } from '@/components/orders/PiPaymentEditDialog'
import {
  PAYMENT_DETAIL_COLUMNS,
  createPaymentDetailGate,
  loadPaymentDetailInto,
  orderPaymentDetailQuery,
  orderPaymentList,
  type OrderPaymentDetailState,
  type OrderPaymentListKind,
  type PaymentDetailRow,
} from '@/lib/orders/orderPaymentLists'
import {
  arrangeOrderActions,
  orderAttentionItems,
  orderRecordFacts,
  orderSummaryView,
  orderProductValue,
  orderSummaryFields,
  PRODUCTION_NOT_STARTED,
  productionNotStarted,
  SUMMARY_GROUP_TITLE,
  type OrderHeaderActionKey,
  type WorkspaceTone,
} from '@/lib/orders/orderWorkspace'
import {
  orderCommercialLines,
  orderStoredCommercialLines,
} from '@/lib/orders/orderCommercial'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { fetchOrderBundle, type PiReads } from '@/lib/orders/orderPageBundle'
import {
  mergeOrderPayments,
  type OrderAllocationRow,
} from '@/lib/orders/orderPayments'
import {
  buildOrderFinancePosition,
  withExactAmounts,
  type OrderFinancePaymentRow,
} from '@/lib/finance/orderFinancePosition'
import { formatMoney, formatPercent } from '@/lib/finance/piPaymentView'
import {
  deriveFinanceCapabilities,
  NO_FINANCE_CAPABILITIES,
  type FinanceCapabilities,
} from '@/lib/permissions/finance'
// piSubmissionHref is deliberately NOT imported: after conversion this page is
// the source of truth and offers no route back to the superseded draft. The PI
// relation, its files and its version history are all still here.
import { canFindBankMoneyForOrder, canRecordPaymentAgainstOrder } from '@/lib/finance/crossModuleLinks'
import { bankMoneyClaimedNotice, bankMoneyStartQuery, claimOrderBankMoney, searchOrderBankMoney, type BankMoneyRow } from '@/lib/finance/bankMoneyClaim'
import { BankMoneyDialog } from '@/components/finance/BankMoneyPanel'
import { announcePaymentMoved } from '@/lib/finance/availableMoney'
import { useViewAs } from '@/hooks/useViewAs'
import { useOrdersShown } from '@/lib/orders/ordersShown'
import type { UserProfile } from '@/lib/types'
import { ChevronDown } from 'lucide-react'
import {
  AmendOrderModal,
  RequestOrderChangeModal,
  CancelOrderModal,
  ReviewChangeRequestModal,
} from './OrderAmendmentModals'
import { DeleteOrderModal } from './DeleteOrderModal'
import { ChangeOrderNumberModal } from './ChangeOrderNumberModal'
import { CHANGE_ORDER_NUMBER_ACTION_LABEL, canChangeOrderNumber } from '@/lib/orders/orderNumberChange'
import { DELETE_ORDER_ACTION_LABEL, canDeleteOrder } from '@/lib/orders/orderDeletion'
import {
  canAmendOrderDirectly,
  canRequestOrderChange,
  hasPendingChangeRequest,
  describeAmendment,
  CHANGE_REQUEST_TYPE_LABEL,
  CHANGE_REQUEST_STATUS_LABEL,
  type OrderChangeRequest,
  type AmendedActivityPayload,
} from '@/lib/orders/amendments'
import {
  ORDER_PI_HANDOFF_COLUMNS,
  ORDER_PI_WORKBOOK_URL_TTL_SECONDS,
  buildOrderPiHandoff,
  type OrderPiHandoff,
  type OrderPiRow,
} from '@/lib/orders/orderPiHandoff'
import { PI_COMMISSION_COLUMNS, withCommission } from '@/lib/orders/piInternalDetails'
import { orderInternalDetailRows, type OrderInternalDetailRow } from '@/lib/orders/orderInternalDetailsView'
import {
  ORDER_SAMPLE_TYPE_RPC,
  describeSampleTypeFailure,
  effectiveSampleType,
  readSampleType,
  SAMPLE_TYPE_LABEL,
  type SampleType,
} from '@/lib/orders/sampleType'
import {
  ORDER_FILES_BUCKET,
  PI_DRAFT_IMAGE_URL_TTL_SECONDS,
  PI_DRAFT_ITEM_COLUMNS,
  PI_DRAFT_ITEM_IMAGE_COLUMNS,
  persistedImageUrlMaps,
  persistedProducts,
  type PersistedItem,
  type PersistedItemImage,
  type PersistedProduct,
} from '@/lib/orders/draftsView'
import { buildImageViewerItems, formatInr, viewerNav, type PiViewerItem } from '@/lib/pi/previewView'
import { PiImageViewer, type PiThumbnailProps } from '@/components/orders/piPreview'
import { noteLabeller, usePictureNotes } from '@/components/orders/PiProductGallery'
import { PiClientDetailsModal } from '@/components/orders/piReviewModals'
import {
  OrderCommercialBreakdown,
  OrderPiNoSource,
  OrderPiProducts,
  OrderPiUnavailable,
} from './OrderPiSections'
import {
  OrderDesignFilesDialog,
  OrderDocumentsPanel,
  OrderDocumentsRow,
  OrderEvidenceDialog,
  OrderFabricFinishCard,
  OperationsReviewActions,
  PiHistoryModal,
} from './OrderStatusWorkspace'
import { useProductCosts } from '@/components/orders/useProductCosts'
import { QuotationFilesCard, filesByProduct, useQuotationFiles } from '@/components/orders/QuotationFiles'
import type { OrderProductView } from '@/components/orders/ProductViews'
import { buildDispatchLedger } from '@/lib/orders/dispatch'
import { useOrderDispatch } from './useOrderDispatch'
import { useOrderLineFlags } from './useOrderLineFlags'
import { OrderLineReviewModal } from './OrderLineReview'
import { describeLineFlagFailure, LINE_FLAG_KIND_LABEL, markFromFlag, reasonLabel, type LineFlagPayload } from '@/lib/orders/lineFlags'
import { OrderApprovalModal, type ApprovalSubmission } from './OrderApprovalModal'
import { RevisionOperationsReviewModal } from './RevisionOperationsReviewModal'
import {
  canDecideRevisionOperations,
  canReapproveRevision,
  describeRevisionOperationsFailure,
  type RevisionDifferences,
} from '@/lib/orders/orderPiVersions'
import {
  ReviewSubmissionModal,
  SubmissionHistoryList,
  SubmitDocumentsModal,
  uploadAvailability,
  useOrderDocumentSubmissions,
} from './OrderDocumentSubmissions'
import type { DocumentCategory, DocumentViewer, PersistedDocumentSubmission } from '@/lib/orders/orderDocumentSubmissions'
import {
  UPDATE_DOCUMENTS_LABEL,
  UPLOAD_CLIENT_PO_LABEL,
  UPLOAD_DESIGN_FILES_LABEL,
  absenceLine,
  documentChanges,
  supportingRow,
} from '@/lib/orders/orderDocumentSubmissions'
import { MAIN_PI_LOADING, mainPiCard, piVersionTimeline, type MainPiCard } from '@/lib/orders/orderMainPi'
import { countDesignImages, type DesignImageSummary } from '@/lib/orders/orderCurrentStatus'
import { clientPoDocument } from '@/lib/orders/orderDocumentsPanel'
import { piVersionPdfHref } from '@/lib/orders/piVersionPdf'
import { AdvanceGatePanel } from '@/components/orders/AdvanceGatePanel'
import { advanceAttentionLabel, advanceAttentionParts, advanceHoldCovered, advanceRealignLabel, advanceRealignParts, describeAdvanceRefusal, type AdvanceReadiness } from '@/lib/orders/advanceReadiness'
import { PI_LINE_REVIEW_TITLE, PiLineReview, requestPiRevisionApproval, type PiLineReviewData } from '@/components/orders/PiLineReview'
import {
  APPROVAL_EVIDENCE_BUCKET,
  FABRIC_FINISH_VIEW_AS_NOTE,
  ORDER_APPROVAL_EVENT_SELECT,
  approvalStanding,
  canRecordApproval,
  describeApprovalFailure,
  evidenceObjectPath,
  type PersistedApprovalEvent,
} from '@/lib/orders/orderApprovals'
import { PiReviewThreadLink } from './PiReviewThread'
import { buildReviewThread } from '@/lib/orders/piReviewThread'
import {
  ApproveRevisionModal,
  OperationsHandoffDecisionModal,
  RespondToOperationsModal,
  SendBackToSalesModal,
  WithdrawRevisionModal,
  ForwardToOperationsModal,
  ProductionRecoveryModal,
  ProductionAlignmentModal,
  ProposeRevisionModal,
  RejectRevisionModal,
} from './OrderRevisionModals'
import {
  clarificationLine,
  OPERATIONS_REVIEW_ANCHOR,
  ORDER_OPERATIONS_HANDOFF_COLUMNS,
  WITHDRAW_ACCEPTANCE_LABEL,
  describeHandoffFailure,
  canRespondToHandoff,
  canSendBackToSales,
  canForwardToOperations,
  chainHolderOf,
  chainRoundOf,
  latestHandoffAnswer,
  latestReturnedToOperations,
  latestSentToSales,
  sentBackLine,
  FORWARD_BUTTON_LABEL,
  FORWARD_REPLY_BUTTON_LABEL,
  RESPOND_BUTTON_LABEL,
  SEND_BACK_AGAIN_LABEL,
  SALES_RETURN_SUMMARY,
  OPERATIONS_LOCKED_FOR_SALES,
  salesReturnStage,
  SEND_BACK_BUTTON_LABEL,
  describeOperationsHandoff,
  latestRealignment,
  splitOperationsHandoffs,
  type OperationsHandoffStatus,
  type PersistedOperationsHandoff,
} from '@/lib/orders/operationsHandoff'
import {
  ORDER_PI_VERSION_COLUMNS,
  canDecidePiRevision,
  canProposePiRevision,
  describePiRevisionFailure,
  describePiVersionHistory,
  revisionWorkbookPath,
  versionActorIds,
  type PersistedPiVersion,
  type PiVersionView,
} from '@/lib/orders/orderPiVersions'
import { WORKBOOK_UPLOAD_MIME } from '@/lib/orders/saveDraftFlow'
import {
  canAlignProduction,
  describeAlignmentFailure,
  describeProductionAlignment,
} from '@/lib/orders/productionAlignment'
import {
  PI_ACTIVITY_COLUMNS,
  activityActorIds,
  type PersistedActivity,
} from '@/lib/orders/submissionActivity'
import { mergeOrderHistory } from '@/lib/orders/orderHistory'
import {
  orderProductCodesByItemId,
  type OrderProductCodeRecord,
} from '@/lib/orders/orderProductCodes'
import { notifyFinance, notifyOrderUpdate, notifyPiSubmission } from '@/lib/notify'
import type { OrderUpdateEvent } from '@/lib/orders/orderUpdateNotifications'
import {
  ORDER_UNREAD_TYPES,
  oldestUnreadAt,
  type UnreadUpdateRow,
} from '@/lib/orders/orderUnreadUpdates'
import { leadSourceLabel } from '@/lib/orders/orderConfirmation'
// THE CLIENT'S OWN NUMBER, resolved by the builder the PI card uses — bill-to
// then ship-to, and never order_submissions.contact_number, which is the
// SALESPERSON's number and would have a reader press "call the client" and
// reach BOE. See buildClientDetails for why that column is not consulted.
import { clientContactText } from '@/app/orders/drafts/[submissionId]/piDetailView'
// FINANCE’S OWN PAYMENT-ENTRY FORM, mounted here rather than reimplemented.
// One payment, its allocations and every gate belong to
// record_payment_with_allocations(); this page supplies a door and a seed.
import { RecordSplitPaymentModal } from '@/app/finance/received/RecordSplitPaymentModal'
import { ADD_CHANGES_LABEL, EDIT_PI_BLOCKED_NOTE, PiRevisionReview, PiVersionHistory, isOpenRevision } from '@/components/orders/PiVersionsPanel'
import { PiRevisionChanges } from '@/components/orders/PiRevisionChanges'
import { canWithdrawRevision, describeWithdrawFailure, withdrawBlockedNote, WITHDRAW_REQUEST_LABEL, WITHDRAW_TO_SALES_LABEL, type WithdrawMode } from '@/lib/orders/piRevisionWithdraw'
import {
  EDIT_PI_OUTCOME_NOTICE,
  EDIT_PI_OUTCOME_PARAM,
  editPiPageHref,
  originalWorkbookFileName,
  readEditPiOutcome,
} from '@/lib/orders/editPiPage'
import {
  buildProductPicturesZip,
  productPictureZipEntries,
  productPicturesState,
  productPicturesZipName,
} from '@/lib/orders/productPictures'
import { orderPaymentFacts } from '@/lib/orders/orderPaymentFacts'
import { buildErpLineItemsWorkbook, erpLineItemsFileName } from '@/lib/orders/erpLineItems'
import { erpPictureUrlsByRow, loadErpImages, prepareErpImage } from '@/lib/orders/erpImages'

// ── Types ─────────────────────────────────────────────────────────────────────

type Order = {
  id: string
  display_number: string
  client_name: string
  requested_by: string | null
  requested_by_name?: string
  assigned_to: string | null
  assigned_to_name?: string
  created_by: string | null
  created_by_name?: string
  confirm_date: string | null
  due_date: string | null
  total_value: number | null
  /**
   * The Order's Total before GST — the base its advance percentage is taken of
   * (advanceFormula.ts). Derived on read by order_total_before_gst() from the
   * PI the Order was approved from; never stored on the Order and never written
   * from here. Null when it cannot be derived, and the percentage then reads
   * "not available" rather than falling back to total_value (GST included).
   */
  total_before_gst?: number | string | null
  total_product_value: number | null
  lead_source: string | null
  status: string
  notes: string | null
  /** True only for records created during the testing phase (20260706000000). */
  is_test_data?: boolean
  created_at: string
  updated_at: string
  // Read-only provenance back to the Order Request this Order was created from
  // (20260701000000). Null for an Order with no originating request. Both are
  // immutable in the database once set, so they are never edited here.
  source_order_request_id: string | null
  source_request_number: string | null
  // The approved PI this Order was created from, written by
  // approve_order_submission() (20260915000000) and frozen once set
  // (20260916000000). Null for an Order created any other way. It is the ONLY
  // input to the handoff below: no PI, no handoff, and the screen is exactly
  // what it has always been.
  source_order_submission_id: string | null
  // The declared billing percentage, carried across at approval by
  // 20260923000000. Read here only so the handoff can tell a declared
  // percentage from an undeclared one without a second read of the PI.
  billing_percentage?: number | string | null
  // The Order's own sample choice (20270320000000); meaningful only once
  // sample_type_set_at is set — until then the source PI's applies.
  sample_type?: string | null
  sample_type_set_at?: string | null
  // Production alignment (20261119000000). 'not_aligned' on every Order at
  // creation; moved only by set_order_production_alignment().
  production_alignment?: string | null
  production_aligned_by?: string | null
  production_aligned_by_name?: string
  production_aligned_at?: string | null
  production_alignment_note?: string | null
}

// The list this screen shows is the LEGACY linked payments plus anything the
// Order's own active allocations point at — see mergeOrderPayments. A PI's money
// arrives here through a MOVED allocation, never through a copied payment row.
//
// The row carries the EXACT `numeric` strings alongside the display numbers —
// see orderFinancePosition.ts. Every total on this screen is built from those,
// so the Order and the PI it was approved from cannot print different figures
// for the same money.
type LinkedPayment = OrderFinancePaymentRow

type ActivityEntry = {
  id: string
  actor_name?: string
  event_type: string
  payload: Record<string, unknown>
  created_at: string
}

// ── Status transition graph ───────────────────────────────────────────────────

// 'requested' was retired in 20260702000000. Conversion IS the approval, so a
// Confirmed Order is born at 'running' and there is no pre-approval state to
// transition out of. `allowedTransitions` already falls back to [] for any
// status missing from the graph, so a historical row would offer no actions
// rather than throwing — but none can exist: the database CHECK now rejects
// the value and every stored row was migrated to 'running'.
type OrderStatus = 'running' | 'on_hold' | 'ready_for_dispatch' | 'dispatched' | 'cancelled'

// Mirrors orders_enforce_status_transition(). ready_for_dispatch -> running was
// added with 20270528000000 ("more work appeared after Ready"); dispatched is
// still terminal HERE, because the only way back out of an automatic close is an
// administrator removing a dispatch, which the database undoes by itself.
const TRANSITION_GRAPH: Record<OrderStatus, OrderStatus[]> = {
  running:            ['on_hold',   'ready_for_dispatch', 'cancelled'],
  on_hold:            ['running',   'cancelled'],
  ready_for_dispatch: ['running',   'dispatched','cancelled'],
  dispatched:         [],
  cancelled:          [],
}

function allowedTransitions(profile: UserProfile, currentStatus: string): OrderStatus[] {
  const graph = TRANSITION_GRAPH[currentStatus as OrderStatus] ?? []
  if (profile.role === 'admin') return graph
  // Operations team: running ↔ on_hold, running → ready_for_dispatch (no cancel, no dispatch)
  if (profile.team === 'operations') {
    return graph.filter(s => s === 'on_hold' || s === 'ready_for_dispatch' || s === 'running')
  }
  return []
}

// ── Constants ─────────────────────────────────────────────────────────────────

const STATUS_META: Record<string, { label: string; bg: string; color: string; border: string }> = {
  running:            { label: 'Running',             bg: '#EAF0F8', color: '#335A86', border: '#C3D3E6' },
  on_hold:            { label: 'On Hold',             bg: '#FAF0DA', color: '#805B0D', border: '#E6D2A0' },
  ready_for_dispatch: { label: 'Ready for Dispatch',  bg: '#EAF0F8', color: '#335A86', border: '#C3D3E6' },
  dispatched:         { label: 'Dispatched',          bg: '#E8F2EC', color: '#276247', border: '#BCD8C8' },
  cancelled:          { label: 'Cancelled',           bg: '#FBE9EC', color: '#A12438', border: '#E9B9C1' },
}

/**
 * EVERYTHING THE PAGE HOLDS ABOUT THE APPROVED PI'S PICTURES.
 *
 * The four URL-bearing fields are what the product table and the image viewer
 * draw. `summary` is what Current Status reports, and it is a STATE rather than
 * a count: the read has not finished, the Order has no PI behind it, the read
 * failed, or it succeeded and here is the number. See DesignImageSummary.
 *
 * `summary.counts` IS COUNTED FROM THE STORED ROWS, not from the maps beside
 * it. Those hold the URLs that were actually signed, so a picture this reader's
 * storage policy refused is missing from them — and a count that shrank because
 * of who was looking would be a count of nothing.
 */
type PiImagesState = {
  representativeByRow: ReadonlyMap<number, string>
  customizationByRow: ReadonlyMap<number, readonly string[]>
  unresolved: number
  viewerItems: readonly PiViewerItem[]
  summary: DesignImageSummary
}

/**
 * NO PICTURES, IN A NAMED STATE — the whole of it, every field, every time.
 *
 * WHY A FACTORY AND NOT A SHARED CONSTANT: every path that abandons a PI load
 * must clear the maps, the viewer items, the unresolved tally AND the summary
 * together. Clearing four of the five is exactly the defect this replaces —
 * an Order with no PI of its own showing the last Order's photographs — and a
 * single call that returns all five makes a partial reset something you have to
 * write out on purpose rather than something you can forget.
 */
function noPiImages(summary: DesignImageSummary): PiImagesState {
  return {
    representativeByRow: new Map(),
    customizationByRow: new Map(),
    unresolved: 0,
    viewerItems: [],
    summary,
  }
}

/** The same five states as the health card reads them: ordinary running states
 *  are blue, a hold is amber, dispatched is complete, cancelled is red. */
const STATUS_TONE: Record<string, WorkspaceTone> = {
  running:            'blue',
  on_hold:            'amber',
  ready_for_dispatch: 'blue',
  dispatched:         'green',
  cancelled:          'red',
}

/* THE PAYMENT STATUS PALETTE WENT WITH THE INLINE TABLE. The per-payment rows
   live in a dialog now and state a status only where it distinguishes anything
   — see OrderPaymentListDialog. The WORDS are unchanged and still come from
   piPaymentStatusLabel, the PI card's own map, so the two screens cannot call
   one status two things. */

/** The width below which the PI product table becomes a stack of cards. The
 *  same breakpoint both PI screens use, so a product line does not change shape
 *  at a different width depending on which screen shows it. */
const MOBILE_BREAKPOINT = 768

/** What the workbook control says when the download is refused. One sentence,
 *  no internals: a refusal is almost always a permission answer and saying so
 *  in detail would confirm what the reader is not entitled to. */
const WORKBOOK_UNAVAILABLE = 'That file is not available to you right now.'

const EVENT_TYPE_LABEL: Record<string, string> = {
  created:          'Order created',
  status_changed:   'Status changed',
  payment_linked:   'Payment linked',
  payment_unlinked: 'Payment unlinked',
  note_added:       'Note added',
  // Written by convert_order_request_to_order(). Present in the log since
  // 20260681000000 but never labelled here, so it rendered as its raw
  // event_type; it is the Order-side record of where this Order came from.
  order_created_from_request: 'Order created from request',
  // Written by approve_order_submission() (20260915000000). Same reason as the
  // line above: present in the log but never labelled here, so it rendered as
  // its raw event_type — `order_created_from_pi_submission` — on the Activity
  // trail of every Order created by approving a PI.
  order_created_from_pi_submission: 'Order created from PI submission',
  // Written by apply_order_amendment() (20260816000000).
  order_amended:    'Order amended',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// ONE MONEY FORMATTER for Order Management and Finance — formatMoney, the same
// one the PI payment card and the Order's payment summary read.
//
// THE DEFECT THIS CLOSES. Three formatters were in use across the two modules
// and each rendered the same amount differently:
//
//   formatINR         maximumFractionDigits: 2 with NO minimum, so ₹1,000 and
//                     ₹1,000.5 and ₹1,000.55 — ragged decimals that do not line
//                     up in a tabular-nums column
//   toLocaleString    default maximumFractionDigits: 3, so a legacy amount with
//                     more precision than paise printed ₹1,000.555
//   formatMoney       always two decimal places
//
// So one Received Payments row could read "₹1,000.5" in its Amount column and
// "₹1,000.50" in the Allocation cell beside it — the same money, on the same
// line, twice. Money on a finance screen is stated to the paise or it is not
// reconcilable against a bank statement.
//
// formatMoney also accepts a STRING, which formatINR cannot: `numeric` crosses
// the wire as a string precisely so it is not rounded by JSON's double, and a
// formatter that only takes a number forces a lossy conversion at the boundary.
const fmtAmount = formatMoney

function fmtDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

function fmtDateTime(iso: string) {
  const d = new Date(iso)
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    + ', '
    + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
}

// ── Sub-components ────────────────────────────────────────────────────────────


function ActivityDot({ event_type }: { event_type: string }) {
  const colorMap: Record<string, string> = {
    created:          colors.green,
    status_changed:   colors.blue,
    payment_linked:   colors.green,
    payment_unlinked: colors.amber,
    note_added:       colors.muted,
    order_created_from_request: colors.green,
    // The same green: both are the Order-side record of an Order coming into
    // existence, and the provenance it came from is not a difference in kind.
    order_created_from_pi_submission: colors.green,
    order_amended:    colors.amber,
  }
  const c = colorMap[event_type] ?? colors.muted
  return <span className="order-activity-dot" style={{ background: c }} aria-hidden="true" />
}

/** The same marker for an event from the source PI's trail, by its tone. */
function HistoryDot({ tone }: { tone: 'neutral' | 'blue' | 'amber' | 'green' | 'red' }) {
  const c = tone === 'green' ? colors.green
    : tone === 'amber' ? colors.amber
    : tone === 'red' ? colors.red
    : tone === 'blue' ? colors.blue
    : colors.muted
  return <span className="order-activity-dot" style={{ background: c }} aria-hidden="true" />
}

// An amendment is the one event whose detail is a LIST, not a sentence: it can
// move seven fields at once and every before/after pair matters. Rendering it
// as prose would either lose values or produce an unreadable run-on, so it gets
// its own branch below rather than being squeezed into activityDescription.
function amendmentLines(entry: ActivityEntry): string[] {
  if (entry.event_type !== 'order_amended') return []
  return describeAmendment(entry.payload as AmendedActivityPayload)
}

function activityDescription(entry: ActivityEntry): string {
  const { event_type, payload } = entry
  if (event_type === 'status_changed') {
    const from = STATUS_META[payload.from as string]?.label ?? payload.from
    const to   = STATUS_META[payload.to   as string]?.label ?? payload.to
    const base = `${from} → ${to}`
    // cancel_order_with_audit adds a reason and the money position. Both belong
    // next to the transition, not hidden behind a details link.
    const reason = typeof payload.reason === 'string' && payload.reason.trim() !== ''
      ? ` · ${payload.reason.trim()}`
      : ''
    const received = payload.to === 'cancelled' && payload.received_at_cancellation != null
      ? ` · ₹${Number(payload.received_at_cancellation).toLocaleString('en-IN')} received at cancellation`
      : ''
    return base + reason + received
  }
  if (event_type === 'order_amended') {
    const reason = (payload as AmendedActivityPayload).reason
    return typeof reason === 'string' ? reason : ''
  }
  if (event_type === 'payment_linked') {
    const amt = payload.amount ? '₹' + Number(payload.amount).toLocaleString('en-IN') : ''
    return amt ? `Payment of ${amt} linked` : 'Payment linked'
  }
  if (event_type === 'payment_unlinked') return 'Payment unlinked'
  if (event_type === 'note_added') return (payload.note as string) ?? ''
  if (event_type === 'order_created_from_request') {
    return payload.request_number ? `From ${payload.request_number}` : ''
  }
  return ''
}

// ── Status Dropdown ───────────────────────────────────────────────────────────
//
// Cancellation left this component in 20260816000000. It used to be a plain
// `update({ status: 'cancelled' })` behind a yes/no dialog, which recorded no
// reason and — the real problem — never told the person clicking it how much
// money was already sitting on the order. It now routes to CancelOrderModal,
// which reads the received total through a SECURITY DEFINER function and calls
// cancel_order(). Every OTHER transition is still a plain update: those are
// operational moves, and `status` is deliberately outside the amendment guard.

function StatusControl({
  order,
  profile,
  onStatusChanged,
  onOutOfDate,
  onRequestCancel,
  hasDispatch = false,
}: {
  order: Order
  profile: UserProfile
  /** Something has already left: the database refuses to cancel (20270528000000), so the menu does not offer it. */
  hasDispatch?: boolean
  /** The row AS THE DATABASE STORED IT, never the value that was asked for. */
  onStatusChanged: (updated: { status: string; updated_at: string }) => void
  /** The Order moved underneath this screen: re-read everything. */
  onOutOfDate: () => void
  onRequestCancel: () => void
}) {
  const [open,           setOpen]           = useState(false)
  const [saving,         setSaving]         = useState(false)
  const supabase = useMemo(() => createClient(), [])

  const targets = allowedTransitions(profile, order.status).filter(s => !(hasDispatch && s === 'cancelled'))
  if (targets.length === 0) return null

  const doStatusChange = async (newStatus: OrderStatus) => {
    if (saving) return
    setSaving(true)
    const oldStatus = order.status

    // ── THE WRITE ANSWERS FOR ITSELF ──
    //
    // Two things this shape buys, neither of which a bare update gives:
    //
    // 1. COMPARE AND SWAP. `.eq('status', oldStatus)` means the row is only
    //    moved if it is still where this screen thinks it is. A second click
    //    that raced the first, or another person's transition landing in
    //    between, matches no row and changes nothing — instead of applying a
    //    move computed from a status that is no longer true.
    //
    // 2. THE STORED ROW COMES BACK. `set_updated_at` writes `updated_at` in a
    //    trigger, and the page displays it as "Last Updated". Applying the
    //    status we ASKED for and leaving the timestamp alone would put a stale
    //    time beside a fresh status, so the row is read back in the same
    //    request — no extra round trip — and the screen takes the database's
    //    values rather than its own assumption.
    const { data: updated, error } = await supabase
      .from('orders')
      .update({ status: newStatus })
      .eq('id', order.id)
      .eq('status', oldStatus)
      .select('status, updated_at')
      .maybeSingle()

    // No row came back: the transition did not happen. Either it was refused,
    // or the Order had already moved. The screen cannot know which from here,
    // and both are answered the same way — re-read, so what is on screen is
    // what the database holds, and let the person decide again from that.
    if (error || !updated) {
      setSaving(false)
      onOutOfDate()
      return
    }

    const { data: { session } } = await supabase.auth.getSession()
    if (session) {
      await supabase.from('order_activity_log').insert({
        order_id:   order.id,
        actor_id:   session.user.id,
        event_type: 'status_changed',
        payload:    { from: oldStatus, to: updated.status },
      })
    }
    onStatusChanged(updated as { status: string; updated_at: string })
    setSaving(false)
  }

  const handleSelect = (newStatus: OrderStatus) => {
    setOpen(false)
    // Cancelling is not a status change like the others: it needs a reason and
    // it needs the money position stated first. The page owns that dialog.
    if (newStatus === 'cancelled') { onRequestCancel(); return }
    doStatusChange(newStatus)
  }

  return (
    <>
      <div style={{ position: 'relative', display: 'inline-block' }}>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}
          disabled={saving}
          aria-haspopup="menu"
          aria-expanded={open}
          className="boe-record-action"
        >
          {saving ? 'Updating…' : 'Change Status'}
          <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
        </button>

        {open && (
          <>
            <div style={{ position: 'fixed', inset: 0, zIndex: 99 }} onClick={() => setOpen(false)} />
            <div role="menu" aria-label="Change status" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }} style={{
              position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 100,
              background: colors.base, border: `1px solid ${colors.border}`,
              borderRadius: '8px', boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
              minWidth: '190px', overflow: 'hidden',
            }}>
              {targets.map((s, idx) => {
                const meta = STATUS_META[s]
                const isLast = idx === targets.length - 1
                return (
                  <button
                    key={s}
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelect(s)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '8px',
                      width: '100%', padding: '9px 14px', textAlign: 'left',
                      background: 'none', border: 'none', cursor: 'pointer',
                      fontSize: '13px', color: colors.primary,
                      borderBottom: isLast ? 'none' : `1px solid ${colors.border}`,
                    }}
                    onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = colors.raised }}
                    onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'none' }}
                  >
                    <span style={{
                      display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%',
                      background: meta.color, flexShrink: 0,
                    }} />
                    {meta.label}
                  </button>
                )
              })}
            </div>
          </>
        )}
      </div>
    </>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function OrderDetailPage() {
  const [pageLoading,   setPageLoading]   = useState(true)
  const [profile,       setProfile]       = useState<UserProfile | null>(null)
  // Orders authority for the SIGNED-IN user. Starts empty so the amendment
  // controls cannot render before the resolver answers.
  const [ordersCaps,    setOrdersCaps]    = useState<OrdersCapabilities>(NO_ORDERS_CAPABILITIES)
  // Finance authority for the SIGNED-IN user, resolved ALONGSIDE the Orders one
  // in the same parallel group — so it costs no extra latency. It decides ONE
  // thing on this page: whether a payment row offers a link into its Finance
  // record. It grants nothing, reveals nothing, and no figure depends on it.
  const [financeCaps,   setFinanceCaps]   = useState<FinanceCapabilities>(NO_FINANCE_CAPABILITIES)
  const [order,         setOrder]         = useState<Order | null>(null)
  const [payments,      setPayments]      = useState<LinkedPayment[]>([])
  const [activity,      setActivity]      = useState<ActivityEntry[]>([])
  const [notFound,      setNotFound]      = useState(false)
  // Test Data Cleanup is a temporary, testing-phase-only affordance. Both halves
  // are required: the Order has to have been created during testing, AND cleanup
  // has to still be enabled. The RPC is admin-gated and simply errors for anyone
  // else, so a non-admin silently gets false — which is the right answer anyway.
  const [cleanupEnabled, setCleanupEnabled] = useState(false)
  // Amendment surface (20260816000000). `changeRequests` holds what RLS lets
  // this reader see: their own requests, or all of them for an admin.
  const [changeRequests, setChangeRequests] = useState<OrderChangeRequest[]>([])
  const [amendOpen,      setAmendOpen]      = useState(false)
  const [requestOpen,    setRequestOpen]    = useState(false)
  const [cancelOpen,     setCancelOpen]     = useState(false)
  const [deleteOrderOpen, setDeleteOrderOpen] = useState(false)
  const [changeNumberOpen, setChangeNumberOpen] = useState(false)
  const [reviewing,      setReviewing]      = useState<OrderChangeRequest | null>(null)

  // ── The approved PI this Order came from ──
  //
  // `none` until the Order has been read, which is the honest starting state:
  // an Order with no source PI never leaves it, and the screen is then exactly
  // what it has always been. See src/lib/orders/orderPiHandoff.ts.
  const [piHandoff,   setPiHandoff]   = useState<OrderPiHandoff>({ kind: 'none' })
  // The PI's Internal order details, as rows for the Documents card.
  const [piInternalRows, setPiInternalRows] = useState<OrderInternalDetailRow[]>([])
  // The PI's own wording on the fabric and the general terms, read with the handoff row.
  const [piTerms, setPiTerms] = useState<{ fabric: string | null; terms: string | null }>({ fabric: null, terms: null })
  // What the source PI says about sampling, for the Order's effective choice.
  const [piSample, setPiSample] = useState<{ sampleType: string | null; reason: string | null } | null>(null)
  const [sampleSaving, setSampleSaving] = useState(false)
  const [sampleError, setSampleError] = useState<string | null>(null)
  // The approved PI's grand total as a NUMBER, to tell an amended Order's own
  // value apart from it in the Commercial breakdown (walkthrough O-1).
  const [piGrandTotal, setPiGrandTotal] = useState<number | null>(null)
  // The approved PI's stored product figures, so the summary's Total product
  // value can say the same thing the PI and the approval dialog say.
  const [piProduct, setPiProduct] = useState<{ gross: number | null; discount: number | null; subtotal: number | null } | null>(null)
  const [piProducts,  setPiProducts]  = useState<PersistedProduct[]>([])
  // Lazily, so the two empty Maps are built once rather than on every render.
  const [piImages,    setPiImages]    = useState<PiImagesState>(() => noPiImages({ kind: 'loading' }))
  const [clientOpen,  setClientOpen]  = useState(false)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [isMobile,    setIsMobile]    = useState(false)

  // ── What has landed ──
  //
  // The page draws as soon as the Order ROW is in hand; the anchored reads and
  // the PI handoff resolve into it section by section. These two say which
  // sections are still on their way, so a health line reads "Loading…" rather
  // than a false zero and a table draws its skeleton rather than "no lines".
  // Set once and never cleared: a refresh replaces data in place and must not
  // blank a screen somebody is reading.
  const [recordsReady, setRecordsReady] = useState(false)
  /** Which payment figure a reader opened, or null. One dialog at a time. */
  const [paymentList, setPaymentList] = useState<OrderPaymentListKind | null>(null)
  /** Which payment inside that list is showing its detail, or null for the list. */
  const [paymentDetailId, setPaymentDetailId] = useState<string | null>(null)
  /** The payment an administrator is correcting from the list, or null. */
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null)
  /** That payment's Finance record: asked for on the press, never at load. */
  const [paymentDetail, setPaymentDetail] = useState<OrderPaymentDetailState | null>(null)
  /**
   * THE GATE THE DETAIL READ IS ISSUED THROUGH.
   *
   * One per mounted page, created once — useState's initialiser runs exactly
   * once, where useRef(create()) would build and discard one on every render.
   * Every place below that stops showing a payment invalidates it, so a
   * response that arrives afterwards is dropped rather than written into a
   * screen it no longer describes. See createPaymentDetailGate.
   */
  const [paymentDetailGate] = useState(createPaymentDetailGate)
  /**
   * MAY THIS READER SEE FINANCE'S OWN RECORD OF A PAYMENT?
   *
   * FINANCE'S PAYMENTS SECTION, and nothing finer — the same capability that used to
   * decide whether the `Finance record` link was drawn beside a payment row.
   * That link is gone; the door it stood at is not.
   *
   * IT IS FINANCE'S RESOLVER'S ANSWER, held in state from
   * resolve_effective_permissions and empty until it lands, so no control and
   * no field can flash before the reader is known to be entitled to it. This
   * page re-derives nothing and checks no role.
   */
  const mayViewPaymentDetails = financeCaps.canUsePayments

  /**
   * THE ROWS BEHIND THE FIGURE A READER OPENED, and the only ids this screen
   * will fetch a detail for.
   *
   * Built once and handed BOTH to the dialog and to the read's own guard, so
   * the set the reader was shown and the set the page will answer about cannot
   * be different sets.
   */
  const paymentRows = paymentList === null ? [] : orderPaymentList(payments, paymentList)

  /**
   * STOP SHOWING A PAYMENT'S RECORD, AND STOP EXPECTING ONE.
   *
   * The two setters alone would leave a read in flight whose answer would
   * arrive into the cleared slots and repopulate them — reopening a detail the
   * reader had closed. Invalidating first is what makes Back and Close final.
   */
  const forgetPaymentDetail = () => {
    paymentDetailGate.invalidate()
    setPaymentDetailId(null)
    setPaymentDetail(null)
  }

  /**
   * A DETAIL READ BELONGS TO ONE READER AND ONE MOUNT OF THIS PAGE.
   *
   * Losing the Finance capability mid-flight, or leaving the page altogether,
   * invalidates whatever was issued under the old answer: the cleanup runs on
   * unmount and again whenever the capability changes. The dialog already
   * refuses to DRAW a detail without the capability; this stops the write.
   */
  useEffect(() => {
    return () => { paymentDetailGate.invalidate() }
  }, [paymentDetailGate, mayViewPaymentDetails])

  /** The design-file dialog, and the one evidence picture a reader asked for. */
  const [designOpen, setDesignOpen] = useState(false)
  const [evidence, setEvidence] = useState<{ url: string | null; failure: string | null } | null>(null)
  /** Finance’s Record Payment form, open over this Order. */
  const [recordingPayment, setRecordingPayment] = useState(false)
  /** What it recorded, said once above the figures it just changed. */
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null)
  /**
   * WHERE THIS READER HAD GOT TO — the timestamp of their oldest unread update
   * on this Order, captured once on open, just before those rows are marked
   * read. Null when there was nothing new, which is the ordinary case and
   * draws no marks at all.
   */
  const [newSince, setNewSince] = useState<string | null>(null)
  /** The facts line's request to scroll to a section below the products (the Advance cell asks for Payment). */
  const [sectionRequest, setSectionRequest] = useState<SectionRequest | null>(null)
  const [handoffReady, setHandoffReady] = useState(false)
  const changeRequestsRef = useRef<HTMLDivElement | null>(null)
  // The startup gate's resolver, parked here by the startup path and released
  // by loadOrder once the Order row is in hand. See releaseShell below.
  const shellSignal = useRef<(() => void) | null>(null)

  // ── The PI's versions and its trail (20261119000000) ──
  //
  // Both read under the caller's own RLS beside the handoff: can_view_order
  // decides the versions, can_view_order_submission_via_order the trail. The
  // names are one batched users read for every actor either mentions.
  const [piVersions,   setPiVersions]   = useState<PersistedPiVersion[]>([])
  // False until the first version read answers, so the Main PI row says it is
  // loading rather than that this Order has no PI.
  const [piVersionsRead, setPiVersionsRead] = useState(false)
  const [piActivity,   setPiActivity]   = useState<PersistedActivity[]>([])
  const [piNames,      setPiNames]      = useState<Map<string, string>>(new Map())
  const [advance,      setAdvance]      = useState<AdvanceReadiness | null>(null)
  const [piInactive,   setPiInactive]   = useState<Set<string>>(new Set())
  const [reapproveConfirming, setReapproveConfirming] = useState(false)
  const [reapproveBusy,       setReapproveBusy]       = useState(false)
  const [reapproveError,      setReapproveError]      = useState<string | null>(null)
  const [revisionDialog, setRevisionDialog] = useState<
    | { kind: 'propose' }
    | { kind: 'approve'; version: PiVersionView }
    | { kind: 'reject'; version: PiVersionView }
    | { kind: 'review'; version: PiVersionView }
    | null
  >(null)
  const [revisionBusy,  setRevisionBusy]  = useState(false)
  const [lineReview, setLineReview] = useState<{ version: PiVersionView; review: PiLineReviewData } | null>(null)
  // ── The operations decision on a revised PI (20270113000000) ──
  const [revOpsOpen,  setRevOpsOpen]  = useState(false)
  const [revOpsDiff,  setRevOpsDiff]  = useState<RevisionDifferences | null | 'unavailable'>(null)
  const [revOpsBusy,  setRevOpsBusy]  = useState(false)
  const [revOpsError, setRevOpsError] = useState<string | null>(null)
  const [revisionError, setRevisionError] = useState<string | null>(null)
  const [historyOpen,   setHistoryOpen]   = useState(false)
  // The PI history popup and the Edit PI editor (PiVersionHistory), and the
  // last thing either did — said on the Main PI row and in the popup.
  const [piVersionsOpen, setPiVersionsOpen] = useState(false)
  const [piNotice,       setPiNotice]       = useState<string | null>(null)
  // WHAT THE FULL-PAGE EDIT PI HANDED BACK (?edit_pi=…), and an upload step it
  // asked this page to open (?upload=documents|pi). Read once on arrival and
  // removed from the address, so a reload does not repeat either.
  const [pendingUpload, setPendingUpload] = useState<'documents' | 'pi' | null>(null)
  useEffect(() => {
    const readHandBack = () => {
      const params = new URLSearchParams(window.location.search)
      const outcome = readEditPiOutcome(params.get(EDIT_PI_OUTCOME_PARAM))
      const upload = params.get('upload')
      if (!outcome && !upload) return
      if (outcome) setPiNotice(EDIT_PI_OUTCOME_NOTICE[outcome])
      if (upload === 'documents' || upload === 'pi') setPendingUpload(upload)
      params.delete(EDIT_PI_OUTCOME_PARAM)
      params.delete('upload')
      const rest = params.toString()
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`)
    }
    const timer = window.setTimeout(readHandBack, 0)
    return () => window.clearTimeout(timer)
  }, [])
  const [approvals,     setApprovals]     = useState<PersistedApprovalEvent[]>([])
  const [approvalOpen,  setApprovalOpen]  = useState(false)
  const [approvalBusy,  setApprovalBusy]  = useState(false)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  // Product details, F&P Cost or Approvals (owner, 2026-10-30).
  // ?view=dispatch: back from the Record dispatch screen, to what was just saved.
  // ?view=approvals: from For you and Finishes for Operations.
  const [productView, setProductView] = useState<OrderProductView>(() => {
    const v = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('view')
    return v === 'dispatch' || v === 'approvals' ? v : 'details'
  })
  const [productViewMoved, setProductViewMoved] = useState(false)
  const [costSheetSaves, setCostSheetSaves] = useState(0)
  const [proofBusy,     setProofBusy]     = useState<string | null>(null)
  const [piFileBusy,    setPiFileBusy]    = useState<string | null>(null)
  const [piDownloadError, setPiDownloadError] = useState<string | null>(null)
  const [alignDialog,   setAlignDialog]   = useState<boolean | null>(null)
  const [alignBusy,     setAlignBusy]     = useState(false)
  const [alignError,    setAlignError]    = useState<string | null>(null)
  // ── The PI-to-operations handoff (20261229000000) ──
  // One row per PI version that became the version in force, read beside the
  // versions themselves. The dialog holds which answer is being given.
  const [handoffs,      setHandoffs]      = useState<PersistedOperationsHandoff[]>([])
  const [handoffDialog, setHandoffDialog] = useState<OperationsHandoffStatus | null>(null)
  const [respondOpen, setRespondOpen] = useState(false)
  // The approver's comment to the salesperson (20270619000000).
  const [sendBackOpen, setSendBackOpen] = useState(false)
  const [withdrawMode, setWithdrawMode] = useState<WithdrawMode | null>(null)
  // The approver passes the PI on to Operations (20270718000000).
  const [forwardOpen, setForwardOpen] = useState(false)
  // An administrator's recovery of a held Order no reviewer can realign (review R1).
  const [recoverOpen, setRecoverOpen] = useState(false)
  const [handoffBusy,   setHandoffBusy]   = useState(false)
  const [handoffError,  setHandoffError]  = useState<string | null>(null)

  // Which thumbnail opened the viewer, so focus goes back to it on close, and
  // where those thumbnails live. Refs rather than state: neither is rendered.
  const viewerOpenedFrom = useRef<string | null>(null)
  const thumbnailRefs = useRef(new Map<string, HTMLButtonElement | null>())

  const router     = useRouter()
  const params     = useParams()
  const id         = params.id as string
  const supabase   = useMemo(() => createClient(), [])
  const qc         = useQueryClient()
  const { viewAsUserId } = useViewAs()
  // The sheet behind the product list's tabs. Nothing of it runs at startup:
  // the one read is taken when a tab is first opened.
  const costSubmissionId = viewAsUserId ? null : order?.source_order_submission_id ?? null
  const pictureNotes = usePictureNotes(costSubmissionId)
  const quotationFiles = useQuotationFiles(costSubmissionId)
  const productCosts = useProductCosts(costSubmissionId ?? '', costSheetSaves, costSubmissionId !== null && (productView === 'cost' || productView === 'approvals'))
  // The client's fabric and finish approvals (20271067000000), read when their tab is first opened.
  const finishes = useQuery({
    queryKey: finishKey(costSubmissionId ?? ''),
    queryFn: () => readFinishes(supabase, costSubmissionId!),
    enabled: costSubmissionId !== null && productView === 'approvals',
  })
  const switchProductView = (view: OrderProductView) => { setProductView(view); setProductViewMoved(true) }
  // Dispatched and pending (20270520000000). Read beside the Order, not awaited
  // by it; null when this person has no sight of them, and the tab is not drawn.
  const orderDispatch = useOrderDispatch(order?.id ?? null, costSubmissionId !== null)
  // Operations' line flags on the live PI review (20270616000000), read again whenever that review moves.
  const liveReview = splitOperationsHandoffs(handoffs).live
  const lineFlagsRead = useOrderLineFlags(order?.id ?? null, `${liveReview?.id ?? ''}:${liveReview?.status ?? ''}`)
  const [lineReviewOpen, setLineReviewOpen] = useState(false)
  const dispatchLedger = useMemo(() => (orderDispatch ? buildDispatchLedger(orderDispatch) : null), [orderDispatch])

  // ── Design Files and Client PO submissions (20270112000000) ──
  // Read beside the Order; the dialogs hold which category or submission is open.
  const docSubs = useOrderDocumentSubmissions(supabase, id, order?.source_order_submission_id ?? null)
  const [docUpload, setDocUpload] = useState<{ category: DocumentCategory; resubmission: PersistedDocumentSubmission | null } | null>(null)
  const [docReview, setDocReview] = useState<PersistedDocumentSubmission | null>(null)
  const [docError, setDocError] = useState<string | null>(null)

  // ── Already in the bank (20271025000000, owner 16 Dec 2026) ──
  // Who is on the source PI decides who is offered the button; the RPC re-checks.
  const [findingBankMoney, setFindingBankMoney] = useState(false)
  // Kept with the PI it was read for, so another Order's people never count here.
  const [sourcePi, setSourcePi] = useState<{ id: string; people: (string | null)[] } | null>(null)
  const sourcePiId = viewAsUserId ? null : order?.source_order_submission_id ?? null
  const sourcePiPeople = sourcePiId && sourcePi?.id === sourcePiId ? sourcePi.people : []
  useEffect(() => {
    if (!sourcePiId) return
    let live = true
    void supabase.from('order_submissions').select('created_by, submitted_by, assigned_to').eq('id', sourcePiId).maybeSingle()
      .then(({ data }: { data: { created_by: string | null; submitted_by: string | null; assigned_to: string | null } | null }) => {
        if (live) setSourcePi({ id: sourcePiId, people: data ? [data.created_by, data.submitted_by, data.assigned_to] : [] })
      })
    return () => { live = false }
  }, [supabase, sourcePiId])
  // Held still between renders: the panel searches again whenever `search` changes.
  const orderIdForBank = order?.id ?? null
  const searchBankForOrder = useCallback(
    (query: string) => (orderIdForBank ? searchOrderBankMoney(supabase, orderIdForBank, query) : Promise.resolve(null)),
    [supabase, orderIdForBank])

  /**
   * THE APPROVED PI BEHIND A CONFIRMED ORDER.
   *
   * READ UNDER THE CALLER'S OWN RLS, exactly like every other read on this page.
   * Migration 20260924000000 adds the door — can_view_order_submission_via_order,
   * which asks the ORDER's visibility, not the PI's review visibility — so a
   * viewer entitled to this Order gets the row and a viewer who is not gets
   * nothing. There is no branch here that decides who may see what, and there
   * must not be: a client-side visibility rule would be a second, weaker answer
   * to a question the database already answers.
   *
   * A MISSING ROW IS `unavailable`, NEVER AN ERROR AND NEVER ZERO. The Order
   * itself is perfectly readable; one card reports one absence.
   *
   * THREE READS, ISSUED TOGETHER, and only when the Order actually names a PI.
   * An Order with no source submission costs nothing at all here.
   */
  const loadPiHandoff = async (order: Order, prefetched?: PiReads) => {
    const submissionId = order.source_order_submission_id

    // ── NOTHING FROM THE LAST ORDER SURVIVES THE FIRST LINE OF THIS ONE ──
    //
    // Every field at once, before any decision and before any read: the signed
    // URLs, the viewer's items, the unresolved tally and the picture summary.
    // The page is a client component and this function runs again on a
    // navigation from one Order to another, so anything left standing here is
    // one Order's photographs and counts displayed under another's number.
    //
    // `loading` IS THE HONEST STATE AT THIS POINT, and the reason the summary
    // is a state and not a number. A count starting at zero would have the
    // Design Files card say "None recorded" — a claim that somebody read the
    // table and it was empty — during the round trip that is about to find out.
    //
    // UNCONDITIONAL, AND NOT "ONLY WHEN THE ORDER CHANGED". A reset that has to
    // decide whether it is needed is a reset that can decide wrong, and the
    // thing it would be deciding wrong about is whose photographs are on the
    // screen. The price is paid on an in-place refresh of the SAME Order: the
    // product pictures blank for the one round trip these reads take, then come
    // back. A refresh the reader asked for, showing that it is re-reading, is
    // worth more than a branch that can leave another Order's pictures up.
    setPiImages(noPiImages({ kind: 'loading' }))
    setPiInternalRows([])
    setPiSample(null)

    if (!submissionId) {
      setPiHandoff({ kind: 'none' })
      setPiProducts([])
      setPiVersions([])
      setPiVersionsRead(true)
      setPiActivity([])
      setHandoffs([])
      // No PI behind this Order, so there is nothing to count and nothing
      // failed. The card says which, rather than reporting an empty read that
      // never happened.
      setPiImages(noPiImages({ kind: 'no_source' }))
      setHandoffReady(true)
      return
    }

    // THE NINE READS, ALREADY IN HAND when the database answered the whole page in one call (order_page_bundle,
    // 20270406000000); otherwise issued together, as they always were. The code below is the same for both.
    const [subRes, itemsRes, imagesRes, versionsRes, trailRes, codesRes, handoffsRes, commissionRes, commissionReadable] = prefetched
      ? [prefetched.submission, prefetched.items, prefetched.images, prefetched.versions, prefetched.trail, prefetched.codes, prefetched.handoffs, prefetched.commission, prefetched.commissionReadable] as const
      : await Promise.all([
      supabase
        .from('order_submissions')
        .select(ORDER_PI_HANDOFF_COLUMNS)
        .eq('id', submissionId)
        .maybeSingle(),
      supabase
        .from('order_submission_items')
        .select(PI_DRAFT_ITEM_COLUMNS)
        .eq('submission_id', submissionId)
        .order('sort_order', { ascending: true }),
      supabase
        .from('order_submission_item_images')
        .select(PI_DRAFT_ITEM_IMAGE_COLUMNS)
        .eq('submission_id', submissionId)
        .order('position', { ascending: true }),
      supabase
        .from('order_pi_versions')
        .select(ORDER_PI_VERSION_COLUMNS)
        .eq('order_id', order.id)
        .order('version_number', { ascending: false }),
      supabase
        .from('order_submission_activity')
        .select(PI_ACTIVITY_COLUMNS)
        .eq('submission_id', submissionId)
        .order('created_at', { ascending: false }),
      supabase
        .from('order_product_codes')
        .select('submission_item_id, boe_sequence, source_product_code, source_item_sequence')
        .eq('order_id', order.id),
      // THE OPERATIONS HANDOFF for each version that has been in force
      // (20261229000000): read in the SAME group as the versions it is about,
      // so the card and the PI history cannot describe different sets, and so
      // the page waits no more times than it did.
      handoffsQuery(),
      // THE MIDDLEMAN COMMISSION, for Internal order details in the Documents
      // card (owner, 2026-10-19). Its own reader-only table (20270122000000
      // §1b), with the reader rule asked alongside — the same two reads the PI
      // page makes. No row is also what an unanswered PI returns, so a failure
      // of either reads as "Restricted", never as an answer. Same wave: no wait added.
      supabase
        .from('order_submission_middleman_commissions')
        .select(PI_COMMISSION_COLUMNS)
        .eq('submission_id', submissionId)
        .maybeSingle(),
      supabase.rpc('can_read_order_submission_commission', { p_submission_id: submissionId }),
    ])

    // THE HISTORY, whatever the handoff's own outcome: a viewer who may open
    // the Order may see which PI versions it has carried and what happened to
    // them, and an empty read is simply an empty list.
    const versionRows = (versionsRes.data ?? []) as unknown as PersistedPiVersion[]
    const trailRows = (trailRes.data ?? []) as unknown as PersistedActivity[]
    const handoffRows = (handoffsRes.data ?? []) as unknown as PersistedOperationsHandoff[]
    setPiVersions(versionRows)
    setPiActivity(trailRows)
    setHandoffs(handoffRows)

    // ── THE PRODUCTS NO LONGER WAIT FOR A NAME THEY DO NOT USE ──
    //
    // Two reads depend on the group above, and NEITHER depends on the other:
    //
    //   the names   who uploaded and who decided each PI version, and who
    //               wrote each event on the source PI's trail. Both belong to
    //               sections BELOW the fold — PI History inside Order Records,
    //               and Activity at the foot of the page.
    //   the URLs    the signed links for the product photographs, which are in
    //               the table directly under the Order Summary.
    //
    // They used to run one after the other, names first, so the most prominent
    // section on the screen waited a whole round trip for an enrichment it
    // never reads. Issued together, the product table arrives one network trip
    // sooner on every Order that came from a PI.
    //
    // NOTHING ELSE MOVED. Both reads are the same reads, under the same RLS,
    // and both are still awaited before this function reports the handoff
    // ready — so no section draws from a half-loaded state.
    const actorIds = [...new Set([
      ...versionActorIds(versionRows),
      ...activityActorIds(trailRows),
      // The handoff's four people: who approved, who must review, who accepted
      // or flagged. Same names read, same round trip.
      ...handoffRows.flatMap(h => [h.approved_by, h.assigned_to, h.accepted_by, h.clarification_by]),
    ])].filter((v): v is string => typeof v === 'string' && v !== '')
    const images = (imagesRes.data ?? []) as unknown as PersistedItemImage[]
    const paths = [...new Set(images.map(i => i.storage_path).filter(Boolean))]

    // THE BUCKET STAYS PRIVATE. Nothing here builds a public URL — there is none
    // to build. Each object is signed on demand through the caller's own
    // session, so the storage policies decide again, per object, whether this
    // person may see this picture. A refusal yields no URL and the table shows
    // its honest "No image" box rather than a broken one.
    const [peopleRes, signedRes] = await Promise.all([
      // The names come with the bundle when there is one; otherwise one read, as before.
      prefetched
        ? Promise.resolve(prefetched.people)
        : actorIds.length > 0
          ? supabase.from('users').select('id, full_name, is_active').in('id', actorIds)
          : Promise.resolve({ data: [] as { id: string; full_name: string | null; is_active: boolean | null }[] }),
      paths.length > 0
        ? supabase.storage.from(ORDER_FILES_BUCKET)
            .createSignedUrls(paths, PI_DRAFT_IMAGE_URL_TTL_SECONDS)
        : Promise.resolve({ data: [] as { path?: string | null; signedUrl?: string; error?: unknown }[] }),
    ])

    const names = new Map<string, string>()
    const inactive = new Set<string>()
    for (const person of (peopleRes.data ?? []) as { id: string; full_name: string | null; is_active: boolean | null }[]) {
      if (person?.id && person.full_name) names.set(person.id, person.full_name)
      // Only an explicit false: an unreadable flag never offers the recovery.
      if (person?.id && person.is_active === false) inactive.add(person.id)
    }
    setPiNames(names)
    // THE MAIN PI CARD WAITS FOR THE NAMES TOO: it states who uploaded and who
    // decided, and drawn before this batch it said "Unknown user".
    setPiVersionsRead(true)
    setPiInactive(inactive)

    const signedByPath = new Map<string, string>()
    for (const entry of (signedRes.data ?? []) as { path?: string | null; signedUrl?: string; error?: unknown }[]) {
      if (entry?.path && entry.signedUrl && !entry.error) signedByPath.set(entry.path, entry.signedUrl)
    }

    const row = subRes.data as unknown as OrderPiRow | null
    if (subRes.error || !row) {
      setPiHandoff({ kind: 'unavailable' })
      setPiProducts([])
      // THE SAME ABSENCE THE HANDOFF REPORTS, said by the picture line too.
      // The images may well have read cleanly, but without the submission row
      // there are no product lines to hang them on — and a count printed
      // beside an unavailable PI would be a number nobody can check.
      setPiImages(noPiImages({ kind: 'unavailable' }))
      setHandoffReady(true)
      return
    }

    const rawProducts = persistedProducts((itemsRes.data ?? []) as unknown as PersistedItem[])
    const codeByItemId = orderProductCodesByItemId(
      order.display_number,
      (codesRes.data ?? []) as unknown as OrderProductCodeRecord[],
    )
    const products = rawProducts.map(p => ({ ...p, orderProductCode: codeByItemId.get(p.id) ?? null }))

    const urls = persistedImageUrlMaps(products, images, signedByPath)

    setPiProducts(products)
    setPiImages({
      representativeByRow: urls.representativeByRow,
      customizationByRow: urls.customizationByRow,
      unresolved: urls.unresolved,
      // The same helper both PI screens use, so a picture is labelled and
      // ordered identically wherever it is opened.
      // Captioned by the Order Product Code (owner, 2026-10-20), e.g. 537-BE0001,
      // falling back to the PI's own sequence for a line that has no code.
      viewerItems: buildImageViewerItems(
        products.map(p => ({ ...p, itemSequence: p.orderProductCode ?? p.itemSequence })),
        urls,
      ),
      // A READ THAT ERRORED IS NOT AN ORDER WITH NO PICTURES. PostgREST
      // answers a refused or failed select with an error and an empty `data`,
      // so counting the rows without looking at `error` first would turn every
      // such failure into a confident "None recorded".
      summary: imagesRes.error
        ? { kind: 'unavailable' }
        : { kind: 'ready', counts: countDesignImages(images) },
    })
    setPiGrandTotal(row.grand_total === null || row.grand_total === undefined || String(row.grand_total).trim() === '' ? null : Number(row.grand_total))
    const figure = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? null : Number(v))
    setPiProduct({ gross: figure(row.gross_product_amount), discount: figure(row.discount_amount), subtotal: figure(row.subtotal_after_discount) })
    setPiHandoff(buildOrderPiHandoff(row, {
      totalProductValue: order.total_product_value,
      totalValue: order.total_value,
    }))
    setPiInternalRows(orderInternalDetailRows(withCommission(
      row,
      commissionRes.error ? null : (commissionRes.data as unknown as Parameters<typeof withCommission>[1]),
      !commissionRes.error && !commissionReadable.error && commissionReadable.data === true,
    )))
    setPiSample({ sampleType: row.sample_type ?? null, reason: row.advance_exception_reason_code ?? null })
    setPiTerms({ fabric: row.fabric_responsibility ?? null, terms: row.commercial_terms_note ?? null })
    setHandoffReady(true)
  }

  /**
   * The Order's own trail, as one query and one mapping — named once so the
   * full page load and the narrow refresh below cannot read or shape it
   * differently.
   */
  const activityQuery = () =>
    supabase
      .from('order_activity_log')
      .select(`id, event_type, payload, created_at, actor:users!actor_id(full_name)`)
      .eq('order_id', id)
      .order('created_at', { ascending: false })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapActivityRows = (rows: any): ActivityEntry[] =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ((rows ?? []) as any[]).map(a => ({
      id:         a.id,
      event_type: a.event_type,
      payload:    a.payload ?? {},
      created_at: a.created_at,
      actor_name: a.actor?.full_name ?? undefined,
    }))

  /**
   * WHAT A STATUS CHANGE ACTUALLY CHANGED, and nothing else.
   *
   * A transition writes two things: `orders.status`, which the caller has
   * already applied to the row in hand, and one `order_activity_log` entry.
   * It touches no payment, no allocation, no document version, no change
   * request and no PI handoff — so re-running the whole page load to see it
   * spent ten round trips to learn one new row.
   *
   * Deliberately NOT used by the amendment, cancellation or change-request
   * paths: each of those can move commercial columns on the Order itself, and
   * a narrow refresh there would leave the screen stating figures the database
   * no longer holds. Those keep the full loadOrder(). The header's explicit
   * Refresh is also unchanged and still re-reads everything.
   */
  const reloadActivity = async () => {
    const { data } = await activityQuery()
    setActivity(mapActivityRows(data))
  }

  /**
   * Releases the startup gate. The startup path parks a resolver in
   * `shellSignal` and waits on it; the full load below calls this the moment
   * the Order ROW is in hand, and the page draws while every other read is
   * still settling into it. A refresh finds no resolver parked and this is a
   * no-op.
   */
  const releaseShell = () => {
    shellSignal.current?.()
    shellSignal.current = null
  }

  /**
   * The Order's own row, as one query and one mapping — named once so the full
   * load and the narrow refreshes below cannot read or shape it differently.
   */
  const orderRowQuery = async () => {
    const [row, base] = await Promise.all([
      supabase
        .from('orders')
        .select(`
        id, display_number, client_name,
        requested_by, assigned_to, created_by,
        confirm_date, due_date, total_value, total_product_value,
        lead_source, status, notes, created_at, updated_at,
        source_order_request_id, source_request_number, is_test_data,
        source_order_submission_id, billing_percentage, sample_type, sample_type_set_at,
        production_alignment, production_aligned_by, production_aligned_at, production_alignment_note,
        requested_by_user:users!requested_by(full_name),
        assigned_to_user:users!assigned_to(full_name),
        created_by_user:users!created_by(full_name),
        production_aligned_by_user:users!production_aligned_by(full_name)
      `)
        .eq('id', id)
        .single(),
      // THE ADVANCE BASE, in a read of its own so that it can fail alone. The
      // computed column exists from 20270227000000; against a database that
      // does not have it yet this errors, the Order still opens, and its
      // advance percentage says "not available" instead of the page breaking.
      supabase.from('orders').select('order_total_before_gst').eq('id', id).maybeSingle(),
    ])
    if (!row.data) return row
    const derived = base.error ? null : (base.data as { order_total_before_gst?: number | string | null } | null)?.order_total_before_gst
    return { ...row, data: { ...row.data, total_before_gst: derived ?? null } }
  }

  /** The embeds flattened onto the row, said once for both callers. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapOrderRow = (raw: any): Order => ({
    ...raw,
    requested_by_name: raw.requested_by_user?.full_name ?? undefined,
    assigned_to_name:  raw.assigned_to_user?.full_name  ?? undefined,
    created_by_name:   raw.created_by_user?.full_name   ?? undefined,
    production_aligned_by_name: raw.production_aligned_by_user?.full_name ?? undefined,
    production_aligned_by_user: undefined,
    requested_by_user: undefined,
    assigned_to_user:  undefined,
    created_by_user:   undefined,
  })

  /**
   * WHAT A WRITE TO THE ORDER ROW ACTUALLY CHANGED, and nothing else.
   *
   * Production alignment moves four columns on `orders` and appends one
   * activity entry. It touches no payment, no allocation, no document, no
   * change request and no PI — so re-running the whole page load to see it
   * re-read fourteen things and re-signed every product photograph, on the
   * control this screen exists to prompt.
   *
   * Two reads instead, and the same two the trail and the row come from
   * everywhere else on this page.
   */
  const reloadOrderRow = async () => {
    const { data: o } = await orderRowQuery()
    if (o) setOrder(mapOrderRow(o))
    await Promise.all([reloadActivity(), loadAdvance()])
  }

  // THE 40% ADVANCE ON THE AMENDED VALUE (20270116000000). Read as the reader;
  // the database enforces it whatever this shows.
  const loadAdvance = async () => {
    const { data, error } = await supabase.rpc('order_advance_readiness', { p_order_id: id })
    setAdvance(error ? null : (data as AdvanceReadiness | null))
  }

  /**
   * The Order's fabric and finish events, as one query — named once so the full
   * load and the narrow refresh below cannot read or shape it differently.
   *
   * NEWEST FIRST, and the whole log: the card folds it to the current state of
   * each kind and the history reads the rest. Two kinds, a handful of events
   * each; there is no page to keep.
   */
  /**
   * The embed arrives NESTED, as PostgREST returns it, and the view wants one
   * flat field. Flattened here rather than in the lib so the lib keeps taking
   * a plain row shape a test can build by hand.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapApprovalRows = (raw: any[] | null): PersistedApprovalEvent[] =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (raw ?? []).map((row: any) => ({
      ...row,
      actor_name: row.actor?.full_name ?? null,
    })) as PersistedApprovalEvent[]

  /**
   * The Order's operations handoffs, as one query — named once so the PI load
   * and the narrow refresh after a decision cannot read or shape it
   * differently. Newest version first; the lib splits live from history.
   */
  const handoffsQuery = () =>
    supabase
      .from('order_operations_handoffs')
      .select(ORDER_OPERATIONS_HANDOFF_COLUMNS)
      .eq('order_id', id)
      .order('version_number', { ascending: false })

  /**
   * WHAT A DECISION ACTUALLY CHANGED: one handoff row and one activity entry.
   * No Order column, no payment, no PI — so nothing else is re-read.
   */
  const reloadHandoffs = async () => {
    const { data } = await handoffsQuery()
    setHandoffs((data ?? []) as unknown as PersistedOperationsHandoff[])
  }

  const approvalsQuery = () =>
    supabase
      .from('order_approval_events')
      .select(ORDER_APPROVAL_EVENT_SELECT)
      .eq('order_id', id)
      .order('created_at', { ascending: false })

  /**
   * WHAT RECORDING AN APPROVAL ACTUALLY CHANGED: one appended row. It touches
   * no Order column, no payment and no PI, so re-running the whole page load
   * would re-read fourteen things and re-sign every product photograph to show
   * one new status.
   */
  const reloadApprovals = async () => {
    const { data } = await approvalsQuery()
    setApprovals(mapApprovalRows(data))
  }

  /** The full load. A refresh calls this and replaces data in place. */
  const loadOrder = async () => {
    // ONE READ FOR THE WHOLE PAGE when the database has the function (20270406000000): the Order, its PI, its
    // payments and its history in a single round trip, instead of four in a row. Under the caller's own row-level
    // security (the function is SECURITY INVOKER). null means "read it the way this page always did": the function
    // is not there, refused, or answered something unexpected. The old reads below are unchanged.
    //
    // THE HEADER DOES NOT WAIT FOR THE BUNDLE. The Order's own row is read alongside it and draws the shell the
    // moment it lands; the bundle then replaces the same values and brings the rest. `bundleApplied` stops a row
    // that lands late from overwriting what the bundle has already put on screen.
    let bundleApplied = false
    const earlyRow = orderRowQuery()
    void earlyRow.then(({ data: early }) => {
      if (bundleApplied || !early) return
      setOrder(mapOrderRow(early))
      releaseShell()
    }, () => {})
    const bundle = await fetchOrderBundle(supabase, id)
    bundleApplied = true
    if (!bundle) void loadAdvance()
    // A REFRESH REPLACES THE PAYMENT SET, so a detail read issued against the
    // OLD one describes a list this page is about to stop showing. It is
    // superseded here rather than allowed to land afterwards; the reader's
    // open dialog simply asks again if they are still looking at it.
    paymentDetailGate.invalidate()

    const { data: o } = bundle ? bundle.orderRow : await earlyRow

    if (!o) { setNotFound(true); releaseShell(); return }

    const mapped = mapOrderRow(o)
    setOrder(mapped)
    // THE SHELL CAN DRAW NOW. The identity, the status, the production state,
    // the dates and the owner are all on this one row.
    releaseShell()

    // The approved PI, started HERE rather than awaited later: it depends only
    // on the Order row just read, so it overlaps the four reads below instead
    // of queueing behind them. Awaited at the end so a refresh still settles in
    // one commit.
    if (bundle) setAdvance(bundle.advance as AdvanceReadiness | null)
    const handoff = loadPiHandoff(mapped, bundle?.pi)

    // FOUR ANCHORED READS, every one scoped to this Order and every one
    // RLS-checked — issued TOGETHER because none of them depends on another's
    // answer. They used to run one after the next, so the slowest decided the
    // page and the other three waited for no reason.
    //
    //   the legacy link   payments carrying order_id — unchanged, so an Order
    //                     converted from an Order Request behaves exactly as it
    //                     always has
    //   the allocations   what a PI's money became when its allocation MOVED
    //                     onto this Order at approval; the payment row itself is
    //                     untouched and carries no order_id
    //   the activity      the Order's own trail
    //   change requests   not filtered to 'pending': a reader needs to see that
    //                     their last request was rejected, not just that they
    //                     have none open
    // THE NAMES FOLLOW THE ORDER OF THE READS (2026-10-22). They used to read { aData, cData, apprData } for reads
    // issued as activity, APPROVALS, change requests, so the approvals state was filled from the change requests and
    // the change requests from the approvals. Invisible while both tables are empty (they are, today); the first
    // recorded approval would have vanished from its card on the next full load. Now: activity, approvals, change requests.
    const [
      { data: pData },
      { data: allocData },
      { data: aData },
      { data: apprData },
      { data: cData },
    ] = bundle
      ? [bundle.payments, bundle.allocations, bundle.activity, bundle.approvals, bundle.changeRequests] as const
      : await Promise.all([
      supabase
        .from('finance_payment_requests')
        // THE SEVEN COLUMNS THE FIGURES ARE BUILT FROM, and not one more. What
        // Finance wrote about a payment is not on the startup path: see
        // loadPaymentDetail, which asks for it on a press and only for a reader
        // who may see it.
        .select('id, client_name, amount, payment_date, payment_mode, order_number, status')
        .eq('order_id', id)
        .order('payment_date', { ascending: false }),

      supabase
        .from('finance_payment_allocations')
        // The embed names its FOREIGN KEY, not a column: PostgREST resolves an
        // embedded resource by relationship, and naming the constraint
        // (20260918000000 §1) is the form that cannot become ambiguous if this
        // table ever gains a second reference to the ledger.
        .select('id, allocated_amount, status, ' +
                'payment:finance_payment_requests!finance_payment_allocations_payment_fk(' +
                'id, client_name, amount, payment_date, payment_mode, order_number, status)')
        .eq('order_id', id)
        .eq('status', 'active'),

      activityQuery(),

      approvalsQuery(),

      supabase
        .from('order_change_requests')
        .select(`
          id, order_id, order_number_snapshot, request_type, requested_by, reason,
          proposed_client_name, proposed_total_value, proposed_total_product_value,
          proposed_confirm_date, proposed_due_date, proposed_lead_source, proposed_notes,
          baseline_client_name, baseline_total_value, baseline_total_product_value,
          baseline_confirm_date, baseline_due_date, baseline_lead_source, baseline_notes,
          status, reviewed_by, reviewed_at, review_note, created_at,
          requester:users!requested_by(full_name)
        `)
        .eq('order_id', id)
        .order('created_at', { ascending: false }),
    ])

    setApprovals(mapApprovalRows(apprData))

    // MERGE, THEN RE-READ THE MONEY EXACTLY.
    //
    // mergeOrderPayments does the joining, the de-duplication and the ordering
    // and keeps its two money fields as JS numbers, which is what the list has
    // always sorted and rendered with. withExactAmounts then re-reads the SAME
    // two source arrays for the `numeric` STRINGS PostgREST actually sent, and
    // it is those the totals are built from — so no total can inherit a
    // rounding the display introduced. Neither call queries anything.
    const linkedRows = (pData ?? []) as Parameters<typeof mergeOrderPayments>[0]
    // PostgREST returns an embedded to-one relation as an object; the generated
    // types cannot know the cardinality, so it is narrowed here once.
    const allocationRows = (allocData ?? []) as unknown as OrderAllocationRow[]

    const merged = mergeOrderPayments(linkedRows, allocationRows)

    // ── THE WHOLE-PAYMENT FACT ──
    //
    // The canonical attribution rule turns on whether a payment has active
    // allocations ELSEWHERE — which this screen cannot see for itself. Its two
    // reads are both anchored to this Order, and RLS would not show it an
    // allocation onto somebody else's Order in any case.
    //
    // Without this, a ₹10,00,000 payment carrying this Order's order_id but
    // allocated ₹4,00,000 to a DIFFERENT Order reads as ₹10,00,000 here and
    // ₹4,00,000 there: ₹14,00,000 of attribution for ₹10,00,000 of money.
    //
    // ONE BATCHED CALL for every payment on the screen, never one per row. The
    // function is SECURITY INVOKER, so the payment table's own RLS decides which
    // ids it answers for — a payment this reader could not already open simply
    // yields no row.
    //
    // THREE THINGS MEAN "UNKNOWN" HERE, AND ALL THREE ARE HANDLED THE SAME WAY:
    // a missing row (not readable), an explicit NULL (readable, but the reader
    // cannot see enough of the allocation table to vouch for a zero), and a
    // failed call (empty map). In every case the rule WITHHOLDS the direct-link
    // fallback rather than guessing, which under-states instead of over-stating.
    // A zero that the reader CAN vouch for arrives as 0, not NULL, and the
    // fallback then fires — that is worked example A, the ordinary case.
    const paymentIds = merged.map(p => p.id)
    const activeTotals = new Map<string, string | number | null>()
    if (paymentIds.length > 0) {
      const { data: totals } = bundle
        ? { data: bundle.activeTotals }
        : await supabase.rpc('payment_active_allocation_totals', { p_payment_ids: paymentIds })
      for (const row of (totals ?? []) as { payment_request_id: string; active_total: string | number | null }[]) {
        activeTotals.set(row.payment_request_id, row.active_total)
      }
    }

    setPayments(withExactAmounts(merged, {
      linked: linkedRows, allocations: allocationRows, activeTotals,
    }))


    setActivity(mapActivityRows(aData))

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setChangeRequests(((cData ?? []) as any[]).map(c => ({
      ...c,
      requested_by_name: c.requester?.full_name ?? undefined,
      requester: undefined,
    })) as OrderChangeRequest[])
    setRecordsReady(true)

    await handoff
  }

  /**
   * READ WHAT THIS PERSON HAS NOT SEEN ON THIS ORDER, THEN MARK IT SEEN.
   *
   * TWO STEPS, IN THIS ORDER, AND THE ORDER MATTERS. The read has to happen
   * before the mark, because the mark destroys the very information the
   * Activity trail needs: once the rows are read, nothing remembers where the
   * reader had got to.
   *
   * PER USER, END TO END. The read is scoped to the caller by the notifications
   * RLS policy; the mark is scoped to the caller by /api/notifications/mark-read,
   * which puts `user_id = caller` on every statement it issues. So one
   * recipient opening this Order cannot clear anybody else's badge — theirs is
   * a different row, and this touches only its own.
   *
   * NOTHING BLOCKS ON EITHER. A failed read means no "new since" marks; a
   * failed mark means the badge is still there next time. Both are worse than
   * working and far better than a page that will not open.
   */
  /** The Order whose updates are to be marked seen once the page is on screen (see the end of the load). */
  const [markFor, setMarkFor] = useState<string | null>(null)
  const markUpdatesSeen = async () => {
    // A PREVIEW SEES, IT DOES NOT READ-RECEIPT. Under View As the session is
    // still the administrator's, so marking anything read here would silently
    // clear the ADMINISTRATOR'S own unread updates for an Order they only
    // looked at through somebody else's eyes — and it would not touch the
    // employee's, which is the state they were trying to inspect. Neither is
    // wanted, so a preview does neither.
    if (viewAsUserId) return

    const { data, error } = await supabase
      .from('notifications')
      .select('entity_id, created_at')
      .eq('entity_id', id)
      .eq('is_read', false)
      .in('type', ORDER_UNREAD_TYPES)
    if (error) return

    const rows = (data ?? []) as UnreadUpdateRow[]
    if (rows.length === 0) return

    // The line the trail draws "New since your last visit" above. The OLDEST
    // unread, not the newest: taking the newest would hide every earlier
    // unseen entry behind the divider.
    setNewSince(oldestUnreadAt(rows))

    // ONE REQUEST FOR THE WHOLE ORDER, not one per row — including the rows
    // this browser never loaded. See the `entityId` selector in the route.
    await fetch('/api/notifications/mark-read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entityId: id }),
    }).catch(() => {})
  }
  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }

      // ── THE PROFILE, THE PERMISSIONS AND THE ORDER, TOGETHER ──
      //
      // They ran one after the next, so this page waited for three latencies
      // before it drew anything — and none of the three needs another's answer.
      // Every row loadOrder reads is scoped by RLS, not by the capabilities
      // being resolved beside it.
      //
      // NOTHING ABOUT AUTHORITY CHANGED. ordersCaps still starts empty, is still
      // resolved by resolve_effective_permissions in the database, and is still
      // in hand before any amendment control can render: pageLoading is not
      // cleared until all three have landed.
      //
      // THE FINANCE RESOLVE JOINS THE SAME GROUP, and that is the whole reason
      // it is affordable: it is a fourth independent call in a set that already
      // waits for the slowest, so it adds no latency to a page that previously
      // made three. It decides only whether a payment row draws a link into its
      // Finance record — see crossModuleLinks.ts on why a link is a drawing
      // question and never an authorization one.
      // ── THE SHELL FIRST ──
      //
      // loadOrder() still runs in full — the payments, the allocation totals,
      // the activity, the change requests, the PI handoff and
      // its signed URLs — but the page no longer waits for ALL of it before it
      // draws anything. It resolves `shell` the moment the Order row itself has
      // landed, and that is what this group waits on beside the profile and
      // the two permission resolves. Everything else settles section by
      // section into a page that is already on screen, each section drawing
      // its own skeleton until its read answers.
      //
      // Started here and NOT awaited as a whole: its own paths settle their
      // sections, and a rejection must not become an unhandled promise on a
      // page that is already drawn. `finally` releases the shell even if the
      // Order read itself threw, so the gate can never hang.
      const shell = new Promise<void>(resolve => { shellSignal.current = resolve })

      // THE PROFILE AND BOTH PERMISSION SETS COME FROM WHAT THE ORDERS GUARD JUST READ (2026-11-14) when
      // it is under 30 s old, instead of three requests of this page's own beside the Order read: a
      // request waiting beside others finishes later. After 30 s the page asks the database, as before.
      const [me, ordersPerms, financePerms] = await Promise.all([
        callerProfile(qc, session.user.id),
        callerModulePermissions(qc, supabase, session.user.id, 'orders'),
        callerModulePermissions(qc, supabase, session.user.id, 'finance'),
        // loadOrder() starts HERE, beside the resolves, and runs to completion
        // on its own. The group settles on whichever comes first: the shell
        // (the Order row is in hand) or the whole load (it ended early — no
        // row, or a thrown read) — so the gate can never hang on a failure.
        Promise.race([shell, loadOrder().catch(() => {})]),
      ])

      setProfile(me as UserProfile)
      setOrdersCaps(deriveOrdersCapabilities(me?.role, ordersPerms))
      setFinanceCaps(deriveFinanceCapabilities(me?.role, financePerms))
      setPageLoading(false)

      // This one genuinely depends on the profile, and is asked only of an
      // admin — for whom it decides a single temporary, testing-phase control.
      // It used to sit BEFORE the loading gate cleared, so every admin paid one
      // more round trip before the Order drew; it now lands into the overflow
      // menu after the page is on screen.
      if ((me as UserProfile | null)?.role === 'admin') {
        const { data: s } = await supabase.rpc('get_test_data_cleanup_settings')
        const settings = s as { enabled?: boolean; permanently_disabled?: boolean } | null
        setCleanupEnabled(!!settings?.enabled && !settings?.permanently_disabled)
      }

      // ── OPENING THE ORDER IS WHAT "SEEN" MEANS ──
      //
      // NO POPUP AND NO CONFIRMATION. Product Orders → click → Order Detail,
      // and nothing stands between them. The reader's unread updates for this
      // Order are read once (so the Activity trail can point at what is new to
      // THEM), and then marked read for THEM ALONE — every other recipient's
      // rows are different rows and are untouched.
      //
      // Last in the sequence and never awaited by anything: a failed read or a
      // failed mark leaves the trail unmarked rather than the Order unopened.
      // ONLY ONCE THE PAGE IS ON SCREEN (2026-11-18): the Orders guard builds
      // this page hidden while it checks access, and someone it turns away must
      // never be marked as having seen the Order. markFor waits for `shown`.
      setMarkFor(id)
    }
    init()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const shown = useOrdersShown()
  useEffect(() => {
    // Started after the effect returns: markUpdatesSeen sets state once its read lands.
    if (shown && markFor === id) void Promise.resolve().then(markUpdatesSeen)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, markFor])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  // The product table lays out differently at phone width, exactly as it does
  // on both PI screens.
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  /* THE SOURCE-PI WORKBOOK DOWNLOAD WENT WITH THE Order records SECTION that
     was the only place offering it. The PI in force — which for a converted
     Order IS that document — is downloaded from the Main PI card, through
     openVersionFile below: the same private bucket, the same short-lived signed
     URL minted through the reader's own session, and the same storage policies
     deciding again at the moment of the click. Nothing about the PI's row, its
     files or its access changed; one duplicate door closed.

     orderPiWorkbookPath and ORDER_FILES_BUCKET are unchanged and still used by
     the PI Drafts module, which still opens that original. */

  // ── PI versions (20261119000000) ──

  /**
   * Propose a revised PI: the file to private storage under the PI's own
   * original/ folder (the revision insert policy decides), then ONE RPC that
   * records the pending version. Nothing on the Order or the current PI moves.
   */
  const proposeRevision = async (file: File, reason: string) => {
    if (!order?.source_order_submission_id || revisionBusy) return
    setRevisionBusy(true)
    setRevisionError(null)
    try {
      const path = revisionWorkbookPath(order.source_order_submission_id, crypto.randomUUID())
      const { error: uploadError } = await supabase.storage
        .from(ORDER_FILES_BUCKET)
        .upload(path, file, { contentType: WORKBOOK_UPLOAD_MIME })
      if (uploadError) { setRevisionError(describePiRevisionFailure(uploadError, 'propose')); return }

      const { data: proposed, error } = await supabase.rpc('propose_order_pi_revision', {
        p_order_id: order.id,
        p_workbook_path: path,
        p_workbook_name: file.name,
        p_reason: reason,
      })
      if (error) { setRevisionError(describePiRevisionFailure(error, 'propose')); return }
      setRevisionDialog(null)
      void notifyPiSubmission({ event: 'pi_revision_proposed', submissionId: order.source_order_submission_id })
      // AN APPROVER'S OWN REVISION IS NOT SENT BACK TO THE APPROVERS: whoever may
      // approve a revised PI approves theirs at once, through the same route the
      // Approve button uses. If the route refuses, or needs the lines matched,
      // the version stays pending and the usual Approve button is still there.
      const versionId = (proposed as { version_id?: string } | null)?.version_id
      if (mayDecideRevision && versionId) {
        const { ok } = await requestPiRevisionApproval(versionId)
        if (ok) void notifyPiSubmission({ event: 'pi_revision_approved', submissionId: order.source_order_submission_id })
      }
      await loadOrder()
    } finally {
      setRevisionBusy(false)
    }
  }

  /**
   * Answer Operations' objection with remarks only and resubmit the same PI
   * version (20270422000000). The RPC re-derives who may (the PI's owner or an
   * administrator) and that the version is still flagged.
   */
  const respondToHandoff = async (remark: string) => {
    const live = splitOperationsHandoffs(handoffs).live
    if (!order || handoffBusy || !live) return
    setHandoffBusy(true)
    setHandoffError(null)
    try {
      const { error } = await supabase.rpc('respond_order_handoff_clarification', {
        p_handoff_id: live.id,
        p_remark: remark,
      })
      if (error) { setHandoffError(describeHandoffFailure(error)); return }
      setRespondOpen(false)
      if (profile?.id && profile.full_name) {
        setPiNames(prev => { const next = new Map(prev); next.set(profile.id, profile.full_name); return next })
      }
      await Promise.all([reloadHandoffs(), reloadOrderRow()])
    } finally {
      setHandoffBusy(false)
    }
  }

  /**
   * Send the PI version back to the salesperson with the approver's comment
   * (20270619000000). The RPC re-derives who may and that the version is still
   * live and not accepted; it writes one history entry and one notice, so only
   * the history is re-read.
   */
  const sendBackToSales = async (comment: string) => {
    const live = splitOperationsHandoffs(handoffs).live
    if (!order || handoffBusy || !live) return
    setHandoffBusy(true)
    setHandoffError(null)
    try {
      const { error } = await supabase.rpc('send_order_handoff_to_sales', {
        p_handoff_id: live.id,
        p_comment: comment,
      })
      if (error) { setHandoffError(describeHandoffFailure(error)); return }
      setSendBackOpen(false)
      if (profile?.id && profile.full_name) {
        setPiNames(prev => { const next = new Map(prev); next.set(profile.id, profile.full_name); return next })
      }
      await Promise.all([reloadHandoffs(), reloadActivity()])
    } finally {
      setHandoffBusy(false)
    }
  }

  /**
   * WITHDRAW THE REVISED PI IN FORCE (owner, 14 Dec 2026; 20271017000000): the version it replaced is in force
   * again and Operations' request goes, so the whole Order is read again. The RPC re-derives every rule.
   */
  const withdrawRevision = async (comment: string | null) => {
    const live = splitOperationsHandoffs(handoffs).live
    if (!order || handoffBusy || !live || !withdrawMode) return
    setHandoffBusy(true)
    setHandoffError(null)
    try {
      const { error } = await supabase.rpc('withdraw_order_pi_revision', {
        p_version_id: live.pi_version_id,
        p_send_to_sales: withdrawMode === 'to_sales',
        p_comment: comment,
      })
      if (error) { setHandoffError(describeWithdrawFailure(error.message)); return }
      setPiNotice(withdrawMode === 'to_sales'
        ? `PI V${live.version_number} was withdrawn and sent back to the salesperson. The previous PI is in force again.`
        : `PI V${live.version_number} was withdrawn. The previous PI is in force again; PI V${addToVersion ?? live.version_number} waits for your decision${addToVersion !== null ? ' and carries its changes' : ''}.`)
      setWithdrawMode(null)
      await loadOrder()
    } finally {
      setHandoffBusy(false)
    }
  }

  /**
   * Pass the PI version on to Operations (20270718000000), with the salesperson's reply or the approver's own
   * note. The RPC re-derives who may and that the version can still be passed on; the handoff goes back to
   * awaiting and the history gets the hop, so both are re-read.
   */
  const forwardToOperations = async (note: string | null) => {
    const live = splitOperationsHandoffs(handoffs).live
    if (!order || handoffBusy || !live) return
    setHandoffBusy(true)
    setHandoffError(null)
    try {
      const { error } = await supabase.rpc('forward_order_handoff_to_operations', {
        p_handoff_id: live.id,
        p_note: note,
      })
      if (error) { setHandoffError(describeHandoffFailure(error)); return }
      setForwardOpen(false)
      if (profile?.id && profile.full_name) {
        setPiNames(prev => { const next = new Map(prev); next.set(profile.id, profile.full_name); return next })
      }
      await Promise.all([reloadHandoffs(), reloadActivity(), reloadOrderRow()])
    } finally {
      setHandoffBusy(false)
    }
  }

  /**
   * Approve a revision. THE ROUTE PARSES THE FILE: the browser hands up one id
   * and the server reads the bytes it holds, applies them and decides the
   * version rows in one transaction.
   */
  const approveRevision = async (version: PiVersionView, lineMap?: Record<string, string>) => {
    if (!order?.source_order_submission_id || revisionBusy) return
    setRevisionBusy(true)
    setRevisionError(null)
    try {
      const { ok, body, review } = await requestPiRevisionApproval(version.id, lineMap)
      // A revised workbook whose lines cannot all be matched by item number:
      // the admin matches them, then approves again (20270116000000).
      if (review) { setLineReview({ version, review }); return }
      if (!ok) {
        const b = body as { error?: string; message?: string }
        // Both the code and the sentence: a marker may sit in either.
        setRevisionError(describePiRevisionFailure(`${b.error ?? ''} ${b.message ?? ''}`, 'approve'))
        return
      }
      setLineReview(null)
      setRevisionDialog(null)
      // A decided revision retires the last proposal's notice.
      setPiNotice(null)
      void notifyPiSubmission({ event: 'pi_revision_approved', submissionId: order.source_order_submission_id })
      await loadOrder()
    } finally {
      setRevisionBusy(false)
    }
  }

  const rejectRevision = async (version: PiVersionView, reason: string) => {
    if (!order?.source_order_submission_id || revisionBusy) return
    setRevisionBusy(true)
    setRevisionError(null)
    try {
      const { error } = await supabase.rpc('reject_order_pi_revision', {
        p_version_id: version.id,
        p_reason: reason,
      })
      if (error) { setRevisionError(describePiRevisionFailure(error, 'reject')); return }
      setRevisionDialog(null)
      setPiNotice(null)
      void notifyPiSubmission({ event: 'pi_revision_rejected', submissionId: order.source_order_submission_id })
      await loadOrder()
    } finally {
      setRevisionBusy(false)
    }
  }

  // ── Production alignment (20261119000000) ──
  const setAlignment = async (aligned: boolean, note: string | null) => {
    if (!order || alignBusy) return
    setAlignBusy(true)
    setAlignError(null)
    try {
      const { error } = await supabase.rpc('set_order_production_alignment', {
        p_order_id: order.id,
        p_aligned: aligned,
        p_note: note,
      })
      // The 40% advance (20270116000000) refuses in its own words: the
      // percentage, the shortfall and what to do.
      if (error) { setAlignError(describeAdvanceRefusal(error.message) ?? describeAlignmentFailure(error)); return }
      setAlignDialog(null)
      // Production moved. The people on this Order plan against it, so they
      // hear about it — from the production_alignment_changed row the RPC just
      // wrote, never from anything this browser composes.
      void notifyOrderUpdate({ orderId: order.id, event: 'production' })
      // The RPC moved four columns on `orders` and appended one activity
      // entry. Nothing else on this page changed, so nothing else is re-read.
      await reloadOrderRow()
    } finally {
      setAlignBusy(false)
    }
  }

  // ── The operations handoff decision (20261229000000) ──
  //
  // THE DATABASE DECIDES AGAIN. The card only draws the two controls for the
  // assigned reviewer; decide_order_operations_handoff() re-checks under a row
  // lock that the caller IS that reviewer, that the handoff is live and
  // undecided, that its version is still the one in force, and that the Order
  // is not cancelled. A refusal is shown in the dialog in a sentence.
  const decideHandoff = async (decision: OperationsHandoffStatus, reason: string | null) => {
    const live = splitOperationsHandoffs(handoffs).live
    if (!order || handoffBusy || !live) return
    setHandoffBusy(true)
    setHandoffError(null)
    try {
      const { error } = await supabase.rpc('decide_order_operations_handoff', {
        p_handoff_id: live.id,
        p_decision: decision,
        p_reason: reason,
      })
      if (error) { setHandoffError(describeHandoffFailure(error)); return }
      setHandoffDialog(null)
      // The decision line names the reader who just made it; their name is
      // already on this page's profile, so no second names read is needed.
      if (profile?.id && profile.full_name) {
        setPiNames(prev => { const next = new Map(prev); next.set(profile.id, profile.full_name); return next })
      }
      // The RPC wrote one handoff row, moved the four alignment columns on
      // `orders` (accepting aligns; flagging or withdrawing un-aligns), and
      // appended the activity entries — so the handoff and the Order row are
      // re-read, and the trail with the row. Nothing else changed.
      // Accepting the version also accepts the documents sent with the PI
      // (20270112000000 §11e), so those are re-read with it.
      await Promise.all([reloadHandoffs(), reloadOrderRow(), docSubs.reload()])
    } finally {
      setHandoffBusy(false)
    }
  }

  // Operations flags lines of the PI under review (20270616000000). flag_order_lines() hands the decision
  // to decide_order_operations_handoff() unchanged (any Cannot make flags the PI, comments only accept
  // it), so the same rows are re-read as after a decision.
  const flagLines = async (lines: LineFlagPayload[]) => {
    const live = splitOperationsHandoffs(handoffs).live
    if (!order || handoffBusy || !live) return
    setHandoffBusy(true)
    setHandoffError(null)
    try {
      const { error } = await supabase.rpc('flag_order_lines', { p_handoff_id: live.id, p_lines: lines })
      if (error) { setHandoffError(describeLineFlagFailure(error) ?? describeHandoffFailure(error)); return }
      setLineReviewOpen(false)
      if (profile?.id && profile.full_name) {
        setPiNames(prev => { const next = new Map(prev); next.set(profile.id, profile.full_name); return next })
      }
      await Promise.all([reloadHandoffs(), reloadOrderRow(), docSubs.reload()])
    } finally {
      setHandoffBusy(false)
    }
  }

  // ── ADMINISTRATOR RECOVERY OF A HELD ORDER (20270116000000, review R1) ──
  //
  // Offered only when readiness says no operations reviewer can act; the door
  // re-checks that, the hold, the accepted version and the 40% gate under lock,
  // and records the recovery with its reason. The acceptance is not touched.
  const recoverAlignment = async (reason: string) => {
    if (!order || handoffBusy) return
    setHandoffBusy(true)
    setHandoffError(null)
    try {
      const { error } = await supabase.rpc('recover_order_production_alignment', { p_order_id: order.id, p_reason: reason })
      if (error) { setHandoffError(describeHandoffFailure(error)); return }
      setRecoverOpen(false)
      await Promise.all([reloadHandoffs(), reloadOrderRow()])
    } finally {
      setHandoffBusy(false)
    }
  }

  /**
   * OPEN OR SAVE ONE PI VERSION'S WORKBOOK.
   *
   * SIGNED ON THE PRESS, through the reader's own session, so the order-files
   * policy decides again at that moment and a key copied out of this page stops
   * working within the hour. The two differ only in the `download` flag the
   * signer is given: viewing hands the browser the file to open, saving asks
   * for it as an attachment. Neither builds a URL into the markup and neither
   * mints anything for a version nobody named.
   */
  const openVersionFile = async (version: PiVersionView, mode: 'view' | 'download') => {
    if (piFileBusy) return
    const path = version.workbookPath
    if (!path) {
      setRevisionError(WORKBOOK_UNAVAILABLE)
      if (mode === 'download') setPiDownloadError(WORKBOOK_UNAVAILABLE)
      return
    }
    setPiFileBusy(version.id)
    setRevisionError(null)
    if (mode === 'download') setPiDownloadError(null)
    const { data, error } = await supabase
      .storage
      .from(ORDER_FILES_BUCKET)
      .createSignedUrl(path, ORDER_PI_WORKBOOK_URL_TTL_SECONDS,
        mode === 'download' ? { download: originalWorkbookFileName(version, order?.display_number ?? null) } : undefined)
    setPiFileBusy(null)
    if (error || !data?.signedUrl) {
      setRevisionError(WORKBOOK_UNAVAILABLE)
      if (mode === 'download') setPiDownloadError(WORKBOOK_UNAVAILABLE)
      return
    }
    // A popup opened after the async signer resolves is blocked on some
    // browsers. The signed URL already carries Content-Disposition: attachment
    // for downloads, so a same-tab navigation starts the actual file transfer.
    if (mode === 'download') window.location.assign(data.signedUrl)
    else window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  /**
   * ONE PAYMENT'S FINANCE RECORD, FETCHED ON THE PRESS.
   *
   * TWO GATES BEFORE A SINGLE BYTE IS ASKED FOR, and orderPaymentDetailQuery
   * holds both:
   *
   *   THE READER HOLDS FINANCE MODULE ENTRY. The same capability that used to
   *   decide whether the Finance record link was drawn at all — resolved by
   *   Finance's own resolver, not re-derived here and not a role check.
   *
   *   THE ID IS ONE THIS ORDER'S OWN LIST ALREADY SHOWED. The rows are the two
   *   Order-anchored reads, filtered by status. An id that is not among them is
   *   one this screen never offered, and it never becomes a request — the
   *   refusal happens here, before the network, rather than at RLS afterwards.
   *
   * THE READ IS THE READER'S OWN. Their session, their RLS, no service role, no
   * RPC and no new policy. A row the database refuses them is reported as
   * refused rather than drawn as a record with every field empty.
   *
   * AND IT IS RACE-SAFE. Opening A, pressing Back and opening B leaves A's
   * request in flight; if it lands after B's it would, unguarded, write A's
   * fields under B's heading. Every read is issued through paymentDetailGate,
   * which supersedes the previous one, and loadPaymentDetailInto drops the
   * answer to a superseded request instead of applying it. Back, Close, an
   * Order refresh, a lost capability and unmount all invalidate it too, so a
   * late answer can neither reopen a closed dialog nor repopulate a cleared
   * one. Nothing here caches, and the request is still one row for one press.
   */
  const loadPaymentDetail = async (paymentId: string) => {
    const { allowed, paymentId: safeId } = orderPaymentDetailQuery({
      canViewPaymentDetails: mayViewPaymentDetails,
      rows: paymentRows,
      paymentId,
    })
    if (!allowed || !safeId) return

    await loadPaymentDetailInto({
      gate: paymentDetailGate,
      paymentId: safeId,
      read: async id => {
        const { data, error } = await supabase
          .from('finance_payment_requests')
          .select(PAYMENT_DETAIL_COLUMNS)
          .eq('id', id)
          .maybeSingle()
        return { row: (data as PaymentDetailRow | null) ?? null, failed: Boolean(error) }
      },
      open: setPaymentDetailId,
      apply: setPaymentDetail,
    })
  }

  /**
   * OPEN ONE ERP SCREENSHOT.
   *
   * Signed on the press through the reader's own session, so the evidence
   * bucket's SELECT policy — which asks can_view_order — decides again at that
   * moment. No proof is signed at load, and a key never reaches the markup.
   */
  // A PI VERSION'S PDF: since 14 Dec 2026 the client's copy in the quotation's
  // format, this Order's own print page (client-pdf/[versionId]) in a new tab,
  // from that version's own details.
  const openVersionPdf = (versionId: string, download: boolean) => {
    window.open(piVersionPdfHref(id, versionId, download), '_blank', 'noopener,noreferrer')
  }

  // ALL THE PI'S PRODUCT PICTURES AS ONE ZIP, built in the browser from the
  // pictures already signed for this reader — nothing new is signed, and a
  // picture storage no longer holds is left out and counted, never faked.
  const [picturesZipBusy, setPicturesZipBusy] = useState(false)
  const [picturesZipMessage, setPicturesZipMessage] = useState<string | null>(null)
  const downloadAllPictures = async () => {
    if (picturesZipBusy) return
    const entries = productPictureZipEntries(
      piImages.viewerItems,
      new Map(piProducts.flatMap(p => (p.orderProductCode ? [[p.row, p.orderProductCode] as const] : []))),
    )
    if (entries.length === 0) return
    setPicturesZipBusy(true)
    setPicturesZipMessage(null)
    try {
      const result = await buildProductPicturesZip(entries, async url => {
        const res = await fetch(url)
        return res.ok ? new Uint8Array(await res.arrayBuffer()) : null
      })
      if (!result.bytes) {
        setPicturesZipMessage('None of the pictures could be downloaded. Refresh the page and try again.')
        return
      }
      const blob = new Blob([result.bytes as BlobPart], { type: 'application/zip' })
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href
      a.download = productPicturesZipName(order?.display_number ?? null, order?.client_name ?? null)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(href), 10_000)
      setPicturesZipMessage(result.failed > 0
        ? `Downloaded ${result.included} pictures; ${result.failed} could not be retrieved.`
        : null)
    } finally {
      setPicturesZipBusy(false)
    }
  }

  // THE ERP LINE-ITEMS SHEET (owner, 2026-10-20): the production team uploads
  // this exact workbook into their ERP. Built in the browser from the products
  // already on the page; size, material and customization share one Description.
  const [erpBusy, setErpBusy] = useState(false)
  const downloadErpSheet = async () => {
    if (erpBusy || piProducts.length === 0) return
    setErpBusy(true)
    setPicturesZipMessage(null)
    try {
      // EACH PRODUCT'S PICTURE goes over the sheet's first column (Item Type); a
      // picture that cannot be fetched is left out and counted, never faked.
      const urlByRow = erpPictureUrlsByRow(piImages.viewerItems)
      const { images, failed } = await loadErpImages(
        piProducts.map(p => urlByRow.get(p.row) ?? null),
        async url => {
          const res = await fetch(url)
          return res.ok ? new Uint8Array(await res.arrayBuffer()) : null
        },
        prepareErpImage,
      )
      if (failed > 0) setPicturesZipMessage(`The ERP sheet was downloaded; ${failed} picture${failed === 1 ? '' : 's'} could not be added.`)
      const bytes = await buildErpLineItemsWorkbook(piProducts, images)
      const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href
      a.download = erpLineItemsFileName(order?.display_number ?? null, order?.client_name ?? null)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(href), 10_000)
    } finally {
      setErpBusy(false)
    }
  }

  const viewEvidence = async (path: string) => {
    if (proofBusy) return
    setProofBusy(path)
    setApprovalError(null)
    // THE DIALOG OPENS FIRST, EMPTY, so the reader sees that their click landed
    // while the URL is being minted. It is mounted only from here, so no proof
    // on this page is signed until somebody names one.
    setEvidence({ url: null, failure: null })
    const { data, error } = await supabase
      .storage
      .from(APPROVAL_EVIDENCE_BUCKET)
      .createSignedUrl(path, ORDER_PI_WORKBOOK_URL_TTL_SECONDS)
    setProofBusy(null)
    if (error || !data?.signedUrl) {
      setEvidence({ url: null, failure: describeApprovalFailure(error) })
      return
    }
    setEvidence({ url: data.signedUrl, failure: null })
  }

  /**
   * RECORD ONE OR BOTH APPROVALS.
   *
   * THE ORDER OF OPERATIONS MATTERS. Each screenshot is uploaded to its own
   * unique key under this Order and this kind FIRST, because
   * record_order_approval_event() refuses a recorded path that names no object.
   * The RPC is then called once per changed kind; it re-derives the authority,
   * the evidence requirement and the path ownership under a row lock on the
   * Order, so nothing decided in this browser is trusted.
   *
   * A FAILURE IS NEVER DRESSED AS A SUCCESS. The dialog stays open with one
   * quiet line and the card is re-read either way, so what is on screen is what
   * the database actually holds.
   *
   * AND A FAILURE LEAVES NOTHING BEHIND. Because the upload must precede the
   * write, every refusal strands the file that was uploaded for it; each
   * iteration removes its own orphan before reporting. An event that DID record
   * keeps its screenshot — the bucket will not let that one be removed.
   */
  const recordApprovals = async (changes: ApprovalSubmission[]) => {
    if (!order || approvalBusy) return
    setApprovalBusy(true)
    setApprovalError(null)
    try {
      for (const change of changes) {
        let path: string | null = null

        // NOT APPROVED NEVER CARRIES A FILE. The dialog already sends none for
        // it, and the RPC now REFUSES a path here instead of discarding it — so
        // uploading one would be writing an object for a call that cannot
        // succeed. Stated again at the point of upload, because this is the
        // only line that creates an object.
        if (change.file && change.status !== 'not_approved') {
          path = evidenceObjectPath({
            orderId: order.id,
            kind: change.kind,
            objectId: crypto.randomUUID(),
            fileName: change.file.name,
          })
          const { error: uploadError } = await supabase.storage
            .from(APPROVAL_EVIDENCE_BUCKET)
            .upload(path, change.file, { contentType: change.file.type })
          if (uploadError) { setApprovalError(describeApprovalFailure(uploadError)); return }
        }

        const { error } = await supabase.rpc('record_order_approval_event', {
          p_order_id: order.id,
          p_approval_kind: change.kind,
          p_status: change.status,
          p_evidence_path: path,
        })
        if (error) {
          // THE ORPHAN THIS PRESS JUST MADE, AND NOTHING ELSE.
          //
          // The upload had to come first, so a refusal always leaves a file
          // behind that no event references. `path` is the key this iteration
          // generated a moment ago from a fresh uuid, so removing it cannot
          // reach anybody else's screenshot — and the bucket's DELETE policy
          // refuses any object an event has already claimed, so it cannot reach
          // a filed proof even if this code were wrong about which key it holds.
          //
          // The cleanup's own outcome is deliberately not surfaced: the refusal
          // above is what the person needs to read, and a failed tidy-up must
          // not replace it with a second, less useful message.
          if (path) {
            await supabase.storage.from(APPROVAL_EVIDENCE_BUCKET).remove([path])
          }
          setApprovalError(describeApprovalFailure(error))
          return
        }
      }
      setApprovalOpen(false)
    } finally {
      setApprovalBusy(false)
      // Either way: a refusal may still have moved something, and a success
      // certainly did. The event log alone — nothing else on the page changed.
      await reloadApprovals()
    }
  }

  // ── The image viewer ──
  //
  // The same three moves both PI screens make: remember which thumbnail opened
  // it so focus can be given back, step by index, and close by clearing it.
  const viewerItem = viewerIndex !== null ? piImages.viewerItems[viewerIndex] ?? null : null
  const viewerNavState = viewerIndex !== null
    ? viewerNav(viewerIndex, piImages.viewerItems.length)
    : null

  const openViewer = (key: string) => {
    const index = piImages.viewerItems.findIndex(item => item.key === key)
    if (index < 0) return
    viewerOpenedFrom.current = key
    setViewerIndex(index)
  }

  const closeViewer = () => {
    setViewerIndex(null)
    const key = viewerOpenedFrom.current
    viewerOpenedFrom.current = null
    if (key !== null) thumbnailRefs.current.get(key)?.focus()
  }

  const stepViewer = (index: number | null) => {
    if (index === null) return
    setViewerIndex(index)
    viewerOpenedFrom.current = piImages.viewerItems[index]?.key ?? viewerOpenedFrom.current
  }

  const labelled = noteLabeller(piProducts, piImages.viewerItems, pictureNotes)
  const viewerSiblings = viewerItem ? piImages.viewerItems.filter(item => item.row === viewerItem.row) : undefined

  const thumbnailFor = (key: string, url: string | undefined): PiThumbnailProps => ({
    url,
    label: piImages.viewerItems.find(item => item.key === key)?.label,
    onOpen: () => openViewer(key),
    buttonRef: (el: HTMLButtonElement | null) => { thumbnailRefs.current.set(key, el) },
  })

  const representativeThumbnail = (row: number) =>
    thumbnailFor(`representative-${row}`, piImages.representativeByRow.get(row))

  const customizationThumbnails = (row: number) =>
    (piImages.customizationByRow.get(row) ?? []).map((url, index) => {
      const key = `customization-${row}-${index}`
      return { key, props: thumbnailFor(key, url) }
    })

  const canCleanUp = cleanupEnabled && !!order?.is_test_data

  // Which amendment door this reader gets. Both are re-decided by the database
  // (assert_order_amender / the INSERT policy); these only choose the button.
  // View As never lends authority, so an admin previewing someone else's view
  // does not keep the direct door — same rule the cleanup button already uses.
  const actingAsAdmin = profile?.role === 'admin' && !viewAsUserId
  // orders.manage opens the same direct door. Resolved for the SIGNED-IN
  // user and suppressed under View As for exactly the reason above: viewing
  // as someone else must not lend them your authority.
  const mayManageOrders = ordersCaps.canManageOrders && !viewAsUserId
  // THE FLOW'S ADMIN DECISIONS FOLLOW CONTROL CENTER, NOT users.role
  // (20270120000000). Approving, rejecting or re-approving a revised PI and the
  // admin decision on documents ask orders.approve_order; production below the
  // 40% advance asks orders.approve_advance_exception — the same actions the
  // RPCs now require. Never under View As.
  const mayDecidePiAsAdmin = ordersCaps.canApproveOrderSubmission && !viewAsUserId
  const mayApproveBelowAdvance = ordersCaps.canApproveAdvanceException && !viewAsUserId
  const canAmend   = order ? canAmendOrderDirectly(actingAsAdmin ? profile : { role: 'member' }, order, mayManageOrders) : false
  const canRequest = order ? canRequestOrderChange(actingAsAdmin ? profile : { role: 'member' }, order, mayManageOrders) : false

  const myPendingEdit = !!(order && profile) &&
    hasPendingChangeRequest(changeRequests, order.id, profile.id, 'edit')
  const myPendingCancel = !!(order && profile) &&
    hasPendingChangeRequest(changeRequests, order.id, profile.id, 'cancel')

  const pendingRequests = changeRequests.filter(r => r.status === 'pending')

  /**
   * THE PI HISTORY AND WHO MAY MOVE IT (20261119000000).
   *
   * Proposing: the PI's owner or an admin holding orders.create — the same
   * people who could upload the PI in the first place. Deciding: an active
   * admin, matching the deployed rule for moving a submitted PI's figures. Both
   * are re-derived by the database; both are suppressed under View As.
   */
  const piHistory = useMemo(
    () => describePiVersionHistory(piVersions, piNames, iso => (iso ? fmtDateTime(iso) : '—')),
    [piVersions, piNames],
  )
  // THE PI'S OWNER, as this page can know it: approve_order_submission() writes
  // the PI's submitter into orders.requested_by. The RPC re-derives the full
  // rule (creator OR submitter OR admin) under a row lock; this only decides
  // whether the control is drawn.
  const mayProposeRevision = !!order && canProposePiRevision(
    { viewerId: viewAsUserId ? null : (profile?.id ?? null), isAdmin: actingAsAdmin, canCreate: ordersCaps.canCreateOrder && !viewAsUserId },
    {
      orderStatus: order.status,
      createdBy: null,
      submittedBy: order.requested_by,
      hasCurrentVersion: piHistory.current !== null,
      hasPendingRevision: piHistory.pending !== null,
    },
  )
  const mayDecideRevision = canDecidePiRevision({ isAdmin: mayDecidePiAsAdmin })
  // THE REVIEWER'S CONTROL, for the one person a staged revision is addressed
  // to (never under View As). decide_order_pi_revision_operations() re-derives
  // it under row locks — and refuses an acceptance the Order is not amended for.
  const mayReviewRevision = canDecideRevisionOperations(piHistory.pending, viewAsUserId ? null : (profile?.id ?? null), !!viewAsUserId)
  const openRevisionReview = async () => {
    const v = piHistory.pending
    if (!v) return
    setRevOpsError(null)
    setRevOpsDiff(null)
    setRevOpsOpen(true)
    const { data, error } = await supabase.rpc('order_pi_revision_differences', { p_version_id: v.id })
    setRevOpsDiff(error || !data ? 'unavailable' : (data as RevisionDifferences))
  }
  const decideRevisionOperations = async (decision: 'accepted' | 'rejected', reason: string | null) => {
    const v = piHistory.pending
    if (!v || revOpsBusy) return
    setRevOpsBusy(true)
    setRevOpsError(null)
    try {
      const { error } = await supabase.rpc('decide_order_pi_revision_operations', {
        p_version_id: v.id, p_decision: decision, p_reason: reason,
      })
      if (error) { setRevOpsError(describeRevisionOperationsFailure(error)); return }
      setRevOpsOpen(false)
      // Accepting moves the version in force, the lines, pictures, codes, the
      // handoff and the alignment; rejecting moves one version row. The whole
      // Order is re-read either way, and the documents with it.
      await Promise.all([loadOrder(), docSubs.reload()])
    } finally {
      setRevOpsBusy(false)
    }
  }

  // THE RECOVERY (20270113000000 §6b): the admin who approved the proposal is
  // no longer active, so it cannot be accepted until an active admin
  // re-approves it. reapprove_order_pi_revision() re-derives all of it.
  const revisionApproverInactive = !!piHistory.pending?.decidedById
    && piHistory.pending.status === 'admin_approved' && piInactive.has(piHistory.pending.decidedById)
  const mayReapproveRevision = canReapproveRevision(piHistory.pending, {
    isAdmin: mayDecidePiAsAdmin, viewingAs: !!viewAsUserId, inactiveUserIds: piInactive,
  })
  const reapproveRevision = async () => {
    const v = piHistory.pending
    if (!v || reapproveBusy) return
    setReapproveBusy(true)
    setReapproveError(null)
    try {
      const { error } = await supabase.rpc('reapprove_order_pi_revision', { p_version_id: v.id })
      if (error) { setReapproveError(describeRevisionOperationsFailure(error)); return }
      setReapproveConfirming(false)
      await loadOrder()
    } finally {
      setReapproveBusy(false)
    }
  }

  /** Production alignment, and whether this reader may move it. */
  const mayAlignProduction = canAlignProduction(ordersCaps, Boolean(viewAsUserId))
  const production = order ? describeProductionAlignment({
    alignment: order.production_alignment,
    alignedByName: order.production_aligned_by_name ?? null,
    alignedAt: order.production_aligned_at ? fmtDateTime(order.production_aligned_at) : null,
    note: order.production_alignment_note ?? null,
    orderStatus: order.status,
    canAlign: mayAlignProduction,
  }) : null

  /**
   * THE PI-TO-OPERATIONS HANDOFF for the version in force (20261229000000),
   * and the superseded ones behind it. Who may DECIDE is drawn from the row's
   * own assigned_to against this reader — never from being an admin, and never
   * under View As; the RPC re-derives it under a lock.
   */
  const operationsSplit = useMemo(() => splitOperationsHandoffs(handoffs), [handoffs])
  const operationsView = order ? describeOperationsHandoff({
    live: operationsSplit.live,
    hasSourcePi: !!order.source_order_submission_id,
    namesById: piNames,
    formatWhen: iso => (iso ? fmtDateTime(iso) : '—'),
    viewerId: viewAsUserId ? null : (profile?.id ?? null),
    viewingAs: !!viewAsUserId,
    orderStatus: order.status,
    // The answer to Operations' objection, from the history already loaded.
    answer: operationsSplit.live ? latestHandoffAnswer(activity, operationsSplit.live.id) : null,
    productionAligned: order.production_alignment === 'aligned',
    productionAlignedAt: order.production_aligned_at ?? null,
    // WHY the version in force was revised: the approved version's own
    // revision_reason, from the same rows the PI history reads.
    revisionReason: piHistory.current?.revisionReason ?? null,
    // WHO PUT A HELD ORDER BACK (review W1): the newest re-alignment on the
    // Order's history, so the alignment line names them, not only the acceptance.
    realignment: latestRealignment(activity, operationsSplit.live?.pi_version_id ?? null),
    // A held Order whose advance is covered again is only waiting to be aligned
    // again; its line must not still say "below 40%" (review N1).
    holdCovered: advanceHoldCovered(advance),
  }) : null

  /**
   * THE WHOLE CHRONOLOGY: the Order's own trail and the source PI's, merged.
   * The page keeps its own words for the Order events it already labelled;
   * everything else is named by the two shared modules.
   */
  // MERGED AND SORTED ONCE PER LOAD, not once per render. Opening the image
  // viewer, expanding the trail or opening a menu re-renders this component;
  // without these the whole chronology was rebuilt and re-sorted for a state
  // change that touched none of it. Each depends only on data a loader
  // replaces wholesale, so the memo can never hold a half-updated answer.
  const history = useMemo(
    () => mergeOrderHistory({
      orderRows: activity,
      orderLabel: eventType => EVENT_TYPE_LABEL[eventType] ?? null,
      orderDetail: row => activityDescription(row) || null,
      piRows: piActivity,
      namesById: piNames,
      formatWhen: iso => (iso ? fmtDateTime(iso) : '—'),
    }),
    [activity, piActivity, piNames],
  )
  const orderEntryById = useMemo(
    () => new Map(activity.map(entry => [entry.id, entry])),
    [activity],
  )

  const amendableOrder = order && {
    id: order.id,
    display_number: order.display_number,
    status: order.status,
    client_name: order.client_name,
    total_value: order.total_value,
    total_product_value: order.total_product_value,
    confirm_date: order.confirm_date,
    due_date: order.due_date,
    lead_source: order.lead_source,
    notes: order.notes,
  }

  /**
   * A dialog wrote something. Close everything, re-read, and — when the write
   * was one the people on this Order should hear about — announce it.
   *
   * THE EVENT IS THE CALLER'S, because only the caller knows which dialog it
   * was. `null` means nothing is announced: RequestOrderChangeModal RAISES a
   * request rather than changing the Order, so there is no change yet to tell
   * anybody about, and the decision on it comes back through this same handler
   * as an amendment or a cancellation.
   *
   * FIRE AND FORGET, AFTER THE FACT. The write has already committed; the route
   * finds the audit row it wrote and words the notification from that. If the
   * write was refused there is no audit row, so nothing is sent.
   */
  const afterChange = (event: OrderUpdateEvent | null = null) => {
    setAmendOpen(false); setRequestOpen(false); setCancelOpen(false); setReviewing(null)
    if (event && order) void notifyOrderUpdate({ orderId: order.id, event })
    loadOrder()
  }

  // ── THE SHELL, before the Order row has landed ──
  //
  // Not the 100vh spinner: the Orders sidebar and header are already up, and a
  // full-screen spinner inside them reads as "leaving the page". This is the
  // workspace in the shape of what is about to appear, so nothing jumps.
  if (pageLoading) {
    return (
      <OrdersLayout profile={profile} title="Confirmed Order" onSignOut={handleSignOut} showRefresh={false}>
        <OrderDetailSkeleton />
      </OrdersLayout>
    )
  }

  if (notFound || !order) {
    return (
      <OrdersLayout profile={profile} title="Order Not Found" onSignOut={handleSignOut}>
        <div style={{ padding: '40px', textAlign: 'center', color: colors.muted, fontSize: '14px' }}>
          This order does not exist or you don&apos;t have access to it.
        </div>
      </OrdersLayout>
    )
  }

  // THE ORDER'S FINANCE POSITION, computed in exact decimal from the `numeric`
  // strings the two anchored reads returned — see orderFinancePosition.ts.
  //
  // Every figure below used to be a float sum done here, and three of them were
  // wrong in ways a reader could see: verified money was labelled "Received" so
  // unverified money did not exist on this screen, the Amount column printed a
  // split payment's whole ledger amount beside a tile counting only this Order's
  // share, and the arithmetic itself could disagree with the same money summed
  // in `numeric` on the PI. Nothing on this screen adds money any more.
  //
  // DELIBERATELY NOT MEMOISED. It sits after the early returns, where a hook
  // may not go, and hoisting it to memoise a few decimal additions would move
  // the one expression two Finance tests pin as proof that this screen adds no
  // money of its own. The guarantee is worth more than the microseconds.
  const finance = buildOrderFinancePosition(payments, order.total_value, order.total_before_gst)

  const isOverdue = order.due_date &&
    !['dispatched', 'cancelled'].includes(order.status) &&
    new Date(order.due_date) < new Date()

  // THE ORDER NUMBER AS EVERY ORDERS SCREEN SHOWS IT: the stored four-digit
  // display_number (0526). Product codes (526-BE001) keep their own format.
  const shownOrderNumber = displayOrderNumber(order.display_number)

  // ── What this screen says, decided once ──
  //
  // Three readings of the same state, each by orderWorkspace.ts: the six facts
  // the Order Summary states, what needs attention, and which control is
  // primary. Nothing here is a new rule, and nothing here grants: the controls
  // it arranges are exactly the ones the capabilities above allow.
  const productionAligned = production?.value === 'aligned'
  const statusTone: WorkspaceTone = STATUS_TONE[order.status] ?? 'neutral'
  const leadSource = leadSourceLabel(order.lead_source)

  /**
   * WHEN THE PI BEHIND THIS ORDER WAS UPLOADED.
   *
   * order_pi_versions' APPROVED row, which is V1 for an Order that has never
   * been revised and the revision's own row once one has been approved — so it
   * follows the latest approved PI by construction and needs no rule here.
   *
   * IT IS NOT A SUBSTITUTE FOR ANYTHING. An Order whose versions have not been
   * read yet, or which never came from a PI, has no upload date, and the panel
   * says so rather than printing the Order's creation date in its place.
   */
  const piUploadedAt = piHistory.current?.uploadedAt ?? null

  /**
   * WHERE THE CLIENT IS — the approved PI's own `client_city`, resolved by the
   * shared client builder and labelled `Location` wherever this product shows
   * it. NEVER assembled out of the billing or shipping address: those name a
   * destination for an invoice or a truck, which is a different question.
   */
  const clientLocation = piHandoff.kind === 'ready' ? piHandoff.client.city : null

  // THE PI'S MEANING OF "PRODUCT VALUE" — after the discount — wherever the
  // Order still carries its PI's figure. Nothing stored is changed or computed.
  const productValue = orderProductValue({
    stored: order.total_product_value === null ? null : Number(order.total_product_value),
    pi: piHandoff.kind === 'ready' ? piProduct : null,
  })

  const summaryFields = orderSummaryFields({
    clientName: order.client_name,
    location: clientLocation,
    confirmDate: order.confirm_date ? fmtDate(order.confirm_date) : null,
    uploadDate: piUploadedAt,
    dueDate: order.due_date ? fmtDate(order.due_date) : null,
    isOverdue: !!isOverdue,
    totalProductValue: productValue.amount === null ? null : fmtAmount(productValue.amount),
    totalProductValueDetail: productValue.detail,
  })

  // ── THE ONE COMMERCIAL PRESENTATION ──
  //
  // The approved PI's own rows where there is a PI, and the Order's two stored
  // totals where there is not. Every amount is a string somebody else already
  // formatted; orderCommercial only roles and signs them. The net is the one
  // derived figure on the page and is a subtraction of the two stored columns.
  // AN AMENDED ORDER (amend_order, an approved change request) carries a value
  // of its own that the PI's total no longer states; the breakdown then names
  // the two apart rather than captioning both "Order value".
  const orderValueAmended = piHandoff.kind === 'ready' && order.total_value != null && piGrandTotal != null
    && Number(order.total_value) !== piGrandTotal
  const commercialLinesBase = piHandoff.kind === 'ready'
    ? orderCommercialLines(piHandoff.commercialRows, orderValueAmended ? { orderValue: formatInr(Number(order.total_value)) } : null)
    : orderStoredCommercialLines({
        productValue: fmtAmount(order.total_product_value),
        orderValue: fmtAmount(order.total_value),
      })

  // WHO PROVIDES THE FABRIC, said once under the fabric cost, in the PI's own sentence
  // (and only when the PI answered boe or client — no answer says nothing).
  const fabricStatement = piTerms.fabric === 'boe' || piTerms.fabric === 'client'
    ? fabricResponsibilityStatement(piTerms.fabric)
    : null
  const commercialLines = commercialLinesBase.map(line =>
    line.key === 'fabric' && fabricStatement ? { ...line, note: fabricStatement } : line)

  /**
   * THE THREE THAT ARE NOT THE HEADLINE.
   *
   * The salesperson, the lead source and the production state, each from the
   * column and the helper it has always come from — orders.assigned_to's name,
   * leadSourceLabel over orders.lead_source, and describeProductionAlignment
   * over the four production columns. Not one of them is resolved differently
   * because it moved: this is the same input the identity band was handed.
   *
   * NOT IN THE SUMMARY PANEL, and NOT INVISIBLE EITHER. The attention strip
   * raises a gap in all three, and a reader told "Production not aligned" must
   * be able to find the field that says so.
   */
  /**
   * THE PI IN FORCE, AND THE WHOLE TRAIL BEHIND IT.
   *
   * Both read piHistory, which is describePiVersionHistory's answer over the
   * rows public.order_pi_versions returned under this reader's own RLS. The
   * card states the APPROVED version and the modal states every one; neither
   * re-derives which is current, so they cannot disagree.
   */
  const mainPi: MainPiCard = piVersionsRead ? mainPiCard(piHistory) : { kind: 'loading', message: MAIN_PI_LOADING }
  const piTimeline = piVersionTimeline(piHistory)

  /**
   * PI HISTORY AND EDIT PI (20270115000000) — the rule the standalone PI
   * versions strip used, unchanged: offered once the PI's own read is in, Edit
   * PI to the PI's owner holding orders.create or an admin, never under View
   * As and never on a cancelled Order. The database re-checks every write.
   */
  // Not gated on handoffReady (products and pictures): the versions and the
  // edit rule need neither, and the link should arrive with the Main PI row.
  const piVersionsSource = order.source_order_submission_id ?? null
  const mayEditPi = !viewAsUserId && order.status !== 'cancelled'
    && (actingAsAdmin || (ordersCaps.canCreateOrder && !!profile?.id && order.requested_by === profile.id))
  const piRevisionOpen = piVersions.some(v => isOpenRevision(v.status))
  // EDIT PI, IN THE PAGE HEADER beside the Order's other record actions
  // (owner, 2026-10-19 — it had moved onto the Main PI row). The same handler,
  // gate and blocked state: it opens the full-page editor, an edit becomes a
  // pending version, and while a revision waits for a decision it is shown
  // disabled with the reason, so an unavailable action never looks available.
  // An in-app revision that still waits for the approver can be added to
  // (20271088000000): the same page opens on its changes.
  const addToVersion = piHistory.pending?.status === 'pending' && piHistory.pending.editedInApp ? piHistory.pending.versionNumber : null
  const editPiAction = piVersionsSource && mayEditPi ? {
    onEdit: () => { setPiNotice(null); router.push(editPiPageHref(order.id)) },
    label: addToVersion !== null ? ADD_CHANGES_LABEL(addToVersion) : 'Edit PI',
    blockedNote: piRevisionOpen && addToVersion === null ? EDIT_PI_BLOCKED_NOTE : null,
  } : null

  /**
   * WHAT THE ADVANCE COMES TO, and whether it reads Risky or Safe.
   *
   * `finance` is buildOrderFinancePosition's, unchanged, and its
   * verifiedPercent is already verified-and-allocated over the final Order
   * Value. Nothing here recomputes it — see orderAdvance.ts for why, and for
   * why this label is an indicator rather than the confirmation gate.
   */
  /* ADVANCE RECEIVED HAD A CARD HERE AND IT WAS A SECOND STATEMENT OF THE
     PAYMENT SECTION'S OWN FIGURES — the verified share of the Order value, over
     the Order value, both of which the section below the products states with
     the rest of the position. The card is gone; orderAdvance.ts, its
     classification rule and its tests are untouched and unreferenced by this
     screen, which is the honest state of a display that was removed rather than
     a rule that changed. */

  /** Where fabric and finish stand: the newest event of each kind. */
  const approvalView = approvalStanding({
    events: approvals,
    formatWhen: fmtDateTime,
    readOnlyNote: viewAsUserId ? FABRIC_FINISH_VIEW_AS_NOTE : undefined,
  })

  /**
   * THE TWO NEW CURRENT STATUS CARDS, from answers this page already had.
   *
   * `approvalView` is the very standing the Fabric & Finish card draws, and
   * `production` is describeProductionAlignment's — both reused rather than
   * re-derived, so the summary above the product list and the detail below it
   * cannot report different states of the same record. The image counts are
   * the stored rows of the approved PI, and the stage is the Order's own
   * status through the page's own label map.
   */
  /**
   * THE DESIGN-FILE SUBSECTION, in four states and no fifth (PR #195): loading
   * is not "none", a refused read is not "none", and an empty read says so in
   * its own words.
   *
   * IT NO LONGER RESTATES THE APPROVALS. Fabric and finish are drawn once, by
   * the card beside this box, with everything this summary had to leave out.
   */

  /**
   * THE CLIENT'S OWN PURCHASE ORDER.
   *
   * There is nowhere to keep one yet — see orderDocumentsPanel.ts for the audit
   * — so the slot states the absence and offers no control. Nothing is stored
   * as a mis-typed design file and no local state pretends otherwise.
   */
  const clientPo = clientPoDocument()

  /**
   * WHO ACTS ON A DOCUMENT SUBMISSION, for drawing controls only. Submitting:
   * an admin, or the Order's requester or salesperson holding orders.create —
   * can_submit_order_document() re-derives it (plus the source PI's owners).
   * Deciding: submissionActions() by stage; the RPCs re-check under locks.
   */
  const docMe = viewAsUserId ? null : (profile?.id ?? null)
  const docViewer: DocumentViewer = {
    viewerId: docMe,
    isAdmin: mayDecidePiAsAdmin,
    canSubmit: !!docMe && order.status !== 'cancelled'
      && (actingAsAdmin || (ordersCaps.canCreateOrder && (order.requested_by === docMe || order.assigned_to === docMe))),
    viewingAs: !!viewAsUserId,
  }
  const docWhen = (iso: string | null) => (iso ? fmtDateTime(iso) : '—')
  const openDocFile = (f: Parameters<typeof docSubs.openFile>[0]) => {
    setDocError(null)
    void docSubs.openFile(f).then(e => { if (e) setDocError(e) })
  }
  const downloadDocFile = (f: Parameters<typeof docSubs.openFile>[0]) => {
    setDocError(null)
    void docSubs.openFile(f, true).then(e => { if (e) setDocError(e) })
  }
  const docNameOf = (uid: string | null) => (uid ? docSubs.names.get(uid) ?? null : null)
  // WHAT IS CURRENT, per category — accepted submissions only — and WHAT IS
  // CHANGING, each submission once. Both are the lib's answers; the card draws.
  const docSupporting = {
    design: supportingRow(docSubs, 'design_files', absenceLine(docSubs.absence, 'design_files', docNameOf, docWhen)),
    clientPo: supportingRow(docSubs, 'client_po', absenceLine(docSubs.absence, 'client_po', docNameOf, docWhen)),
    formatWhen: docWhen,
  }
  const docChanges = docSubs.state === 'ready' ? documentChanges(docSubs.rows, docViewer, docNameOf, docWhen) : []

  /**
   * ONE "UPDATE DOCUMENTS" CONTROL instead of an upload button per row: New PI
   * (the existing revised-PI door), Design Files and Client PO (the submission
   * dialog). Each is offered on exactly the rule its own button was drawn on; a
   * category with a submission already under review is listed, disabled, with
   * the reason. Nothing is offered to a reader who may do none of the three.
   */
  type DocUpdateKey = 'pi' | DocumentCategory
  const docUpdateItems: MoreActionItem<DocUpdateKey>[] = []
  // A NEW PI IS PROPOSED FROM Edit PI ONLY (owner, 2026-10-26): it is no longer offered here.
  // Design Files and Client PO stay, because Edit PI does not carry them.
  for (const category of ['design_files', 'client_po'] as const) {
    const upload = uploadAvailability(category, docSubs, docViewer)
    if (!upload.offered) continue
    docUpdateItems.push({
      key: category,
      label: `${category === 'design_files' ? UPLOAD_DESIGN_FILES_LABEL : UPLOAD_CLIENT_PO_LABEL}${upload.blockedReason ? ' — change under review' : ''}`,
      disabled: upload.blockedReason !== null,
      title: upload.blockedReason ?? undefined,
    })
  }
  const runDocUpdate = (key: DocUpdateKey) => {
    if (key === 'pi') { setRevisionError(null); setRevisionDialog({ kind: 'propose' }); return }
    setDocUpload({ category: key, resubmission: null })
  }
  const pendingUploadKey: DocUpdateKey | null = pendingUpload === 'pi'
    ? (docUpdateItems.some(i => i.key === 'pi') ? 'pi' : null)
    : pendingUpload === 'documents'
      ? (docUpdateItems.find(i => i.key !== 'pi' && !i.disabled)?.key ?? null)
      : null
  const pendingUploadSettled = pendingUpload !== null && docSubs.state !== 'loading'
  // The files sent with the PI that the operations decision will accept too.
  const initialDocumentsAwaiting = (() => {
    const names = docSubs.rows
      .filter(r => r.stage === 'initial' && r.status === 'awaiting_operations')
      .flatMap(r => (r.files ?? []).map(f => `${f.file_name} (${f.category === 'client_po' ? 'Client PO' : 'Design File'})`))
    return names.length > 0 ? names.join(', ') : null
  })()
  const mainPiOperations = operationsView?.kind === 'recorded'
    ? {
        label: operationsView.status === 'awaiting' ? 'Waiting for Operations' : operationsView.statusLabel,
        tone: operationsView.tone,
        // While Operations has it, the pill says "Waiting for Operations" and
        // the reviewer's name is not repeated (owner, 2026-10-19). Only a
        // problem is said: nobody assigned, or the reviewer can no longer act.
        line: operationsView.status === 'awaiting'
          ? (operationsView.unassigned ? operationsView.reviewerLine : null)
          : null,
        // WHY OPERATIONS COULD NOT ACCEPT is said ONCE, in the notification at
        // the top of the page (owner, 2026-10-27) — not on the Documents card.
        flagged: operationsView.status === 'clarification_needed',
      }
    : null
  const operationsClarificationLine = operationsView?.kind === 'recorded'
    && operationsView.status === 'clarification_needed' && operationsView.decision
    ? clarificationLine(operationsView.versionLabel, operationsView.decision)
    : operationsView?.kind === 'recorded' && operationsView.status === 'awaiting' && operationsView.response
      ? `${operationsView.response.by ?? 'The PI owner'} responded${operationsView.response.at ? ` on ${operationsView.response.at}` : ''}: “${operationsView.response.text}”`
      : null
  // THE APPROVER'S COMMENT TO THE SALESPERSON (20270619000000), from the history already loaded.
  const operationsSent = operationsSplit.live ? latestSentToSales(activity, operationsSplit.live.id) : null
  const operationsSentLine = sentBackLine(operationsSent, iso => (iso ? fmtDateTime(iso) : '—'), order.assigned_to_name ?? null)
  // THE REVIEW CHAIN (20270718000000): who holds the version, derived from the history already loaded by the
  // same rule the database applies to chain_holder. Operations and Sales hand it only to the approver.
  const chainHolder = chainHolderOf({ live: operationsSplit.live, history: activity })
  const chainRound = chainRoundOf(activity, operationsSplit.live?.id ?? null)
  const operationsForwarded = operationsSplit.live ? latestReturnedToOperations(activity, operationsSplit.live.id) : null
  const reviewThread = buildReviewThread(activity)
  // RETURNED TO SALES (owner, 2026-11-12): while Sales holds the version — until they reply, Operations flags
  // it again, the approver passes it on, or an approved revision replaces it.
  const salesReturn = salesReturnStage({
    live: operationsSplit.live,
    holder: chainHolder,
    pendingRevision: piHistory.pending !== null,
  })
  // THE SALESPERSON'S REPLY, waiting on the approver: still flagged, held by the approver, answered after the
  // objection. A reply changes nothing in the PI, and the approver is told so.
  const operationsReply = chainHolder === 'coordinator' && operationsView?.kind === 'recorded'
    && operationsView.status === 'clarification_needed' ? operationsView.response : null
  // The box under the strip's text: the approver's comment while Sales holds it, the reply while the approver
  // does, the approver's note once it is passed on; else the earlier send-back line.
  const operationsChainBox = chainHolder === 'coordinator' && operationsReply
    ? {
        head: `${operationsReply.by ?? 'The salesperson'} replied${operationsReply.at ? ` · ${operationsReply.at}` : ''}${
          piHistory.pending ? '' : ` · PI unchanged: still V${operationsSplit.live?.version_number ?? ''}`}`,
        comment: operationsReply.text,
      }
    : chainHolder === 'operations' && operationsForwarded?.note
      ? {
          head: `${operationsForwarded.by ?? 'The approver'} passed it to Operations · ${fmtDateTime(operationsForwarded.atIso)}`,
          comment: operationsForwarded.note,
        }
      : operationsSentLine
  /**
   * WHETHER TO DRAW THE UPDATE CONTROL.
   *
   * The assigned salesperson matched BY USER ID, an active admin or an active
   * manager, and never under View As. can_record_order_approval() asks exactly
   * the same question of public.users.role and orders.assigned_to when the RPC
   * lands, so hiding the button is a courtesy and the refusal is the database's.
   */
  const mayRecordApproval = canRecordApproval({
    viewerId: viewAsUserId ? null : (profile?.id ?? null),
    role: profile?.role ?? null,
    assignedTo: order.assigned_to,
    viewingAs: !!viewAsUserId,
  })

  // THE SAMPLE CHOICE ON THE ORDER (20270320000000): the Order's own once made,
  // else the PI's. Changed by the same people as Fabric & Finish (the RPC
  // re-derives it with can_record_order_approval), never on a cancelled Order.
  const sampleType = effectiveSampleType({
    orderSampleType: order.sample_type,
    orderSampleTypeSetAt: order.sample_type_set_at,
    piSampleType: piSample?.sampleType,
    piAdvanceReasonCode: piSample?.reason,
  })
  const changeSampleType = async (next: SampleType | null) => {
    if (sampleSaving) return
    setSampleSaving(true)
    setSampleError(null)
    const { data, error } = await supabase.rpc(ORDER_SAMPLE_TYPE_RPC, { p_order_id: order.id, p_sample_type: next })
    setSampleSaving(false)
    if (error) { setSampleError(describeSampleTypeFailure(error)); return }
    const saved = readSampleType((data as { sample_type?: unknown } | null)?.sample_type ?? next)
    setOrder(o => o ? { ...o, sample_type: saved, sample_type_set_at: new Date().toISOString() } : o)
    reloadActivity()
  }

  /**
   * MAY THIS READER RECORD A PAYMENT AGAINST THIS ORDER?
   *
   * finance.allocate with Finance module entry — the same capability the
   * Received Payments page draws its own Record Payment button on and the same
   * one record_payment_with_allocations() requires — and not a cancelled Order,
   * which that RPC refuses outright. Both conditions are stated once, in
   * crossModuleLinks, so the two modules cannot answer differently.
   *
   * IT GRANTS NOTHING. The RPC re-derives the actor and the permission.
   */
  const mayRecordPayment = canRecordPaymentAgainstOrder({
    canAllocatePayment: financeCaps.canAllocatePayment,
    orderStatus: order.status,
  })
  const mayFindBankMoney = !viewAsUserId && canFindBankMoneyForOrder({
    canAllocatePayment: financeCaps.canAllocatePayment,
    orderStatus: order.status,
    viewerId: profile?.id ?? null,
    sourcePiPeople,
  })

  // THE PRODUCTION ROW SAYS WHICH VERSION. On an Order with a handoff the
  // alignment follows the acceptance of the version in force, so the badge
  // names that version and the acceptance behind it (or what is awaited); the
  // four columns themselves are unchanged and still read from the row.
  const handoffAlignment = operationsView?.kind === 'recorded' ? operationsView.alignment : null
  const recordFacts = orderRecordFacts({
    status: order.status,
    salespersonName: order.assigned_to_name ?? null,
    leadSource,
    productionAligned,
    productionLabel: handoffAlignment?.label ?? production?.label ?? '—',
    // THE SUMMARY SAYS WHERE PRODUCTION STANDS NOW; who accepted which version
    // and every re-alignment are in Activity and the Main PI row.
    productionLine: salesReturn ? SALES_RETURN_SUMMARY[salesReturn] : handoffAlignment ? handoffAlignment.summary : (production?.line ?? null),
  })

  /**
   * THE HEADER, AS THREE GROUPS — composed, not resolved.
   *
   * orderSummaryFields built the six above and orderRecordFacts built the
   * three; this only says which group each belongs to and hands the client
   * contact in beside them. Every value, label, tone and absent-wording is the
   * one those two builders already decided.
   *
   * THE THREE OPERATIONAL FACTS MOVED UP HERE FROM Record information, which
   * sat below the payment section and is gone. They are the same facts from the
   * same columns; only where they are drawn changed.
   */
  // The upload and approval moments for the dates timeline, BOTH from the FIRST PI
  // version: the version in force may be a later revision, uploaded after the first
  // approval, and mixing the two put "approved" before "uploaded".
  const firstApprovalEventAt = [...history].reverse().find(e => e.label === 'PI approved')?.createdAtIso ?? null
  const { uploadedAt: piFirstUploadedAtIso, approvedAt: piApprovedAtIso } = firstPiMilestones(piVersions, firstApprovalEventAt)
  const datesTimeline = orderDatesTimeline({
    confirmDate: order.confirm_date,
    uploadedAt: piFirstUploadedAtIso,
    dueDate: order.due_date,
  })

  const summaryView = orderSummaryView({
    fields: summaryFields,
    facts: recordFacts,
    clientContact: piHandoff.kind === 'ready' ? clientContactText(piHandoff.client) : null,
    productionAligned,
    productionHeld: !!handoffAlignment?.held,
  })

  // An accepted version whose Order was put on hold (its advance fell below
  // 40%, 20270116000000) is aligned again from here by whoever is the
  // operations reviewer NOW — or, when no reviewer can act, recovered by an
  // administrator with a reason (review R1). Never under View As.
  const realignBy = viewAsUserId ? null : (advance?.realign ?? null)
  const operationsRealignOffered = !!advance?.hold && operationsView?.kind === 'recorded'
    && operationsView.status === 'accepted' && !!realignBy?.by_viewer
  const operationsRecoverOffered = !!advance?.hold && operationsView?.kind === 'recorded'
    && operationsView.status === 'accepted' && !!realignBy?.recover_by_viewer

  const attention = orderAttentionItems({
    status: order.status,
    productionAligned,
    hasSalesperson: !!order.assigned_to,
    hasDueDate: !!order.due_date,
    hasLeadSource: !!leadSource,
    isOverdue: !!isOverdue,
    // Money is only known once its read has landed; until then it is not
    // "fine", it is unknown, and the bar says nothing.
    awaitingVerificationCount: recordsReady ? finance.counts.awaiting : 0,
    pendingChangeRequests: pendingRequests.length,
    pendingPiRevision: piHistory.pending !== null,
    // The operations handoff for the version in force, while it is undecided
    // or flagged: one item, with who shared it and when (owner, 14 Dec 2026).
    operationsReview: operationsView?.kind === 'recorded' && operationsView.status !== 'accepted'
      ? {
          versionNumber: operationsView.versionNumber, status: operationsView.status, unassigned: operationsView.unassigned,
          reasonLine: operationsClarificationLine,
          sentBack: operationsChainBox,
          returned: salesReturn,
          replied: !!operationsReply,
          round: chainRound,
          sharedLine: operationsView.sharedLine,
        }
      : null,
    // THE DOCUMENT STATES ARE NOT RAISED HERE ANY MORE. The Documents section
    // and the Generate control left this page, so a reader told that documents
    // had failed or were out of date would have nothing on this screen to do
    // about it. The rules still support both keys, and the register, its route
    // and its RLS are untouched — only this page stops asking.
    documentsFailed: false,
    documentsOutdated: false,
    advanceBelowLabel: advanceAttentionLabel(advance),
    advanceRealignLabel: advanceRealignLabel(advance, operationsRealignOffered ? 'realign' : operationsRecoverOffered ? 'recover' : null),
    advanceBelowParts: advanceAttentionParts(advance),
    advanceRealignParts: advanceRealignParts(advance, operationsRealignOffered ? 'realign' : operationsRecoverOffered ? 'recover' : null),
  })

  // THE REVIEWER'S DECISION RIDES ON THE STRIP'S OWN ITEM: offered while the
  // strip names the review, and only to whom view.actions offers it.
  const operationsReviewOpen = attention.some(item => item.key === 'operations_review')
  // RETURNED TO SALES LOCKS OPERATIONS' DECISION (owner, 2026-11-12): the reviewer gets a note instead of
  // Accept / Cannot accept / Flag lines until the return ends (a revised PI approved, or an answer). Screen only;
  // decide_order_operations_handoff() itself is unchanged.
  const operationsLockedForSales = operationsReviewOpen && !!salesReturn && operationsView?.kind === 'recorded'
    && (operationsView.actions.accept || operationsView.actions.cannotAccept)
  const operationsDecisionOffered = (operationsReviewOpen && operationsView?.kind === 'recorded' && !salesReturn
    && (operationsView.actions.accept || operationsView.actions.cannotAccept)) || operationsRealignOffered || operationsRecoverOffered
  // THE OWNER'S (OR AN ADMINISTRATOR'S) ANSWER to a flagged version, on the same
  // notification: remarks only, same PI version, back to the reviewer.
  const respondOffered = operationsReviewOpen && canRespondToHandoff({
    handoff: splitOperationsHandoffs(handoffs).live,
    holder: chainHolder,
    orderStatus: order.status,
    mayRespond: mayProposeRevision,
    viewingAs: !!viewAsUserId,
  })
  // THE APPROVER'S (OR AN ADMINISTRATOR'S) COMMENT TO THE SALESPERSON, on the
  // same notification, while the version is flagged or still waiting.
  const sendBackOffered = operationsReviewOpen && canSendBackToSales({
    handoff: splitOperationsHandoffs(handoffs).live,
    orderStatus: order.status,
    maySend: actingAsAdmin || mayDecidePiAsAdmin,
    viewingAs: !!viewAsUserId,
  })
  // WITHDRAW A REVISED PI SENT BY MISTAKE (owner, 14 Dec 2026), before Operations accepts it.
  const liveHandoff = splitOperationsHandoffs(handoffs).live
  const withdrawOffered = operationsReviewOpen && canWithdrawRevision({
    mayApproveRevision: mayDecideRevision,
    viewingAs: !!viewAsUserId,
    orderStatus: order.status,
    liveVersionNumber: liveHandoff?.version_number ?? null,
    liveHandoffStatus: liveHandoff?.status ?? null,
  })
  // What was asked of Operations: the version the live one replaced, and who changed the PI when.
  const liveVersionRow = liveHandoff ? piVersions.find(v => v.id === liveHandoff.pi_version_id) ?? null : null
  const withdrawBlocked = (mode: WithdrawMode) => withdrawBlockedNote(mode,
    { version: liveHandoff?.version_number ?? 0, edited: liveVersionRow?.source_kind === 'edit' },
    piHistory.pending ? { version: piHistory.pending.versionNumber, mergeable: addToVersion !== null } : null)
  const replacedVersionRow = liveHandoff && liveHandoff.version_number > 1
    ? piVersions.find(v => v.status === 'superseded' && v.version_number < liveHandoff.version_number) ?? null
    : null
  // THE APPROVER PASSES IT ON TO OPERATIONS (20270718000000), while the approver or Sales holds it. With the
  // salesperson's reply waiting it forwards that reply (its note is optional); otherwise the approver's own
  // note is required.
  const forwardOffered = operationsReviewOpen && canForwardToOperations({
    handoff: splitOperationsHandoffs(handoffs).live,
    holder: chainHolder,
    orderStatus: order.status,
    mayForward: actingAsAdmin || mayDecidePiAsAdmin,
    viewingAs: !!viewAsUserId,
  })

  // WHICH CONTROLS EXIST is decided above from the resolved capabilities; this
  // only decides where each one sits. The cleanup gate is the existing one,
  // unchanged: an active admin, not under View As, on a testing-phase Order
  // while cleanup is still enabled.
  const actions = arrangeOrderActions({
    // ONE DOOR. On an Order with an operations handoff (20261229000000) the
    // alignment IS the handoff decision, taken on the attention strip by the
    // assigned reviewer; the header offers no second button. The legacy
    // Order with no handoff keeps the old control and the old rule.
    alignAction: operationsSplit.live ? null : production?.action ? (productionAligned ? 'unalign' : 'align') : null,
    // Withdrawing an accepted version: the same reviewer, from view.actions.
    canWithdrawAcceptance: operationsView?.kind === 'recorded' && operationsView.actions.withdraw,
    canAmend,
    canRequest,
    canReviewChangeRequests: actingAsAdmin && pendingRequests.length > 0,
    canCleanUp: profile?.role === 'admin' && !viewAsUserId && canCleanUp,
    canChangeOrderNumber: canChangeOrderNumber({ isAdmin: profile?.role === 'admin', viewingAs: !!viewAsUserId, cancelled: order.status === 'cancelled' }),
    canDeleteOrder: canDeleteOrder({ isAdmin: profile?.role === 'admin', viewingAs: !!viewAsUserId, cancelled: order.status === 'cancelled' }),
  })

  const actionLabel = (key: OrderHeaderActionKey): string => {
    switch (key) {
      case 'align':
      case 'unalign':             return production?.action ?? ''
      case 'amend':               return 'Amend Order'
      case 'request_change':      return myPendingEdit ? 'Change Requested' : 'Request a Change'
      case 'request_cancel':      return myPendingCancel ? 'Cancellation Requested' : 'Request Cancellation'
      case 'review_change_request':
        return pendingRequests.length === 1 ? 'Review change request' : `Review ${pendingRequests.length} change requests`
      case 'withdraw_acceptance': return WITHDRAW_ACCEPTANCE_LABEL
      case 'cleanup':             return 'Clean Up Test Transaction'
      case 'change_number':       return CHANGE_ORDER_NUMBER_ACTION_LABEL
      case 'delete_order':        return DELETE_ORDER_ACTION_LABEL
    }
  }

  const actionDisabled = (key: OrderHeaderActionKey): boolean =>
    (key === 'request_change' && myPendingEdit) || (key === 'request_cancel' && myPendingCancel)

  const actionTitle = (key: OrderHeaderActionKey): string | undefined => {
    if (key === 'request_change' && myPendingEdit) return 'You already have a change request awaiting review'
    if (key === 'request_cancel' && myPendingCancel) return 'You already have a cancellation request awaiting review'
    if (key === 'cleanup') return 'This Order was created during system testing'
    if (key === 'change_number') return 'Give this Order a different, unused number. The newest number goes back to the next Order.'
    if (key === 'delete_order') return 'Permanently delete this Order and its PI. Refused while any payment is allocated.'
    return undefined
  }

  const runAction = (key: OrderHeaderActionKey) => {
    switch (key) {
      // Production alignment: the Head of Manufacturing's door (20261119000000).
      // Drawn only for orders.align_production, never lent by View As; the RPC
      // decides again under a row lock.
      case 'align':               setAlignDialog(true); return
      case 'unalign':             setAlignDialog(false); return
      // The amendment door. An admin gets Amend Order; everyone else who can
      // see the Order gets Request a Change, disabled once they already have
      // one open — the partial unique index would refuse a second, and saying
      // so before the click beats a constraint violation after it.
      case 'amend':               setAmendOpen(true); return
      case 'request_change':      setRequestOpen(true); return
      case 'request_cancel':      setCancelOpen(true); return
      // A withdrawal is the same decision on an accepted version; the dialog
      // says so, and the database treats it as one.
      case 'withdraw_acceptance': setHandoffError(null); setHandoffDialog('clarification_needed'); return
      case 'review_change_request':
        if (pendingRequests.length === 1) setReviewing(pendingRequests[0])
        else changeRequestsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      // A Confirmed Order has no destructive action. It is permanent business
      // history, enforced by the database (20260705000000): public.orders
      // carries no DELETE policy and orders_prevent_delete refuses every path,
      // including the service role. While the system is in its testing phase,
      // an Order created during testing offers a route to the separate cleanup
      // flow instead — a page that then requires a reason, a typed
      // confirmation, and a chain where every record is verified test data.
      case 'cleanup':
        router.push(`/admin/control-center/test-data-cleanup?type=order&id=${order.id}`)
        return
      // An administrator may permanently delete an Order (20270317000000). The
      // dialog asks for the Order number; the database checks the role, the
      // number and that no payment is allocated.
      // An administrator may give the Order a different, unused number
      // (20270502000000); the database checks the role and the number.
      case 'change_number':        setChangeNumberOpen(true); return
      case 'delete_order':         setDeleteOrderOpen(true); return
    }
  }

  const overflowItems: MoreActionItem<OrderHeaderActionKey>[] = actions.overflow.filter(key => key !== 'amend').map(key => ({
    key,
    label: actionLabel(key),
    disabled: actionDisabled(key),
    title: actionTitle(key),
  }))

  // ── The approved PI's two cards ──
  //
  // Declared here, in this order, and RENDERED with the products first: what
  // BOE is manufacturing is the main content of this screen, and the PI band
  // that names the client, the dates and the pre-tax total follows it. The
  // door back to the PI belongs to the summary card and to nothing else.
  const piProductsCard = piHandoff.kind === 'ready' && (
    <OrderPiProducts
      products={piProducts}
      orderNumber={displayOrderNumber(order.display_number)}
      isMobile={isMobile}
      representativeThumbnail={representativeThumbnail}
      customizationThumbnails={customizationThumbnails}
      pictureNotes={pictureNotes}
      quotationFiles={filesByProduct(quotationFiles === 'failed' ? null : quotationFiles, piProducts)}
      unresolvedImages={piImages.unresolved}
      lineFlags={new Map((lineFlagsRead?.flags ?? []).flatMap(f => (f.itemId ? [[f.itemId, f] as const] : [])))}
      views={costSubmissionId ? {
        submissionId: costSubmissionId,
        view: productView,
        onChange: switchProductView,
        data: productCosts,
        finishes,
        animate: productViewMoved,
        onChanged: () => setCostSheetSaves(n => n + 1),
        dispatch: orderDispatch === null ? undefined : {
          data: orderDispatch,
          ledger: dispatchLedger,
          onRecord: () => router.push(`/orders/${order.id}/dispatch/new`),
          onEdit: lotId => router.push(`/orders/${order.id}/dispatch/${lotId}`),
          // Goods and the date stay the administrator's, in the Payment plan.
          canChangeGoods: actingAsAdmin && ordersCaps.canEditPaymentPlan,
          onChangeGoods: () => router.push(`/orders/${order.id}/payment-plan`),
        },
      } : undefined}
    />
  )

  // ══ THE FACTS LINE AND THE OPEN DETAIL SECTIONS (Nitish / Operations, 24 Nov 2026; owner, 25 Nov 2026) ══
  // The line under the order number says the facts that decide whether production can
  // start; the sections below the products carry everything else, all open. The two gates
  // on the line are WORDED by lib/orders/orderBarGates from values this page already
  // holds: nothing here formats or derives a figure.
  const scrollToSection = (key: SectionKey) => setSectionRequest(r => ({ key, nonce: (r?.nonce ?? 0) + 1 }))
  const barGates = orderBarGates({
    advance,
    dueDate: order.due_date ? fmtDate(order.due_date) : null,
    daysToDue: datesTimeline.daysToDue,
  })

  // PENDENCIES (the former Fabric & Finish card): at the foot of Internal details and terms (owner, 25 Nov 2026).
  const pendenciesCard = (
  <OrderFabricFinishCard
    standing={approvalView}
    canUpdate={mayRecordApproval}
    onUpdate={() => {
      // With a PI behind the Order, the finishes themselves are approved, in the Approvals tab.
      if (costSubmissionId) { switchProductView('approvals'); document.getElementById('order-products')?.scrollIntoView({ block: 'start' }); return }
      setApprovalError(null); setApprovalOpen(true)
    }}
    onViewEvidence={path => { void viewEvidence(path) }}
    busyEvidence={proofBusy}
    pendencies={{
      orderId: order.id,
      canManage: (mayRecordApproval || mayDecidePiAsAdmin) && order.status !== 'cancelled',
    }}
  />
  )

  // PAYMENT, IN ITS OWN OPEN SECTION (owner, 25 Nov 2026; beside Documents from 2026-10-26 to 24 Nov): the same
  // figures, the same buttons, the same dialogs. Only where it is drawn changed: the heading's controls go in the
  // section's heading, the figures in its body, and the "Payment plan" link that used to be a row of its own
  // between the products and the details sits next to the heading (same gate, same page).
  const showPaymentPlanLink = !!order.source_order_submission_id && ordersCaps.canViewPaymentPlan && !viewAsUserId
  const paymentActions = (
    <>
      {showPaymentPlanLink && (
        <button type="button" className="order-section-link" onClick={() => router.push(`/orders/${order.id}/payment-plan`)}>
          Payment plan <span aria-hidden="true">→</span>
        </button>
      )}
      {/* ── Add payment ──
          A DOOR INTO FINANCE’S OWN ENTRY FORM, and nothing else. It opens record_payment_with_allocations’
          one flow, seeded with this Order, and this page contains no payment form, no validation and no
          write of its own.

          DRAWN ON THE SAME RULE FINANCE DRAWS ITS OWN Record Payment button on — finance.allocate with
          module entry — plus the Order not being cancelled, which the RPC refuses anyway. A reader without
          it is offered no control at all, not a disabled one: the RPC would refuse them and a dead button
          only asks them to find that out. */}
      {recordsReady && mayRecordPayment && (
        <button type="button" onClick={() => setRecordingPayment(true)} className="boe-btn boe-btn-ghost order-section-btn">
          {ADD_PAYMENT_ACTION_LABEL}
        </button>
      )}
      {recordsReady && mayFindBankMoney && (
        <button type="button" onClick={() => setFindingBankMoney(true)} className="boe-btn boe-btn-ghost order-section-btn">
          {ALREADY_IN_BANK_ACTION_LABEL}
        </button>
      )}
    </>
  )
  const paymentBody = (
    <div className="order-docs-pay">
      {/* ══ PAYMENT ══
          THE ONLY PAYMENT SURFACE ON THE PAGE. A reader asks how much is verified (the headline, and the
          Verified button), how much is with Finance (the Awaiting verification button), how much remains
          (the Balance line) and what share that is (the headline percentage). The per-payment rows are
          behind the two buttons.

          EVERY FIGURE IS STILL buildOrderFinancePosition'S. No amount, no percentage, no status rule and
          no allocation rule changed here. */}
      {/* WHAT FINANCE JUST RECORDED, above the figures it changed. It names the payment and says plainly
          that verification has not happened — recording money is not the same as its having arrived, and
          this page must not let the two read alike. */}
      {paymentNotice && (
        <div className="order-pay-notice" role="status">
          <span>{paymentNotice}</span>
          <button
            type="button"
            onClick={() => setPaymentNotice(null)}
            aria-label="Dismiss"
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: colors.muted, fontSize: '14px', lineHeight: 1, padding: 0,
            }}
          >
            ×
          </button>
        </div>
      )}
      <PaymentSummaryFigures
        finance={finance}
        loaded={recordsReady}
        onOpenList={setPaymentList}
        facts={orderPaymentFacts({
          orderValue: finance.orderValue,
          advance,
          formatMoney,
        })}
      />
      {/* THE 40% ADVANCE ON THE AMENDED VALUE (20270116000000): stated here, with the rest of the payment
          position, and nowhere above. */}
      <AdvanceGatePanel
        readiness={advance}
        versionNumber={mainPi.kind === 'ready' ? mainPi.version.versionNumber : null}
        aligned={productionAligned}
        isAdmin={mayApproveBelowAdvance}
        approverName={advance?.exception?.approved_by ? piNames.get(advance.exception.approved_by) ?? null : null}
        formatWhen={iso => (iso ? fmtDateTime(iso) : '—')}
        onApprove={async reason => {
          const { error } = await supabase.rpc('approve_order_advance_exception', { p_order_id: id, p_reason: reason })
          if (!error) await reloadOrderRow()
          return { error }
        }}
      />
    </div>
  )

  // INTERNAL DETAILS AND TERMS (Pendencies at its foot) BESIDE THE COMMERCIAL BREAKDOWN: the foot of the Products card
  // (owner, 25 Nov 2026). Drawn once, inside the products wrapper when there are products, else as a card of its own.
  const productsShown = !!piProductsCard || (!handoffReady && !!order.source_order_submission_id)
  const termsAndMoney = (
    <OrderTermsAndMoney
      attached={productsShown}
      terms={(handoffReady || !order.source_order_submission_id) ? (
              <OrderInternalDetailsCard
                title={ORDER_INTERNAL_DETAILS_TITLE}
                rows={piInternalRows}
                termsPoints={commercialTermsPoints(piTerms.terms)}
                sample={{
                  value: sampleType,
                  canEdit: mayRecordApproval && order.status !== 'cancelled',
                  saving: sampleSaving,
                  failure: sampleError,
                  onChange: next => { void changeSampleType(next) },
                }}
              />
            ) : <SectionSkeleton rows={3} label="Loading internal details" />}
      pendencies={pendenciesCard}
      totals={(
              <div className="order-commercial">
                <OrderCommercialBreakdown lines={commercialLines} embedded />
                {!handoffReady && order.source_order_submission_id && (
                  <div style={{ marginTop: '10px' }}><SkeletonBlock w="100%" h={92} /></div>
                )}
              </div>
            )}
    />
  )

  return (
    <OrdersLayout
      /* NO SWITCH TO FINANCE FROM HERE. Everything a reader of this page could
         want Finance for — the verified position, what is awaiting, and every
         payment behind both figures — is stated on this page and opened in its
         own dialogs. The control exists on every other Orders screen. */
      showModuleSwitch={false}
      profile={profile}
      title="Confirmed Order"
      onSignOut={handleSignOut}
      onRefresh={loadOrder}
    >
      <div className="order-detail-page">

        {/* ══ 1. THE COMMAND HEADER ══
            ORDER NUMBER AND STATUS, ON ONE LINE, FIRST — "ORDER BOE-147  IN
            PRODUCTION". Those two answer "which Order is this and where is
            it", which is what every reader arrives asking, and the status used
            to be the first of six equal facts in the band below. It is stated
            HERE now and nowhere else.

            Everything else is still exactly once, elsewhere: the customer, the
            salesperson, the lead source and production in the identity band
            below; every date in Important Dates under it. */}
        <header className="order-command-header">
          <div className="order-command-identity">
            <div className="order-command-heading">
              <div>
                <span className="order-command-eyebrow">Order</span>
                <h1 className="order-command-title order-command-number">{shownOrderNumber}</h1>
              </div>
              {order.client_name && <p className="order-command-client">{order.client_name}</p>}
            </div>
          </div>

          <div className="order-command-actions">
            {profile && (
              <StatusControl
                order={order}
                profile={profile}
                onRequestCancel={() => setCancelOpen(true)}
                hasDispatch={!!dispatchLedger && dispatchLedger.dispatched > 0}
                onStatusChanged={updated => {
                  // Both values are the DATABASE's, read back by the update
                  // itself — `updated_at` is written by a trigger and is shown
                  // as "Last Updated", so it cannot be assumed. Every other
                  // status-derived thing on this page (the badge, the allowed
                  // transitions, the amend and cancel controls) is computed
                  // from `order.status`, so all of them follow from this.
                  setOrder(o => o ? { ...o, ...updated } : o)
                  // THE ONE EVENT EVERYBODY ON THIS ORDER WANTS. The route
                  // reads the status_changed row StatusControl just wrote and
                  // words "from X to Y by Z" from it — this browser supplies
                  // nothing but the word "status".
                  void notifyOrderUpdate({ orderId: order.id, event: 'status' })
                  // A transition writes the row above and one activity entry.
                  // Nothing else on this page moved, so nothing else is re-read.
                  reloadActivity()
                }}
                // The Order was not where this screen thought it was. Re-read
                // everything rather than guess which part is stale.
                onOutOfDate={() => { loadOrder() }}
              />
            )}
            {editPiAction && (
              <button
                type="button"
                onClick={editPiAction.onEdit}
                disabled={!!editPiAction.blockedNote}
                title={editPiAction.blockedNote ?? undefined}
                className="boe-record-action"
              >
                {editPiAction.label}
              </button>
            )}
            {actions.secondary.filter(key => key !== 'amend').map(key => (
              <button
                key={key}
                type="button"
                onClick={() => runAction(key)}
                disabled={actionDisabled(key)}
                title={actionTitle(key)}
                className="boe-record-action"
              >
                {actionLabel(key)}
              </button>
            ))}
            {actions.primary && actions.primary !== 'amend' && (
              <button
                type="button"
                onClick={() => runAction(actions.primary as OrderHeaderActionKey)}
                className="boe-record-action boe-record-action--primary"
              >
                {actionLabel(actions.primary)}
              </button>
            )}
            <MoreActionsMenu items={overflowItems} onSelect={runAction} />
          </div>
        </header>

        {/* ══ 1a. NOTIFICATIONS, THEN THE TWO STAGES ══
            The attention strip sits directly under the order number: it is the
            first thing a reader needs ("PI awaiting review", "not aligned"), so
            it is not buried under the client facts. Production and ERP status
            moved out of the Sales group into the strip beneath it. */}
        {/* ══ 4. THE ATTENTION STRIP ══ hidden entirely when nothing needs it.
            THE OPERATIONS REVIEWER DECIDES HERE (20261229000000): while the
            strip names the PI version in force as awaiting review or flagged,
            the assigned reviewer's Cannot accept / Accept for production sit on
            its right. They replaced the Operations review card, whose facts the
            strip, the Production row and the Documents box already state. The
            notification and action-queue links land on this strip. */}
        {/* THE FACTS LINE (owner, 25 Nov 2026: "too many boxes and cards on top ... classy and professional"):
            ERP, Production, Order type, Due and Advance are ONE line of plain text under the order number,
            not cells. Under it, ONE card (.order-top) holds the notices as quiet rows and the PI card
            (columns, then the Sales highlight and the Notes) ruled by single lines; nothing inside it is a card. */}
        <OrderStatusStrip
          erp={{ label: summaryView.sales.production.label, tone: summaryView.sales.production.tone, line: summaryView.sales.production.line }}
          production={productionNotStarted(order.status, productionAligned, handoffs.some(h => h.accepted_at !== null))
            ? { label: PRODUCTION_NOT_STARTED, tone: 'neutral' }
            : { label: STATUS_META[order.status]?.label ?? order.status, tone: statusTone }}
          isSample={sampleType === 'sample_order'}
          sampleLabel={sampleType ? SAMPLE_TYPE_LABEL[sampleType] : null}
          fullNote={sampleType === 'sampling_needed' ? 'sampling first' : null}
          bar={{ ...barGates, onOpen: scrollToSection }}
        />

        <div className="order-top">
        <OrderAttentionBar
          id={operationsReviewOpen ? OPERATIONS_REVIEW_ANCHOR : undefined}
          items={attention}
          // THE REVIEW THREAD (20270718000000): one line inside the operations notice, the full loop in a popup.
          reviewThread={
            <PiReviewThreadLink
              entries={reviewThread.entries}
              rounds={reviewThread.rounds}
              holder={chainHolder}
              holderSince={reviewThread.entries.length > 0 ? fmtDateTime(reviewThread.entries[reviewThread.entries.length - 1].atIso) : null}
              formatWhen={fmtDateTime}
              orderNumber={order.display_number}
            />
          }
          // WHAT WAS ASKED OF OPERATIONS (owner, 14 Dec 2026): who changed the PI, why, and every change.
          revision={operationsReviewOpen && liveHandoff && replacedVersionRow && order.source_order_submission_id ? (
            <PiRevisionChanges
              supabase={supabase}
              submissionId={order.source_order_submission_id}
              previous={{ id: replacedVersionRow.id, versionNumber: replacedVersionRow.version_number }}
              current={liveHandoff.version_number}
              changedLine={liveVersionRow
                ? `${(liveVersionRow.uploaded_by ? piNames.get(liveVersionRow.uploaded_by) : null) ?? 'The salesperson'} · ${fmtDateTime(liveVersionRow.uploaded_at)}`
                : null}
              reason={liveVersionRow?.revision_reason ?? null}
              onOpenFull={piHistory.current && piHistory.current.id === liveHandoff.pi_version_id
                ? () => { const v = piHistory.current; if (v) { setRevisionError(null); setRevisionDialog({ kind: 'review', version: v }) } }
                : undefined}
            />
          ) : undefined}
          actions={operationsDecisionOffered || respondOffered || sendBackOffered || forwardOffered || withdrawOffered || operationsLockedForSales ? (
            <>
              {operationsLockedForSales && (
                <span className="order-notice-locked" data-locked-for-sales="true">{OPERATIONS_LOCKED_FOR_SALES}</span>
              )}
              {operationsDecisionOffered && (
                <OperationsReviewActions
                  view={operationsView}
                  busy={handoffBusy}
                  onAccept={() => { setHandoffError(null); setHandoffDialog('accepted') }}
                  onCannotAccept={() => { setHandoffError(null); setHandoffDialog('clarification_needed') }}
                  onFlagLines={lineFlagsRead?.available && piProducts.length > 0
                    ? () => { setHandoffError(null); setLineReviewOpen(true) }
                    : undefined}
                  acceptBlockedReason={advanceAttentionLabel(advance)}
                  heldForAdvance={!!advance?.hold}
                  realignOffered={operationsRealignOffered}
                  recoverOffered={operationsRecoverOffered}
                  onRecover={() => { setHandoffError(null); setRecoverOpen(true) }}
                />
              )}
              {respondOffered && (
                <button type="button" className="boe-btn boe-btn-primary" disabled={handoffBusy}
                  onClick={() => { setHandoffError(null); setRespondOpen(true) }}>
                  {RESPOND_BUTTON_LABEL}
                </button>
              )}
              {forwardOffered && (
                <button type="button" className={operationsReply ? 'boe-btn boe-btn-primary' : 'boe-btn'} disabled={handoffBusy}
                  onClick={() => { setHandoffError(null); setForwardOpen(true) }}>
                  {operationsReply ? FORWARD_REPLY_BUTTON_LABEL : FORWARD_BUTTON_LABEL}
                </button>
              )}
              {withdrawOffered && (
                <>
                  <button type="button" className="boe-btn" disabled={handoffBusy || withdrawBlocked('withdraw') !== null} title={withdrawBlocked('withdraw') ?? undefined} data-withdraw="request"
                    onClick={() => { setHandoffError(null); setWithdrawMode('withdraw') }}>
                    {WITHDRAW_REQUEST_LABEL}
                  </button>
                  <button type="button" className="boe-btn" disabled={handoffBusy || withdrawBlocked('to_sales') !== null} title={withdrawBlocked('to_sales') ?? undefined} data-withdraw="to-sales"
                    onClick={() => { setHandoffError(null); setWithdrawMode('to_sales') }}>
                    {WITHDRAW_TO_SALES_LABEL}
                  </button>
                </>
              )}
              {sendBackOffered && (
                <button type="button" className="boe-btn" disabled={handoffBusy}
                  onClick={() => { setHandoffError(null); setSendBackOpen(true) }}>
                  {operationsSent && chainHolder === 'sales' ? SEND_BACK_AGAIN_LABEL : SEND_BACK_BUTTON_LABEL}
                </button>
              )}
            </>
          ) : undefined}
        />

        {/* ══ 2. THE CLIENT, THE DATES AND PENDENCIES have rows of their own below the products
            (Nitish, 24 Nov 2026); the Order bar above carries what Operations needs of them. ══ */}

        {/* ══ 3. FABRIC & FINISH, THEN DOCUMENTS ══
            BOTH FULL WIDTH, STACKED. They used to share a two-thirds / one-third
            row: Fabric & Finish was a short card beside a tall one, and the
            Documents card split again 40/60 with an empty Main PI column under
            its buttons. Now the approvals are a one-line strip and the paperwork
            is rows that use the whole width.

            THE DOCUMENTS CARD ANSWERS TWO QUESTIONS, IN THIS ORDER: is anything
            changing (a panel drawn only when something is pending or rejected,
            each submission once, with its owner and this reader's one control),
            and what is current (PI · V1 with its two dates and View PI, then
            the accepted Design Files and Client PO, which open on a click).

            EVERY FORMER ACTION STILL HAS A ROUTE: Download PI and PI history in
            the Main PI row's ⋯ menu; every PI version and every supporting-file
            submission behind History; New PI, Design Files and Client PO in the
            one Update documents menu; the reviews in the existing dialogs.

            ADVANCE RECEIVED IS STILL GONE, and did not move: every figure it drew
            is in the Payment section below the products. */}
        <OrderDocumentsRow>
          <OrderDocumentsPanel
            /* THE FOOTER OF THE PI CARD (Nitish / Operations, 24 Nov 2026): the internal remark Sales
               wrote on the PI (read from that PI row under this viewer's own RLS, in its own
               failure-tolerant query; labelled internal, never on a client document; nothing is drawn
               when there is none) and the Order's notes (operational content: somebody typed it about
               this Order for somebody else to read). They were two more cards above and below it. */
            footer={(
              <>
                <OrderHighlightRemark
                  supabase={supabase}
                  submissionId={order.source_order_submission_id ?? null}
                  refreshKey={order.updated_at}
                  bare
                />
                {order.notes && (
                  <section className="order-notes" aria-label="Order notes">
                    <div className="order-notes-head">Notes</div>
                    <div className="order-notes-body">{order.notes}</div>
                  </section>
                )}
              </>
            )}
            mainPi={mainPi}
            clientPo={clientPo}
            onDownload={v => { void openVersionFile(v, 'download') }}
            onOpenPdf={openVersionPdf}
            handoffs={operationsSplit}
            onHistory={() => { setRevisionError(null); setHistoryOpen(true) }}
            downloading={piFileBusy !== null}
            pictures={{
              state: productPicturesState({
                loading: piImages.summary.kind === 'loading',
                recorded: piImages.summary.kind === 'ready'
                  ? piImages.summary.counts.representative + piImages.summary.counts.customization
                  : piImages.summary.kind === 'no_source' ? 0 : null,
                available: piImages.viewerItems.length,
                unavailable: piImages.unresolved,
              }),
              onView: () => setDesignOpen(true),
              onDownloadAll: () => { void downloadAllPictures() },
              onDownloadErp: piProducts.length > 0 ? () => { void downloadErpSheet() } : undefined,
              erpBusy,
              downloading: picturesZipBusy,
              message: picturesZipMessage,
            }}
            onDownloadFile={downloadDocFile}
            /* PI HISTORY (20270115000000), on the Main PI row; the versions
               popup is PiVersionHistory's, below. Edit PI is in the header. */
            piVersions={piVersionsSource ? {
              count: piVersions.length,
              onOpen: () => setPiVersionsOpen(true),
              notice: piNotice,
            } : undefined}
            updateMenu={docUpdateItems.length > 0 ? (
              <MoreActionsMenu<DocUpdateKey>
                label={UPDATE_DOCUMENTS_LABEL}
                triggerClassName="boe-btn boe-btn-ghost order-doc-action"
                items={docUpdateItems}
                onSelect={runDocUpdate}
              />
            ) : undefined}
            mainPiOperations={mainPiOperations}
            supporting={docSupporting}
            changes={docChanges}
            onReviewChange={s => setDocReview(s)}
            onResubmitChange={s => setDocUpload({ category: s.includes_design_files ? 'design_files' : 'client_po', resubmission: s })}
            onOpenFile={openDocFile}
            fileError={piDownloadError ?? docError}
            onReviewRevision={mayReviewRevision ? () => { void openRevisionReview() } : undefined}
            onApproveRevision={mayDecideRevision ? version => { setRevisionError(null); setRevisionDialog({ kind: 'review', version }) } : undefined}
            onRejectRevision={mayDecideRevision ? version => { setRevisionError(null); setRevisionDialog({ kind: 'review', version }) } : undefined}
            onOpenProposal={v => { void openVersionFile(v, 'view') }}
            revisionApproverInactive={revisionApproverInactive}
            reapprove={mayReapproveRevision ? {
              confirming: reapproveConfirming,
              busy: reapproveBusy,
              error: reapproveError,
              onStart: () => { setReapproveError(null); setReapproveConfirming(true) },
              onConfirm: () => { void reapproveRevision() },
              onCancel: () => setReapproveConfirming(false),
            } : undefined}
          />
        </OrderDocumentsRow>
        </div>
        <QuotationFilesCard files={quotationFiles} />
        {pendingUploadSettled && (
          <RunOnce run={() => {
            setPendingUpload(null)
            if (pendingUploadKey) runDocUpdate(pendingUploadKey)
            document.getElementById('documents')?.scrollIntoView({ block: 'start' })
          }} />
        )}

        {/* ══ 3b. PI HISTORY AND EDIT PI (20270115000000) ══
            No longer a standalone strip: the Main PI row above opens the
            versions popup and the editor, which live here. An edit becomes a
            pending version; an Admin's approval puts it in force and amends
            the Order (20270116000000). */}
        {piVersionsSource && (
          <PiVersionHistory
            supabase={supabase}
            orderId={order.id}
            submissionId={piVersionsSource}
            isAdmin={mayDecidePiAsAdmin}
            open={piVersionsOpen}
            onClose={() => setPiVersionsOpen(false)}
            notice={piNotice}
            onNotice={setPiNotice}
            onChanged={() => { void loadOrder() }}
            refreshKey={piVersions.map(v => `${v.id}:${v.status}`).join(',')}
            handoffs={handoffs}
          />
        )}

        {/* ══ 4. PRODUCTS ══
            FULL CONTENT WIDTH and the most prominent operational section: nine
            columns need the whole width to show every permitted column without
            a horizontal scroll at ordinary desktop widths. */}
        {productsShown && (
          <div className="order-products order-products--joined">
            {!handoffReady && order.source_order_submission_id && (
              <SectionSkeleton rows={4} label="Loading products" />
            )}
            {piProductsCard}
            {termsAndMoney}
          </div>
        )}

        {/* ══ NOTICES ABOUT THE PI ══ (unchanged: an Order says something about its PI, even when there is none to read) */}
        {/* EVERY ORDER SAYS SOMETHING ABOUT ITS PI. "This Order has no PI" and
            "the feature is not deployed" are indistinguishable from the
            outside, so the absence is stated rather than left silent. */}
        {/* Not before the hand-off has answered: piHandoff starts as 'none', so an
            Order that DOES have a PI briefly claimed it had none, then the claim
            was replaced — a false statement and a layout jump on every visit. */}
        {piHandoff.kind === 'none' && (handoffReady || !order.source_order_submission_id) && <OrderPiNoSource />}

        {/* AND A PI THAT COULD NOT BE READ STILL SAYS SO. That sentence used to
            sit inside Order records, beside the source PI reference; the
            section is gone and the absence is not. It is the SAME shared
            wording, in the card written for it — one quiet statement, no
            figure, no retry that would not help, and no explanation of a
            refusal the reader is not entitled to. */}
        {piHandoff.kind === 'unavailable' && <OrderPiUnavailable />}

        {/* ── Change requests ──
            Rendered only when there is something to show. An admin sees every
            request; everyone else sees their own — that split is RLS's. */}
        {changeRequests.length > 0 && (
          <div ref={changeRequestsRef}>
            <PiCard>
              <PiCardHeader title={`Change requests (${pendingRequests.length} pending)`} style={SECTION_HEADER_STYLE} />
              <div style={{ padding: '10px 16px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {changeRequests.map(r => (
                  <div
                    key={r.id}
                    style={{
                      display: 'flex', gap: '12px', alignItems: 'flex-start', flexWrap: 'wrap',
                      padding: '10px 12px', borderRadius: '8px',
                      background: r.status === 'pending' ? colors.raised : 'transparent',
                      border: `1px solid ${colors.border}`,
                    }}
                  >
                    <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: colors.primary }}>
                        {CHANGE_REQUEST_TYPE_LABEL[r.request_type]}
                        <span style={{ fontWeight: 500, color: colors.muted }}>
                          {' · '}{CHANGE_REQUEST_STATUS_LABEL[r.status]}
                        </span>
                      </div>
                      <div style={{ fontSize: '12.5px', color: colors.secondary, marginTop: '3px', whiteSpace: 'pre-wrap' }}>
                        {r.reason}
                      </div>
                      <div style={{ fontSize: '12px', color: colors.muted, marginTop: '4px' }}>
                        {r.requested_by_name ? `${r.requested_by_name} · ` : ''}{fmtDateTime(r.created_at)}
                      </div>
                      {r.review_note && (
                        <div style={{ fontSize: '12px', color: colors.muted, marginTop: '4px', fontStyle: 'italic' }}>
                          Review note: {r.review_note}
                        </div>
                      )}
                    </div>
                    {actingAsAdmin && r.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => setReviewing(r)}
                        className="boe-btn boe-btn-primary"
                        style={{ padding: '6px 14px', fontSize: '12px', flexShrink: 0 }}
                      >
                        Review
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </PiCard>
          </div>
        )}

        {/* ══ ORDER DETAILS, ALL OPEN (owner, 25 Nov 2026; folded rows from 24 Nov) ══
            Payment beside Dates over Client and sale, then Activity, in a card of their own below the
            products, none folded. Internal details and terms (Pendencies at its foot) and the Commercial
            breakdown are the FOOT OF THE PRODUCTS CARD above ("part of the product section only, with some
            minimal separation"); only an Order with no products to join them to draws them here, as a card.
            Every body is the page's own card, mounted from the start, so no read moved and the cards that
            load themselves still load once. Each fact is stated in full in its section; the facts line is a
            view of the same values. */}
        {sourcePiId && <PackagingCard submissionId={sourcePiId} />}

        {!productsShown && termsAndMoney}
        <OrderDetailSections
          request={sectionRequest}
          payment={{ actions: paymentActions, body: paymentBody }}
          dates={(
              <OrderDatesTimelineCard
                title={SUMMARY_GROUP_TITLE.dates}
                confirm={order.confirm_date ? fmtDate(order.confirm_date) : null}
                upload={piFirstUploadedAtIso ? fmtDateTime(piFirstUploadedAtIso) : piUploadedAt}
                approved={piApprovedAtIso ? fmtDateTime(piApprovedAtIso) : null}
                due={order.due_date ? fmtDate(order.due_date) : null}
                timeline={datesTimeline}
                overdue={!!isOverdue}
                bare
              />
            )}
          client={(
              <OrderSummaryPanel
                view={summaryView}
                client={piHandoff.kind === 'ready' ? piHandoff.client : null}
                groups="client"
              />
            )}
          activity={!recordsReady ? (
                  <SectionSkeleton rows={3} label="Loading activity" />
                ) : (
                  /* ONE CHRONOLOGY, TWO TRAILS. The Order's own events and the source
                     PI's, interleaved newest first. Every entry is worded HERE,
                     exactly as before; the list only decides how many are on screen —
                     the latest five until it is expanded. */
                  <OrderActivityList items={history.map((entry): OrderActivityItem => {
                    const orderEntry = entry.source === 'order'
                      ? orderEntryById.get(entry.key.slice('order:'.length)) ?? null
                      : null
                    return {
                      key: entry.key,
                      label: entry.label,
                      detail: entry.detail,
                      lines: orderEntry ? amendmentLines(orderEntry) : [],
                          important: isKeyActivityEvent({ source: entry.source, label: entry.label, eventType: orderEntry?.event_type ?? null }),
                          minor: !isMainActivityEvent({ source: entry.source, label: entry.label, eventType: orderEntry?.event_type ?? null }),
                      category: activityCategory({ source: entry.source, label: entry.label, eventType: orderEntry?.event_type ?? null }),
                      actor: entry.actor,
                      when: entry.createdAtIso ? fmtDateTime(entry.createdAtIso) : '—',
                      dot: orderEntry ? <ActivityDot event_type={orderEntry.event_type} /> : <HistoryDot tone={entry.tone} />,
                      fromPi: entry.source === 'pi',
                      // NEW SINCE THIS READER'S LAST VISIT. `newSince` is the timestamp
                      // of their oldest unread update, captured on open before those
                      // rows were marked read, so everything at or after it is what
                      // they have not seen. Null — the ordinary case — marks nothing.
                      isNew: !!newSince && !!entry.createdAtIso && entry.createdAtIso >= newSince,
                    }
                  })} />
                )}
        />

      </div>

      {/* ── Amendment dialogs ──
          Only one is ever open: each is opened from a control that the others'
          conditions exclude, and every one closes through afterChange, which
          also re-reads the Order so the page and the database agree. */}
      {amendOpen && amendableOrder && (
        <AmendOrderModal
          order={amendableOrder}
          supabase={supabase}
          onClose={() => setAmendOpen(false)}
          onDone={() => afterChange('amended')}
        />
      )}
      {requestOpen && amendableOrder && (
        <RequestOrderChangeModal
          order={amendableOrder}
          supabase={supabase}
          onClose={() => setRequestOpen(false)}
          /* Nothing to announce: this RAISES a change request, and the Order
             itself has not moved. The decision on it does announce. */
          onDone={() => afterChange(null)}
        />
      )}
      {changeNumberOpen && order && (
        <ChangeOrderNumberModal
          orderId={order.id}
          displayNumber={String(order.display_number)}
          onClose={() => setChangeNumberOpen(false)}
          onChanged={() => { loadOrder() }}
        />
      )}
      {deleteOrderOpen && order && (
        <DeleteOrderModal
          orderId={order.id}
          displayNumber={String(order.display_number)}
          onClose={() => setDeleteOrderOpen(false)}
        />
      )}
      {cancelOpen && amendableOrder && (
        <CancelOrderModal
          order={amendableOrder}
          supabase={supabase}
          isAdmin={actingAsAdmin || mayManageOrders}
          onClose={() => setCancelOpen(false)}
          /* A cancellation IS a status change — cancel_order_with_audit writes
             status_changed, with the reason in its payload. */
          onDone={() => afterChange('status')}
        />
      )}
      {/* The client dialog the PI card's name opens: the contact number and both
          parties, spelled out. The same component the PI screen uses. */}
      {clientOpen && piHandoff.kind === 'ready' && (
        <PiClientDetailsModal client={piHandoff.client} onClose={() => setClientOpen(false)} />
      )}

      {/* ── The design files, over this page ──
          Mounted only while it is open, so a reader who never asks for the list
          fetches not one thumbnail. The pictures are the page's own, already
          resolved and already ordered; opening one hands it to the same
          full-size viewer the product table uses. */}
      {designOpen && (
        <OrderDesignFilesDialog
          items={piImages.viewerItems}
          onOpen={key => { setDesignOpen(false); openViewer(key) }}
          onClose={() => setDesignOpen(false)}
        />
      )}

      {/* ── One approval screenshot, over this page ──
          It used to be a new tab onto a signed URL. The URL is still signed on
          the press through the reader's own session, so the evidence bucket's
          policy decides at that moment exactly as before; only where the
          picture is shown changed. */}
      {evidence && (
        <OrderEvidenceDialog
          url={evidence.url}
          failure={evidence.failure}
          onClose={() => setEvidence(null)}
        />
      )}

      {/* ── The payments behind a figure ──
          OPENED FROM THE SUMMARY AND NOWHERE ELSE, and only ever one at a time:
          `paymentList` holds which figure was clicked, or null.

          THE ROWS ARE THE PAGE'S OWN, FILTERED AND NOTHING MORE. orderPaymentList
          splits withExactAmounts' rows by the same two status predicates the
          totals use, so a dialog can never show a payment the figure above it
          did not count. Every amount shown is exactAllocatedAmount — THIS
          Order's allocated share — which is the figure the summary is built
          from; a split payment states its full ledger amount underneath.

          TWO AUDIENCES, AS THIS PAGE DRAWS THEM. The list is for everybody who
          may read this Order: its amounts are the Order's own facts and the
          totals above are built from them. Finance's record of its own work —
          the proof note, the clarification it asked for, where the money
          landed, who signed it off — is shown only to a reader holding Finance
          module entry, which is the door the Finance record link used to stand
          at. None of it is on the startup path, and this page does not request
          it for a reader it will not show it to: loadPaymentDetail asks for one
          payment, on a press, having first refused both a reader without the
          capability and an id this list never showed.

          THAT IS A PRESENTATION GATE, NOT A DATABASE ONE. It restores the rule
          the Finance record link carried and keeps these fields out of a
          request this page would not draw. It confers no confidentiality of its
          own and makes nobody unable to query those columns by other means;
          RLS decides what the database hands over, and this branch leaves it
          exactly as it was. */}
      {paymentList && (
        <OrderPaymentListDialog
          kind={paymentList}
          rows={paymentRows}
          formatDate={fmtDate}
          formatDateTime={iso => (iso ? fmtDateTime(iso) : '—')}
          /* THE DOOR THE FINANCE RECORD LINK USED TO STAND AT. False draws the
             list and no control, and the detail view cannot be reached at all. */
          canViewDetails={mayViewPaymentDetails}
          openId={paymentDetailId}
          detail={paymentDetail}
          /* Nothing is fetched until this fires, and it refuses an id the list
             above does not contain. */
          onOpen={paymentId => { void loadPaymentDetail(paymentId) }}
          /* BOTH INVALIDATE THE READ IN FLIGHT, not just the state on screen —
             otherwise its answer would land in the slots these just cleared. */
          onBack={forgetPaymentDetail}
          onClose={() => {
            setPaymentList(null)
            forgetPaymentDetail()
          }}
          /* An administrator may correct any payment in the list, awaiting or
             verified. It opens Finance's own edit form; the database decides. */
          onEdit={actingAsAdmin ? (paymentId => { setEditingPaymentId(paymentId) }) : null}
          /* THE VERIFIED LIST'S HEADLINE: the same percentage and base the Payment card states. */
          summary={paymentList === 'verified' && finance.advanceBase !== null
            ? { context: `${formatPercent(finance.verifiedPercent)} of ${formatMoney(finance.advanceBase)} Total before GST`, percent: finance.verifiedPercent === null ? null : Number(finance.verifiedPercent) }
            : null}
        />
      )}

      {editingPaymentId !== null && (
        <PiPaymentEditDialog
          supabase={supabase}
          paymentId={editingPaymentId}
          isAdmin={actingAsAdmin}
          onClose={() => setEditingPaymentId(null)}
          onSaved={() => {
            setEditingPaymentId(null)
            /* Re-read the Order so the corrected values show in the list. */
            void loadOrder()
          }}
        />
      )}

      {/* ── The PI history, without leaving the Order ── */}
      {historyOpen && (
        <PiHistoryModal
          entries={piTimeline}
          onClose={() => setHistoryOpen(false)}
          onView={v => { void openVersionFile(v, 'view') }}
          onDownload={v => { void openVersionFile(v, 'download') }}
          busyId={piFileBusy}
          canPropose={mayProposeRevision}
          onPropose={() => { setRevisionError(null); setRevisionDialog({ kind: 'propose' }) }}
          canDecide={mayDecideRevision}
          onApprove={version => { setRevisionError(null); setRevisionDialog({ kind: 'review', version }) }}
          onReject={version => { setRevisionError(null); setRevisionDialog({ kind: 'review', version }) }}
          error={revisionDialog === null ? revisionError : null}
          supporting={<SubmissionHistoryList api={docSubs} formatWhen={docWhen} onOpenFile={openDocFile} />}
        />
      )}

      {revOpsOpen && piHistory.pending && (
        <RevisionOperationsReviewModal
          orderNumber={order.display_number}
          current={piHistory.current}
          proposal={piHistory.pending}
          differences={revOpsDiff}
          saving={revOpsBusy}
          failure={revOpsError}
          onOpen={v => { void openVersionFile(v, 'view') }}
          onClose={() => { if (!revOpsBusy) setRevOpsOpen(false) }}
          onDecide={(d, r) => { void decideRevisionOperations(d, r) }}
        />
      )}

      {/* ── Design Files and Client PO submissions (20270112000000) ── */}
      {docUpload && (
        <SubmitDocumentsModal
          orderNumber={order.display_number}
          initialCategory={docUpload.category}
          api={docSubs}
          resubmissionOf={docUpload.resubmission}
          onClose={() => setDocUpload(null)}
        />
      )}
      {docReview && (
        <ReviewSubmissionModal
          orderNumber={order.display_number}
          submission={docSubs.rows.find(r => r.id === docReview.id) ?? docReview}
          api={docSubs}
          viewer={docViewer}
          formatWhen={docWhen}
          onClose={() => setDocReview(null)}
        />
      )}

      {/* ── Fabric and finish (20261227000000) ── */}
      {approvalOpen && (
        <OrderApprovalModal
          standing={approvalView}
          saving={approvalBusy}
          failure={approvalError}
          onClose={() => { if (!approvalBusy) setApprovalOpen(false) }}
          onConfirm={changes => { void recordApprovals(changes) }}
        />
      )}

      {/* ── PI revision and production alignment dialogs (20261119000000) ── */}
      {revisionDialog?.kind === 'propose' && (
        <ProposeRevisionModal
          orderNumber={order.display_number}
          nextVersion={(piVersions[0]?.version_number ?? 0) + 1}
          saving={revisionBusy}
          failure={revisionError}
          onClose={() => { if (!revisionBusy) setRevisionDialog(null) }}
          onConfirm={proposeRevision}
        />
      )}
      {revisionDialog?.kind === 'review' && order.source_order_submission_id && (
        <PiRevisionReview
          supabase={supabase}
          versionId={revisionDialog.version.id}
          orderId={order.id}
          submissionId={order.source_order_submission_id}
          isAdmin={mayDecideRevision}
          liveHandoff={liveHandoff}
          onClose={() => setRevisionDialog(null)}
          onDecided={message => { setRevisionDialog(null); setPiNotice(message); void loadOrder() }}
        />
      )}
      {revisionDialog?.kind === 'approve' && (
        <ApproveRevisionModal
          orderNumber={order.display_number}
          versionNumber={revisionDialog.version.versionNumber}
          saving={revisionBusy}
          failure={revisionError}
          onClose={() => { if (!revisionBusy) setRevisionDialog(null) }}
          onConfirm={() => approveRevision(revisionDialog.version)}
        />
      )}
      {lineReview && (
        <div className="boe-modal-overlay" role="dialog" aria-modal="true" aria-label={PI_LINE_REVIEW_TITLE}>
          <div className="boe-modal-sheet" style={{ maxWidth: '640px' }}>
            <div className="boe-modal-body">
              <PiLineReview versionNumber={lineReview.version.versionNumber} review={lineReview.review} busy={revisionBusy}
                failure={revisionError}
                onConfirm={lineMap => { void approveRevision(lineReview.version, lineMap) }}
                onCancel={() => setLineReview(null)} />
            </div>
          </div>
        </div>
      )}
      {revisionDialog?.kind === 'reject' && (
        <RejectRevisionModal
          orderNumber={order.display_number}
          versionNumber={revisionDialog.version.versionNumber}
          saving={revisionBusy}
          failure={revisionError}
          onClose={() => { if (!revisionBusy) setRevisionDialog(null) }}
          onConfirm={reason => rejectRevision(revisionDialog.version, reason)}
        />
      )}
      {alignDialog !== null && (
        <ProductionAlignmentModal
          orderNumber={order.display_number}
          aligning={alignDialog}
          saving={alignBusy}
          failure={alignError}
          onClose={() => { if (!alignBusy) setAlignDialog(null) }}
          onConfirm={note => setAlignment(alignDialog, note)}
        />
      )}
      {handoffDialog !== null && operationsView?.kind === 'recorded' && (
        <OperationsHandoffDecisionModal
          orderNumber={order.display_number}
          versionLabel={operationsView.versionLabel}
          decision={handoffDialog}
          withdrawing={handoffDialog === 'clarification_needed' && operationsView.status === 'accepted'}
          realigning={handoffDialog === 'accepted' && operationsView.status === 'accepted'}
          saving={handoffBusy}
          failure={handoffError}
          onClose={() => { if (!handoffBusy) setHandoffDialog(null) }}
          onConfirm={reason => decideHandoff(handoffDialog, reason)}
          alsoAccepts={initialDocumentsAwaiting}
        />
      )}
      {lineReviewOpen && operationsView?.kind === 'recorded' && (
        <OrderLineReviewModal
          orderNumber={order.display_number}
          versionLabel={operationsView.versionLabel}
          lines={piProducts.map(p => ({
            itemId: p.id,
            code: p.orderProductCode ?? p.itemSequence ?? '—',
            name: p.productName ?? 'Product',
            detail: [`${p.quantity ?? '—'} × ${formatInr(p.costPerPiece)}`, p.material, p.dimensions].filter(Boolean).join(' · '),
            thumbnail: representativeThumbnail(p.row),
          }))}
          initial={new Map((lineFlagsRead?.flags ?? [])
            .filter(f => f.itemId && f.handoffId === liveReview?.id)
            .map(f => [f.itemId as string, markFromFlag(f)]))}
          saving={handoffBusy}
          failure={handoffError}
          onClose={() => { if (!handoffBusy) setLineReviewOpen(false) }}
          onAccept={() => { setLineReviewOpen(false); setHandoffError(null); setHandoffDialog('accepted') }}
          onOtherReason={() => { setLineReviewOpen(false); setHandoffError(null); setHandoffDialog('clarification_needed') }}
          onConfirm={lines => flagLines(lines)}
        />
      )}
      {respondOpen && operationsView?.kind === 'recorded' && (
        <RespondToOperationsModal
          orderNumber={order.display_number}
          versionLabel={operationsView.versionLabel}
          objection={operationsView.decision?.note ?? null}
          lines={(lineFlagsRead?.flags ?? []).map(f => ({
            key: f.itemId ?? `${f.lineCode}-${f.flaggedAt}`,
            label: [f.lineCode, f.lineTitle].filter(Boolean).join(' ') || 'Product',
            flagged: `${LINE_FLAG_KIND_LABEL[f.kind]}: ${f.reasons.map(reasonLabel).join(', ')}. ${f.note}`,
          }))}
          saving={handoffBusy}
          failure={handoffError}
          onClose={() => { if (!handoffBusy) setRespondOpen(false) }}
          onConfirm={remark => respondToHandoff(remark)}
        />
      )}
      {sendBackOpen && operationsView?.kind === 'recorded' && (
        <SendBackToSalesModal
          orderNumber={order.display_number}
          versionLabel={operationsView.versionLabel}
          objection={operationsView.status === 'clarification_needed' ? (operationsView.decision?.note ?? null) : null}
          saving={handoffBusy}
          failure={handoffError}
          onClose={() => { if (!handoffBusy) setSendBackOpen(false) }}
          onConfirm={comment => sendBackToSales(comment)}
        />
      )}
      {withdrawMode && liveHandoff && replacedVersionRow && (
        <WithdrawRevisionModal
          mode={withdrawMode}
          orderNumber={order.display_number}
          versionNumber={liveHandoff.version_number}
          previousNumber={replacedVersionRow.version_number}
          waitingNumber={addToVersion}
          saving={handoffBusy}
          failure={handoffError}
          onClose={() => { if (!handoffBusy) setWithdrawMode(null) }}
          onConfirm={comment => withdrawRevision(comment)}
        />
      )}
      {forwardOpen && operationsView?.kind === 'recorded' && (
        <ForwardToOperationsModal
          orderNumber={order.display_number}
          versionLabel={operationsView.versionLabel}
          reply={operationsReply?.text ?? null}
          replyBy={operationsReply?.by ?? null}
          saving={handoffBusy}
          failure={handoffError}
          onClose={() => { if (!handoffBusy) setForwardOpen(false) }}
          onConfirm={note => forwardToOperations(note)}
        />
      )}
      {recoverOpen && operationsView?.kind === 'recorded' && (
        <ProductionRecoveryModal
          orderNumber={order.display_number}
          versionLabel={operationsView.versionLabel}
          saving={handoffBusy}
          failure={handoffError}
          onClose={() => { if (!handoffBusy) setRecoverOpen(false) }}
          onConfirm={reason => recoverAlignment(reason)}
        />
      )}

      {viewerItem && viewerNavState && (
        <PiImageViewer
          key={viewerItem.key}
          item={labelled(viewerItem)}
          nav={viewerNavState}
          onClose={closeViewer}
          onPrev={() => stepViewer(viewerNavState.prevIndex)}
          onNext={() => stepViewer(viewerNavState.nextIndex)}
          siblings={viewerSiblings}
          onPick={openViewer}
        />
      )}

      {reviewing && (
        <ReviewChangeRequestModal
          request={reviewing}
          order={amendableOrder ?? null}
          supabase={supabase}
          onClose={() => setReviewing(null)}
          /* An approved change request is applied as an amendment, and that is
             the audit row this finds. A rejection writes none, so the route
             finds nothing and sends nothing — which is right: the Order did
             not move. */
          onDone={() => afterChange('amended')}
        />
      )}

      {/* ══ ADD PAYMENT ══
          FINANCE’S FORM, NOT A SECOND ONE. RecordSplitPaymentModal is the same
          component the Received Payments page opens, doing the same work in the
          same single transaction through record_payment_with_allocations() —
          which re-derives the actor, requires Finance module entry AND
          finance.allocate, re-validates every target, and writes the payment as
          pending_approval. Verification remains Finance’s separate decision.

          SEEDED WITH THIS ORDER, not restricted to it. The reader arrived from
          this Order, so row one names it; they may still change it, remove it
          or divide the payment across several records, because that is what the
          form is for.

          THE GATE IS DRAWN, NOT ENFORCED, HERE. mayRecordPayment decides whether
          the control exists; the RPC decides whether the write happens. */}
      {recordingPayment && mayRecordPayment && (
        <RecordSplitPaymentModal
          supabase={supabase}
          userId={profile?.id ?? null}
          initialTarget={{
            kind: 'order',
            id: order.id,
            reference: order.display_number ?? '—',
            clientName: order.client_name ?? '—',
          }}
          onClose={() => setRecordingPayment(false)}
          onUsedAvailable={notice => {
            // MONEY ALREADY RECEIVED moved onto this Order (20270506000000).
            setRecordingPayment(false)
            setPaymentNotice(notice)
            void loadOrder()
          }}
          onRecorded={summary => {
            setRecordingPayment(false)
            setPaymentNotice(
              summary.allocationCount === 0
                ? `Payment ${summary.requestNumber} recorded. None of it is allocated yet — it is available to allocate in Finance.`
                : `Payment ${summary.requestNumber} recorded against ${summary.allocationCount} record${summary.allocationCount === 1 ? '' : 's'}. Finance verification is still pending.`)
            // THE PAGE’S OWN REFRESH, unchanged: a recorded payment moves the
            // payment reads, the allocation reads and the activity trail, and
            // loadOrder is what settles all of them in one commit.
            void loadOrder()
          }}
        />
      )}

      {findingBankMoney && mayFindBankMoney && (
        <BankMoneyDialog
          initialQuery={bankMoneyStartQuery(order.client_name)}
          search={searchBankForOrder}
          claim={async (row: BankMoneyRow) => {
            const result = await claimOrderBankMoney(supabase, order.id, row)
            if (!result.ok) return result.message
            setFindingBankMoney(false)
            setPaymentNotice(bankMoneyClaimedNotice(result, 'Order'))
            // A credit is a new payment and verified money is waiting again: verifiers have work.
            if (result.kind === 'credit' || result.wasVerified) {
              void notifyFinance({ event: 'finance_submitted', requestNumber: result.requestNumber ?? '', entityId: result.paymentId })
            } else {
              announcePaymentMoved(result.paymentId, result.requestNumber, order.display_number ? `Order ${order.display_number}` : null)
            }
            void loadOrder()
            return null
          }}
          onClose={() => setFindingBankMoney(false)}
        />
      )}

    </OrdersLayout>
  )
}

/** Runs `run` once, after it mounts — for a step that needs the page fully read. */
function RunOnce({ run }: { run: () => void }) {
  const ran = useRef(false)
  useEffect(() => {
    if (ran.current) return
    ran.current = true
    run()
  }, [run])
  return null
}
