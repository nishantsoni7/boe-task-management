'use client'

// One saved PI draft, as the SERVER stored it.
//
// EVERYTHING ON THIS SCREEN COMES OUT OF THE DATABASE.
//
// That is the whole point of the page, and it is worth stating plainly because
// the sibling screen works the opposite way round. /orders/import parses a
// workbook in the tab and shows its own reading; this one shows the reading the
// SERVER made when it re-parsed the same file and persisted the result. Those
// two can in principle disagree, and when they do, what was saved is what
// counts — a reviewer, an approver and a factory all act on the stored record.
//
// So nothing here is carried over from the upload session. No parsed workbook is
// passed through navigation state, no figure is taken from a query string, no
// preview is read out of storage of any kind, and there is no code path that
// renders a product, a price or a picture from anything other than a row this
// page fetched. The one thing the URL supplies is the submission id, and an id
// is only useful to somebody the database already lets read that submission.
//
// AUTHORIZATION IS THE DATABASE'S. There is no ownership check below. RLS
// answers it: order_submissions_select for the record, can_view_order_submission
// for its items, its pictures and its stored objects, and the restrictive module
// gate on top of all of them. A submission this caller may not read comes back
// as no rows, and no rows renders as "not found" — the same answer a genuinely
// missing id gets, so the page cannot be used to discover that a draft exists.
//
// THE PI ITSELF IS STILL NEVER EDITED HERE. Not a price, not a product, not a
// picture. Replacing the document is the upload screen's job — it is the screen
// with a workbook in hand, a parser, a lease and a rollback — so "Change PI"
// below is a LINK to it carrying this submission's id, and not a second
// persistence path grown on a page that has no file.
//
// WHAT THE PAGE NOW WRITES, AND ONLY THROUGH THE DATABASE'S OWN DOORS:
//
//   submit_order_submission_with_advance  the owner hands it to management under
//                                     a declared advance requirement, carrying
//                                     their optional reply when they are
//                                     answering a returned record
//   request_order_submission_changes  a reviewer sends it back, with a note
//   reject_order_submission           a reviewer ends it, with a reason
//   approve_pi_advance_exception      an authorised approver accepts a proposed
//                                     advance below the standard 40%
//   reject_pi_advance_exception       …or refuses it, with a mandatory reason,
//                                     which returns the PI for correction
//
// Each of those is a status move and a declaration, and nothing else. None of
// them writes a figure, a line or an image mapping — those come only from the
// server's own re-parse — and each re-derives the actor, the permission and the
// record's state inside the database before it writes. What this file decides is
// which controls to draw, which is a question about screens and never about
// authority.
//
// AND NOTHING HERE IS A PAYMENT. The advance requirement is a commercial
// condition: what BOE will ask for before the order is worked. No payment is
// created, requested, recorded, confirmed or reconciled by any of it, and the
// screen says so wherever a rupee figure appears beside the word "advance".
//
// HOW THE SCREEN IS ARRANGED, AND WHY IT WAS REARRANGED
// ----------------------------------------------------
// This is one of the most-used pages in the application, and it used to be read
// in the wrong order. The top of it was nearly empty on a desktop, the total and
// the advance condition were buried in a card at the bottom, and every ACTION —
// the employee's submit, the reviewer's send-back, the advance decision — sat
// BELOW the product table. A person opening a PI had to scroll past twelve
// products to discover whether anything was being asked of them, and a reviewer
// had to scroll past them again to find the figure they were deciding on.
//
// The scan order is now the order the questions are actually asked in:
//
//   1  identity      which client, which PI, what state, how big, which file
//   2  overview      who and where · when · WHAT IT IS WORTH and on what
//                    advance condition — all three above the fold
//   3  workflow      what is being asked of THIS viewer, and the controls for it,
//                    with the advance decision as its own band inside the panel
//   4  blocking      why the primary action is disabled, if it is
//   5  products      UNCHANGED — same columns, same head, same thumbnails,
//                    same customization accent, same viewer, same mobile cards
//   6  lower grid    commercial breakdown beside the activity trail
//   7  warnings      quieter than blocking, and out of the way of the actions
//   8  footnote      one muted line
//
// WHAT MOVED OUT OF THIS FILE, AND WHAT DID NOT. The page kept everything with
// authority behind it — the reads, the capability derivation, the RPCs, the
// image signing, the viewer state — and handed the drawing to two page-owned
// modules beside it: ./piDetailView decides what the screen SAYS (pure, tested)
// and ./piDetailSections draws it (presentational, tested by rendering). The
// three-breakpoint arrangement is the `pi-detail-` block at the foot of
// globals.css — the same page-scoped convention the payroll guide uses — so the
// page still has exactly ONE width probe in JavaScript and it is the table's.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { EDIT_PI_LABEL } from '@/components/orders/PiEditor'
import { useProductCosts } from '@/components/orders/useProductCosts'
import { PackagingCard } from '@/components/orders/packaging/PackagingCard'
import { ProductFilesLink, QuotationFilesCard, filesByProduct, useQuotationFiles } from '@/components/orders/QuotationFiles'
import {
  ProductViewBody,
  ProductViewTabs,
  WorkbookRefresh,
  type ProductView,
  type ProductViewRow,
} from '@/components/orders/ProductViews'
import { productCostSummary } from '@/lib/orders/productCostColumns'
import { draftEditPiPageHref, EDIT_PI_OUTCOME_NOTICE, EDIT_PI_OUTCOME_PARAM, editPiPageHref, readEditPiOutcome } from '@/lib/orders/editPiPage'
import { usePiSupportingDocuments } from '@/components/orders/PiSupportingDocuments'
import { PiDiscountWordingNotice } from '@/components/orders/PiInternalDetails'
import { PiOrderDetailsSection } from '@/components/orders/PiOrderDetailsSection'
import { PiSupportingDetails } from '@/components/orders/PiSupportingDetails'
import {
  SALES_DETAILS_COLUMNS,
  SALES_DETAILS_UNAVAILABLE,
  nameSubmitterAsSalesperson,
  orderDetailsReview,
  readSalesDetails,
  salespersonName,
  withOrderDetailsRequirements,
  type OrderDetailsFieldKey,
  type OrderDetailsRow,
  type SalesDetails,
} from '@/lib/orders/salesOrderDetails'
import { orderDatesTimeline } from '@/lib/orders/orderDatesTimeline'
import { AmountMaskRegion, AmountsToggle, useAmountsHidden } from '@/components/orders/AmountMask'
import {
  PiCompletionFacts,
  PiCompletionPanel,
  PiLockedNotice,
  PiNextSteps,
} from '@/components/orders/PiCompletionPanel'
import { SectionChip } from '@/components/orders/PiFormParts'
import {
  PI_LOCKED_TITLE,
  buildCompletionFacts,
  foldedDetailsSummary,
  buildNextSteps,
  buildSubmitChecks,
  joinItemNames,
  describeLockedNotice,
  buildPiCompletion,
  type CompletionItem,
} from '@/lib/orders/piCompletion'
import { Loader2, Pencil } from 'lucide-react'
import { changesSinceReturn, type ResubmissionChanges } from '@/lib/orders/resubmissionChanges'
import {
  PI_COMMISSION_COLUMNS,
  internalDetailsStillOpen, submissionCommissionBlock,
  submitWithInternalDates, withCommission, workbookDateNotes, type SubmissionDates,
} from '@/lib/orders/piInternalDetails'
import { classifyDiscountWording } from '@/lib/orders/discountWording'
import { OrdersRouteFallback } from '@/components/layout/ModuleRouteFallback'
import { FromQuotationMark } from '@/components/quotations/QuotationLinks'
import { MultilineText } from '@/components/ui/MultilineText'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import {
  PiCard,
  PiCardHeader,
  PiFieldRow,
  PiProductThumbnail,
  PiCustomizationCell,
  PiImageViewer,
  PI_THUMBNAIL_SIZE,
  type PiThumbnailProps,
} from '@/components/orders/piPreview'
import { ProductListPdf } from '@/components/orders/ProductListPdf'
import { orderListRows } from '@/lib/productList'
import { PiGalleryToggle, PiProductGallery, noteLabeller, usePictureNotes, type PiProductsMode } from '@/components/orders/PiProductGallery'
import {
  PiBillingPercentageModal,
  PiClientDetailsEditModal,
  PiTermsEditModal,
  PiProductEditModal,
  PiProductReorderModal,
  PI_CHANGE_PI_ONLY,
  PiClientDetailsModal,
  PiRequestCorrectionModal,
  PiScheduleTermsEditModal,
  PiSubmitConfirmModal,
  PiNoteModal,
  PiApproveOrderModal,
  type PiNoteIntent,
} from '@/components/orders/piReviewModals'
import { colors } from '@/lib/tokens'
import type {
  PiClientFieldValues,
  PiTermsFieldValues,
  PiCorrectionSection,
  PiEditSection,
  PiProductFieldValues,
  PiScheduleFieldValues,
} from '@/components/orders/piReviewModals'
import { piReadiness, piReadinessIsEditable } from '@/lib/orders/piReadiness'
import type { UserProfile } from '@/lib/types'
import {
  describeConfirmationFailure,
  matchWorkbookSalesperson,
  orderSalespersonFor,
  validateOrderConfirmation,
  workbookSalespersonHint,
  type OrderConfirmationDraft,
  type OrderConfirmationField,
} from '@/lib/orders/orderConfirmation'
import { useQueryClient } from '@tanstack/react-query'
import { callerModulePermissions, callerProfile } from '@/hooks/queries/usePermissionContext'
import { deriveOrdersCapabilities } from '@/lib/permissions/orders'
import { isPermanentOrderApprover } from '@/lib/permissions/orderApproval'
import { deriveFinanceCapabilities } from '@/lib/permissions/finance'
import { AddPiPaymentModal, PiPaymentDetailsModal } from '@/components/orders/PiPaymentCard'
import { savePaymentUsdRate } from '@/components/orders/PaymentUsdRate'
import { PiPaymentEditDialog } from '@/components/orders/PiPaymentEditDialog'
import { PaymentRequestActivity } from '@/components/PaymentRequestActivity'
import { decidePayment, loadOwnPaymentIds, NO_OWN_PAYMENTS, type PaymentDecision } from '@/lib/finance/paymentDecision'
import {
  describeReservation,
  reservationApprovalMessage,
} from '@/lib/orders/orderNumberReservation'
import {
  PI_PAYMENT_PROOF_RETRY,
  PI_PAYMENT_RECORDED_BODY,
  canAddPiPayment,
  countPiPaymentRows,
  formatMoney,
  formatPercent,
  loadPiPaymentSummary,
  localTodayIso,
  recordPiPayment,
  type PiPaymentFilter,
  type PiPaymentFormState,
  type PiPaymentSummary,
} from '@/lib/finance/piPaymentView'
import { completePaymentEntry, PAYMENT_RECORDED_AND_VERIFIED_BODY } from '@/lib/finance/paymentEntryCompletion'
import { attachPaymentProof, paymentProofSignedUrl } from '@/lib/finance/paymentProof'
import { handOverAfterRecording } from '@/components/finance/WhereIsMoneyNowField'
import { OrderCashCheck } from '@/components/orders/OrderCashCheck'
import { useOrderCashCheck } from '@/hooks/queries/useCashJourneys'
import { EMPTY_ORDER_CASH_ACK, orderCashAckError, orderCashFailureMessage, recordOrderCashException, type OrderCashAck } from '@/lib/orders/orderCashCheck'
import { SubmissionAttempt } from '@/lib/finance/submissionAttempt'
import { fetchAllRows } from '@/lib/supabasePaging'
import {
  changePiHref,
  submitButtonLabel,
  submissionOffersReply,
  describeSubmissionActions,
  describeSubmissionFailure,
  type SubmissionAction,
} from '@/lib/orders/submissionWorkflow'
import {
  PI_ACTIVITY_COLUMNS,
  activityActorIds,
  describeActivityEntries,
  latestSubmissionReply,
  type ActivityEntry,
  type PersistedActivity,
  lastSubmitterId,
} from '@/lib/orders/submissionActivity'
import {
  ADVANCE_REJECTED_INSTRUCTION,
  describeAdvance,
  describeAdvanceActions,
  ownerProductionReason,
} from '@/lib/orders/advanceRequirement'
import { asPaymentPosition, readExceptionReason } from '@/lib/orders/paymentGate'
import { notifyFinance, notifyPiSubmission } from '@/lib/notify'
import { announcePaymentMoved, applyAvailableMoney, availableMoneyUsedNotice, piDecisionMoneyNote, searchAvailableMoney } from '@/lib/finance/availableMoney'
import { bankMoneyClaimedNotice, bankMoneyStartQuery, claimBankMoney, searchBankMoney, type BankMoneyRow } from '@/lib/finance/bankMoneyClaim'
import {
  describeApprovalReadiness,
  describeReviewDecision,
  orderHref,
  orderToOpenAfterApproval,
  piApprovedLine,
  piDecisionIsCurrent,
  readApprovalOutcome,
} from '@/lib/orders/finalApproval'
import {
  buildHeaderRows,
  buildImageViewerItems,
  formatPiDate,
  isRetiredWarning,
  orDash,
  viewerNav,
  type PiDiagnosticEntry,
  type PiViewerItem,
  type PiViewerNav,
} from '@/lib/pi/previewView'
import { parseUsdRate, piCommercialRows, storedMoney } from '@/lib/pi/usdMoney'
import {
  ORDER_FILES_BUCKET,
  PI_DRAFT_DETAIL_COLUMNS,
  PI_DRAFT_IMAGE_URL_TTL_SECONDS,
  PI_DRAFT_ITEM_COLUMNS,
  PI_DRAFT_ITEM_IMAGE_COLUMNS,
  draftStatusLabel,
  draftStatusTone,
  formatDateOnly,
  formatSavedAt,
  persistedCommercial,
  persistedDiagnostics,
  persistedHeader,
  persistedImageUrlMaps,
  persistedProducts,
  toNumber,
  type PersistedItem,
  type PersistedItemImage,
  type PersistedProduct,
  type PersistedSubmission,
  draftMadeNotice,
} from '@/lib/orders/draftsView'
// ── The page's own view layer ──
//
// What the screen SAYS lives in piDetailView (pure, tested); what it DRAWS lives
// in piDetailSections (presentational, tested by rendering); how it is arranged
// at three breakpoints lives in the CSS module. This file keeps the reads, the
// permissions and the RPCs, which is the part that has authority behind it.
import {
  buildBillingSummary,
  bandTotal,
  buildBreakdownView,
  buildClientDetails,
  buildDateSummary,
  buildPaymentStatusView,
  buildSubmissionContext,
  commercialBreakdownRows,
  describeApprovedOrder,
  describeWorkflowPanel,
  omitDash,
  advanceShortfall,
} from './piDetailView'
import {
  PiActivityTimeline,
  PiRecentActivity,
  PiAdvanceBand,
  PiBlockingPanel,
  PiCommercialBreakdown,
  PI_DETAIL_PRODUCT_THUMBNAIL,
  PiDetailProductHead,
  PiPaymentStatusCard,
  PiProductTotalsRow,
  PiTopCard,
  PiSavedStrip,
  PiStoredCopyNote,
  PiWarningPanel,
  PiWorkflowPanel,
  statusTone,
} from './piDetailSections'

const MOBILE_BREAKPOINT = 768

/** Everything the screen renders, assembled from the four reads. */
type Draft = {
  submission: PersistedSubmission
  products: PersistedProduct[]
  representativeByRow: ReadonlyMap<number, string>
  customizationByRow: ReadonlyMap<number, readonly string[]>
  /** Stored pictures this caller could not get a URL for. */
  unresolvedImages: number
  viewerItems: readonly PiViewerItem[]
  blocking: PiDiagnosticEntry[]
  warnings: PiDiagnosticEntry[]
  /** The append-only history, newest first, already resolved to names. */
  activity: ActivityEntry[]
  /** What Sales changed between the last return for changes and the latest
   *  submission, from the same trail. Null for a first submission. */
  resubmission: ResubmissionChanges | null
  /** Who submitted it, and who rejected it. Null when the record has not
   *  reached that state, or when the name could not be resolved. */
  submitterName: string | null
  /** Who pressed Submit last (the history's newest 'submitted' actor), for the
   *  "Submitted by" line only. Falls back to submitterName. */
  lastSubmitterName: string | null
  rejectedByName: string | null
  /** Who proposed the advance exception, and who settled it. Resolved in the
   *  SAME users read as every other name on this page. */
  advanceRequesterName: string | null
  advanceDeciderName: string | null
  /** Who verified the figures for finance, when there is a verification. */
  financeVerifierName: string | null
  /** Who approved the PI itself (20261119000000), resolved the same way. */
  piApproverName: string | null
  /**
   * The official number of the Order this PI became, or null.
   *
   * NULL IS A REAL ANSWER, not a failure: an Order is visible to its requester,
   * to operations, to an admin and to a holder of orders.view_all, and a finance
   * verifier is none of those. Read from public.orders under the caller's own
   * RLS, never reconstructed here — the browser has no opinion about an Order
   * number and must not acquire one.
   */
  orderDisplayNumber: string | null
}

type Load =
  | { kind: 'loading' }
  /** Missing OR not visible to this caller. One answer for both, on purpose. */
  | { kind: 'unavailable' }
  | { kind: 'failed' }
  | { kind: 'ready'; draft: Draft }

/**
 * A refusal whose sentence is already written for the reader — the internal
 * dates' save, inside Submit — shown as it is, instead of being re-worded as a
 * submission failure it was not.
 */
const OWN_MESSAGE = 'ownMessage'
const ownMessage = (error: unknown): string | null => {
  const e = error as { message?: unknown; [OWN_MESSAGE]?: unknown } | null
  return e && e[OWN_MESSAGE] === true && typeof e.message === 'string' ? e.message : null
}

const diagnosticEntries = (value: unknown): PiDiagnosticEntry[] =>
  persistedDiagnostics(value)
    .map(entry => ({
      code: entry.code,
      message: entry.message,
      location:
        entry.row !== null && entry.cell ? `Row ${entry.row} · ${entry.cell}`
        : entry.row !== null ? `Row ${entry.row}`
        : entry.cell ? `Cell ${entry.cell}`
        : null,
      row: entry.row,
    }))
    .sort((a, b) => {
      if (a.row !== b.row) {
        if (a.row === null) return 1
        if (b.row === null) return -1
        return a.row - b.row
      }
      return a.code.localeCompare(b.code)
    })

export default function PiDraftDetailPage() {
  return (
    <Suspense fallback={<OrdersRouteFallback />}>
      <PiDraftDetailPageInner />
    </Suspense>
  )
}

function PiDraftDetailPageInner() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()

  const submissionId = params.submissionId as string
  // Design Files and Client PO offered where the PI is sent (20270112000000 §11).
  const supporting = usePiSupportingDocuments(supabase, submissionId)
  /**
   * The one thing the query string is trusted for: whether to congratulate.
   *
   * It carries no data and decides nothing about what is displayed. Somebody
   * who adds ?saved=1 to a link sees a banner over a record that is loaded,
   * checked and rendered exactly as it would be without it.
   */
  const justSaved = searchParams.get('saved') === '1'
  // The same kind of message from "Make PI draft" on a lead, and from Edit PI on its way back (owner, 9 Dec 2026).
  const madeNotice = draftMadeNotice(searchParams.get('made'), searchParams.get('extras'), searchParams.get('choices'))
  const editOutcome = readEditPiOutcome(searchParams.get(EDIT_PI_OUTCOME_PARAM))
  // Edit PI says it heard the press at once; the app's loader only shows after 1.2 s.
  const [openingEditor, setOpeningEditor] = useState(false)

  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  // The capabilities are applied: until then a PI that has arrived is not drawn, so its controls never appear late.
  const [capsKnown, setCapsKnown] = useState(false)
  // Hide amounts: a display preference kept for this browser session. It masks
  // what is drawn and changes nothing about who may see, or what is stored.
  const [amountsHidden, setAmountsHidden] = useAmountsHidden()
  // The optional order highlight as the box last read it, for the checklist.
  const [highlightRead, setHighlightRead] = useState<{ available: boolean; remark: string | null } | null>(null)
  /**
   * A QUIET re-read (after a save, or the header's Refresh) that failed.
   *
   * It used to set the whole page to 'failed', so a network blip straight after
   * a successful save replaced the record somebody was reading with an error
   * card. The record now stays; a one-line notice says the refresh did not
   * land, and offers it again. The FIRST load still fails loudly — there is
   * nothing on screen to keep.
   */
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [isMobile, setIsMobile] = useState(false)

  // ── Payments against this PI ──
  // Loaded and refreshed on its OWN, so recording a payment never re-reads the
  // whole submission, its items, its images and its signed workbook URL.
  const [payments, setPayments]           = useState<PiPaymentSummary | null>(null)
  const [paymentsLoading, setPaymentsLoading] = useState(true)
  const [paymentSaving, setPaymentSaving] = useState(false)
  /** The pending payment submission for THIS PI — see recordPayment. */
  const paymentAttemptRef = useRef<{ scope: string; attempt: SubmissionAttempt } | null>(null)
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null)
  const [canAllocatePayment, setCanAllocatePayment] = useState(false)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  /** Which payment dialog is open, if either. The summary card opens both. */
  const [paymentDialog, setPaymentDialog] = useState<'details' | 'add' | null>(null)
  // Product details, F&P Cost or Approvals (owner, 2026-10-30). The slide only
  // plays once someone has switched, never when the page first draws.
  const [productView, setProductView] = useState<ProductView>('details')
  const [productViewMoved, setProductViewMoved] = useState(false)
  const [productsMode, setProductsMode] = useState<PiProductsMode>('list')
  const pictureNotes = usePictureNotes(submissionId)
  // The payment whose Edit form is open (the payments dialog is hidden meanwhile).
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null)
  // Which rows Payment details opens on: every one, or the rows behind one of
  // the status card's figures. The dialog can switch views itself once open.
  const [paymentFilter, setPaymentFilter] = useState<PiPaymentFilter>('all')
  // The client dialog behind the name in the summary card. Nothing is
  // fetched for it — it reads the submission the page already holds.
  const [clientDialog, setClientDialog] = useState(false)
  // The billing-percentage editor, and its own in-flight and failure state. It
  // writes, so it cannot share the read-only client dialog's shape.
  /**
   * can_edit_order_submission's own answer for this viewer and this record.
   * Resolved with the page's other reads and refreshed by every reload, so a
   * record that leaves draft stops offering the control without a new request.
   */
  const [canEditSubmission, setCanEditSubmission] = useState(false)
  /**
   * can_admin_edit_order_submission's answer: an ACTIVE ADMIN, at any stage.
   *
   * Kept as its own value rather than folded into the one above, because the
   * two are not the same authority and the difference is visible to the reader:
   * an admin amending a submitted PI must give a reason, and an owner shaping
   * their own draft must not be asked for one.
   */
  const [canAdminAmend, setCanAdminAmend] = useState(false)

  // ── The Order number ──
  //
  // The number (a held reservation, if an older draft has one) arrives WITH the
  // record. There is no action: since 20270114000000 a PI Draft reserves no
  // number, and the Order's is allotted when the PI is approved.
  const [copiedNumber, setCopiedNumber] = useState(false)
  /** null = closed; otherwise the section being edited. */
  const [editSection, setEditSection] = useState<PiEditSection | null>(null)
  /**
   * WHICH PRODUCT LINE, not just "the products section".
   *
   * update_order_submission_item_details writes ONE line, so the dialog is
   * opened against one line and the id is the state. Reordering is a separate
   * write over every line at once, so it is a separate flag rather than a
   * fourth section.
   */
  const [productEditId, setProductEditId] = useState<string | null>(null)
  const [reorderOpen, setReorderOpen] = useState(false)
  const [productSaving, setProductSaving] = useState(false)
  const [productFailure, setProductFailure] = useState<string | null>(null)
  const clientEditOpen = editSection === 'client'
  const [clientSaving, setClientSaving] = useState(false)
  const [clientFailure, setClientFailure] = useState<string | null>(null)
  /**
   * The row version the page last READ, held separately from the load state so
   * the save callback can close over it without depending on where the
   * submission binding happens to be derived.
   */
  const [rowVersion, setRowVersion] = useState<number | null>(null)
  /** The version the PI first loaded with: the cost sheet was already read at it, so it is not read again for it. */
  const [firstRowVersion, setFirstRowVersion] = useState<number | null>(null)
  /** Bumped when the cost sheet panel closes: a value may have been typed there. */
  const [costSheetSaves, setCostSheetSaves] = useState(0)
  /**
   * THE COST SHEET, for the product list's fabric and packing columns (owner,
   * 2026-10-30): the sheet's own one read, taken by its own hook so the page's
   * counted reads are unchanged. Re-read when the PI is (a quantity may have
   * changed) and when the panel closes. Undefined while it is being read.
   * Not re-read when the version first arrives (17 Nov 2026: that read the same sheet twice on every load).
   */
  const costsVersion = rowVersion !== null && rowVersion !== firstRowVersion ? rowVersion : ''
  const productCosts = useProductCosts(submissionId, `${costsVersion}:${costSheetSaves}`)
  const quotationFiles = useQuotationFiles(submissionId)
  const [correctionOpen, setCorrectionOpen] = useState(false)
  const [correctionSaving, setCorrectionSaving] = useState(false)
  const [correctionFailure, setCorrectionFailure] = useState<string | null>(null)
  const [billingDialog, setBillingDialog] = useState(false)
  const [billingSaving, setBillingSaving] = useState(false)
  const [billingFailure, setBillingFailure] = useState<string | null>(null)

  /**
   * WHO IS LOOKING, AND WHAT THEY MAY DO — resolved for the SIGNED-IN account.
   *
   * Never a View As target: impersonation shows an administrator what somebody
   * else sees and must not lend or borrow the authority to submit or to review.
   * Both values decide which controls are drawn and nothing more; every RPC
   * behind those controls re-derives the same facts in the database.
   */
  const [viewerId, setViewerId] = useState<string | null>(null)
  const [canCreate, setCanCreate] = useState(false)
  const [canReview, setCanReview] = useState(false)
  /**
   * orders.approve_advance_exception — the SEPARATE authority to settle a
   * proposed advance. Independent of canReview in both directions, exactly as
   * the database has it.
   */
  const [canDecideAdvance, setCanDecideAdvance] = useState(false)
  /**
   * The authority to APPROVE OR REJECT A PENDING PAYMENT — finance.approve with
   * Finance module entry, resolved exactly as the Finance screens resolve it
   * (caps.canApprovePayment).
   *
   * The same capability the finance check above reads, kept under its own name
   * because it answers a different question. It draws the payment decision
   * controls in Payment details and NOTHING ELSE: no PI edit, no Change PI, no
   * Order approval and no wider visibility. The approval RPC and the
   * approver-decide policy re-derive it on every decision.
   */
  const [canApprovePayments, setCanApprovePayments] = useState(false)
  /** The administrator override on separating payment entry from decision. */
  const [canDecideOwnPayments, setCanDecideOwnPayments] = useState(false)
  /**
   * Finance module entry: a payment's own history inside Payment details, the
   * Order page's rule for View details. Reads only; RLS decides again.
   */
  const [canViewPaymentActivity, setCanViewPaymentActivity] = useState(false)

  /** Which decision dialog is open, if any. */
  const [dialog, setDialog] = useState<
    'submit' | 'approve' | 'approve_pi' | 'create_order' | PiNoteIntent | null
  >(null)
  const [acting, setActing] = useState(false)
  const [actionFailure, setActionFailure] = useState<string | null>(null)
  /**
   * THE FOUR FIELDS THE CONFIRMED ORDER IS BUILT FROM (20261201000000).
   *
   * Held by the page rather than the dialog so a refusal keeps what was
   * already chosen — being sent back to an empty form because one field was
   * missing is how people learn to distrust a dialog.
   *
   * The two dates START from what the PI itself states, so the approver
   * confirms a date the document already carried rather than retyping it. Both
   * are still editable and both are still required: order_confirmation_date is
   * often absent, and due_date is null whenever the PI stated a commitment
   * ("6 weeks from confirmation") rather than a calendar date — see
   * src/lib/orders/dueDate.ts.
   */
  const [confirmation, setConfirmation] = useState<OrderConfirmationDraft>({
    salesperson: null, confirmDate: null, dueDate: null, leadSource: null,
  })
  const [confirmationField, setConfirmationField] = useState<OrderConfirmationField | null>(null)
  // Cash on this PI that has not reached the company (20270414000000): read only
  // while a dialog that creates an Order is open; the tick and reason are the
  // approver's, reset whenever the dialog closes.
  const cashCheck = useOrderCashCheck(submissionId, dialog === 'approve' || dialog === 'create_order')
  // Keyed by the dialog it was typed in, so closing and reopening starts clean
  // without an effect.
  const [cashAckState, setCashAckState] = useState<{ dialog: typeof dialog; ack: OrderCashAck }>({ dialog: null, ack: EMPTY_ORDER_CASH_ACK })
  const cashAck = cashAckState.dialog === dialog && dialog !== null ? cashAckState.ack : EMPTY_ORDER_CASH_ACK
  const setCashAck = useCallback((ack: OrderCashAck) => setCashAckState({ dialog, ack }), [dialog])
  /** Who may be named as the salesperson. Read once, with the record. */
  const [salespeople, setSalespeople] = useState<{ id: string; name: string }[]>([])
  // The salesperson and lead source Sales chose on this PI (20270211000000).
  const [salesDetails, setSalesDetails] = useState<SalesDetails>(SALES_DETAILS_UNAVAILABLE)
  // Set by the readiness checklist and the commission card: open the Internal
  // order details form and focus this field. The nonce re-fires a repeat press.
  const [detailsFocus, setDetailsFocus] = useState<{ field: OrderDetailsFieldKey; nonce: number } | null>(null)
  // A complete PI details card is folded until the reader opens it (Phase 2, 2026-12-09);
  // arriving from Edit PI's "Upload files" (#pi-draft-attachments) opens it, as does any door into it.
  /** The full activity trail under the Products card, opened from the recent events in its foot. */
  const [activityOpen, setActivityOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(() => typeof window !== 'undefined' && window.location.hash === '#pi-draft-attachments')
  const focusOrderDetails = (field: OrderDetailsFieldKey) => { setDetailsOpen(true); setDetailsFocus({ field, nonce: Date.now() }) }
  /**
   * What the approval RPC returned, kept ONLY so the number is on screen the
   * instant the call commits.
   *
   * It is not the source of truth and never outranks the record: loadDraft
   * re-reads public.orders under the caller's own RLS immediately afterwards,
   * and the strip prefers that value. This exists for the one case the re-read
   * cannot cover — an approver who created the Order but cannot select it — so
   * the person who just pressed the button is still told the number they
   * allocated.
   */
  const [approval, setApproval] = useState<ReturnType<typeof readApprovalOutcome>>(null)

  const thumbnailRefs = useRef(new Map<string, HTMLButtonElement | null>())
  const viewerOpenedFrom = useRef<string | null>(null)
  /** Belt and braces against a double click: state updates are async, this is
   *  not, so two clicks in the same tick cannot both start a write. */
  const actingRef = useRef(false)

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  /**
   * Load the stored draft: the record, its product lines, its pictures, and
   * time-limited URLs for those pictures.
   *
   * THE BUCKET STAYS PRIVATE. Nothing here builds a public URL — there is none
   * to build. Each object is signed on demand through the caller's own session,
   * so the storage policies decide again, per object, whether this person may
   * see this picture. A refusal yields no URL and the table shows its honest
   * "No image" box rather than a broken one.
   *
   * `quiet` keeps the record on screen while it is re-read. The first load has
   * nothing to show and correctly shows the loading screen; a REFRESH does, and
   * blanking a page somebody is reading — losing their scroll position and
   * closing whatever they had open — is not what pressing refresh asks for. The
   * header's own spinner is the feedback, and the new data replaces the old in
   * one commit when it arrives.
   */
  const loadDraft = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) setLoad({ kind: 'loading' })
    setRefreshFailed(false)

    const submissionRead = supabase
      .from('order_submissions')
      .select(PI_DRAFT_DETAIL_COLUMNS)
      .eq('id', submissionId)
      .maybeSingle()

    // ── EVERY READ THAT NEEDS ONLY THE SUBMISSION ID, IN ONE TRIP ──
    //
    // The history used to be awaited far below this group: after the item
    // rows, after the pictures were signed, behind two things it does not read.
    // It needs the submission id and nothing else, and this function has that
    // before it reads anything at all — so it joins the group rather than
    // queueing behind it, and every name that follows from it resolves a whole
    // round trip sooner.
    //
    // AND THE GROUP STARTS WITH THE RECORD ITSELF, not after it (usability
    // pass, measured: one ~250-350ms round trip off every open of a PI). None
    // of these reads uses the submission row — only its id, which is in the
    // URL — and each is the same query under the same RLS as before. If the
    // record turns out to be missing or not the reader's, their answers are
    // simply not used: RLS returns them nothing for a submission the reader
    // cannot see, and the page says "not available" exactly as it did.
    const detailReads = Promise.all([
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
      /**
       * MAY THIS VIEWER STILL EDIT THIS RECORD — asked of the database, which is
       * the only thing that actually decides.
       *
       * describeSubmissionActions answers this for the OWNER, and correctly, but
       * can_edit_order_submission also admits an active admin. Restating that
       * second branch in the browser would mean reading users.role here, which
       * this page deliberately does not do, and would put a copy of an authority
       * rule somewhere it could drift from the original. So the original is
       * called instead: it is `security definer`, granted to `authenticated`,
       * revoked from anon, and takes nothing but a submission id.
       *
       * IN THE EXISTING PARALLEL LOAD, not on demand: one more round trip that
       * already overlaps two others, rather than a request each time a dialog
       * opens. A failure resolves to false — the control disappears, and the RPC
       * behind it would refuse anyway.
       */
      supabase.rpc('can_edit_order_submission', { p_submission_id: submissionId }),
      // THE SECOND AUTHORITY, asked separately because it answers a different
      // question. can_edit_order_submission is the OWNER rule and is false the
      // moment a PI is submitted — for everybody, admins included, because the
      // actor test sits behind the state test. An active admin may correct a PI
      // at any stage, and only can_admin_edit_order_submission knows that.
      supabase.rpc('can_admin_edit_order_submission', { p_submission_id: submissionId }),

      /**
       * THE HISTORY, PAGED, because a submission that goes back and forth a few
       * times accumulates rows and PostgREST silently caps a response at 1000.
       * A truncated history is worse than none: it looks complete.
       *
       * Ordered by id for paging — a deterministic unique column is what makes
       * range paging return each row exactly once — and re-ordered by time for
       * display, which describeActivityEntries does.
       */
      fetchAllRows<PersistedActivity>((from, to) =>
        supabase
          .from('order_submission_activity')
          .select(PI_ACTIVITY_COLUMNS)
          .eq('submission_id', submissionId)
          .order('id', { ascending: true })
          .range(from, to)),

      /**
       * THE MIDDLEMAN COMMISSION (20270122000000 §1b): its own table, which RLS
       * shows only to the salesperson/submitter, the assigned reviewer, an
       * active admin or orders.view_pi_commission. No row is also what an
       * unanswered PI returns, so the reader rule itself is asked alongside —
       * and a failure of either reads as "Restricted", never as an answer.
       */
      supabase
        .from('order_submission_middleman_commissions')
        .select(PI_COMMISSION_COLUMNS)
        .eq('submission_id', submissionId)
        .maybeSingle(),
      supabase.rpc('can_read_order_submission_commission', { p_submission_id: submissionId }),

      /**
       * THE SALESPERSON AND LEAD SOURCE SALES CHOSE (20270211000000), in their
       * own read: a database that does not have the two columns yet answers
       * with an error, which means "not available" — never a failed page.
       */
      supabase
        .from('order_submissions')
        .select(SALES_DETAILS_COLUMNS)
        .eq('id', submissionId)
        .maybeSingle(),
    ])
    // Handled here too, so a group whose answer is discarded (the record is
    // missing) can never surface as an unhandled rejection.
    detailReads.catch(() => {})

    const { data: submission, error } = await submissionRead

    if (error) {
      if (quiet) { setRefreshFailed(true); return }
      setLoad({ kind: 'failed' }); return
    }
    // No row means either "no such submission" or "not yours". The page must
    // not distinguish them, and neither does this branch.
    if (!submission) { setLoad({ kind: 'unavailable' }); return }

    const [itemsResult, imagesResult, editableResult, adminEditResult, activityRows, commissionResult, commissionReadable, salesResult] = await detailReads

    if (itemsResult.error || imagesResult.error) {
      if (quiet) { setRefreshFailed(true); return }
      setLoad({ kind: 'failed' }); return
    }

    setSalesDetails(readSalesDetails(salesResult.error ? null : salesResult.data))

    // FAIL CLOSED. A capability that could not be resolved is not a capability.
    setCanEditSubmission(editableResult.error ? false : editableResult.data === true)
    setCanAdminAmend(adminEditResult.error ? false : adminEditResult.data === true)

    const products = persistedProducts((itemsResult.data ?? []) as unknown as PersistedItem[])
    const images = (imagesResult.data ?? []) as unknown as PersistedItemImage[]
    const row = withCommission(
      submission as unknown as PersistedSubmission,
      commissionResult.error ? null : (commissionResult.data as unknown as Parameters<typeof withCommission>[1]),
      !commissionResult.error && !commissionReadable.error && commissionReadable.data === true,
    )
    const history = activityRows.ok ? activityRows.rows : []

    const paths = [...new Set(images.map(i => i.storage_path).filter(Boolean))]

    // ONE users read for every name on the page: the actors in the history, the
    // submitter and the reviewer who rejected it. A query per row would be a
    // dozen round trips to print four names.
    const actorIds = activityActorIds(history, [
      row.submitted_by,
      row.rejected_by,
      row.advance_exception_requested_by,
      row.advance_exception_decided_by,
      row.finance_verified_by,
      row.approved_by,
      row.pi_approved_by,
    ])

    // ── The Order this PI became ──
    //
    // ONE READ OF ONE NAMED COLUMN, issued only when the record actually
    // names an Order, and under the CALLER'S OWN RLS: a viewer who may not
    // see the Order gets no row, no number and no link, rather than a number
    // they were not entitled to. A failure here is not a page failure — the
    // PI is still readable and still says it was approved.
    const approvedOrderQuery = (orderId: string) =>
      supabase
        .from('orders')
        .select('display_number')
        .eq('id', orderId)
        .maybeSingle()

    // ── THE THREE READS THAT FOLLOW FROM THAT GROUP, ALSO TOGETHER ──
    //
    //   the pictures  signed from the image rows
    //   the names     resolved from the history and the record's own actors
    //   the Order     the one this PI became, named by the record itself
    //
    // Not one of them reads another's answer, and they ran one after the next —
    // so a PI with pictures, a history and an Order spent three round trips
    // where one does. Each is still the same read under the same RLS, and all
    // three are awaited before the page is marked ready, so nothing draws from
    // a half-loaded state.
    const [signedResult, peopleResult, orderResult] = await Promise.all([
      // THE BUCKET STAYS PRIVATE. Nothing here builds a public URL — there is
      // none to build. Each object is signed through the caller's own session,
      // so the storage policies decide again, per object, whether this person
      // may see this picture. A refusal yields no URL and the row shows its
      // honest "No image" box rather than a broken one.
      paths.length > 0
        ? supabase
            .storage
            .from(ORDER_FILES_BUCKET)
            .createSignedUrls(paths, PI_DRAFT_IMAGE_URL_TTL_SECONDS)
        : Promise.resolve({ data: [] as { path?: string | null; signedUrl?: string; error?: unknown }[] }),

      // Two safe columns, named explicitly: `select('*')` on public.users is a
      // permission error, and a display name is all this page needs.
      actorIds.length > 0
        ? supabase.from('users').select('id, full_name').in('id', actorIds)
        : Promise.resolve({ data: [] as { id: string; full_name: string | null }[] }),

      row.order_id ? approvedOrderQuery(row.order_id) : Promise.resolve({ data: null }),
    ])

    const signedByPath = new Map<string, string>()
    for (const row of (signedResult.data ?? []) as { path?: string | null; signedUrl?: string; error?: unknown }[]) {
      if (row?.path && row.signedUrl && !row.error) signedByPath.set(row.path, row.signedUrl)
    }

    const urls = persistedImageUrlMaps(products, images, signedByPath)

    const namesById = new Map<string, string>()
    for (const person of (peopleResult.data ?? []) as { id: string; full_name: string | null }[]) {
      if (person?.id && person.full_name) namesById.set(person.id, person.full_name)
    }

    const approvedOrderNumber = (orderResult.data as { display_number?: string | null } | null)?.display_number
    const orderDisplayNumber: string | null =
      typeof approvedOrderNumber === 'string' && approvedOrderNumber.trim() !== ''
        ? approvedOrderNumber.trim()
        : null

    // The version this render is based on, for optimistic concurrency.
    setRowVersion(typeof row.row_version === 'number' ? row.row_version : null)
    if (typeof row.row_version === 'number') { const v = row.row_version; setFirstRowVersion(f => f ?? v) }

    // THE TWO DATES THE PI ALREADY STATES, offered as the starting point for
    // the confirmation dialog. `?? prev` and never an overwrite: a quiet
    // re-read after some other action must not discard a date the approver has
    // already chosen in the open dialog.
    setConfirmation(prev => ({
      ...prev,
      confirmDate: prev.confirmDate ?? (row.order_confirmation_date ?? null),
      dueDate:     prev.dueDate     ?? (row.due_date ?? null),
    }))

    setLoad({
      kind: 'ready',
      draft: {
        submission: row,
        financeVerifierName: row.finance_verified_by
          ? namesById.get(row.finance_verified_by) ?? null : null,
        piApproverName: row.pi_approved_by
          ? namesById.get(row.pi_approved_by) ?? null : null,
        orderDisplayNumber,
        activity: describeActivityEntries(history, namesById, formatSavedAt),
        resubmission: changesSinceReturn(history),
        submitterName: row.submitted_by ? namesById.get(row.submitted_by) ?? null : null,
        lastSubmitterName: namesById.get(lastSubmitterId(history) ?? row.submitted_by ?? '') ?? null,
        rejectedByName: row.rejected_by ? namesById.get(row.rejected_by) ?? null : null,
        advanceRequesterName: row.advance_exception_requested_by
          ? namesById.get(row.advance_exception_requested_by) ?? null : null,
        advanceDeciderName: row.advance_exception_decided_by
          ? namesById.get(row.advance_exception_decided_by) ?? null : null,
        products,
        representativeByRow: urls.representativeByRow,
        customizationByRow: urls.customizationByRow,
        unresolvedImages: urls.unresolved,
        // The same helper the import preview uses, so a picture is labelled and
        // ordered identically before and after the save.
        viewerItems: buildImageViewerItems(products, urls),
        blocking: diagnosticEntries(row.parse_blocking_issues),
        // A draft saved before 2026-09-27 may still carry the two workbook-date
        // warnings; the dates are asked for at Submit, so they are not shown.
        warnings: diagnosticEntries(row.parse_warnings).filter(entry => !isRetiredWarning(entry.code)),
      },
    })
  }, [supabase, submissionId])

  useEffect(() => {
    let active = true

    const run = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.replace('/login'); return }

      // THE PI ITSELF STARTS NOW, beside the group below (2026-11-17, page speed): its reads need only the
      // address and the session, never the capabilities, which decide only the controls. The page is not drawn
      // until both are in (capsKnown), so nothing appears without its buttons.
      const draftRead = loadDraft()

      // THE PROFILE JOINS THE TWO PERMISSION READS rather than preceding them.
      // All three need only the session's user id, and the controls need the
      // capabilities, so this is the difference between three waits and two.
      //
      // A failed permission read still resolves to no capabilities, so the page
      // falls back to what it has always been — a read-only record — rather than
      // offering a control the caller may not have.
      //
      // TWO MODULES, TWO READS, because this screen carries two authorities that
      // must not imply one another. A failure on either resolves to no
      // capabilities for that module alone, so a Finance outage cannot cost
      // somebody their PI review controls and vice versa.
      //
      // THE PROFILE AND BOTH PERMISSION SETS COME FROM WHAT THE ORDERS GUARD JUST READ (2026-11-14) when
      // it is under 30 s old, so only the salespeople list is a request here and the draft below starts
      // after one request instead of the slowest of four. After 30 s the page asks the database, as before.
      const [me, ordersPermissions, financePermissions, { data: people }] = await Promise.all([
        callerProfile(qc, session.user.id),
        callerModulePermissions(qc, supabase, session.user.id, 'orders'),
        callerModulePermissions(qc, supabase, session.user.id, 'finance'),
        // WHO MAY BE NAMED AS THE SALESPERSON on the Order this PI becomes.
        // Two safe columns, named explicitly — `select('*')` on public.users is
        // a permission error — and issued INSIDE the group the page already
        // waits for, so it costs no extra latency. It decides what the control
        // OFFERS; approve_order_submission re-checks the id it is given.
        supabase
          .from('users')
          .select('id, full_name')
          .eq('is_active', true)
          .order('full_name', { ascending: true }),
      ])
      const role = (me as UserProfile | null)?.role
      const caps = deriveOrdersCapabilities(role, ordersPermissions)
      const financeCaps = deriveFinanceCapabilities(role, financePermissions)

      if (!active) return
      setProfile((me as UserProfile) ?? null)
      setViewerId(session.user.id)
      setCanCreate(caps.canCreateOrder)
      setCanReview(caps.canApproveOrderSubmission)
      setCanDecideAdvance(caps.canApproveAdvanceException)
      // The payment decision controls, from the SAME Finance capability the
      // Finance screens read. Deliberately not derived from any Orders
      // capability, and deliberately granting nothing on the PI itself.
      setCanApprovePayments(financeCaps.canApprovePayment)
      setCanDecideOwnPayments(financeCaps.canDecideOwnPayment)
      setCanViewPaymentActivity(financeCaps.canUsePayments)
      // finance.allocate — the PROTECTED action, never a preset, and the only
      // Finance capability that opens payment entry. Wider Finance access
      // (view, view_all, approve, manage) deliberately does not, which is the
      // same rule record_pi_submission_payment() enforces server-side.
      setCanAllocatePayment(financeCaps.canAllocatePayment)
      setSalespeople(
        ((people ?? []) as { id: string; full_name: string | null }[])
          .filter(person => person.id && person.full_name)
          .map(person => ({ id: person.id, name: person.full_name as string })),
      )
      setCapsKnown(true)
      await draftRead
    }

    run()
    return () => { active = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submissionId])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  /**
   * Run one decision, then re-read the record QUIETLY.
   *
   * THE RPC IS THE AUTHORITY, not the button that called it. Each of the three
   * re-derives the actor, the permission, the ownership and the status inside
   * the database under a row lock, so a stale screen, a second tab or a
   * hand-crafted call all end in the same refusal.
   *
   * On success the record is re-read in place: the status, the banner, the
   * controls and the history all come from the persisted row rather than from an
   * optimistic guess, and the page does not blank, scroll or lose an open image
   * viewer while it happens.
   *
   * UNLESS THE DECISION ENDS ON ANOTHER PAGE (`leaveFor`, owner 2026-10-30):
   * the approval that creates the Order opens it instead. Nothing is re-read
   * for a screen nobody will see, and the dialog stays busy until it goes.
   *
   * On failure the dialog stays open with the typed note intact, and what is
   * shown is a fixed sentence chosen by describeSubmissionFailure — never the
   * database's own message, which carries statement text and ids.
   */
  const runAction = useCallback(async (
    action: SubmissionAction,
    call: () => Promise<{ error: unknown; leaveFor?: string | null }>,
    /**
     * A sentence this caller owns for refusals only it can name. Consulted
     * FIRST and only for what it recognises: it returns null for everything
     * else, which then takes the existing path unchanged.
     */
    describeError?: (error: unknown) => string | null,
  ) => {
    if (actingRef.current) return
    actingRef.current = true
    setActing(true)
    setActionFailure(null)
    let leaving = false

    try {
      const { error, leaveFor } = await call()
      if (error) {
        // THE TWO REFUSALS THAT BELONG TO THE RESERVATION, said in their own
        // words first. describeSubmissionFailure has no sentence for either and
        // would fall through to a generic line — which, for the one that means
        // "upload the revised PI", is the difference between an actionable
        // instruction and a dead end. It claims nothing else: anything that is
        // not a reservation refusal returns null and takes the existing path.
        const reservationMessage = reservationApprovalMessage(error)
        setActionFailure(
          describeError?.(error)
          ?? reservationMessage
          ?? describeSubmissionFailure(error, action).message,
        )
        return
      }
      if (leaveFor) {
        // Replace, not push: Back from the Order goes where the PI was opened
        // from, not to a PI whose work is done.
        leaving = true
        router.replace(leaveFor)
        return
      }
      setDialog(null)
      await loadDraft({ quiet: true })
    } finally {
      if (!leaving) {
        actingRef.current = false
        setActing(false)
      }
    }
  }, [loadDraft, router])

  // ── Payments: load, record, open a proof ─────────────────────────────────
  //
  // ONE round trip, and it is the DATABASE that computes every total: the RPC
  // returns the rows and the five figures already summed in numeric. Nothing
  // here re-derives money, and no unbounded Finance query is ever issued.
  const loadPayments = useCallback(async () => {
    // A caller who may not read payments simply gets no card content. This is
    // never fatal to the page: the PI itself is a separate read.
    setPayments(await loadPiPaymentSummary(supabase, submissionId))
    setPaymentsLoading(false)
  }, [supabase, submissionId])

  // WHICH PENDING PAYMENTS THIS VIEWER RECORDED. Separation of entry and
  // decision: a non-admin never approves or rejects their own payment, and the
  // database refuses it (20261211000000). Asked only of a non-admin payment
  // verifier with something pending, so nobody else pays for the read.
  const [ownPaymentIds, setOwnPaymentIds] = useState<ReadonlySet<string>>(NO_OWN_PAYMENTS)
  useEffect(() => {
    const pending = (payments?.payments ?? [])
      .filter(p => p.status === 'pending_approval')
      .map(p => p.payment_id)
    if (!canApprovePayments || canDecideOwnPayments || !viewerId || pending.length === 0) return
    let active = true
    const run = async () => {
      const ids = await loadOwnPaymentIds(supabase, pending, viewerId)
      if (active) setOwnPaymentIds(ids)
    }
    void run()
    return () => { active = false }
  }, [supabase, payments, canApprovePayments, canDecideOwnPayments, viewerId])

  // The same shape every other load on this page uses: an inner async runner and
  // an `active` guard, so a navigation away mid-flight cannot set state on an
  // unmounted screen — and so no setState happens synchronously in the effect
  // body.
  useEffect(() => {
    let active = true
    const run = async () => {
      const next = await loadPiPaymentSummary(supabase, submissionId)
      if (!active) return
      setPayments(next)
      setPaymentsLoading(false)
    }
    void run()
    return () => { active = false }
  }, [supabase, submissionId])

  /**
   * Puts the number on the clipboard, and says so.
   *
   * A FAILURE IS NOT REPORTED AS ONE. Clipboard access is refused in plenty of
   * ordinary situations — an insecure origin, a browser setting — and the number
   * is right there, selectable, in the panel. Telling somebody the copy failed
   * when they can simply select it would be noise.
   */
  const copyOrderNumber = useCallback((value: string) => {
    void navigator.clipboard?.writeText(value).then(
      () => setCopiedNumber(true),
      () => undefined,
    )
  }, [])

  /**
   * Records one payment, then uploads its optional proof.
   *
   * THE ORDER MATTERS AND IS DELIBERATE. The payment and its allocation are
   * written atomically by the RPC; the proof needs the payment id that only
   * exists afterwards, and the storage policy authorizes the upload precisely
   * because the row is now there with this caller as its submitter. So a proof
   * failure is reported and the PAYMENT IS KEPT — rolling back a recorded
   * payment because a file did not upload would lose the fact that matters.
   */
  const recordPayment = useCallback(async (
    form: PiPaymentFormState,
    proof: File | null,
    handTo: string | null = null,
    bankRate: number | null = null,
  ): Promise<string | null> => {
    setPaymentSaving(true)
    try {
      // ONE SUBMISSION, ONE PAYMENT — ON THE SERVER (20261219000000). The key
      // is kept until the outcome is known and the proof is attached, so a lost
      // response, a refresh or a proof retry replays the payment already
      // recorded instead of recording it again.
      if (!paymentAttemptRef.current || paymentAttemptRef.current.scope !== submissionId) {
        paymentAttemptRef.current = { scope: submissionId, attempt: new SubmissionAttempt(`pi-payment:${submissionId}`) }
      }
      const attempt = paymentAttemptRef.current.attempt
      const key = attempt.begin(form)

      // The raw database error is consumed inside recordPiPayment and never
      // reaches this file — the PI screens show a fixed sentence, never the
      // database's own words.
      const result = await recordPiPayment(supabase, submissionId, form, key)
      if (!result.ok) {
        if (!result.ambiguous) attempt.settle()
        return result.message
      }

      const paymentId = result.paymentRequestId
      // Before completePaymentEntry, while the payment still waits and its recorder may set it.
      const rateFailed = bankRate && paymentId ? await savePaymentUsdRate(paymentId, bankRate) : null

      if (proof && paymentId) {
        // The payment is already recorded and committed. A proof failure is
        // REPORTED, never compensated by undoing the payment — see the helper.
        const proofError = await attachPaymentProof(supabase, {
          paymentRequestId: paymentId,
          file: proof,
          userId: viewerId,
        })
        if (proofError) {
          // The form STAYS OPEN and the key is KEPT: pressing Record again
          // replays this payment and retries only the proof.
          await loadPayments()
          return PI_PAYMENT_PROOF_RETRY
        }
      }

      // THE LAST CALL (20270120000000): after the proof, never before it. A
      // holder of finance.verify_own_payment has their own payment verified now;
      // for everybody else nothing changes and it waits for verification.
      const completion = await completePaymentEntry(supabase, paymentId)
      attempt.settle()
      setPaymentNotice(completion.verified ? PAYMENT_RECORDED_AND_VERIFIED_BODY : PI_PAYMENT_RECORDED_BODY)
      if (rateFailed) setPaymentNotice('Payment recorded, but its dollar rate was not saved. Open the payments and set the bank’s rate.')
      // HANDED TO SOMEONE (20270413000000): offer the handover now that the
      // payment exists. A failure never undoes the payment; it stays "with you".
      if (handTo && paymentId) {
        const handoverFailed = await handOverAfterRecording(supabase, paymentId, handTo)
        if (handoverFailed) {
          setPaymentNotice(`Payment recorded. Handing it over did not go through: ${handoverFailed} It is shown as with you — hand it over from the Finance page.`)
        }
      }
      // TELL THE VERIFIERS (owner audit, 2026-10-19): a payment recorded here
      // used to reach nobody until someone opened Finance. The same notice the
      // Finance form sends. The record RPC returns only the id, so the route
      // reads the number itself — this screen touches no Finance table.
      if (!completion.verified && paymentId) {
        void notifyFinance({ event: 'finance_submitted', requestNumber: '', entityId: paymentId })
      }
      // ONLY the payment section is refreshed. The submission, its items, its
      // images and its signed workbook URL are untouched.
      await loadPayments()
      return null
    } finally {
      setPaymentSaving(false)
    }
  }, [supabase, submissionId, viewerId, loadPayments])

  // MONEY ALREADY RECEIVED FROM THIS CLIENT (20270506000000): offered inside Add
  // payment, so a transfer already in the system is moved here, never typed in
  // again. The database decides who may and which money qualifies.
  const draftReference = load.kind === 'ready' ? (load.draft.submission.draft_reference ?? null) : null
  const availableMoney = useMemo(() => ({
    search: (amount: string, paymentDate: string) =>
      searchAvailableMoney(supabase, { submissionId }, amount, paymentDate),
    use: async (paymentId: string) => {
      const result = await applyAvailableMoney(supabase, paymentId, { submissionId })
      if (!result.ok) return result.message
      setPaymentDialog(null)
      setPaymentNotice(availableMoneyUsedNotice(result, 'PI'))
      // FINANCE HEARS OF IT, for information only: the money was already received.
      announcePaymentMoved(paymentId, result.requestNumber, draftReference)
      await loadPayments()
      return null
    },
  }), [supabase, submissionId, loadPayments, draftReference])

  // ALREADY IN THE BANK (20271021000000, owner 15 Dec 2026): money in the bank tied
  // to no client — a credit nobody recorded, or a Not identified payment — found by
  // name, amount or UTR and put on this PI. It always waits for Finance.
  const draftClientName = load.kind === 'ready' ? (load.draft.submission.client_name ?? null) : null
  const bankMoney = useMemo(() => ({
    initialQuery: bankMoneyStartQuery(draftClientName),
    search: (query: string) => searchBankMoney(supabase, submissionId, query),
    claim: async (row: BankMoneyRow) => {
      const result = await claimBankMoney(supabase, submissionId, row)
      if (!result.ok) return result.message
      setPaymentDialog(null)
      setPaymentNotice(bankMoneyClaimedNotice(result))
      // A bank credit is a new payment, and verified money is waiting again: the
      // verifiers have something to do. Money already waiting was only moved.
      if (result.kind === 'credit' || result.wasVerified) {
        void notifyFinance({ event: 'finance_submitted', requestNumber: result.requestNumber ?? '', entityId: result.paymentId })
      } else {
        announcePaymentMoved(result.paymentId, result.requestNumber, draftReference)
      }
      await loadPayments()
      return null
    },
  }), [supabase, submissionId, loadPayments, draftReference, draftClientName])

  const openPaymentProof = useCallback(async (paymentId: string) => {
    const url = await paymentProofSignedUrl(supabase, paymentId)
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
  }, [supabase])

  // ONE PAYMENT'S HISTORY, inside its Details in Payment details: Finance's own
  // activity trail, read only when that row is opened. An allocation to this PI
  // is named by its draft reference rather than "a PI".
  const paymentActivity = useCallback((paymentId: string) => (
    <PaymentRequestActivity
      supabase={supabase}
      paymentRequestId={paymentId}
      resolveTarget={(kind, id) => (kind === 'submission' && id === submissionId ? draftReference : null)}
      heading={<div className="pi-pay-details-head">Activity</div>}
    />
  ), [supabase, submissionId, draftReference])

  /**
   * Approve or reject one pending payment, from Payment details.
   *
   * SERVER-GATED DOORS, through the one shared helper — the approval RPC or the
   * rejection RPC, never a direct status write — so the payment ends in the
   * same status, with the same activity entry and
   * the same notifications, whichever screen decided it. Offered only where
   * canApprovePayments is true, and the database re-derives that authority on
   * every call.
   *
   * The summary is re-read whatever the outcome: a decision moves the figures,
   * and a refusal because somebody decided first means the list is stale. What
   * comes back is a fixed sentence, never a database message.
   */
  const decidePendingPayment = useCallback(async (
    paymentId: string,
    decision: PaymentDecision,
    note: string,
  ): Promise<string | null> => {
    const result = await decidePayment(supabase, { paymentId, decision, note })
    await loadPayments()
    return result.ok ? null : result.message
  }, [supabase, loadPayments])

  // The record as loaded — what the Submit dialog's dates are laid over when saved.
  const draftRow = load.kind === 'ready' ? load.draft.submission : null

  /**
   * Submit, with the employee's optional reply on a resubmission.
   *
   * FOUR RPCs, ONE IMPLEMENTATION. The database keeps the original
   * submit_order_submission(uuid), submit_order_submission_with_note(uuid, text)
   * and the percentage-carrying submit_order_submission_with_advance(...), and
   * adds submit_order_submission_with_advance_amount(...) for the declared
   * AMOUNT this screen sends. All four are one line over the same internal
   * function, so the actor, ownership, state, permission and completeness checks
   * are identical whichever door is used.
   *
   * THE AMOUNT IS SENT AND THE PERCENTAGE IS NOT. The database derives the
   * percentage from the amount and the persisted grand total, so a browser
   * cannot send two figures that disagree — and cannot send a percentage at all.
   */
  // The dates this Submit dialog has already saved and confirmed, so a retry
  // after a failed send only sends — it never saves twice. Cleared on open.
  const savedDatesRef = useRef<SubmissionDates | null>(null)

  const submitForApproval = useCallback((
    note: string | null,
    terms: { reason: string | null; paymentTerms: string | null; billingTerms: string | null },
    acknowledgedMissing: string[] = [],
    dates?: SubmissionDates,
    acknowledged = false,
  ) => runAction('submit', async () => {
    // ONE CALL: submit_pi_for_review_with_documents() sends the PI through
    // submit_pi_for_review() unchanged and records the attached Design Files /
    // Client PO (and any confirmed absence) in the same transaction.
    //
    // THE BOE SALESPERSON, when Sales chose nobody (owner, 2026-10-30): the
    // person submitting, named just before the PI is sent — after the dates
    // are saved, while it is still editable — so a submitted PI always names
    // its salesperson and management is not asked for one.
    const send = async () => {
      // An admin submitting somebody else's PI (owner, 2026-12-10) names the
      // PI's owner, never themself: the order stays the salesperson's.
      const own = !draftRow || draftRow.created_by === viewerId || draftRow.submitted_by === viewerId
      const salespersonIfNone = own ? viewerId : (draftRow.created_by ?? viewerId)
      const named = await nameSubmitterAsSalesperson(supabase, submissionId, salesDetails, salespersonIfNone)
      if (named.error) return { data: null, error: named.error }
      return supporting.send({ note, terms, acknowledgedMissing })
    }

    // THE TWO INTERNAL DATES FIRST (2026-09-27). Saved — and, only with the
    // submitter's tick, confirmed — through the Internal details RPC before the
    // PI is sent, because the submission trigger (20270123000000) checks the
    // saved row. submitWithInternalDates owns the order and the wording: a
    // refused save sends nothing; a send that fails after the save says the
    // dates are kept, and a retry does not save them again.
    let data: unknown = null
    if (dates && draftRow) {
      const result = await submitWithInternalDates({
        row: draftRow,
        dates,
        acknowledged,
        savedEarlier: savedDatesRef.current,
        saveDetails: (payload, confirm) => supabase.rpc('save_order_submission_internal_details', {
          p_submission_id: submissionId,
          p_details: payload,
          p_expected_version: rowVersion,
          p_confirm: confirm,
        }),
        send,
        describeSendFailure: failure => describeSubmissionFailure(failure, 'submit').message,
      })
      savedDatesRef.current = result.saved
      if (!result.ok) {
        // The save may have committed: re-read so the page, the dialog's
        // confirmation state and the row version match what is stored.
        if (result.saved) await loadDraft({ quiet: true })
        return { error: result.message ? { message: result.message, [OWN_MESSAGE]: true } : result.error }
      }
      data = result.data
    } else {
      const sent = await send()
      if (sent.error) return { error: sent.error }
      data = sent.data
    }

    // WHO IS TOLD FOLLOWS THE ROUTE THE DATABASE CHOSE, never the one the
    // browser guessed: `exception_requested` comes back from the RPC and is
    // true only when a fresh decision is actually waiting on somebody.
    const requested =
      (data as { exception_requested?: boolean } | null)?.exception_requested === true
    // The card's figures move with the submission (the exception state is part
    // of the position), so the payment section is re-read alongside the record.
    await loadPayments()
    // Fire-and-forget: the submission has already committed, and a
    // notification problem must never undo it.
    if (requested) {
      void notifyPiSubmission({ event: 'pi_exception_requested', submissionId })
    }
    // TAKEN BACK (20271030000000): the approver submitted a returned PI and
    // approved its exception in the same call, so the salesperson is told.
    if ((data as { exception_taken_back?: boolean } | null)?.exception_taken_back === true) {
      void notifyPiSubmission({ event: 'pi_exception_approved', submissionId })
    }
    return { error: null }
  }, ownMessage), [runAction, submissionId, loadPayments, supporting, supabase, rowVersion, draftRow, loadDraft, salesDetails, viewerId])

  /**
   * Accept the proposed advance. THE PI STAYS UNDER REVIEW.
   *
   * No note, by design: approving the condition the employee asked for adds
   * nothing that the decision itself does not already say, and a mandatory field
   * on the positive path is friction for its own sake. The refusal is the one
   * that needs words.
   */
  /**
   * DECLARE, CHANGE OR CLEAR THE BILLING PERCENTAGE.
   *
   * Not through runAction: that one owns the workflow dialog and this editor
   * keeps its own in-flight and failure state, so a validation refusal can be
   * shown inside the dialog with the typed value still on screen.
   *
   * `null` is the clear. The RPC re-derives the authority and the bounds, so a
   * refusal here is the database's answer and not a second opinion.
   */
  const saveBillingPercentage = useCallback(async (value: number | null, reason?: string | null) => {
    if (billingSaving) return
    setBillingSaving(true)
    setBillingFailure(null)
    try {
      const { error } = await supabase.rpc('set_order_submission_billing_percentage', {
        p_submission_id: submissionId,
        p_percentage: value,
        // THE REASON TRAVELS WITH THE WRITE. The database decides whether it is
        // required — an owner shaping a draft needs none, an admin amending a
        // submitted PI does — so this passes whatever was collected and lets
        // ORDER_SUBMISSION_BILLING_REASON_REQUIRED be the authority on it.
        p_reason: reason ?? null,
      })
      if (error) {
        setBillingFailure(
          (error as { message?: string }).message
          ?? 'The billing percentage could not be saved.')
        return
      }
      setBillingDialog(false)
      await loadDraft({ quiet: true })
    } finally {
      setBillingSaving(false)
    }
  }, [billingSaving, supabase, submissionId, loadDraft])

  /**
   * SUPPLY OR CORRECT THE CLIENT AND PARTY DETAILS.
   *
   * Sends only what changed, and the row version it was read at. The RPC
   * re-derives the authority, the staleness and every field rule, so a refusal
   * here is the database's answer and this shows it rather than substituting a
   * sentence of its own — that substitution is exactly what made a missing
   * environment variable look like a refusal on the Order screen.
   */
  const saveClientDetails = useCallback(async (
    changed: PiClientFieldValues,
    reason: string | null,
  ) => {
    if (clientSaving) return
    setClientSaving(true)
    setClientFailure(null)
    try {
      const { error } = await supabase.rpc('update_order_submission_client_details', {
        p_submission_id: submissionId,
        p_fields: changed,
        // The version this dialog was opened at. A concurrent edit moves it and
        // the write is refused instead of silently winning.
        p_expected_version: rowVersion,
        p_reason: reason,
      })
      if (error) {
        setClientFailure((error as { message?: string }).message
          ?? 'The details could not be saved.')
        return
      }
      setEditSection(null)
      await loadDraft({ quiet: true })
    } finally {
      setClientSaving(false)
    }
  }, [clientSaving, supabase, submissionId, rowVersion, loadDraft])

  /**
   * SAVE WHAT THE PI SAYS ABOUT ITSELF — its date of creation, its commercial
   * terms and who provides the fabric.
   *
   * Its own RPC and therefore its own transaction, like every other section.
   * It shares the client editor’s in-flight and failure state because only one
   * section dialog is ever open at a time (`editSection` is a single value), so
   * two sets of flags would be two ways to describe one condition.
   *
   * IT SENDS NO FIGURE. The RPC refuses a fabric COST by name, and the dialog
   * has no control for one: changing who provides the fabric leaves whatever
   * the workbook stated exactly where it was.
   */
  const savePiTerms = useCallback(async (
    changed: PiTermsFieldValues,
    reason: string | null,
  ) => {
    if (clientSaving) return
    setClientSaving(true)
    setClientFailure(null)
    try {
      const { error } = await supabase.rpc('update_order_submission_pi_terms', {
        p_submission_id: submissionId,
        p_fields: changed,
        p_expected_version: rowVersion,
        p_reason: reason,
      })
      if (error) {
        setClientFailure((error as { message?: string }).message
          ?? 'The PI terms could not be saved.')
        return
      }
      setEditSection(null)
      await loadDraft({ quiet: true })
    } finally {
      setClientSaving(false)
    }
  }, [clientSaving, supabase, submissionId, rowVersion, loadDraft])

  /**
   * SAVE THE DATES AND TERMS.
   *
   * Its own RPC and therefore its own transaction, exactly like the client
   * section. One dialog per section rather than one form over both: a single
   * button firing two round trips could leave the PI half-updated with nothing
   * on screen to say which half.
   */
  const saveScheduleTerms = useCallback(async (
    changed: PiScheduleFieldValues,
    reason: string | null,
  ) => {
    if (clientSaving) return
    setClientSaving(true)
    setClientFailure(null)
    try {
      const { error } = await supabase.rpc('update_order_submission_schedule_terms', {
        p_submission_id: submissionId,
        p_fields: changed,
        p_expected_version: rowVersion,
        p_reason: reason,
      })
      if (error) {
        setClientFailure((error as { message?: string }).message
          ?? 'The dates and terms could not be saved.')
        return
      }
      setEditSection(null)
      await loadDraft({ quiet: true })
    } finally {
      setClientSaving(false)
    }
  }, [clientSaving, supabase, submissionId, rowVersion, loadDraft])

  /**
   * CORRECT ONE PRODUCT LINE'S DESCRIPTION.
   *
   * Its own RPC, its own transaction, and its own row version — the item's, not
   * the submission's. The RPC refuses every money key BY NAME with the reason,
   * so a payload that somehow carried a quantity is rejected rather than
   * quietly ignored; this sends only descriptive fields in the first place.
   */
  const saveProductDetails = useCallback(async (
    itemId: string,
    changed: PiProductFieldValues,
    reason: string | null,
  ) => {
    if (productSaving) return
    setProductSaving(true)
    setProductFailure(null)
    try {
      const { error } = await supabase.rpc('update_order_submission_item_details', {
        p_item_id: itemId,
        p_fields: changed,
        p_expected_version: rowVersion,
        p_reason: reason,
      })
      if (error) {
        setProductFailure((error as { message?: string }).message
          ?? 'The product line could not be saved.')
        return
      }
      setProductEditId(null)
      await loadDraft({ quiet: true })
    } finally {
      setProductSaving(false)
    }
  }, [productSaving, supabase, rowVersion, loadDraft])

  /**
   * CHANGE THE ORDER THE LINES ARE PRINTED IN.
   *
   * One write over every line, so it cannot half-apply. The RPC requires the
   * full set of ids — a partial list is refused — which is what stops a stale
   * dialog from dropping a line that was added since it opened.
   */
  const saveProductOrder = useCallback(async (
    orderedIds: string[],
    reason: string | null,
  ) => {
    if (productSaving) return
    setProductSaving(true)
    setProductFailure(null)
    try {
      const { error } = await supabase.rpc('reorder_order_submission_items', {
        p_submission_id: submissionId,
        p_item_ids: orderedIds,
        p_expected_version: rowVersion,
        p_reason: reason,
      })
      if (error) {
        setProductFailure((error as { message?: string }).message
          ?? 'The order of the lines could not be saved.')
        return
      }
      setReorderOpen(false)
      await loadDraft({ quiet: true })
    } finally {
      setProductSaving(false)
    }
  }, [productSaving, supabase, submissionId, rowVersion, loadDraft])

  /**
   * THE OWNER ASKS FOR A CORRECTION.
   *
   * Writes no PI data — the RPC is proved not to, and the dialog says so. The
   * notification goes through the SAME server route the exception events use,
   * which resolves recipients from the database's own authority rather than
   * letting a browser name who hears about it.
   */
  const sendCorrectionRequest = useCallback(async (
    section: PiCorrectionSection, change: string, reason: string,
  ) => {
    if (correctionSaving) return
    setCorrectionSaving(true)
    setCorrectionFailure(null)
    try {
      const { error } = await supabase.rpc('request_order_submission_correction', {
        p_submission_id: submissionId,
        p_section: section,
        p_requested_change: change,
        p_reason: reason,
      })
      if (error) {
        setCorrectionFailure((error as { message?: string }).message
          ?? 'The request could not be sent.')
        return
      }
      setCorrectionOpen(false)
      void notifyPiSubmission({ event: 'pi_correction_requested', submissionId })
      await loadDraft({ quiet: true })
    } finally {
      setCorrectionSaving(false)
    }
  }, [correctionSaving, supabase, submissionId, loadDraft])

  const approveException = useCallback(() => runAction('approve_exception', async () => {
    const { error } = await supabase.rpc('approve_pi_advance_exception', {
      p_submission_id: submissionId,
    })
    if (!error) {
      // The position changes with the decision, so the card is re-read; the
      // owner is told, because the outcome is theirs to act on.
      await loadPayments()
      void notifyPiSubmission({ event: 'pi_exception_approved', submissionId })
    }
    return { error }
  }), [runAction, supabase, submissionId, loadPayments])

  const rejectException = useCallback((reason: string) => runAction('reject_exception', async () => {
    const { error } = await supabase.rpc('reject_pi_advance_exception', {
      p_submission_id: submissionId,
      p_reason: reason,
    })
    if (!error) {
      await loadPayments()
      void notifyPiSubmission({ event: 'pi_exception_rejected', submissionId })
    }
    return { error }
  }), [runAction, supabase, submissionId, loadPayments])

  const requestChanges = useCallback((note: string) => runAction('request_changes', async () => {
    const { error } = await supabase.rpc('request_order_submission_changes', {
      p_submission_id: submissionId,
      p_note: note,
    })
    return { error }
  }), [runAction, supabase, submissionId])

  const rejectSubmission = useCallback((reason: string) => runAction('reject', async () => {
    const { error } = await supabase.rpc('reject_order_submission', {
      p_submission_id: submissionId,
      p_reason: reason,
    })
    return { error }
  }), [runAction, supabase, submissionId])

  /**
   * The last decision, and the one that creates the Order.
   *
   * ONE RPC CALL, AND IT IS THE AUTHORITY. Every eligibility rule the screen has
   * just drawn a control from — the status, the permission, the payment
   * requirement, any money still awaiting Finance, the diagnostics, the stored workbook
   * and images, the absence of a deletion reservation and of an existing Order —
   * is re-derived inside approve_order_submission() under a row lock, on the
   * values the database holds. A stale screen, a second tab, a replayed request
   * and a hand-crafted call all end at the same lock and the same answer.
   *
   * THE NUMBER IS READ BACK, NEVER COMPUTED. What the RPC returns is what the
   * allocator assigned; readApprovalOutcome refuses a response missing it rather
   * than filling in a plausible one, and the page then falls back to re-reading
   * the record.
   *
   * NO SUCCESS IS SHOWN BEFORE THE COMMIT. The outcome is only recorded after
   * the call resolves without an error, and the record is re-read from the
   * database immediately afterwards, so what the screen ends up showing is the
   * persisted state rather than an optimistic guess.
   */
  /**
   * THE FOUR FIELDS ARE CHECKED HERE AND AGAIN IN THE DATABASE.
   *
   * This check exists so the person filling the dialog in is told which field
   * is missing, in a sentence that names it, without spending a round trip.
   * It is NOT the control: approve_order_submission (20261201000000) validates
   * all four before any conversion-side state change or Order creation, so a stale tab, a replayed
   * request and a hand-made call are refused there. A refusal from either side
   * marks and focuses the same field.
   */
  const approveSubmission = useCallback(() => {
    const check = validateOrderConfirmation(confirmation)
    if (!check.ok) {
      setConfirmationField(check.field)
      setActionFailure(check.message)
      return
    }
    setConfirmationField(null)
    // CASH THAT HAS NOT REACHED THE COMPANY (20270414000000): the approver must
    // tick and say why, or the database refuses the Order. Asked here first so
    // nothing is sent before the reason exists.
    const cashProblem = orderCashAckError(cashCheck.data, cashAck)
    if (cashProblem) {
      setActionFailure(cashProblem)
      return
    }
    const needsCashException = (cashCheck.data?.uncovered.length ?? 0) > 0
    return runAction('approve', async () => {
      if (needsCashException) {
        const exceptionError = await recordOrderCashException(supabase, submissionId, cashAck.reason)
        if (exceptionError) return { error: exceptionError }
      }
      const { data, error } = await supabase.rpc('approve_order_submission', {
        p_submission_id: submissionId,
        p_assigned_to:   check.values.salesperson,
        p_confirm_date:  check.values.confirmDate,
        p_due_date:      check.values.dueDate,
        p_lead_source:   check.values.leadSource,
      })
      if (error) {
        // A refusal that names one of the four marks that field; the sentence
        // itself is chosen by the describeError argument below.
        const named = describeConfirmationFailure(error)
        if (named) setConfirmationField(named.field)
      } else {
        const outcome = readApprovalOutcome(data)
        setApproval(outcome)
        // The owner's own "Submit without payment" (20271032000000): production below 40%
        // is approved on the new Order in the same click, with the PI's reason. A refusal
        // leaves the Order as made; its page still offers Approve production below 40%.
        const productionReason = draftRow
          ? ownerProductionReason(draftRow, viewerId, isPermanentOrderApprover(profile?.employee_code)) : null
        if (outcome && !outcome.alreadyApproved && productionReason) {
          await supabase.rpc('approve_order_advance_exception', { p_order_id: outcome.orderId, p_reason: productionReason })
        }
        // STRAIGHT TO THE ORDER (owner, 2026-10-30), when this approver may
        // read it — asked under their own RLS, the same way loadDraft does.
        const visible = outcome
          ? await supabase.from('orders').select('id').eq('id', outcome.orderId).maybeSingle()
          : null
        const leaveFor = orderToOpenAfterApproval({
          outcome,
          orderReadable: Boolean(visible?.data),
        })
        if (leaveFor) return { error, leaveFor }
      }
      return { error }
    }, error => describeConfirmationFailure(error)?.message ?? orderCashFailureMessage(error))
  }, [runAction, supabase, submissionId, confirmation, cashCheck.data, cashAck, draftRow, viewerId, profile])

  /**
   * The PI decision ON ITS OWN (20261119000000).
   *
   * Pressed only when the payment condition is what stands between this PI and
   * a Confirmed Order. approve_pi_review() records that management approves
   * the document and creates NOTHING — no Order, no number, no moved money —
   * so Finance and the exception approver keep their own decisions, and the
   * Order is created by approve_order_submission() once both gates clear. The
   * same id-only call as every other decision on this page.
   */
  const approvePiReview = useCallback(() => runAction('approve', async () => {
    const { error } = await supabase.rpc('approve_pi_review', {
      p_submission_id: submissionId,
    })
    if (!error) await loadPayments()
    return { error }
  }), [runAction, supabase, submissionId, loadPayments])

  const closeDialog = useCallback(() => {
    if (actingRef.current) return
    setDialog(null)
    setActionFailure(null)
  }, [])

  const draft = load.kind === 'ready' ? load.draft : null

  const viewerItem = draft && viewerIndex !== null ? draft.viewerItems[viewerIndex] ?? null : null
  const nav: PiViewerNav | null = draft && viewerIndex !== null
    ? viewerNav(viewerIndex, draft.viewerItems.length)
    : null

  const closeViewer = useCallback(() => {
    setViewerIndex(null)
    const key = viewerOpenedFrom.current
    viewerOpenedFrom.current = null
    if (key !== null) thumbnailRefs.current.get(key)?.focus()
  }, [])

  const openViewer = (key: string) => {
    if (!draft) return
    const index = draft.viewerItems.findIndex(item => item.key === key)
    if (index < 0) return
    viewerOpenedFrom.current = key
    setViewerIndex(index)
  }

  const stepViewer = (index: number | null) => {
    if (index === null || !draft) return
    setViewerIndex(index)
    viewerOpenedFrom.current = draft.viewerItems[index]?.key ?? viewerOpenedFrom.current
  }

  const itemByKey = (key: string) => draft?.viewerItems.find(item => item.key === key)
  const labelled = noteLabeller(draft?.products ?? [], draft?.viewerItems ?? [], pictureNotes)
  const draftSiblings = viewerItem ? draft?.viewerItems.filter(item => item.row === viewerItem.row) : undefined

  const thumbnailFor = (key: string, url: string | undefined): PiThumbnailProps => ({
    url,
    label: itemByKey(key)?.label,
    onOpen: () => openViewer(key),
    buttonRef: (el: HTMLButtonElement | null) => { thumbnailRefs.current.set(key, el) },
  })

  const representativeThumbnail = (row: number) =>
    thumbnailFor(`representative-${row}`, draft?.representativeByRow.get(row))

  const customizationThumbnails = (row: number) =>
    (draft?.customizationByRow.get(row) ?? []).map((url, index) => {
      const key = `customization-${row}-${index}`
      return { key, props: thumbnailFor(key, url) }
    })

  // Edit PI's "Upload files" arrives at #pi-draft-attachments before the section exists: go to it once the page has drawn.
  const drawn = load.kind === 'ready' && capsKnown
  useEffect(() => {
    if (!drawn || window.location.hash !== '#pi-draft-attachments') return
    document.getElementById('pi-draft-attachments')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [drawn])

  if (load.kind === 'loading' || (load.kind === 'ready' && !capsKnown)) return <OrdersRouteFallback />

  if (load.kind !== 'ready' || !draft) {
    const unavailable = load.kind === 'unavailable'
    return (
      <OrdersLayout
        profile={profile}
        title="PI Draft"
        onSignOut={handleSignOut}
        showRefresh={false}
      >
        <PiCard style={{ borderColor: 'rgba(180,35,50,0.3)' }}>
          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '14px', fontWeight: 700, color: colors.primary }}>
              {unavailable ? 'This draft is not available' : 'This draft could not be loaded'}
            </div>
            <div style={{ fontSize: '12px', color: colors.secondary, lineHeight: 1.5, maxWidth: '520px' }}>
              {unavailable
                // One sentence for both cases. Saying "you are not allowed to
                // see this one" would confirm that it exists.
                ? 'It may have been removed, or it may belong to someone else. Open PI Drafts to see the drafts you can work with.'
                : 'The draft could not be read just now. Try again in a moment.'}
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
              {!unavailable && (
                <button className="boe-btn boe-btn-primary" onClick={() => void loadDraft()}>
                  Try again
                </button>
              )}
              <button className="boe-btn boe-btn-ghost" onClick={() => router.push('/orders/drafts')}>
                Go to PI Drafts
              </button>
            </div>
          </div>
        </PiCard>
      </OrdersLayout>
    )
  }

  const { submission, products } = draft
  const tone = statusTone(draftStatusTone(submission.status))

  /** Null unless the record actually names a workbook, so the strip can omit it. */
  const workbookName = submission.source_workbook_name?.trim() || null
  /** Whoever the PI document itself named. Absent on plenty of real workbooks. */
  const documentAuthor = submission.source_created_by?.trim() || null
  // The one BOE user the workbook's author name points at, when Sales saved nobody.
  const workbookSalespersonMatch = salesDetails.salesperson_id ? null : matchWorkbookSalesperson(documentAuthor, salespeople)
  // THE SALESPERSON THE ORDER IS CREATED FOR (owner, 2026-10-30): the one Sales
  // saved, else that workbook match, else whoever submitted the PI. The approver
  // is not asked again for a person the system already knows.
  const orderSalesperson = orderSalespersonFor({
    saved: salesDetails.salesperson_id
      ? { id: salesDetails.salesperson_id, name: salespersonName(salesDetails.salesperson_id, salespeople) ?? 'Saved salesperson (not in the list)' }
      : null,
    workbookMatch: workbookSalespersonMatch,
    submitter: submission.submitted_by
      ? { id: submission.submitted_by, name: draft.submitterName ?? salespersonName(submission.submitted_by, salespeople) ?? 'The person who submitted this PI' }
      : null,
  })

  // The shared builder still decides every LABEL and every formatted VALUE —
  // the dates, the em dash for an absent cell, and the rule that the workbook's
  // own order number is never among them. This page only picks the order it
  // shows them in, so the two PI screens cannot disagree about what a field says.
  const headerRows = buildHeaderRows(persistedHeader(submission))
  const headerValue = (key: string) => headerRows.find(row => row.key === key)?.value ?? '—'

  // ── What this viewer may do with this record ──
  //
  // One answer, from one helper, shared with its tests. The controls below
  // branch on it and on nothing else, so there is no second, looser rule living
  // in a JSX condition.
  const actions = describeSubmissionActions({
    status: submission.status,
    createdBy: submission.created_by,
    submittedBy: submission.submitted_by,
    viewerId,
    canCreate,
    canApproveSubmission: canReview,
    canEditSubmission,
  })

  const submittedAt = submission.submitted_at ? formatSavedAt(submission.submitted_at) : null
  const rejectedAt = submission.rejected_at ? formatSavedAt(submission.rejected_at) : null

  // ── The advance requirement, and who may settle it ──
  //
  // ONE ANSWER, FROM ONE HELPER, shared with its tests, exactly as the action
  // rules above are. The rupee figures are derived from the CURRENT persisted
  // Total before GST — the base the 40% is taken of (advanceFormula.ts) — so a
  // corrected PI moves them rather than reporting an amount that was true of an
  // older document.
  const grandTotalValue = toNumber(submission.grand_total)
  const advance = describeAdvance(submission, toNumber(submission.total_before_gst))
  const advanceActions = describeAdvanceActions({
    status: submission.status,
    advance: submission,
    canDecideException: canDecideAdvance,
  })

  /** True only when the record is back with the employee BECAUSE of the refusal. */
  const advanceRejectedNow =
    advance.status === 'rejected' && submission.status === 'needs_changes'

  // ── Whether approval may be pressed ──
  //
  // ONE ANSWER FROM ONE HELPER, shared with its tests, exactly as the action and
  // advance rules above are. It mirrors a database rule that will be re-derived
  // under a row lock when the button is actually pressed:
  // approve_order_submission()'s own ordered eligibility checks.
  //
  // NO PI-LEVEL FINANCE STATUS IS READ OR RENDERED (20261226000000). The
  // document-level sign-off was a second approval for a question the per-payment
  // verification already answers, so the screen no longer shows it, no longer
  // offers a control for it, and no longer blocks on it. The
  // finance_verified_* columns and every verification recorded in them remain
  // exactly as they were; nothing requires them.

  // THE PAYMENT GATE'S ANSWER COMES FROM THE DATABASE, not from this page.
  // pi_submission_payment_summary() resolved the position in numeric, in the
  // same order approve_order_submission() resolves it; a null summary means it
  // could not be read at all and the control fails closed.
  /**
   * THE WHOLE REMAINING DISTANCE, asked once and answered for every surface.
   *
   * The dead end manual testing found was not one missing field — it was
   * learning about them ONE REFUSAL AT A TIME. Submitting named the client;
   * fixing that named a product line; fixing that named an image. Every round
   * trip a fresh disappointment, and no screen able to say how far there was
   * left to go.
   *
   * So the same list is computed here and read by every surface below: the
   * submit control, the finance dialog and the approval control. It is NOT the
   * enforcement — submit_pi_for_review and approve_order_submission re-derive
   * all of it under a row lock — it is the difference between being told the
   * whole thing and being told the first thing.
   *
   * `hasRepresentativeImage` is read from the URLs the page already resolved,
   * so a picture whose object has gone missing counts as missing here rather
   * than only showing as a broken thumbnail beside a line that looks complete.
   */
  const submissionReadiness = piReadiness(
    'submission',
    {
      client_name: submission.client_name ?? null,
      source_workbook_path: submission.source_workbook_path ?? null,
      parse_blocking_issues: draft.blocking,
      // The six a finalized PI must say about itself (20261225000000).
      // Passed with `?? null` rather than left out: an ABSENT property means
      // “not known here” and is silently skipped, which is right for the
      // payment surface below and wrong here — this page read every one of
      // them and a null is a genuine gap.
      creation_date:         submission.creation_date ?? null,
      source_created_by:     submission.source_created_by ?? null,
      contact_number:        submission.contact_number ?? null,
      client_city:           submission.client_city ?? null,
      fabric_responsibility: submission.fabric_responsibility ?? null,
      commercial_terms_note: submission.commercial_terms_note ?? null,
    },
    products.map(p => ({
      item_sequence: p.itemSequence === null ? null : 1,
      product_name: p.productName,
      hasRepresentativeImage: draft.representativeByRow.has(p.row),
    })),
  )

  const readinessInput = {
    status: submission.status,
    paymentPosition: asPaymentPosition(payments?.approval_position),
    neededForStandard: payments?.needed_for_standard ?? null,
    // The database's own sum of money still with Finance. Blocks approval on
    // its own, because 'standard_met' is resolved before unverified money is
    // considered and would otherwise let a pending payment through.
    awaitingVerificationAmount: payments?.unverified_amount ?? null,
    hasBlockingIssues: draft.blocking.length > 0,
    productCount: products.length,
    deletionClaimed: submission.deletion_claim_token !== null,
    // The same list every other surface reads. Last of the blockers, because
    // everything above it is a larger obstacle than a missing field.
    incompleteSummary: submissionReadiness.ready ? null : submissionReadiness.summary,
  }
  const readiness = describeApprovalReadiness(readinessInput)

  /**
   * THE PI DECISION, and which door this reviewer is offered.
   *
   * Whether the PI itself stands approved is the record's, mirrored by the
   * same rule the database applies (order_submission_pi_approved); on an
   * approved record the columns are read straight, exactly as the finance
   * check is. Which control to draw — approve-and-create, approve the PI only,
   * or create the Order the PI already earned — is one pure decision over the
   * readiness input above, so the button and the RPC behind it cannot disagree.
   */
  const piApproved = submission.status === 'approved'
    ? Boolean(submission.pi_approved_at)
    : piDecisionIsCurrent(submission, submission.submitted_at)
  const reviewDecision = describeReviewDecision({
    readiness: readinessInput,
    piApproved,
    canApprove: actions.canApprove,
  })
  const piApprovedText = piApproved
    ? piApprovedLine(draft.piApproverName,
        submission.pi_approved_at ? formatSavedAt(submission.pi_approved_at) : null)
    : null

  /**
   * The Order, preferring the value read back from the database.
   *
   * The RPC's own answer is the fallback and not the other way round: the record
   * is authoritative, and the in-memory result exists only so an approver who
   * cannot SELECT the Order they just created is still shown its number.
   */
  const approvedOrder = describeApprovedOrder({
    orderId: submission.order_id ?? approval?.orderId ?? null,
    displayNumber: draft.orderDisplayNumber ?? approval?.displayNumber ?? null,
  })

  // THE ADVANCE CONDITION PHRASE IS NO LONGER READ HERE. It existed for the
  // approval dialog's "Advance condition" row, and that row is gone: the dialog
  // now states the CONFIRMED amount instead, which is the figure an approver
  // actually decides on. describeAdvanceForReview itself is untouched and still
  // tested — this page simply has nothing left to ask it.

  const clientLabel = orDash(submission.client_name ?? submission.bill_to_name)
  // An export PI's money is read in dollars; the rows are rupees (20271095000000).
  const usdRate = parseUsdRate(submission.usd_rate)
  const money = storedMoney(usdRate)
  const grandTotalLabel = money(grandTotalValue)

  // THE INTERNAL DETAILS (20270122000000) and the deduction row's wording.
  // Editable exactly where can_edit_order_submission says the record is; the
  // submit dialog waits on the same readiness the database checks.
  const canEditInternalDetails = canEditSubmission && (submission.status === 'draft' || submission.status === 'needs_changes')
  /** The PI row plus the two 20270211000000 values, as the Internal order details read it. */
  const detailsRow: OrderDetailsRow = {
    ...(submission as unknown as OrderDetailsRow),
    salesperson_id: salesDetails.salesperson_id,
    lead_source: salesDetails.lead_source,
  }
  // Only the middleman answer still waits outside the dialog: the two dates
  // are entered in Submit for Approval itself (2026-09-27).
  const internalSubmitBlock = submissionCommissionBlock(submission)
  // The generated client PI always prints a non-zero deduction as "Discount";
  // this flags an uploaded workbook that says otherwise (or is not on record).
  const discountWording = classifyDiscountWording({
    amount: toNumber(submission.discount_amount),
    label: submission.discount_label ?? null,
    formatAmount: n => money(n),
  })

  // ── What the page SAYS, from the page's own view module ──
  //
  // Pure functions with their own tests. Nothing below chooses a heading, a
  // figure or a sentence inline.
  const workflow = describeWorkflowPanel({
    status: submission.status,
    actions,
    hasBlockingIssues: draft.blocking.length > 0,
    submittedAt,
    submitterName: draft.lastSubmitterName ?? draft.submitterName,
    rejectedAt,
    rejectedByName: draft.rejectedByName,
  })


  /**
   * The verified-payment line the review dialogs and the decision band show.
   *
   * ONE SOURCE, so the band, the finance dialog and the approval dialog cannot
   * word the same position three different ways — and so none of them can
   * present a declared advance as money received.
   */
  const verifiedPaymentLabel = payments === null
    ? null
    : `${usdRate ? money(toNumber(payments.verified_amount)) : formatMoney(payments.verified_amount)} · ${formatPercent(payments.verified_percent)}`

  /**
   * The context row's second cell: WHO this PI is from, and where it stands.
   *
   * The salesperson is the name the PI document itself carries — never the
   * submitter, who is named separately on the line below. The created date is
   * the PI's own date where it gave one, and the day the record was saved where
   * it did not. Every sentence is one the page has already derived above;
   * nothing here decides who may act.
   */
  const submissionContext = buildSubmissionContext({
    status: submission.status,
    salesperson: documentAuthor,
    submitterName: draft.lastSubmitterName ?? draft.submitterName,
    submittedAt,
    createdOn: omitDash(headerValue('created')) ?? formatDateOnly(submission.created_at),
    piApprovedLine: piApprovedText,
    rejectedLine: rejectedAt
      ? `Closed by ${draft.rejectedByName ?? 'a colleague'} · ${rejectedAt}`
      : null,
    hasOrder: Boolean(submission.order_id),
  })

  /**
   * The top summary's three groups.
   *
   * The client group reads the contact and address columns the save route has
   * always written and this page has only now started selecting; the shared
   * header builder still decides the CONFIRM DATE's format, so the two PI
   * screens cannot print the same date differently.
   *
   * DUE DATE IS NOT PASSED. order_submissions has no due-date column — see
   * buildDateSummary — so the row says `Not provided` rather than deriving a
   * date from the prose in dispatch_commitment.
   */
  /**
   * Who may record a payment against this PI — the SAME shared rule, unmoved.
   *
   * It was computed inline on the payment card that used to sit below the
   * products; the card is now a dialog the summary opens, so the answer is
   * resolved here and passed to both. Not one input to it changed.
   */
  /**
   * WHAT THIS PI STILL NEEDS — the shared answer, so this screen and the
   * payment and submission gates cannot disagree about the same record.
   *
   * Computed for the PAYMENT purpose because that is the gate a reader meets
   * first, and it is where the reported dead end was: no client name, no
   * payment, and nothing on the page offering a way to supply one.
   */
  /**
   * Does the signed-in account own this PI?
   *
   * Read from the record, not from a role. The correction RPC re-derives
   * exactly this — created_by or submitted_by — so the control and the write
   * cannot disagree about who the owner is.
   */
  /**
   * MAY A FORM WRITE A PRODUCT LINE HERE.
   *
   * The same two authorities every other section uses: the owner rule for a
   * draft, the admin rule for every stage after it. Kept as one name because it
   * is asked in four places in the markup below, and four copies of the same
   * expression is four chances for one of them to drift.
   */
  // ONE "EDIT PI" (20270115000000). The per-field doors (client, terms,
  // schedule, billing %, product text, reorder) are no longer drawn: the whole
  // PI is edited in one place. On a PI that is not yet an Order it is written
  // directly; once it is an Order it can only change as a new version, from the
  // Order page (the database refuses anything else).
  const piIsOrder = Boolean(submission.order_id)
  const mayEditPi = (canEditSubmission || canAdminAmend) && !piIsOrder
  const canEditProducts = false

  const ownsSubmission = viewerId !== null && (
    submission.created_by === viewerId || submission.submitted_by === viewerId)

  // WHO IS OFFERED "Edit PI on the Order" once this PI is an Order: the rule the
  // Order page applies to its own Edit PI (an admin, or the PI's owner holding
  // orders.create). Operations and other readers used to be offered a link to a
  // page that then gave them no Edit PI. A courtesy only; the Order page and
  // propose_order_pi_edit_revision() decide.
  // canAdminAmend is can_admin_edit_order_submission's answer (an active admin),
  // so no role is read here.
  const mayEditOnOrder = canAdminAmend || (canCreate && ownsSubmission)

  /**
   * WHERE THIS PI STANDS ON ITS ORDER NUMBER.
   *
   * `canEditWorkbook` is can_edit_order_submission's own answer, which is the
   * same authority reserve_order_number_for_submission() asks for: the owner in
   * draft or needs_changes, or an active admin in those stages. Asked of the
   * database once, on load, rather than reconstructed here from a role.
   */
  const reservationView = describeReservation({
    reserved:               submission.reserved_order_number ?? null,
    reservedWorkbookSha256: submission.reserved_number_workbook_sha256 ?? null,
    currentWorkbookSha256:  submission.source_workbook_sha256 ?? null,
    usedAt:                 submission.reserved_order_number_used_at ?? null,
    confirmedNumber:        draft.orderDisplayNumber,
    status:                 submission.status,
    hasOrder:               submission.order_id !== null && submission.order_id !== undefined,
    deletionClaimed:        Boolean(submission.deletion_claim_token),
    hasWorkbook:            Boolean((submission.source_workbook_path ?? '').trim())
                              && Boolean(submission.source_workbook_sha256),
    canEditWorkbook:        canEditSubmission,
    reservationRequired:    submission.reservation_required ?? false,
  })

  const paymentReadiness = piReadiness('payment', {
    client_name: submission.client_name ?? null,
    source_workbook_path: null,
  })

  const canAddPayment = canAddPiPayment(
    {
      userId: viewerId,
      // NOT a role literal. deriveFinanceCapabilities short-circuits an
      // active admin, so canAllocatePayment is already true for one —
      // this page never reads users.role to decide an authority.
      isAdmin: false,
      canAllocatePayment,
    },
    {
      status:          submission.status,
      submittedBy:     submission.submitted_by ?? null,
      createdBy:       submission.created_by ?? null,
      assignedTo:      submission.assigned_to ?? null,
      orderId:         submission.order_id ?? null,
      deletionClaimed: Boolean(submission.deletion_claim_token),
    },
  )

  const clientDetails = buildClientDetails({
    clientName: submission.client_name,
    clientCity: submission.client_city ?? null,
    billToName: submission.bill_to_name,
    shipToName: submission.ship_to_name,
    billToPhone: submission.bill_to_phone,
    shipToPhone: submission.ship_to_phone,
    billingAddress: submission.billing_address,
    shippingAddress: submission.shipping_address,
  })

  const summaryDates = buildDateSummary({
    confirmed: omitDash(headerValue('confirmed')),
    // The stored column, read with the rest of the record. Nothing derives it:
    // it was decided once, on save or in 20260922000000's backfill.
    //
    // formatPiDate re-spells the ISO string WITHOUT constructing a Date — the
    // same timezone-safe path every other date on this page uses, so a 25 March
    // due date reads as 25 March in Jaipur and in a CI runner alike.
    due: submission.due_date
      ? formatPiDate({ iso: submission.due_date, text: submission.due_date, source: 'serial' })
      : null,
    commitment: submission.dispatch_commitment,
    // Draft or returned: Submit for Approval asks for both dates, so a blank
    // one is "Set at submission" — never a warning here.
    beforeSubmission: submission.status === 'draft' || submission.status === 'needs_changes',
  })

  // THE DATES TIMELINE, the Order page's own arithmetic over the stored dates:
  // confirm and due are the app dates; the upload is when this PI first reached
  // the app; approval is the final approval, awaited until it happens.
  const datesTimeline = orderDatesTimeline({
    confirmDate: submission.order_confirmation_date,
    uploadedAt: submission.created_at,
    dueDate: submission.due_date,
  })

  /**
   * The commercial rows, built ONCE. The Commercial breakdown at the foot of
   * the Products card renders them, and the products' totals row takes its
   * "Product value, before discount" from the same selection — the same
   * string, so the two cannot drift apart. The payment card no longer repeats
   * any of them (owner, 2026-10-30).
   */
  const commercialRows = commercialBreakdownRows(piCommercialRows(persistedCommercial(submission), usdRate))

  /**
   * The billing declaration, and what it comes to.
   *
   * FROM THE COLUMN, NOT THE ROW. `commercialRows` carries FORMATTED strings —
   * '₹7,42,850' — and arithmetic on those is how a figure quietly loses its
   * paise. toNumber(submission.total_before_gst) is the authoritative number,
   * the same one the breakdown formatted, and a null stays null so a PI with no
   * pre-tax total shows the missing treatment rather than ₹0.
   */
  const billingSummary = buildBillingSummary({
    raw: submission.billing_percentage,
    totalBeforeGst: toNumber(submission.total_before_gst),
    usdRate,
  })

  /** The billed amount for Internal order details, shown under a declared percentage. */
  const billingValueText = billingSummary.declared && !billingSummary.amountMissing ? billingSummary.amount : null

  /**
   * The compact payment block. Every figure is the RPC's, already summed in
   * numeric; the only things derived here are how many rows are confirmed and
   * how many Finance has not decided yet, which are counts of rows and not sums
   * of money.
   */
  const decisionOwnPaymentIds = canApprovePayments && !canDecideOwnPayments ? ownPaymentIds : NO_OWN_PAYMENTS
  const paymentRowCounts = countPiPaymentRows(payments?.payments ?? [], decisionOwnPaymentIds)
  const paymentStatus = payments === null ? null : buildPaymentStatusView({
    // RECEIVED IS THE DATABASE'S attached figure — verified plus awaiting
    // verification, rejected payments and reversed allocations excluded — and
    // its percentage of the FULL PI total. Never added up here from the two
    // figures beside it.
    received: money(toNumber(payments.attached_amount)),
    receivedPercent: formatPercent(payments.attached_percent),
    receivedPercentValue: toNumber(payments.attached_percent),
    // formatInr, the page's own money format — the one the Commercial breakdown
    // and the page title already use. It prints whole rupees as whole rupees and
    // keeps paise only when there are any, so a summary reads `₹8,76,563` while
    // an odd figure still reads `₹3,50,625.20`. Nothing is rounded away.
    confirmed: money(toNumber(payments.verified_amount)),
    // A COUNT OF ROWS Finance verified. The money is verified_amount.
    confirmedCount: paymentRowCounts.confirmed,
    required: payments.required_payment === undefined || payments.required_payment === null
      ? null
      : money(toNumber(payments.required_payment)),
    // THE ADVANCE BASE, not the Grand Total: every percentage above is a share
    // of the Total before GST, and the figure they are shares of is printed here.
    total: money(toNumber(payments.advance_base ?? payments.total_before_gst)),
    standardPercent: payments.standard_percent === undefined || payments.standard_percent === null
      ? null
      : formatPercent(payments.standard_percent),
    standardPercentValue: toNumber(payments.standard_percent),
    verifiedPercent: formatPercent(payments.verified_percent),
    verifiedPercentValue: toNumber(payments.verified_percent),
    meetsStandard: payments.meets_standard,
    // A COUNT OF ROWS still with Finance. The money is unverified_amount, which
    // the database summed.
    pendingCount: paymentRowCounts.awaiting,
    pendingAmount: money(toNumber(payments.unverified_amount)),
    pendingPercent: formatPercent(payments.unverified_percent),
    // REQUIRED LESS RECEIVED — the database's two figures — for "Still to reach
    // 40%" under the parts (owner, 2026-10-30). Drawn only while it is short.
    shortfall: (shortfall => (shortfall === null ? null : money(shortfall)))(
      advanceShortfall(toNumber(payments.required_payment), toNumber(payments.attached_amount)),
    ),
  })

  /** The breakdown card's selection of the same shared rows. Nothing is recomputed. */
  // The nine lines of the calculation, in the order the arithmetic runs, ending
  // in the Grand Total. Every figure is the builder's; the fabric responsibility
  // only adds "Provided by client" under the fabric line.
  const breakdown = buildBreakdownView(commercialRows, { fabricResponsibility: submission.fabric_responsibility ?? null })

  /**
   * The employee's reply, shown to a reviewer WHILE THE PI IS WITH THEM.
   *
   * Read off the submission EVENT — the record has no column for it — and only
   * on a submitted PI. On a returned one the newest reply belongs to the
   * submission management already answered, and printing it beside their
   * correction would read as an answer to it.
   */
  const employeeReply = submission.status === 'submitted'
    ? latestSubmissionReply(draft.activity)
    : null

  /**
   * The advance band, ONLY while a proposal is genuinely outstanding.
   *
   * A settled exception is reported by the snapshot at the top (what the
   * requirement now is) and by Activity (who decided it, when, and why). A band
   * restating the request, the reason, the requester, the decider and both
   * timestamps was the same decision told a fourth time.
   */
  const advanceBand = advanceActions.isPending ? (
    <PiAdvanceBand
      advance={advance}
      verifiedLine={verifiedPaymentLabel}
      canDecide={advanceActions.canDecide}
      acting={acting}
      onApprove={() => { setActionFailure(null); approveException() }}
      onReject={() => { setActionFailure(null); setDialog('reject_exception') }}
    />
  ) : null

  /**
   * A refused advance, for the employee who now has to do something about it.
   *
   * Management's reason and the choice it leaves them are both real content and
   * both belong beside the correction instruction, not in a band of their own.
   * Everybody else reads the outcome in the snapshot and the history in Activity.
   */
  const advanceRefusal = advanceRejectedNow
    ? { reason: advance.rejectionReason, instruction: ADVANCE_REJECTED_INSTRUCTION }
    : null

  // ── COMPLETE PI DETAILS ──
  //
  // ONE LIST, from the two lists the code already keeps (piReadiness for the PI
  // itself, the internal order details for what Sales owns), read by the
  // checklist, by the Submit control and by the Submit sequence — so they cannot
  // disagree about what is missing. It is not the enforcement: the database
  // re-derives every required item when the PI is sent.
  const isLocked = submission.status === 'submitted'
  const completion = buildPiCompletion({
    readiness: withOrderDetailsRequirements(submissionReadiness, detailsRow),
    details: detailsRow,
    salesDetailsAvailable: salesDetails.available,
    supportingMissing: supporting.missing,
    highlight: highlightRead ?? { available: false, remark: null },
  })
  /** The area is drawn for whoever can submit, and — locked — for everybody. */
  const showCompletion = actions.canSubmit || isLocked
  const completionFacts = buildCompletionFacts(submission)
  /** Why Submit cannot be pressed yet; the next steps name the same items on steps 1 and 2. */
  const submitBlockedReason =
    draft.blocking.length > 0 ? 'Fix the issues in the PI first'
    : completion.requiredMissing.length > 0 ? `Needed to submit: ${joinItemNames(completion.requiredMissing)}`
    : null
  /** OPENS THE SEQUENCE; nothing is sent until its last step. */
  function openSubmit() {
    setActionFailure(null)
    savedDatesRef.current = null
    setDialog('submit')
  }
  /** Takes the person to the editor that owns a checklist item. */
  const fixCompletionItem = (item: CompletionItem) => {
    const scrollTo = (selector: string) =>
      document.querySelector(selector)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    switch (item.where) {
      case 'client': setClientFailure(null); setEditSection('client'); return
      case 'terms': setClientFailure(null); setEditSection('terms'); return
      case 'schedule': setClientFailure(null); setEditSection('schedule'); return
      case 'internal': focusOrderDetails(item.field ?? 'middleman_commission'); return
      case 'documents':
        scrollTo('#pi-draft-attachments')
        document.querySelector<HTMLElement>('#pi-draft-attachments input')?.focus({ preventScroll: true })
        return
      case 'highlight':
        scrollTo('.pi-detail-highlight')
        document.getElementById('pi-highlight-remark')?.focus({ preventScroll: true })
        return
      case 'workbook': router.push(changePiHref(submissionId)); return
      case 'products': router.push(draftEditPiPageHref(submissionId)); return
    }
  }
  /**
   * SUPPORTING DETAILS, above Internal order details: Client PO and Design Files,
   * the Order highlight and the billing percentage, all optional. Locked, the
   * same parts read-only.
   */
  const supportingDetails = (
    <PiSupportingDetails
      supabase={supabase}
      submissionId={submissionId}
      rowVersion={rowVersion}
      canEditFiles={canEditInternalDetails}
      canEditHighlight={canEditSubmission}
      locked={isLocked}
      supporting={supporting}
      submittedAt={submission.submitted_at ?? null}
      onSaved={() => loadDraft({ quiet: true })}
      onHighlightRead={setHighlightRead}
      knownSampleType={salesDetails.available ? salesDetails.sample_type : undefined}
    />
  )
  /** The owner's one route once the PI is locked — the same correction request as before. */
  const requestChangeAction =
    isLocked && !canEditSubmission && !canAdminAmend && ownsSubmission
      ? () => { setCorrectionFailure(null); setCorrectionOpen(true) }
      : null

  /**
   * EDIT PI, TOP RIGHT, beside Back. Same destination and the same rule as the
   * bar it replaced: the one editor while this PI may be edited, and on an
   * approved PI that is an Order, the way to propose a new version from it.
   */
  /** Leaves for an editor, saying so on the button at once. If the page never arrives the button comes back after the app's give-up time. */
  const openEditor = (href: string) => {
    if (openingEditor) return
    setOpeningEditor(true)
    window.setTimeout(() => setOpeningEditor(false), 15_000)
    router.push(href)
  }
  const editIcon = openingEditor
    ? <Loader2 size={13} strokeWidth={2.2} aria-hidden="true" className="boe-spin" />
    : <Pencil size={13} strokeWidth={2.2} aria-hidden="true" />
  /* Outlined while the next steps are drawn: their bar holds the page's one solid button (Phase 2, 2026-12-09). */
  const editPiAction = mayEditPi ? (
    <button type="button" className={`boe-btn ${actions.canSubmit ? 'boe-btn-ghost' : 'boe-btn-primary orders-hdr-primary'} orders-hdr-iconbtn pi-hdr-edit`} disabled={openingEditor} aria-busy={openingEditor} onClick={() => openEditor(draftEditPiPageHref(submissionId))}>
      {editIcon}
      {/* On a phone the header is one row: the pencil alone, the words its name. */}
      <span className="orders-hdr-label">{openingEditor ? 'Opening…' : EDIT_PI_LABEL}</span>
    </button>
  ) : piIsOrder && submission.status === 'approved' && mayEditOnOrder && approvedOrder ? (
    <button
      type="button"
      className="boe-btn boe-btn-ghost orders-hdr-iconbtn pi-hdr-edit"
      title="This PI is approved and in force. It changes only as a new version, proposed from its Order."
      disabled={openingEditor}
      aria-busy={openingEditor}
      // Straight to the Order's editor: the Order page would only ask for Edit PI a second time.
      onClick={() => openEditor(editPiPageHref(approvedOrder.orderId))}
    >
      {editIcon}
      <span className="orders-hdr-label">{openingEditor ? 'Opening…' : `${EDIT_PI_LABEL} on the Order`}</span>
    </button>
  ) : null

  /**
   * THE WORKFLOW PANEL, built once and placed by whichever arrangement below is
   * drawn: management's notes, the reviewer's decisions, and — for a viewer the
   * Complete PI details area is not drawn for — nothing else. The owner's Change
   * PI and Submit controls and their checklist live in that area.
   */
  const workflowPanel = (
    <PiWorkflowPanel
      panel={workflow}
      actions={actions}
      status={submission.status}
      reviewNote={submission.review_note}
      employeeReply={employeeReply}
      // Shown with the reply, so the reply is not the only account of
      // what changed (read from the activity trail, never re-derived).
      resubmission={submission.status === 'submitted' ? draft.resubmission : null}
      advanceRefusal={advanceRefusal}
      blockingCount={draft.blocking.length}
      /* THE OWNER'S CHECKLIST AND THEIR SUBMIT CONTROL LIVE IN THE
         COMPLETE PI DETAILS AREA now: one list, next to the action it
         blocks. This panel keeps management's notes and the reviewer's
         decisions. */
      readiness={null}
      onFixReadiness={null}
      ownerActionsElsewhere={showCompletion}
      acting={acting}
      onChangePi={() => router.push(changePiHref(submissionId))}
      onSubmit={openSubmit}
      onRequestChanges={() => { setActionFailure(null); setDialog('needs_changes') }}
      onReject={() => { setActionFailure(null); setDialog('reject') }}
      approvalBlocker={readiness.blocker}
      approvalReady={readiness.ready}
      decision={reviewDecision}
      piApprovedLine={piApprovedText}
      approvedOrder={approvedOrder}
      onApprove={() => {
        setActionFailure(null)
        /* THE FOUR FIELDS COME FROM THE PI, so the dialog asks for none
           of them on a PI submitted today. The salesperson is
           orderSalesperson (saved, else the workbook match, else the
           submitter) — never the viewer approving it. Re-derived on every
           open rather than remembered, so the dialog always reflects the
           PI as it stands now; validateOrderConfirmation still refuses an
           empty field, which the dialog then draws. */
        setConfirmationField(null)
        setConfirmation(prev => ({
          ...prev,
          salesperson: orderSalesperson?.id ?? null,
          leadSource: salesDetails.lead_source ?? prev.leadSource,
          confirmDate: submission.order_confirmation_date?.slice(0, 10) ?? prev.confirmDate,
          dueDate: submission.due_date?.slice(0, 10) ?? prev.dueDate,
        }))
        // THE DOOR FOLLOWS THE DECISION, never the other way round: the
        // PI-only dialog opens only when the payment condition is the one
        // thing outstanding, and the create-Order dialog only when the PI
        // already stands approved.
        setDialog(
          reviewDecision.mode === 'approve_pi' ? 'approve_pi'
          : reviewDecision.mode === 'create_order' ? 'create_order'
          : 'approve',
        )
      }}
      onOpenOrder={() => { if (approvedOrder) router.push(orderHref(approvedOrder.orderId)) }}
      openOrderHref={approvedOrder ? orderHref(approvedOrder.orderId) : null}
      advanceBand={advanceBand}
      /* The top card already says who submitted it, when, and where
         review stands; the panel keeps its controls and notes. */
      statusShownAbove
    />
  )

  /**
   * WHERE THE WORKFLOW PANEL GOES. Under the payment for whoever is deciding —
   * the PI, or a pending advance — so the decision sits beside the money it is
   * about; at the very top of the page for everybody else, so what management
   * asked is the first thing read (owner, 2026-10-29).
   */
  const panelInRail = actions.canRequestChanges || actions.canReject || advanceActions.canDecide
  /** Client items Submit still waits for, for the Client section's status. */
  const clientNeeded = completion.requiredMissing.filter(item => item.where === 'client').length
  // Nothing about the advance while the summary is unread, or where no standard
  // advance applies.
  const advanceStanding = paymentStatus === null || paymentStatus.thresholdPercent === null ? null : {
    met: paymentStatus.requirementMet,
    receivedPercent: paymentStatus.receivedPercent,
    standard: paymentStatus.thresholdLabel,
  }
  /**
   * The four next steps, from the same lists the sections mark. Somebody who
   * may not record a payment is not sent to the payment step: Submit is theirs.
   */
  const nextSteps = buildNextSteps(
    buildSubmitChecks({ completion, blockingCount: draft.blocking.length, advance: advanceStanding }),
    canAddPayment ? advanceStanding : null,
  )
  const costSummary = productCosts ? productCostSummary(productCosts) : null
  /** Pieces across the lines — a count, not money. */
  const piecesTotal = products.reduce((sum, p) => sum + (p.quantity ?? 0), 0)
  /** The breakdown's own "Product value, before discount", for the table's totals row. */
  const productValueBeforeDiscount = breakdown.rows.find(row => row.key === 'gross')?.value ?? null
  const switchProductView = (view: ProductView) => { setProductView(view); setProductViewMoved(true) }
  const productFiles = filesByProduct(quotationFiles === 'failed' ? null : quotationFiles, products)
  /** What stays put while F&P Cost or Approvals is open. */
  const productViewRows: ProductViewRow[] = products.map(p => ({
    id: p.id,
    itemSequence: p.itemSequence,
    label: p.productName?.trim() || 'this product line',
    code: <span className="pv-code">{orDash(p.itemSequence)}</span>,
    image: compact => (compact
      ? <PiProductThumbnail {...representativeThumbnail(p.row)} size={PI_THUMBNAIL_SIZE.representativeCompact} />
      : <PiProductThumbnail {...representativeThumbnail(p.row)} size={PI_DETAIL_PRODUCT_THUMBNAIL} />),
    product: (
      <MultilineText style={{ fontSize: '13px', fontWeight: 600, color: colors.primary, margin: 0 }}>
        {orDash(p.productName)}
      </MultilineText>
    ),
    quantity: p.quantity ?? '—',
  }))

  return (
    <OrdersLayout
      profile={profile}
      // The client, once on the page (owner, 2026-12-10), and under it only the
      // draft's own reference: the summary band says the status and the number.
      title={clientLabel}
      subtitle={submission.draft_reference ?? undefined}
      onSignOut={handleSignOut}
      // The header control re-reads in place: the record stays on screen, the
      // scroll position is kept, and the spinner in the header is the feedback.
      // The payment summary is read separately (its figures depend on the PI's
      // grand total), so a refresh re-reads both.
      onRefresh={async () => { await Promise.all([loadDraft({ quiet: true }), loadPayments()]) }}
      actions={<>
        <AmountsToggle hidden={amountsHidden} onChange={setAmountsHidden} />
        {editPiAction}
      </>}
    >
      <AmountMaskRegion hidden={amountsHidden}>
      <div className="pi-detail-stack">

        {/* Where this PI came from, when a quotation made it (20270629000000); loads after the page has drawn. */}
        <FromQuotationMark supabase={supabase} submissionId={submissionId} />

        {justSaved && <PiSavedStrip />}
        {madeNotice && <PiSavedStrip text={madeNotice.made} />}
        {madeNotice?.extrasNote && <PiSavedStrip text={madeNotice.extrasNote} tone="note" />}
        {madeNotice?.choicesNote && <PiSavedStrip text={madeNotice.choicesNote} tone="note" />}
        {editOutcome && <PiSavedStrip text={EDIT_PI_OUTCOME_NOTICE[editOutcome]} />}

        {/* ── THE LOCK, said first. A PI with management is read-only for
            everybody; its owner is shown the one way back. Enforced by the
            database (can_edit_order_submission is false once submitted, and
            every editing RPC asks it again) — this only says so. ── */}
        {isLocked && (
          <PiLockedNotice
            title={PI_LOCKED_TITLE}
            body={describeLockedNotice({ ownsSubmission, canAdminAmend, canEdit: canEditSubmission, canReview, canAddPayment })}
            onRequestChange={requestChangeAction}
          />
        )}

        {refreshFailed && (
          <div role="status" className="pi-refresh-failed">
            <span>This PI could not be refreshed just now, so what you see may be out of date.</span>
            <button type="button" className="boe-btn boe-btn-ghost" onClick={() => void loadDraft({ quiet: true })}>
              Try again
            </button>
          </div>
        )}

        {/* ── What management asked, or what became of the PI ──
            For everybody who is not deciding it, at the very top: a returned
            PI's correction, a closed PI's reason, the Order an approved PI
            became. A reviewer reads the same panel under the payment. */}
        {!panelInRail && workflowPanel}

        {/* ── 0. The next steps, for whoever can submit (owner, 2026-12-08) ──
            Check the PI, Order details, Payment, Submit: four steps in order,
            one of them "Next" and holding the page's one solid button. Each
            button runs a door this page already has; Submit is the last step. */}
        <PackagingCard submissionId={submissionId} />

        {actions.canSubmit && (
          <PiNextSteps
            steps={nextSteps}
            onFix={mayEditPi || canEditInternalDetails ? fixCompletionItem : null}
            onAddPayment={canAddPayment ? () => setPaymentDialog('add') : null}
            onChangePi={actions.canChangePi ? () => router.push(changePiHref(submissionId)) : null}
            submit={{
              label: submitButtonLabel(submission.status),
              // A returned PI Sales has not answered: whoever decides exceptions
              // may take it back and send it on below the advance (owner, 2026-12-16).
              reasonLabel: submission.status === 'needs_changes' && !actions.isOwner && canDecideAdvance ? 'Take back'
                // A draft, whoever made it: the owner account alone sends it on below the advance (20271032000000).
                : submission.status === 'draft' && isPermanentOrderApprover(profile?.employee_code) ? 'Submit without payment'
                : undefined,
              disabled: acting || submitBlockedReason !== null,
              onSubmit: openSubmit,
            }}
            disabled={acting}
            phoneEdit={editPiAction}
          />
        )}
        {/* On a phone, Edit PI in words at the bottom of the screen, also for whoever has no next steps (Phase 4, 2026-12-09). */}
        {!actions.canSubmit && editPiAction && <div className="pi-phonebar">{editPiAction}</div>}

        {/* ── 1. The top card ──
            The summary band (owner, 2026-12-10): Order, Stage, Salesperson,
            Confirmed, Dispatch due and Grand total in one row, each fact once.
            The client is the page title; the client facts are in the Client
            section below. Edit PI is in the header, top right. */}
        <PiTopCard
          reservation={reservationView}
          confirmedNumber={draft.orderDisplayNumber}
          draftReference={submission.draft_reference ?? null}
          onCopy={copyOrderNumber}
          copied={copiedNumber}
          context={submissionContext}
          statusLabel={draftStatusLabel(submission.status)}
          tone={tone}
          /* The same two authorities the billing control uses. The owner rule
             covers a draft; the admin rule covers every stage after it. Edit PI
             is the one editor now, so these stay off. */
          canEditDetails={false}
          onEditDetails={() => { setClientFailure(null); setEditSection('client') }}
          onEditSchedule={() => { setClientFailure(null); setEditSection('schedule') }}
          /* The owner's channel, offered only where they have no edit door:
             they own this PI and it has left their hands. The RPC re-derives
             both halves of that. */
          onRequestCorrection={
            !isLocked && !canEditSubmission && !canAdminAmend && ownsSubmission
              ? () => { setCorrectionFailure(null); setCorrectionOpen(true) }
              : null
          }
          /* Only offered where something can actually be fixed by a form —
             piReadinessIsEditable is false for a list of workbook problems, and
             pointing at an editor for those would be a lie. */
          missingSummary={
            paymentReadiness.ready || !piReadinessIsEditable(paymentReadiness)
              ? null
              : paymentReadiness.summary
          }
          workbookName={workbookName}
          dates={summaryDates}
          /* THE INTERNAL DETAILS (20270122000000). The dates above ARE the
             confirmed app dates (order_confirmation_date, due_date); where the
             workbook disagrees, it is said under them. Never on a client document. */
          dateNotes={workbookDateNotes(submission)}
          sampleType={salesDetails.sample_type}
          timeline={datesTimeline}
          overdue={datesTimeline.daysToDue !== null && datesTimeline.daysToDue < 0}
          uploadedOn={submission.created_at ? formatSavedAt(submission.created_at) : null}
          approvedOn={submission.approved_at ? formatSavedAt(submission.approved_at) : null}
          total={bandTotal(breakdown)}
        />
        {/* Edit PI is a page now (/orders/drafts/[submissionId]/edit-pi); it
            returns here, and this page reads the draft afresh on arrival. */}

        {/* ── 1b. The deduction row's wording, where it would mislead a client. */}
        <PiDiscountWordingNotice notice={discountWording.notice} />

        {/* ── 2. THE ONE PLACE (owner, 2026-10-30) ──
            Everything Submit for approval needs, together: the PI details card
            on the left (Client, Order details, Supporting details — each with
            its own status and its own editor), and on the right the payment;
            for a reviewer, the management review under the payment. Submit is
            the last of the next steps, above. The same arrangement for every
            viewer; what is editable is each editor's own answer. */}
        <div className="pi-zone">
          <div className="pi-zone-grid">
            <PiCompletionPanel
              mode={actions.canSubmit ? 'complete' : isLocked ? 'locked' : 'read'}
              neededCount={completion.requiredMissing.length}
              /* Folds only for whoever is preparing it, and only with nothing required missing. */
              fold={actions.canSubmit && completion.requiredMissing.length === 0 && draft.blocking.length === 0 ? {
                folded: !detailsOpen,
                summary: foldedDetailsSummary(completionFacts, completion.optionalMissing),
                onToggle: () => setDetailsOpen(open => !open),
              } : null}
              groups={<>
                <PiCompletionFacts
                  title="Client"
                  /* The name is the page title: shown here only while it is missing. */
                  facts={completionFacts.filter(f => !(f.key === 'client_name' && f.value))}
                  onOpenContact={() => setClientDialog(true)}
                  editLabel="Edit client details"
                  canEdit={canEditInternalDetails}
                  locked={isLocked}
                  onEdit={() => { setClientFailure(null); setEditSection('client') }}
                  chip={actions.canSubmit ? (clientNeeded > 0
                    ? <SectionChip tone="amber">{clientNeeded} needed</SectionChip>
                    : <SectionChip tone="green">Complete</SectionChip>) : null}
                />
                {/* ── INTERNAL ORDER DETAILS ── what Sales owns about the order,
                    seen and entered together; each value saved by the RPC that
                    already owns it. Editable exactly where can_edit_order_submission
                    says; read-only for everybody else, and locked with management.
                    Back in the one place, beside the payment (owner, 2026-10-30). */}
                <PiOrderDetailsSection
                  supabase={supabase}
                  submissionId={submissionId}
                  row={detailsRow}
                  rowVersion={rowVersion}
                  canEdit={canEditInternalDetails}
                  locked={isLocked}
                  salesDetailsAvailable={salesDetails.available}
                  people={salespeople}
                  grandTotal={grandTotalValue}
                  fabricCost={toNumber(submission.fabric_cost)}
                  focus={detailsFocus}
                  onSaved={() => loadDraft({ quiet: true })}
                  billingValue={billingValueText}
                  /* The band shows the two dates and the workbook salesperson. */
                  shownAbove={{ dates: true, salesperson: submissionContext.salesperson }}
                />
                {supportingDetails}
              </>}
            />

            <div className="pi-zone-rail">
              {/* ── 2a. The payment ──
                  How much of the Total before GST has been received, what it is
                  made of, and what is still to reach the advance — with the ways
                  in to every payment record. The verify control is drawn only for
                  a payment verifier; the decisions it leads to run Finance's own
                  doors. */}
              <PiPaymentStatusCard
                status={paymentStatus}
                canAdd={canAddPayment}
                canVerify={canApprovePayments}
                decidableCount={paymentRowCounts.decidable}
                onAddPayment={() => setPaymentDialog('add')}
                onOpenDetails={filter => { setPaymentFilter(filter); setPaymentDialog('details') }}
                notice={paymentNotice}
                onDismissNotice={() => setPaymentNotice(null)}
                /* The next steps hold the page's one solid button. */
                quietAdd={actions.canSubmit}
              />

              {/* ── 2b. The management review, under the payment it decides on ── */}
              {panelInRail && workflowPanel}
            </div>
          </div>
        </div>

        {/* ── 3. What stops this being submitted ──
            Above the products, because it is the reason the primary action is
            disabled. Saved at parse time, so what the server thought of this
            document is still readable months later. */}
        {draft.blocking.length > 0 && (
          <PiBlockingPanel entries={draft.blocking} />
        )}

        <QuotationFilesCard files={quotationFiles} />

        {/* ── 4. Products, and what they add up to ──
            Three tabs (owner, 2026-10-30): Product details, F&P Cost and
            Approvals. No cost shows until one of the last two is opened, and
            the columns right of Qty are what change. Under the lines, as an
            invoice draws it, the Commercial terms beside the breakdown.
            The next steps' "Check the PI" scrolls to its title (#pi-products). */}
        <PiCard>
          <PiCardHeader
            style={{ flexWrap: 'wrap' }}
            title={
              <span className="pv-title" id="pi-products">
                Products
                <ProductViewTabs view={productView} onChange={switchProductView} pending={costSummary?.approvals.pending ?? null} />
              </span>
            }
            right={productView !== 'details' ? (
              productCosts?.canEdit && (
                <WorkbookRefresh submissionId={submissionId} onDone={() => setCostSheetSaves(n => n + 1)} />
              )
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                {products.length > 0 && (
                  <ProductListPdf
                    reference={submission.draft_reference ? `PI draft ${submission.draft_reference}` : 'PI draft'}
                    rows={() => orderListRows(products, row => representativeThumbnail(row).url, row => customizationThumbnails(row).map(t => t.props.url))}
                  />
                )}
                <PiGalleryToggle mode={productsMode} onChange={setProductsMode} />
                {draft.unresolvedImages > 0 && (
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                    padding: '2px 8px', borderRadius: '6px',
                    fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap',
                    background: colors.redTint, color: colors.red,
                    border: '1px solid rgba(180,35,50,0.25)',
                  }}>
                    {draft.unresolvedImages} image{draft.unresolvedImages === 1 ? '' : 's'} unavailable
                  </span>
                )}
                <span style={{ fontSize: '12px', color: colors.muted, whiteSpace: 'nowrap' }}>
                  {/* The pieces are in the totals row under the lines. */}
                  {products.length} line{products.length !== 1 ? 's' : ''}
                </span>
                {/* Reordering is one write over every line, so it is its own
                    control and its own dialog — never a side effect of editing
                    one row. Offered only where a form may write at all. */}
                {canEditProducts && products.length > 1 && (
                  <button
                    type="button"
                    className="boe-btn boe-btn-ghost"
                    onClick={() => { setProductFailure(null); setReorderOpen(true) }}
                  >
                    Reorder
                  </button>
                )}
              </div>
            )}
          />

          {products.length === 0 ? (
            <div style={{ padding: '20px', fontSize: '12px', color: colors.secondary }}>
              No product lines are stored against this draft.
            </div>
          ) : productView !== 'details' ? (
            <ProductViewBody
              view={productView}
              rows={productViewRows}
              data={productCosts}
              isMobile={isMobile}
              variant="pi"
              submissionId={submissionId}
              pieces={piecesTotal}
              animate={productViewMoved}
              onChanged={() => setCostSheetSaves(n => n + 1)}
            />
          ) : productsMode === 'gallery' ? (
            <PiProductGallery
              products={products}
              representativeThumbnail={representativeThumbnail}
              customizationThumbnails={customizationThumbnails}
              notes={pictureNotes}
            />
          ) : isMobile ? (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {products.map((p, i) => {
                return (
                  <div
                    key={p.id}
                    style={{
                      padding: '14px 16px',
                      borderTop: i === 0 ? 'none' : `1px solid ${colors.border}`,
                      display: 'flex', flexDirection: 'column', gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                      <PiProductThumbnail {...representativeThumbnail(p.row)} size={PI_THUMBNAIL_SIZE.representativeCompact} />
                      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        {/* The code in the interface's sans, as on the upload
                            preview — the monospace set B001 as a heavy block. */}
                        <div style={{
                          fontSize: '12px', fontWeight: 600, color: colors.secondary,
                          fontVariantNumeric: 'tabular-nums', letterSpacing: '0.02em',
                        }}>
                          {orDash(p.itemSequence)}
                        </div>
                        <MultilineText style={{ fontSize: '13px', fontWeight: 600, color: colors.primary, margin: 0 }}>
                          {orDash(p.productName)}
                        </MultilineText>
                        <ProductFilesLink count={productFiles.get(p.id)} product={p.productName} />
                        <div style={{ fontSize: '12px', color: colors.secondary }}>
                          {p.quantity ?? '—'} × {money(p.costPerPiece)}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      <PiFieldRow label="Dimensions" value={orDash(p.dimensions)} />
                      <PiFieldRow label="Material" value={orDash(p.material)} />
                    </div>

                    {/* The cell renders its own heading, so the accent follows the
                        same rule it does on the desktop column. */}
                    <PiCustomizationCell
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
                        {money(p.lineTotal)}
                      </span>
                    </div>

                    {canEditProducts && (
                      <button
                        type="button"
                        className="boe-btn boe-btn-ghost"
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() => { setProductFailure(null); setProductEditId(p.id) }}
                      >
                        Edit details
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className={`pi-products-table pv-scroll${productViewMoved ? ' pv-animate' : ''}`}>
              <table className="pv-table pv-table--pi pv-table--details" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <colgroup>
                  <col className="pv-col-code" /><col className="pv-col-image" /><col className="pv-col-product" /><col className="pv-col-qty" />
                  <col className="pv-col-dim" /><col className="pv-col-mat" /><col /><col className="pv-col-cost" /><col className="pv-col-total" />
                </colgroup>
                {/* The PI page's own head: Qty beside Product, so everything
                    to its right is what the tabs change. */}
                <PiDetailProductHead />
                <tbody>
                  {products.map(p => (
                    <tr key={p.id} style={{ borderBottom: `1px solid ${colors.border}` }}>
                      {/* NO INLINE PADDING on the cells: `.pv-table td` and `.pv-swap`
                          set it, so the narrower window can tighten it. */}
                      <td style={{ whiteSpace: 'nowrap', color: colors.secondary, fontSize: '12px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', letterSpacing: '0.02em' }}>
                        {orDash(p.itemSequence)}
                      </td>
                      <td>
                        <PiProductThumbnail {...representativeThumbnail(p.row)} size={PI_DETAIL_PRODUCT_THUMBNAIL} />
                      </td>
                      <td>
                        <MultilineText style={{ fontSize: '13px', fontWeight: 600, color: colors.primary, margin: 0 }}>
                          {orDash(p.productName)}
                        </MultilineText>
                        <ProductFilesLink count={productFiles.get(p.id)} product={p.productName} />
                        {/* INSIDE THE PRODUCT CELL, not in a column of its own:
                            an edit control is not a fact about the product. */}
                        {canEditProducts && (
                          <button
                            type="button"
                            className="boe-btn boe-btn-ghost"
                            style={{ marginTop: '6px' }}
                            aria-label={`Edit ${p.productName?.trim() || 'this product line'}`}
                            onClick={() => { setProductFailure(null); setProductEditId(p.id) }}
                          >
                            Edit
                          </button>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right', color: colors.secondary }}>
                        {p.quantity ?? '—'}
                      </td>
                      {/* DIMENSIONS AND MATERIAL have a column each (owner,
                          2026-11-02), as on the Confirmed Order; they change
                          with the tab like everything right of Qty. */}
                      <td className="pv-swap">
                        <MultilineText style={{ fontSize: '12px', lineHeight: 1.5, color: colors.secondary, margin: 0, overflowWrap: 'anywhere' }}>
                          {orDash(p.dimensions)}
                        </MultilineText>
                      </td>
                      <td className="pv-swap">
                        <MultilineText style={{ fontSize: '12px', lineHeight: 1.5, color: colors.secondary, margin: 0, overflowWrap: 'anywhere' }}>
                          {orDash(p.material)}
                        </MultilineText>
                      </td>
                      <td className="pv-swap">
                        <PiCustomizationCell
                          text={p.customization}
                          thumbnails={customizationThumbnails(p.row)}
                          compact={false}
                        />
                      </td>
                      <td className="pv-swap" style={{ whiteSpace: 'nowrap', textAlign: 'right', color: colors.secondary }}>
                        {money(p.costPerPiece)}
                      </td>
                      <td className="pv-swap" style={{ whiteSpace: 'nowrap', textAlign: 'right', fontWeight: 600, color: colors.primary }}>
                        {money(p.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <PiProductTotalsRow pieces={piecesTotal} productValue={productValueBeforeDiscount} />
              </table>
            </div>
          )}

          {/* ── What the lines add up to, as an invoice draws it ──
              The stored figures, through the shared rows builder, selected by
              buildBreakdownView: the nine lines of the calculation in order,
              ending in the Grand Total. Nothing on this page recomputes a total.
              The Commercial terms sit on the left, and under them what no form
              on this page can change. */}
          <PiCommercialBreakdown
            layout="invoice"
            view={breakdown}
            commercialTerms={submission.commercial_terms_note ?? null}
            onEditTerms={null}
            note={canEditProducts && products.length > 0 ? (
              /* ── WHAT NO FORM ON THIS PAGE CAN FIX ──
                 Stated once, under the lines, wherever an editing control is
                 offered. It is not a permission notice: nobody can type these
                 figures, because they are the output of formulas in the
                 workbook that this system transcribes rather than computes. */
              <div className="pi-workbook-note">
                <div style={{ fontSize: '12px', fontWeight: 600, color: colors.primary }}>
                  Changing these needs a corrected PI workbook
                </div>
                <div style={{ fontSize: '12px', color: colors.secondary, lineHeight: 1.55 }}>
                  {PI_CHANGE_PI_ONLY.join(' · ')}
                </div>
                <div style={{ fontSize: '12px', color: colors.muted, lineHeight: 1.55 }}>
                  These come from the workbook’s own formulas. Upload a corrected
                  file and everything on this PI is read again from it.
                </div>
                <button
                  type="button"
                  className="boe-btn boe-btn-ghost"
                  style={{ alignSelf: 'flex-start', marginTop: '2px' }}
                  onClick={() => router.push(changePiHref(submissionId))}
                >
                  Change PI
                </button>
              </div>
            ) : null}
          />
        </PiCard>

        {/* ── 7. Worth checking ──
            Below the grid and quieter than the blocking panel: nothing here
            stops a submission, so nothing here may compete with the actions. */}
        {draft.warnings.length > 0 && (
          <PiWarningPanel entries={draft.warnings} />
        )}

        {/* ── 8. One muted line, in place of the paragraph that used to explain
            at length that no order number exists. */}
        <PiStoredCopyNote />

        {/* ── 9. Activity, full width, at the very bottom (owner, 2026-12-10): the
            newest three, and the full trail under them on request. Last, so a long
            trail never pushes the figures out of view. */}
        <PiRecentActivity entries={draft.activity} open={activityOpen} onToggle={() => setActivityOpen(o => !o)} />
        {activityOpen && <div id="pi-activity-full"><PiActivityTimeline entries={draft.activity} /></div>}
      </div>

      {/* Every payment recorded against this PI, opened from the summary's
          figure. The SAME content the standalone card used to render below the
          products — the tiles, the approval position, the agreed terms and the
          rows with their status, mode, reference and rejection note — now in the
          dialog the rest of the application already uses, so the page answers
          "how much has been paid" in exactly one place. */}
      {/* The client's contact and both parties, behind the name in the card.
          No request: clientDetails came off the submission already on screen. */}
      {clientDialog && (
        <PiClientDetailsModal client={clientDetails} onClose={() => setClientDialog(false)} />
      )}

      {billingDialog && (
        <PiBillingPercentageModal
          current={billingSummary.value}
          saving={billingSaving}
          failure={billingFailure}
          /* A reason is required exactly when this is an ADMIN AMENDMENT of a
             PI the owner can no longer edit. `canEditSubmission` is the owner
             rule, so its being false while the admin authority is true is
             precisely the after-submission case the database asks about. */
          requireReason={canAdminAmend && !canEditSubmission}
          onCancel={() => { if (!billingSaving) setBillingDialog(false) }}
          onSave={(value, reason) => { void saveBillingPercentage(value, reason) }}
          onClear={reason => { void saveBillingPercentage(null, reason) }}
        />
      )}

      {clientEditOpen && (
        <PiClientDetailsEditModal
          current={{
            client_name:      submission.client_name ?? null,
            client_city:      submission.client_city ?? null,
            contact_number:   submission.contact_number ?? null,
            bill_to_name:     submission.bill_to_name ?? null,
            bill_to_phone:    submission.bill_to_phone ?? null,
            bill_to_gst:      submission.bill_to_gst ?? null,
            billing_address:  submission.billing_address ?? null,
            ship_to_name:     submission.ship_to_name ?? null,
            ship_to_phone:    submission.ship_to_phone ?? null,
            ship_to_gst:      submission.ship_to_gst ?? null,
            shipping_address: submission.shipping_address ?? null,
          }}
          saving={clientSaving}
          failure={clientFailure}
          /* A reason is required exactly when this is an ADMIN AMENDMENT of a
             PI the owner can no longer edit — the same condition the database
             applies, asked here so the reader learns it before typing. */
          requireReason={canAdminAmend && !canEditSubmission}
          /* WHAT SUBMISSION IS WAITING ON, not only what a payment needs.
             The payment list holds one field (the client name); the
             submission list holds the city and the salesperson's number too,
             and a form that marked only the first left the other two looking
             optional right up to the refusal. */
          missingKeys={submissionReadiness.missing.map(m => m.key)}
          onCancel={() => { if (!clientSaving) setEditSection(null) }}
          onSave={(changed, reason) => { void saveClientDetails(changed, reason) }}
        />
      )}

      {/* ── What the PI says about itself ──
          Opened from the commercial breakdown, beside the fabric cost the
          answer explains, and from the readiness list when submission is
          waiting on one of these three. */}
      {editSection === 'terms' && (
        <PiTermsEditModal
          current={{
            creation_date:         submission.creation_date ?? null,
            commercial_terms_note: submission.commercial_terms_note ?? null,
            fabric_responsibility: submission.fabric_responsibility ?? null,
          }}
          /* So the dialog can warn before the client is named as providing
             fabric this PI still charges for. It warns; it never clears the
             figure, and neither does the RPC behind it. */
          fabricCost={toNumber(submission.fabric_cost)}
          saving={clientSaving}
          failure={clientFailure}
          requireReason={canAdminAmend && !canEditSubmission}
          missingKeys={submissionReadiness.missing.map(m => m.key)}
          onCancel={() => { if (!clientSaving) setEditSection(null) }}
          onSave={(changed, reason) => { void savePiTerms(changed, reason) }}
        />
      )}

      {/* ── The product line editor ──
          Keyed on the line, not on a section: one line, one RPC, one
          transaction. A line that disappears under an open dialog — a Change PI
          landing in another tab — closes it rather than saving into nothing. */}
      {productEditId !== null && (() => {
        const line = products.find(p => p.id === productEditId)
        if (!line) return null
        return (
          <PiProductEditModal
            line={{
              sequence: line.itemSequence,
              name:     line.productName,
              quantity: line.quantity === null ? '—' : String(line.quantity),
              rate:     money(line.costPerPiece),
              total:    money(line.lineTotal),
            }}
            current={{
              source_product_code: line.sourceProductCode,
              product_name:        line.productName,
              dimensions:          line.dimensions,
              material:            line.material,
              customization:       line.customization,
            }}
            saving={productSaving}
            failure={productFailure}
            requireReason={canAdminAmend && !canEditSubmission}
            onCancel={() => { if (!productSaving) setProductEditId(null) }}
            onSave={(changed, reason) => { void saveProductDetails(line.id, changed, reason) }}
            onChangePi={() => router.push(changePiHref(submissionId))}
          />
        )
      })()}

      {reorderOpen && (
        <PiProductReorderModal
          lines={products.map(p => ({
            id: p.id, sequence: p.itemSequence, name: p.productName,
          }))}
          saving={productSaving}
          failure={productFailure}
          requireReason={canAdminAmend && !canEditSubmission}
          onCancel={() => { if (!productSaving) setReorderOpen(false) }}
          onSave={(ids, reason) => { void saveProductOrder(ids, reason) }}
        />
      )}

      {correctionOpen && (
        <PiRequestCorrectionModal
          saving={correctionSaving}
          failure={correctionFailure}
          onCancel={() => { if (!correctionSaving) setCorrectionOpen(false) }}
          onSubmit={(section, change, reason) => {
            void sendCorrectionRequest(section, change, reason)
          }}
        />
      )}

      {editSection === 'schedule' && (
        <PiScheduleTermsEditModal
          current={{
            order_confirmation_date: submission.order_confirmation_date ?? null,
            due_date:                submission.due_date ?? null,
            dispatch_commitment:     submission.dispatch_commitment ?? null,
            payment_terms:           submission.payment_terms ?? null,
          }}
          saving={clientSaving}
          failure={clientFailure}
          requireReason={canAdminAmend && !canEditSubmission}
          onCancel={() => { if (!clientSaving) setEditSection(null) }}
          onSave={(changed, reason) => { void saveScheduleTerms(changed, reason) }}
        />
      )}

      {paymentDialog === 'details' && (
        <PiPaymentDetailsModal
          summary={payments}
          status={paymentStatus}
          initialFilter={paymentFilter}
          loading={paymentsLoading}
          onOpenProof={openPaymentProof}
          onClose={() => setPaymentDialog(null)}
          canVerify={canApprovePayments}
          /* Null for anybody who is not a payment verifier: then no row draws a
             decision control at all. The database decides again either way. */
          onDecide={canApprovePayments ? decidePendingPayment : null}
          ownPaymentIds={decisionOwnPaymentIds}
          /* Edit is drawn for an administrator, beside Approve and Reject, on a
             payment still with Finance. It opens Finance's own Edit form, so the
             database (edit_payment_request) is the one that decides. */
          onEdit={canAdminAmend ? (paymentId => { setPaymentDialog(null); setEditingPaymentId(paymentId) }) : null}
          paymentActivity={canViewPaymentActivity ? paymentActivity : null}
          canSetRate={canApprovePayments || canAdminAmend}
          onRateSaved={loadPayments}
        />
      )}

      {editingPaymentId !== null && (
        <PiPaymentEditDialog
          supabase={supabase}
          paymentId={editingPaymentId}
          isAdmin={canAdminAmend}
          onClose={() => { setEditingPaymentId(null); setPaymentDialog('details') }}
          onSaved={() => {
            setEditingPaymentId(null)
            setPaymentDialog('details')
            void loadPayments()
          }}
        />
      )}

      {/* The unchanged entry form, on the unchanged gate and the unchanged RPC. */}
      {paymentDialog === 'add' && canAddPayment && (
        <AddPiPaymentModal
          todayIso={localTodayIso()}
          saving={paymentSaving}
          onClose={() => setPaymentDialog(null)}
          recorderId={viewerId}
          piUsdRate={usdRate}
          onSubmit={async (form, proof, handTo, bankRate) => {
            const err = await recordPayment(form, proof, handTo ?? null, bankRate ?? null)
            if (!err) setPaymentDialog(null)
            return err
          }}
          availableMoney={availableMoney}
          bankMoney={bankMoney}
        />
      )}

      {dialog === 'submit' && (
        <PiSubmitConfirmModal
          client={clientLabel}
          grandTotal={grandTotalLabel}
          // The LIVE position, from the same RPC the payment card reads. The
          // dialog states it; it never computes it.
          payment={payments}
          // The dialog opens on whatever the record already agreed, so a PI
          // returned for an unrelated correction does not silently drop the
          // commercial terms while the employee fixes something else.
          initialTerms={{
            // A reason given before the three existed opens unchosen.
            reasonChoice: readExceptionReason(payments?.exception_reason).choice,
            otherRemark: readExceptionReason(payments?.exception_reason).remark,
            // THE RECORD'S OWN TERMS, re-read with it — not the payment summary
            // read when the page opened. The submission writes these back, so a
            // stale copy would blank billing terms saved in Internal order
            // details since (found in the 2026-09-27 walkthrough).
            paymentTerms: submission.payment_terms ?? payments?.payment_terms ?? '',
            billingTerms: submission.billing_terms ?? payments?.billing_terms ?? '',
          }}
          submitting={acting}
          failure={actionFailure}
          offerReply={submissionOffersReply(submission.status)}
          onCancel={closeDialog}
          onConfirm={submitForApproval}
          // THE SEQUENCE: what optional is still empty (named, with one
          // question), then the advance exception where it applies, then the
          // final confirmation. Files are attached in Complete PI details, not
          // here. The categories still empty are recorded as an acknowledged
          // absence when the PI is sent.
          optionalMissing={completion.optionalMissing.map(item => item.label)}
          laterMissing={completion.laterMissing.map(item => item.label)}
          onGoBack={() => {
            closeDialog()
            setDetailsOpen(true)
            document.getElementById('pi-complete-details')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
          }}
          missingSupporting={supporting.missing}
          // THE INTERNAL DETAILS WAIT FIRST: from 20270123000000 the database
          // refuses a submission without them, so the dialog says so up front.
          supportingBlocked={internalSubmitBlock ?? supporting.error}
          // Asked for while the PI is still being prepared — the only stages at
          // which the internal details can be saved.
          internalDetails={internalDetailsStillOpen(submission) ? submission : null}
          detailsReview={orderDetailsReview(detailsRow, salespeople)}
        />
      )}

      {(dialog === 'approve' || dialog === 'approve_pi' || dialog === 'create_order') && (
        <PiApproveOrderModal
          client={clientLabel}
          mode={dialog === 'approve_pi' ? 'approve_pi' : dialog === 'create_order' ? 'create_order' : 'approve_and_create'}
          saving={acting}
          failure={actionFailure}
          onCancel={closeDialog}
          onConfirm={dialog === 'approve_pi' ? approvePiReview : approveSubmission}
          cashCheck={dialog === 'approve_pi' ? undefined : (
            <OrderCashCheck
              check={cashCheck.data}
              loading={cashCheck.isPending}
              ack={cashAck}
              onAck={setCashAck}
              disabled={acting}
            />
          )}
          // The four fields the Order is built from. Not offered in
          // `approve_pi`, which records a decision and creates no Order.
          salespeople={salespeople}
          // What the PI already provides is used, not shown again; the
          // approver types only what is genuinely missing.
          provided={{
            salesperson: orderSalesperson,
            leadSource: salesDetails.lead_source,
            confirmDate: submission.order_confirmation_date?.slice(0, 10) ?? null,
            dueDate: submission.due_date?.slice(0, 10) ?? null,
          }}
          // The workbook's name, under the selector as a hint only, when the PI names nobody.
          workbookSalesperson={workbookSalespersonHint(documentAuthor)}
          confirmation={confirmation}
          onConfirmationChange={next => { setConfirmationField(null); setConfirmation(next) }}
          confirmationField={confirmationField}
        />
      )}

      {(dialog === 'needs_changes' || dialog === 'reject' || dialog === 'reject_exception') && (
        <PiNoteModal
          intent={dialog}
          client={clientLabel}
          moneyNote={piDecisionMoneyNote(dialog, payments?.attached_amount ?? null)}
          saving={acting}
          failure={actionFailure}
          onCancel={closeDialog}
          onConfirm={note => {
            if (dialog === 'reject') rejectSubmission(note)
            else if (dialog === 'reject_exception') rejectException(note)
            else requestChanges(note)
          }}
        />
      )}

      {viewerItem && nav && (
        <PiImageViewer
          key={viewerItem.key}
          item={labelled(viewerItem)}
          nav={nav}
          onClose={closeViewer}
          onPrev={() => stepViewer(nav.prevIndex)}
          onNext={() => stepViewer(nav.nextIndex)}
          siblings={draftSiblings}
          onPick={openViewer}
        />
      )}
      </AmountMaskRegion>
    </OrdersLayout>
  )
}
