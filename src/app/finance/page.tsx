'use client'

import { useModuleShown } from '@/lib/moduleShown'
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { pageParam } from '@/lib/listState'
import { useMirrorToUrl } from '@/hooks/useMirrorToUrl'
import { useListScrollRestore } from '@/hooks/useListScrollRestore'
import { pathWithSearch } from '@/lib/tasks/taskReturnPath'
import { withReturnTo } from '@/lib/navigation/recordReturn'
import { destinationRecordHref } from '@/lib/finance/crossModuleLinks'
import { deriveOrdersCapabilities } from '@/lib/permissions/orders'
import { createClient } from '@/lib/supabase/client'
import { FinanceRouteFallback } from '@/components/layout/ModuleRouteFallback'
import { colors } from '@/lib/tokens'
import { FinanceLayout } from '@/components/layout/FinanceLayout'
import type { UserProfile } from '@/lib/types'
import { canDeletePayment } from '@/lib/finance/paymentDeletion'
import { deleteOwnPaymentRequest } from '@/lib/finance/ownPaymentRequestDeletion'
import { DeleteOwnPaymentRequestModal } from '@/components/finance/DeleteOwnPaymentRequestModal'
import { PaymentAdminNoteDialog, PaymentAdminNoteSlot } from '@/components/finance/PaymentAdminNote'
import { loadPaymentAdminNotes, type PaymentAdminNote } from '@/lib/finance/paymentAdminNotes'
import { isSalespersonPaymentView } from '@/lib/finance/paymentRequestsSalesView'
import { loadPaymentTotals, loadPaymentsHoldingPi } from '@/lib/finance/paymentCommercialTotals'
import { loadCancelledLinks, needsHistoricalLink, withCancelledLinks } from '@/lib/finance/paymentCancelledLinks'
import { DeletePaymentModal } from '@/components/finance/DeletePaymentModal'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useOrderPod } from '@/hooks/queries/useOrderPod'
import { PodFilter } from '@/components/orders/PodFilter'
import { podJuniors } from '@/lib/orders/orderPod'
import {
  deriveFinanceCapabilities,
  NO_FINANCE_CAPABILITIES,
  type FinanceCapabilities,
} from '@/lib/permissions/finance'
import { FinanceStatusCards, FinanceEmpty, type FinanceTabTone } from './components/FinanceListParts'

// The view-bar tabs (redesign 2026-10): sentence-case names, and the status
// colour each one stands for — the same key the row pills use.
/** How a reconciler looks at Pending. Bank check pending holds verified money, so it is a list of its own. */
type BankView = 'all' | PendingBankView | 'bank_check'
const BANK_VIEW_TABS: { key: BankView; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'match_found', label: 'Match found' },
  { key: 'waiting_for_bank', label: 'Waiting for bank' },
  { key: 'bank_check', label: 'Bank check pending' },
  { key: 'cash', label: 'Cash to verify' },
]

const REQUEST_TAB_LABEL: Record<FilterTab, string> = {
  pending: 'Pending',
  clarification: 'Needs clarification',
  rejected: 'Rejected',
  archive: 'Archive',
  all: 'All',
}
const REQUEST_TAB_TONE: Record<FilterTab, FinanceTabTone | undefined> = {
  pending: 'zero',
  clarification: 'partial',
  rejected: 'over',
  archive: 'neutral',
  all: undefined,
}
import { REQUEST_STAGE_STATUSES, canVerifyPayment, isOwnPaymentDecision } from './paymentRouting'
import {
  COUNTED_TABS,
  archiveCutoffIso,
  clampPage,
  pageCount,
  pageRange,
  parseFilterTab,
  paymentRequestsSearchFilter,
  tabClauses,
  tabCounts,
  tabMatches,
  type FilterTab,
} from './paymentRequestsQuery'
import { paymentDestinationLabel } from './paymentDestinations'
import { loadPaymentDestinations, type PaymentDestination } from '@/lib/finance/paymentDestination'
import { useQueryClient } from '@tanstack/react-query'
import { RECEIVED_PAYMENTS_COUNTS_KEY } from '@/hooks/queries/useReceivedPaymentsCounts'

import { FILTER_TABS, EMPTY_MESSAGES, fmtDate, fmtAmount, SEARCH_DEBOUNCE_MS, type PaymentRequest } from './paymentRequestsModel'
// Re-exported: other modules import the type from the page.
export type { PaymentRequest } from './paymentRequestsModel'
// @split: src/app/finance/paymentRequestsModel.tsx private=AdminAction,STATUS_META,ARCHIVE_TAB_ACCENT,FILTER_TABS,EMPTY_MESSAGES,fmtDate,fmtDateTime,fmtAmount,friendlyDbErrorMessage,SEARCH_DEBOUNCE_MS,isApproved,APPROVED_RACE_MESSAGE,APPROVED_LOCK_NOTE,canManageRequest,isStaleClarification

// @split: src/app/finance/paymentRequestsAtoms.tsx private=Field,ErrorBanner,SectionHeader,StatusBadge,StaleBadge,STATUS_CORRECTION_OPTIONS

import { DetailsModal, announcePaymentMerged, announcePaymentVerified } from './paymentRequestsDetails'
// @split: src/app/finance/paymentRequestsDetails.tsx private=DetailsModal

import { NewPaymentConfirmationModal } from './paymentRequestsNew'
// @split: src/app/finance/paymentRequestsNew.tsx private=EMPTY_FORM,NewPaymentModalProps,NewPaymentConfirmationModal

import { EditPaymentModal } from './paymentRequestsEdit'
// @split: src/app/finance/paymentRequestsEdit.tsx private=EditPaymentModalProps,EditPaymentModal

import { BankMatchPanel } from './bankMarkUi'
import { BankCheckList } from './bankCheckPending'
import {
  accountRunsTo, isBankAccountMode, loadBankCheckPending, loadBankCoverage, loadBankMarks, loadBankState, loadPendingBankPayments, pendingBankView, statementsRunTo,
  type BankCheckRow, type BankMark, type Coverage, type MarkPayment, type PendingBankView,
} from '@/lib/finance/bankMarks'

import { usePaymentCustodyStatus } from '@/hooks/queries/useCashJourneys'
import { awaitsCompanyCash, isTrackedPaymentMode } from '@/lib/finance/cashJourney'

import { PaymentsTable } from './paymentRequestsTable'
export { PaymentsTable } from './paymentRequestsTable'
// @split: src/app/finance/paymentRequestsTable.tsx private=TH_STYLE

// ── Page ──────────────────────────────────────────────────────────────────────

export default function FinancePage() {
  return (
    <Suspense fallback={<FinanceRouteFallback />}>
      <FinancePageInner />
    </Suspense>
  )
}

function FinancePageInner() {
  const [pageLoading, setPageLoading]   = useState(true)
  const [userId, setUserId]             = useState<string>('')
  const [isAdmin, setIsAdmin]           = useState(false)
  // Finance authority for the SIGNED-IN user, resolved from the permission
  // engine. Starts at "nothing" and is only ever widened once the resolver has
  // answered, so an administrative control cannot flash before it is
  // authorized. Admins short-circuit inside deriveFinanceCapabilities, so
  // their behaviour is unchanged.
  const [caps, setCaps]                 = useState<FinanceCapabilities>(NO_FINANCE_CAPABILITIES)
  const [profile, setProfile]           = useState<UserProfile | null>(null)
  const [requests, setRequests]         = useState<PaymentRequest[]>([])
  // WHAT EACH ROW IS FOR, by payment id. `null` means "not read back yet", which
  // the table shows as such rather than as "attached to nothing".
  const [destinations, setDestinations]  = useState<Map<string, PaymentDestination> | null>(null)
  const [listLoading, setListLoading]   = useState(false)
  const [showForm, setShowForm]           = useState(false)
  // Prefill carried in from another module's "Add Payment" action (currently
  // the Order Requests details modal). Cleared with the form, so the plain
  // "+ New" button always opens an empty one.
  const [formPrefill, setFormPrefill]     = useState<{
    clientName: string
    salesNote: string
    contextLabel: string
    payment?: { amount: string; paymentDate: string; paymentMode: string; reference: string }
  } | null>(null)
  const [detailRequest, setDetailRequest] = useState<PaymentRequest | null>(null)
  // Where the open PNB / Paytm / Canara payment's cash is (20270612000000): its popup offers no Verify
  // until the cash is with the company. Unknown (loading, not readable) leaves Verify drawn; the database decides.
  const detailCash = usePaymentCustodyStatus(detailRequest && isTrackedPaymentMode(detailRequest.payment_mode) ? [detailRequest.id] : [])
  const [editRequest,   setEditRequest]   = useState<PaymentRequest | null>(null)
  const [deleteRequest, setDeleteRequest] = useState<PaymentRequest | null>(null)
  // The submitter's own soft delete — a different dialog from the admin's.
  const [deleteOwnRequest, setDeleteOwnRequest] = useState<PaymentRequest | null>(null)
  // THE ADMIN'S PRIVATE NOTES (20270603000000) — read only for an admin, tagged with
  // the payments they were read for (see the effect below), and the row whose note
  // popup is open.
  const [notesState, setNotesState] = useState<{ key: string; notes: Map<string, PaymentAdminNote> | 'failed' } | null>(null)
  const [notesReload, setNotesReload] = useState(0)
  const [noteFor, setNoteFor] = useState<PaymentRequest | null>(null)
  // Total Before GST per payment on the loaded page; see the effect below.
  const [totalsState, setTotalsState] = useState<{
    forDestinations: Map<string, PaymentDestination>
    totals: Map<string, number | null>
  } | null>(null)
  // What rejected requests were linked to before the rejection cancelled it,
  // tagged with the destinations it was read for (see paymentCancelledLinks.ts).
  const [cancelledState, setCancelledState] = useState<{
    forDestinations: Map<string, PaymentDestination>
    links: Map<string, PaymentDestination>
  } | null>(null)
  // Seeded from the address — ?q= and ?page= — and mirrored back to it below
  // (useMirrorToUrl), so Back from an Order or PI returns to the same tab,
  // search and page. ?tab= already arrived this way.
  const initialSearchParams = useSearchParams()
  const [search, setSearch]             = useState(() => initialSearchParams.get('q') ?? '')
  // Whose requests, for a senior with a pod (20271056000000); '' is everything row security allows.
  const [person, setPerson]             = useState('')
  const [highlightId, setHighlightId]   = useState<string | null>(null)
  // ── Paging ──
  // The list carried no range and no limit, and PostgREST truncates at 1000 rows
  // SILENTLY — no error, no warning, a plausible-looking array. This page looks
  // like a small queue because it is scoped to the three request-stage statuses,
  // but `rejected` accumulates forever: the Archive tab exists precisely because
  // it does, and Archive — the tab whose whole purpose is the OLDEST rejected
  // requests — is the first one that would empty while its badge kept counting.
  const [page,        setPage]        = useState(() => pageParam().parse(initialSearchParams.get('page')))
  const [total,       setTotal]       = useState<number | null>(null)
  // The four counted tabs. 'all' is derived from three of them — see tabCounts.
  const [counts,      setCounts]      = useState<Record<string, number | null>>({})
  const [loadError,   setLoadError]   = useState<string | null>(null)

  const router       = useRouter()
  const supabase     = useMemo(() => createClient(), [])
  // Resolved by the Finance ModuleGuard before this page renders; a cache hit here.
  const { profile: sessionProfile, permissionsByModule } = usePermissionContext()
  // Whether this person may read the bank statements, from that same answer, at the FIRST render.
  // `caps` below is filled in only after the first page of rows has landed, which made the bank
  // reads of the Pending tab wait for the list (2026-12-01). Nothing is drawn from this value: it
  // only lets those reads start beside the list. It is the same derivation `caps` gets, from the
  // same inputs, and it fails closed to false.
  const juniors = podJuniors(useOrderPod(), sessionProfile?.id)
  const canReadBankEarly = deriveFinanceCapabilities(sessionProfile?.role, permissionsByModule.get('finance') ?? []).canReconcileBank
  const searchParams = useSearchParams()
  const queryClient  = useQueryClient()

  // ?tab= from the Admin Action Queue selects the initial tab; manual tab
  // clicks below still just call setActiveTab and are otherwise untouched.
  const [activeTab, setActiveTab] = useState<FilterTab>(() => parseFilterTab(searchParams.get('tab')))

  // Orders module entry — decides ONE thing: whether the Against cell offers a
  // door into the Order or PI Draft it names. It grants nothing; the destination
  // re-reads its own record under this reader's RLS. Starts closed.
  const [canOpenOrders, setCanOpenOrders] = useState(false)

  // The working context in the address bar (see the note on `search` above).
  useMirrorToUrl({
    tab:  activeTab === parseFilterTab(null) ? null : activeTab,
    q:    search.trim() || null,
    page: page > 1 ? String(page) : null,
  }, !pageLoading)
  // Back from a record lands where the reader was, not at the top.
  useListScrollRestore()
  const returnPath = pathWithSearch(usePathname(), searchParams.toString())
  // The rule is destinationRecordHref's (crossModuleLinks.ts): Orders module
  // entry, ONE named record, and a reference the reader's own RLS returned.
  const againstHref = (destination: PaymentDestination | null | undefined): string | null => {
    const href = destinationRecordHref(destination, canOpenOrders)
    return href ? withReturnTo(href, returnPath) : null
  }

  // Guards the one-time ?request= deep-link resolution below so it can never
  // re-fire (StrictMode double-invoke, unrelated rerenders) and reopen a
  // modal the admin already closed.
  const deepLinkHandled = useRef(false)
  const shown = useModuleShown()

  /**
   * The search the four badges were last counted against.
   *
   * THE BADGES DO NOT DEPEND ON THE ACTIVE TAB. loadCounts walks COUNTED_TABS —
   * a fixed list — and never reads activeTab, so every tab's badge is already
   * correct whichever tab is open. Re-running it on a tab click cost four head
   * requests to arrive at the four numbers already on screen.
   *
   * It DOES depend on the search, because the badges describe the searched set.
   * Selecting a tab also clears the search, so the two genuinely do move
   * together when a search was active — which is why this compares the value
   * rather than assuming a tab click never affects the counts.
   *
   * `undefined` until the first count, which no real filter value can equal, so
   * the first change after mount always counts.
   */
  const countedSearch = useRef<string | null | undefined>(undefined)
  const countedPerson = useRef('')

  // The narrowing, as the DATABASE will be asked it. One instant decides the
  // archive cutoff for the list AND for all four counts, so a record on the
  // boundary cannot be in one answer and out of the other.
  const filters = useMemo(() => ({
    tab: activeTab,
    search: paymentRequestsSearchFilter(search),
    person,
  }), [activeTab, search, person])

  /**
   * The archive cutoff the LOADED rows were selected against.
   *
   * Read from the clock inside the loader, never during render: a render is
   * required to be pure, and a cutoff that moved every time the component
   * re-drew could put a record on the boundary in one answer and out of the
   * next. Storing what the QUERY used also guarantees the in-memory gate below
   * tests rows against the same instant the database did.
   *
   * 0 until the first load, which archives nothing — the safe direction: a
   * record is shown in the active tab rather than hidden in Archive.
   */
  const [cutoffMs, setCutoffMs] = useState(0)

  // ── The views of Pending, ONLY for a holder of finance.reconcile ──
  //
  // Worked out over EVERY pending payment, not the fifty on this page: a view
  // applied to one page would silently hide every match on the next. The list is
  // then asked for those ids, so paging and the count stay the database's. The rows
  // and their marks land together, so a reload swaps the views in one step and the
  // list never shows unfiltered in between.
  const [bankView, setBankView] = useState<BankView>('all')
  const [pendingBank, setPendingBank] = useState<{ rows: MarkPayment[]; marks: Map<string, BankMark>; coverage: Coverage } | null>(null)
  const [bankState, setBankState] = useState<{ forRows: MarkPayment[]; marks: Map<string, BankMark> } | null>(null)
  const [bankReload, setBankReload] = useState(0)
  const [bankCheck, setBankCheck] = useState<{ rows: BankCheckRow[]; marks: Map<string, BankMark> } | 'failed' | null>(null)
  // The open payment's own mark, read for it alone: a payment reached by a link may
  // not be on this page of the list, and it must still be possible to verify it.
  const [detailMark, setDetailMark] = useState<{ id: string; mark: BankMark | undefined; failed: boolean } | null>(null)
  const [piWaiting, setPiWaiting] = useState<ReadonlySet<string> | null>(null)
  const bankViews = useMemo(() => {
    if (activeTab !== 'pending' || !pendingBank) return null
    const ids: Record<PendingBankView, string[]> = { match_found: [], waiting_for_bank: [], cash: [] }
    for (const p of pendingBank.rows) ids[pendingBankView(p.payment_mode, pendingBank.marks.get(p.id))].push(p.id)
    return ids
  }, [activeTab, pendingBank])
  const bankIds = bankViews && bankView !== 'all' && bankView !== 'bank_check' ? bankViews[bankView] : null
  const bankIdsKey = bankIds ? `${bankView}:${bankIds.join(',')}` : ''
  const bankCheckOpen = bankView === 'bank_check' && bankViews !== null
  // Read by the loader, so a search timer already running cannot repaint the view just left.
  const bankIdsRef = useRef<string[] | null>(null)
  useEffect(() => { bankIdsRef.current = bankIds }, [bankIds])

  // Guards against an out-of-order response. Each load claims a number; only the
  // newest may write to state. Without it a slow query for "REQ" can land after
  // a fast one for "REQ-2026" and repaint the wider result under a narrower box.
  const loadToken = useRef(0)

  /** The status scope and the narrowing, applied to any query over this table. */
  const scopedQuery = <T extends {
    in(column: string, values: string[]): T
    or(filters: string): T
    eq(column: string, value: string): T
    is(column: string, value: null): T
    not(column: string, op: string, value: null): T
  }>(query: T): T => {
    // Request-stage records ONLY. This replaces a .neq('approved_linked'),
    // which let approved_unlinked through and put confirmed money on the
    // Payment Requests page. Filtering positively means a status added later
    // has to be named here to appear, rather than appearing by default.
    let scoped = query.in('status', REQUEST_STAGE_STATUSES as unknown as string[])
    if (filters.search) scoped = scoped.or(filters.search)
    if (filters.person) scoped = scoped.eq('submitted_by', filters.person)
    return scoped
  }

  /** The tab's own clauses, applied on top of the shared scope. */
  const applyTab = <T extends {
    or(filters: string): T
    eq(column: string, value: string): T
    is(column: string, value: null): T
    not(column: string, op: string, value: null): T
  }>(query: T, tab: FilterTab, cutoffIso: string): T => {
    let scoped = query
    for (const clause of tabClauses(tab, cutoffIso)) {
      if (clause.kind === 'or') scoped = scoped.or(clause.filters)
      else if (clause.kind === 'eq') scoped = scoped.eq(clause.column, clause.value)
      else if (clause.kind === 'isNull') scoped = scoped.is(clause.column, null)
      else if (clause.kind === 'notNull') scoped = scoped.not(clause.column, 'is', null)
    }
    return scoped
  }

  // ── Fetch — one page, narrowed in the database ───────────────────────────────
  //
  // EVERY TAB AND THE SEARCH MOVED SERVER-SIDE, and not for speed: a tab applied
  // in the browser over ONE PAGE narrows fifty rows and silently hides every
  // match on page two. Paging without moving them would have replaced a
  // truncation defect with a filtering one.
  //
  // The predicates are the SAME ONES tabMatches applies — see
  // paymentRequestsQuery.ts, where a test evaluates both forms against the same
  // rows and requires them to agree on every one. The in-memory gate is kept
  // below as a second, independent check.
  const loadRequests = async (cutoffIso: string) => {
    const token = ++loadToken.current
    setListLoading(true)

    const range = pageRange(page)
    const listed = scopedQuery(
      supabase
        .from('finance_payment_requests')
        .select(`
          id, request_number, human_payment_id, client_name, amount, payment_date, payment_mode,
          received_in, collected_by_user_id, collected_from_text,
          handed_over_to_user_id, handed_over_at, collection_handover_note,
          proof_note, order_number, order_id,
          order_request_id, order_request_number, sales_note,
          payment_against, payment_target_type, status, submitted_by, admin_note, created_at,
          updated_at, rejected_at, clarification_requested_at,
          submitted_by_user:users!submitted_by(full_name),
          collected_by_user:users!collected_by_user_id(full_name),
          handed_over_to_user:users!handed_over_to_user_id(full_name)
        `, { count: 'exact' }),
    )
    const narrowedTo = bankIdsRef.current
    const { data, count, error } = await applyTab(
      narrowedTo ? listed.in('id', narrowedTo) : listed,
      activeTab,
      cutoffIso,
    )
      // ORDERED BY created_at AND THEN BY id. range() maps to LIMIT/OFFSET,
      // which promises nothing about row order unless the ordering is unique —
      // two requests created in the same instant could otherwise swap between
      // pages, showing one twice and hiding the other.
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(range.from, range.to)

    // A newer load has been issued; this answer is stale and must not repaint
    // the screen underneath it.
    if (token !== loadToken.current) return

    if (error) {
      // The list keeps whatever it had rather than blanking: a failed refresh is
      // not evidence that the records are gone. The banner says which it is.
      setLoadError('Could not load payment requests. Check your connection and try again.')
      setListLoading(false)
      return
    }
    setLoadError(null)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mapped: PaymentRequest[] = ((data ?? []) as any[]).map(r => ({
      ...r,
      submitted_by_name:   r.submitted_by_user?.full_name   ?? undefined,
      collected_by_name:   r.collected_by_user?.full_name   ?? undefined,
      handed_over_to_name: r.handed_over_to_user?.full_name ?? undefined,
      submitted_by_user:   undefined,
      collected_by_user:   undefined,
      handed_over_to_user: undefined,
    }))
    setRequests(mapped)
    setTotal(count ?? null)
    setListLoading(false)

    // ── WHAT EACH OF THESE PAYMENTS IS FOR ──
    //
    // ONE request for the whole page, by id, after the rows are on screen. The
    // list draws immediately and the Against column fills in — a per-row read
    // would be fifty round trips for one table.
    //
    // NOT AWAITED. The first load used to wait for this read before the page
    // was allowed to draw at all, so every visit paid a third round trip for a
    // column that already says "Reading…" while it fills. It still runs at
    // once, and the cells fill when it lands.
    //
    // The map is CLEARED FIRST so a stale page's destinations cannot be shown
    // beside a new page's rows, and the same token guard that protects the rows
    // protects this: a slow answer for page one never repaints page two.
    setDestinations(null)
    void loadPaymentDestinations(supabase, mapped.map(m => m.id)).then(found => {
      if (token !== loadToken.current) return
      setDestinations(found)
    })

    // A PAGE BEYOND THE END, corrected here rather than in an effect watching
    // the total. Switching to a tab with fewer records would otherwise leave the
    // reader on page four of a one-page result, staring at an empty table over a
    // filter that matches plenty. Setting it from this async callback — not from
    // a render or an effect the render caused — is what keeps the component
    // pure; the change re-runs the page effect once and settles.
    if (count !== null && count !== undefined) {
      const corrected = clampPage(page, count)
      if (corrected !== page) setPage(corrected)
    }
  }

  /**
   * The four tab badges, counted by the database.
   *
   * HEAD REQUESTS: `count: 'exact', head: true` transfers no rows at all, so
   * four of them cost four counts and no payload. They run TOGETHER, so the
   * badges cost one wait rather than four.
   *
   * FOUR AND NOT FIVE — 'all' is exactly pending + clarification + rejected and
   * is derived, which saves a round trip and cannot disagree with the tabs it is
   * the sum of. A count that fails leaves its badge unknown rather than zero: a
   * confident 0 on a tab holding records is worse than no number.
   */
  /**
   * The four badges in ONE call when no search is typed (2026-11-15): finance_payment_request_tab_counts
   * (20270719000000) applies the same four rules, under the caller's own row-level security. Null on ANY
   * failure, a database without the function included, so the four requests below still answer.
   */
  const countTabsAtOnce = async (cutoffIso: string): Promise<(readonly [FilterTab, number | null])[] | null> => {
    const { data, error } = await supabase.rpc('finance_payment_request_tab_counts', { p_cutoff: cutoffIso })
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined
    if (error || !row) return null
    const counted = COUNTED_TABS.map(tab => [tab, Number(row[tab])] as const)
    return counted.every(([, n]) => Number.isFinite(n) && n >= 0) ? counted : null
  }

  const loadCounts = async (cutoffIso: string) => {
    const token = loadToken.current
    const results = (!filters.search && !filters.person ? await countTabsAtOnce(cutoffIso) : null) ?? await Promise.all(COUNTED_TABS.map(async tab => {
      const { count, error } = await applyTab(
        scopedQuery(
          supabase
            .from('finance_payment_requests')
            .select('id', { count: 'exact', head: true }),
        ),
        tab,
        cutoffIso,
      )
      return [tab, error ? null : (count ?? null)] as const
    }))

    if (token !== loadToken.current) return
    setCounts(Object.fromEntries(results))
    // What the badges now describe. Recorded by the function that computes
    // them, so the two can never disagree about which narrowing they are for.
    // A discarded round (token moved) deliberately leaves it alone: the counts
    // on screen are still the previous search's, and the next change must
    // recount. Erring toward recounting is the safe direction.
    countedSearch.current = filters.search
    countedPerson.current = filters.person
  }

  /**
   * One round of reads: the page of rows and the four badges, against ONE
   * cutoff.
   *
   * The cutoff is read from the clock HERE — in an async function, never during
   * render — and handed to both. Two loaders each calling Date.now() could, for
   * a record sitting exactly on the 30-day boundary, put it in the list and out
   * of the count in the same breath.
   */
  const reload = async () => {
    const cutoffIso = archiveCutoffIso(Date.now())
    setCutoffMs(Date.parse(cutoffIso))
    await Promise.all([loadRequests(cutoffIso), loadCounts(cutoffIso)])
  }

  /**
   * After a mutation: the page of rows AND the badges.
   *
   * A review, a correction, a delete or a reapply can move a record between
   * tabs, so refreshing the list alone would leave a badge counting a record
   * that is no longer there. The two run together — the counts are head-only
   * requests and carry no payload.
   */
  const refreshAfterMutation = () => { reload(); setBankReload(n => n + 1) }

  // ── Auth + profile ───────────────────────────────────────────────────────────
  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login'); return }

      const uid = session.user.id
      setUserId(uid)

      // ── THE PROFILE, THE PERMISSIONS AND THE LIST, TOGETHER ──
      //
      // These ran one after the next, so the page waited for four latencies end
      // to end before it drew anything — and none of the last three needs
      // another's answer. Every row loadRequests reads is scoped by RLS, not by
      // the capabilities being resolved beside it. The same shape the Received
      // Payments pages and the Order detail now use.
      //
      // NOTHING ABOUT AUTHORITY CHANGED. `caps` still starts empty and is still
      // resolved by resolve_effective_permissions before anything can be
      // clicked: pageLoading is not cleared until all three have landed, and a
      // failed resolve still falls back to NO capabilities rather than to the
      // role.
      //
      // FEWER REQUESTS AT ONCE (2026-10-22). On the live site a request that waits
      // beside ten others finishes about 70 ms later for each one: eleven at once
      // took about a second. So this group is six requests, not eleven:
      //   * ONE permissions read for every module (resolve_effective_permissions_
      //     for_user) instead of one for finance and one for orders. It is the same
      //     resolver, still fresh on every load, still failing closed to NO
      //     capabilities; the two modules are taken from its answer.
      //   * the four tab badges are read AFTER the first page of rows has drawn,
      //     not beside it. A badge is a number beside a list; the list is what
      //     somebody came for. Until a badge lands it is unknown and shows no
      //     number (never 0).
      const cutoffIso = archiveCutoffIso(Date.now())
      setCutoffMs(Date.parse(cutoffIso))
      // The profile and every module's permissions were resolved by the Finance ModuleGuard
      // (usePermissionContext) before this page mounted: read from that cache, not asked again
      // (2026-11-12). Only the list is read here.
      await loadRequests(cutoffIso)
      const me = sessionProfile
      const financePerms = permissionsByModule.get('finance') ?? []
      // Orders module entry, for the Against cell's link only; a failed read offers no link.
      const ordersPerms = permissionsByModule.get('orders') ?? []

      setProfile(me as UserProfile)
      setIsAdmin(me?.role === 'admin')
      setCaps(deriveFinanceCapabilities(me?.role, financePerms))
      setCanOpenOrders(deriveOrdersCapabilities(me?.role, ordersPerms).canAccessOrdersModule)

      setPageLoading(false)
      // The four head-only counts (no rows transferred), against the SAME cutoff the rows used.
      void loadCounts(cutoffIso)
    }
    init()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Re-read when the narrowing or the page changes ───────────────────────────
  //
  // The tab and the search are answered by the DATABASE now, so a change to
  // either is a new query rather than a re-filter of rows already in hand. The
  // search box is DEBOUNCED — without it every keystroke would be a round trip
  // and four count queries — while a tab click is a single deliberate action and
  // is not delayed.
  //
  // Skipped until the first load has finished, so the mount does not issue the
  // same query twice.
  useEffect(() => {
    if (pageLoading) return
    const delay = filters.search === null ? 0 : SEARCH_DEBOUNCE_MS
    const timer = setTimeout(() => {
      // The badges describe the SEARCHED set, so they move with the narrowing —
      // and with NOTHING else. A tab click that leaves the search where it was
      // re-reads the rows for the newly selected tab and keeps the four counts
      // already on screen, which are still exactly right (see countedSearch).
      // That turns a tab click from five round trips into one.
      if (countedSearch.current === filters.search && countedPerson.current === person) {
        loadRequests(new Date(cutoffMs).toISOString())
      } else {
        reload()
      }
    }, delay)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.search, activeTab, person])

  // A page change is one more page of the SAME narrowing, so the badges are
  // already right and only the rows are re-read — against the cutoff the badges
  // were counted with, so the page and its tab totals describe one instant.
  //
  // Deferred by a timer rather than fetched in the effect body: the loader sets
  // state on its first line, and doing that synchronously inside an effect is
  // the cascading-render pattern react-hooks/set-state-in-effect exists to
  // catch. The zero delay only moves it past the commit.
  useEffect(() => {
    if (pageLoading) return
    const timer = setTimeout(() => { loadRequests(new Date(cutoffMs).toISOString()) }, 0)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page])

  // Choosing a view of Pending is one more read of the same tab.
  useEffect(() => {
    if (pageLoading) return
    const timer = setTimeout(() => { loadRequests(new Date(cutoffMs).toISOString()) }, 0)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankIdsKey])

  // ── Deep-link resolution (Admin Action Queue → ?tab=&request=) ───────────────
  // Runs exactly once, once `requests` is loaded. A missing, invalid, or
  // no-longer-pending id is a silent no-op — the normal tab still renders,
  // no fatal error, no claim that the action is still available.
  useEffect(() => {
    const resolveDeepLink = async () => {
      // A link opens a window and rewrites the address, so it waits until the module check has said yes.
      if (!shown || pageLoading || deepLinkHandled.current) return
      deepLinkHandled.current = true

      // ?new=1[&client=&note=] — another module asked for a new payment request
      // against a client it already knows. Opens THIS page's own submission
      // form prefilled; nothing is created until the user submits it here.
      if (searchParams.get('new') === '1') {
        const client = searchParams.get('client')?.trim() ?? ''
        const note   = searchParams.get('note')?.trim() ?? ''
        // ?bankLine= — "Record it" on a bank credit. The address carries only the
        // line's id; the amount and reference are read here under the reader's RLS.
        const bankLineId = searchParams.get('bankLine')
        const credit = bankLineId
          ? (await supabase.from('bank_statement_lines').select('deposit, line_date, account, bank_ref').eq('id', bankLineId).maybeSingle()).data as
              { deposit: number | string; line_date: string; account: string; bank_ref: string | null } | null
          : null
        setFormPrefill({
          clientName: client,
          salesNote: note,
          contextLabel: credit ? 'From a bank credit. Choose what this money is for.' : note,
          payment: credit
            ? { amount: String(credit.deposit), paymentDate: credit.line_date, paymentMode: credit.account, reference: credit.bank_ref ?? '' }
            : undefined,
        })
        setShowForm(true)
        // The History API, not router.replace: on a page opened straight from a link, router.replace left the parameter in the address.
        window.history.replaceState(null, '', '/finance')
        return
      }

      const requestId = searchParams.get('request')
      if (!requestId) return

      // ── THE RECORD MAY NOT BE ON THIS PAGE ──
      //
      // Before the list was paged it held every request-stage record, so a deep
      // link's target was always among the loaded rows. Now it is one page of
      // fifty, and a link into an older request — exactly what the Admin Action
      // Queue sends for an ageing item — would silently do nothing: no modal, no
      // highlight, no explanation.
      //
      // So a miss is followed by ONE read for that ONE record, by its id, from
      // the same RLS-protected table the list reads. A record this caller may
      // not see comes back empty and the page simply renders its tab, which is
      // what a stale or unauthorized link has always done here. Nothing is
      // highlighted in that case, because the row is genuinely not on screen —
      // but the record the link was for does open.
      let match = requests.find(r => r.id === requestId) ?? null
      const onThisPage = match !== null

      if (!match) {
        const { data } = await supabase
          .from('finance_payment_requests')
          .select(`
            id, request_number, human_payment_id, client_name, amount, payment_date, payment_mode,
            received_in, collected_by_user_id, collected_from_text,
            handed_over_to_user_id, handed_over_at, collection_handover_note,
            proof_note, order_number, order_id,
            order_request_id, order_request_number, sales_note,
            payment_against, payment_target_type, status, submitted_by, admin_note, created_at,
            updated_at, rejected_at, clarification_requested_at,
            submitted_by_user:users!submitted_by(full_name),
            collected_by_user:users!collected_by_user_id(full_name),
            handed_over_to_user:users!handed_over_to_user_id(full_name)
          `)
          .eq('id', requestId)
          // Request-stage only, exactly as the list is. A confirmed payment
          // reached through a stale link belongs to Received Payments and must
          // not open here.
          .in('status', REQUEST_STAGE_STATUSES as unknown as string[])
          .maybeSingle()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const row = data as any
        match = row
          ? { ...row,
              submitted_by_name:   row.submitted_by_user?.full_name   ?? undefined,
              collected_by_name:   row.collected_by_user?.full_name   ?? undefined,
              handed_over_to_name: row.handed_over_to_user?.full_name ?? undefined,
              submitted_by_user:   undefined,
              collected_by_user:   undefined,
              handed_over_to_user: undefined } as PaymentRequest
          : null
      }

      if (match) {
        if (onThisPage) {
          setHighlightId(match.id)
          setTimeout(() => setHighlightId(null), 3000)
          document.getElementById(`payment-row-${match.id}`)?.scrollIntoView({ block: 'center' })
        }
        // ONE popup for every reader and status (a verifier's decision is a
        // section inside it, drawn only for somebody who may decide).
        setDetailRequest(match)
      }
      // Drop the record param so a refresh or back-navigation can't reopen
      // the modal; keep the tab so the deep link still lands correctly.
      router.replace(`/finance?tab=${activeTab}`)
    }
    resolveDeepLink()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageLoading, shown])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  // ── The page's rows ──────────────────────────────────────────────────────────
  //
  // THE ROWS ARE THE ANSWER, not a starting point to filter. The tab and the
  // search are database predicates now; re-applying them here would narrow the
  // fifty rows in hand and silently hide every match on the next page.
  //
  // tabMatches IS STILL APPLIED, and deliberately: it is the SAME predicate the
  // query was built from, used as a second and independent gate over whatever is
  // in memory. A row approved by somebody else since this page loaded must not
  // linger in a tab the query would no longer return it for. It removes rows; it
  // can never add one, so it cannot disagree with the count beside it in the
  // direction that matters.
  const visible = useMemo(
    () => requests.filter(r => tabMatches(r, activeTab, cutoffMs)),
    [requests, activeTab, cutoffMs])

  // THE SALESPERSON'S LIST — see paymentRequestsSalesView.ts for why only a
  // person who can decide a payment keeps the review columns.
  const salesView = isSalespersonPaymentView(isAdmin, caps)

  // ── The admin's private notes ────────────────────────────────────────────────
  // ONE batched read for the payments on screen (and the open one, which a deep link
  // may have fetched on its own), ONLY for an admin: everybody else makes no request
  // and sees no control. The result is tagged with the payments it was read for, so a
  // slow answer for the previous page is never drawn against this one; until the
  // right one lands the icons say so (and are switched off) rather than read "empty".
  // A save updates this map in place, so nothing is re-read and the list does not move.
  const noteIdsKey = useMemo(() => {
    if (!isAdmin) return ''
    const ids = visible.map(r => r.id)
    if (detailRequest && !ids.includes(detailRequest.id)) ids.push(detailRequest.id)
    return ids.join(',')
  }, [isAdmin, visible, detailRequest])
  useEffect(() => {
    if (!noteIdsKey) return
    let current = true
    loadPaymentAdminNotes(supabase, noteIdsKey.split(','))
      .then(notes => { if (current) setNotesState({ key: noteIdsKey, notes }) })
      .catch(() => { if (current) setNotesState({ key: noteIdsKey, notes: 'failed' }) })
    return () => { current = false }
  }, [noteIdsKey, notesReload, supabase])
  const adminNotes: ReadonlyMap<string, PaymentAdminNote> | 'loading' | 'failed' | undefined =
    !isAdmin ? undefined : notesState && notesState.key === noteIdsKey ? notesState.notes : 'loading'
  const handleNoteSaved = (paymentId: string, note: PaymentAdminNote | null) =>
    setNotesState(prev => {
      if (!prev || prev.notes === 'failed') return prev
      const next = new Map(prev.notes)
      if (note) next.set(paymentId, note); else next.delete(paymentId)
      return { ...prev, notes: next }
    })

  // ── Total Before GST ─────────────────────────────────────────────────────────
  // Two batched reads for the whole page (never per row), started when this
  // page's destinations land and only for the list that shows the column. The
  // result is tagged with the destinations it was read for, so a slow answer for
  // page one can never paint beside page two's rows.
  //
  // A rejected request has no live destination (its intent was cancelled), so
  // its original PI/Order is read back from that cancelled intent FIRST and the
  // total follows the same record the Against cell names.
  useEffect(() => {
    if (!destinations) return
    let current = true
    const missing = requests.filter(r => r.status === 'rejected' && needsHistoricalLink(destinations.get(r.id))).map(r => r.id)
    void (missing.length > 0 ? loadCancelledLinks(supabase, missing) : Promise.resolve(new Map<string, PaymentDestination>()))
      .then(links => { if (current) setCancelledState({ forDestinations: destinations, links }) })
    return () => { current = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destinations, supabase])
  const shownDestinations = useMemo(() => {
    if (!destinations || !cancelledState || cancelledState.forDestinations !== destinations) return destinations
    return withCancelledLinks(destinations, cancelledState.links)
  }, [destinations, cancelledState])
  const historySettled = !!destinations && cancelledState?.forDestinations === destinations

  // ── Is each payment in the bank? ONLY for a holder of finance.reconcile. ──
  // The marks are tagged with the rows they were read for, so a slow answer for
  // a previous page is never drawn against this one. Read-only: nothing here
  // links, verifies or edits anything. A failed read draws no marker.
  const visibleMarkRows = useMemo<MarkPayment[]>(() => visible.map(r => ({
    id: r.id, human_payment_id: r.human_payment_id, client_name: r.client_name, amount: r.amount, remaining: r.amount,
    payment_date: r.payment_date, payment_mode: r.payment_mode, proof_note: r.proof_note, status: r.status,
  })), [visible])
  const bankMarkRows = useMemo<MarkPayment[]>(
    () => (caps.canReconcileBank && activeTab !== 'pending' ? visibleMarkRows : []),
    [caps.canReconcileBank, activeTab, visibleMarkRows])
  useEffect(() => {
    if (bankMarkRows.length === 0) return
    let current = true
    const startFetch = () => {
      void loadBankMarks(supabase, bankMarkRows)
        .then(marks => { if (current) setBankState({ forRows: bankMarkRows, marks }) })
        .catch(() => { if (current) setBankState(null) })
    }
    startFetch()
    return () => { current = false }
  }, [bankMarkRows, bankReload, supabase])
  const bankMarks = caps.canReconcileBank && activeTab === 'pending'
    ? pendingBank?.marks ?? null
    : caps.canReconcileBank && bankState && bankState.forRows === bankMarkRows ? bankState.marks : null

  // Every pending payment, and what is still waiting for its bank credit.
  //
  // STARTED BESIDE THE LIST, NOT AFTER IT (2026-12-01): this waits for the permissions the Finance
  // ModuleGuard already resolved (canReadBankEarly), not for `caps`, which is set after the rows land.
  // The four statement-date reads name no payment, so they start with the two reads below and both
  // lookups share their one answer; only the links, credits and dismissals wait for the payments.
  useEffect(() => {
    if (!canReadBankEarly || activeTab !== 'pending') return
    let current = true
    const startFetch = () => {
      const coverage = loadBankCoverage(supabase)
      // Marks a failure as seen here; each lookup below still awaits it and still fails with it.
      coverage.catch(() => undefined)
      void loadPendingBankPayments(supabase)
        .then(async rows => {
          const state = await loadBankState(supabase, rows, coverage)
          if (current) setPendingBank({ rows, ...state })
        })
        .catch(() => { if (current) setPendingBank(null) })
      void loadBankCheckPending(supabase)
        .then(async rows => {
          const marks = await loadBankMarks(supabase, rows.map(r => ({
            id: r.payment_id, human_payment_id: r.human_payment_id, client_name: r.client_name, amount: r.amount, remaining: r.amount,
            payment_date: r.payment_date, payment_mode: r.payment_mode, proof_note: r.proof_note, status: r.status,
          })), coverage)
          if (current) setBankCheck({ rows, marks })
        })
        .catch(() => { if (current) setBankCheck('failed') })
    }
    startFetch()
    return () => { current = false }
  }, [canReadBankEarly, activeTab, bankReload, supabase])

  // The other payments still waiting for a credit: a credit that fits two of them is said on its row.
  const pendingRows = pendingBank?.rows
  useEffect(() => {
    if (!caps.canReconcileBank || !detailRequest || !isBankAccountMode(detailRequest.payment_mode)) return
    const r = detailRequest
    let current = true
    const startFetch = () => {
      void loadBankMarks(supabase, [{
        id: r.id, human_payment_id: r.human_payment_id, client_name: r.client_name, amount: r.amount, remaining: r.amount,
        payment_date: r.payment_date, payment_mode: r.payment_mode, proof_note: r.proof_note, status: r.status,
      }], undefined, pendingRows)
        .then(marks => { if (current) setDetailMark({ id: r.id, mark: marks.get(r.id), failed: false }) })
        .catch(() => { if (current) setDetailMark({ id: r.id, mark: undefined, failed: true }) })
    }
    startFetch()
    return () => { current = false }
  }, [caps.canReconcileBank, detailRequest, bankReload, supabase, pendingRows])

  // Which payments on this page a PI is waiting for.
  useEffect(() => {
    if (!caps.canReconcileBank || activeTab !== 'pending' || !destinations) return
    let current = true
    void loadPaymentsHoldingPi(supabase, destinations).then(held => { if (current) setPiWaiting(held) })
    return () => { current = false }
  }, [caps.canReconcileBank, activeTab, destinations, supabase])

  useEffect(() => {
    if (!salesView || !shownDestinations || !historySettled) return
    let current = true
    void loadPaymentTotals(supabase, shownDestinations).then(found => {
      if (current) setTotalsState({ forDestinations: shownDestinations, totals: found })
    })
    return () => { current = false }
  }, [salesView, shownDestinations, historySettled, supabase])
  const totals = totalsState && totalsState.forDestinations === shownDestinations ? totalsState.totals : null

  // Which delete dialog a row opens: the admin's hard delete if they are allowed
  // it, otherwise the submitter's own.
  const openDelete = (r: PaymentRequest) => {
    if (canDeletePayment(r, { isAdmin })) setDeleteRequest(r)
    else setDeleteOwnRequest(r)
  }

  // ── The tab badges ───────────────────────────────────────────────────────────
  // Counted by the DATABASE across the whole narrowed set — the old counts were
  // taken over the rows that happened to be loaded, which was every row only
  // while the query was unbounded. 'all' is derived from three of the four; a
  // count that failed leaves its badge unknown rather than a confident zero.
  const tabCount = useMemo(() => tabCounts(counts), [counts])
  const pages = pageCount(total)

  // ── Row click handler ────────────────────────────────────────────────────────
  // ANYWHERE ON THE ROW opens the one payment popup — for every reader, every
  // status. (It used to route a verifier to a separate review window and
  // everybody else to the details one, with a View icon for the other.)
  const handleRowClick = (r: PaymentRequest) => setDetailRequest(r)

  if (pageLoading) return <FinanceRouteFallback />

  return (
    <FinanceLayout
      profile={profile}
      title="Payment Requests"
      subtitle="Sales can submit customer payment details here for admin approval."
      onSignOut={handleSignOut}
      onRefresh={async () => { setBankReload(n => n + 1); setNotesReload(n => n + 1); await reload() }}
      actions={
        <>
          {/* On a phone the header keeps one row: Bank Statements is in the menu (☰). */}
          {caps.canReconcileBank && <Link href="/finance/bank" className="boe-btn boe-btn-ghost boe-desktop-only">Upload statements</Link>}
          <button onClick={() => { setFormPrefill(null); setShowForm(true) }} className="boe-btn boe-btn-primary">
            + New
          </button>
        </>
      }
    >
      {/* ── The status cards ARE the filter (owner, 2026-10: no tabs) ── */}
      <FinanceStatusCards
        ariaLabel="Payment request status"
        noun="request"
        active={activeTab}
        onSelect={key => { setActiveTab(key); setBankView('all'); setSearch(''); setPage(1) }}
        cards={FILTER_TABS.map(t => ({ key: t.key, label: REQUEST_TAB_LABEL[t.key], tone: REQUEST_TAB_TONE[t.key], count: tabCount[t.key] }))}
      />

      <div className="fin-board">

        {/* ── The view bar ── the search. */}
        <div className="fin-viewbar">
          {bankViews && (
            <div className="fin-tabs" role="tablist" aria-label="Pending, by bank match">
              {BANK_VIEW_TABS.map(v => (
                <button key={v.key} role="tab" className="fin-tab" aria-selected={bankView === v.key}
                  onClick={() => { setBankView(v.key); setPage(1) }}>
                  {v.label}
                  {v.key !== 'all' && <span className="fin-tab-count">{v.key !== 'bank_check' ? bankViews[v.key].length : bankCheck && bankCheck !== 'failed' ? bankCheck.rows.length : '?'}</span>}
                </button>
              ))}
            </div>
          )}
          <div className="fin-tools" role="search" aria-label="Filter payment requests">
            <label className="boe-list-search">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={colors.muted} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="search"
                aria-label="Search payment requests"
                placeholder="Payment ID, client or order…"
                value={search}
                onChange={e => { setSearch(e.target.value); setPage(1) }}
              />
              {search && (
                <button type="button" onClick={() => { setSearch(''); setPage(1) }} aria-label="Clear search" className="boe-list-search-clear">✕</button>
              )}
            </label>
            {sessionProfile?.id && <PodFilter viewerId={sessionProfile.id} juniors={juniors} value={person} onChange={next => { setPerson(next); setPage(1) }} />}
          </div>
        </div>

        {/* A FAILED REFRESH IS NOT EVIDENCE THE RECORDS ARE GONE. The rows
            already on screen stay, and this says which it is and offers the way
            back — rather than an empty table that reads as "no requests". */}
        {loadError && (
          <div
            role="alert"
            style={{
              display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
              padding: '10px 14px', borderBottom: `1px solid ${colors.border}`,
              background: 'rgba(180,35,50,0.08)', color: '#B42332', fontSize: '12px',
            }}
          >
            <span style={{ flex: 1, minWidth: '200px' }}>{loadError}</span>
            <button onClick={refreshAfterMutation} className="boe-btn boe-btn-ghost" style={{ padding: '4px 12px', fontSize: '12px' }}>
              Retry
            </button>
          </div>
        )}

        {bankViews && statementsRunTo(pendingBank?.coverage) && (
          <div className="fin-muted" style={{ fontSize: '12px', padding: '6px 12px' }}>{statementsRunTo(pendingBank?.coverage)}</div>
        )}

        {bankCheckOpen && (bankCheck === 'failed' ? (
          <FinanceEmpty icon="search" role="alert" title="The bank check list could not be read" body="Press refresh before relying on this list." />
        ) : (
          <BankCheckList
            supabase={supabase}
            rows={bankCheck?.rows ?? []}
            marks={bankCheck?.marks ?? new Map()}
            onChanged={() => setBankReload(n => n + 1)}
          />
        ))}

        {/* ── Table ──
            A RE-READ KEEPS THE ROWS. The table used to be swapped for
            "Loading…" after every edit, approval and page step, which threw the
            reader back to the top; now it only shows before there is anything. */}
        <div hidden={bankCheckOpen}>
        {listLoading && visible.length === 0 ? (
          <div style={{ padding: '40px 0', textAlign: 'center', color: colors.muted, fontSize: '13px' }}>Loading…</div>
        ) : visible.length === 0 ? (
          /* TWO DIFFERENT EMPTIES. "No pending payment requests" is a statement
             about the business; "no results for X" is a statement about the
             search, and it offers the way out. Confusing the two sends somebody
             hunting for a record that is merely filtered. */
          search.trim() ? (
            <FinanceEmpty
              icon="search"
              title={`No results for “${search.trim()}”.`}
              body="Try a Payment ID, a client name or an order number."
              action={
                <button onClick={() => { setSearch(''); setPage(1) }} className="boe-btn boe-btn-secondary" style={{ padding: '6px 14px', fontSize: '13px' }}>
                  Clear search
                </button>
              }
            />
          ) : (
            <FinanceEmpty
              icon={activeTab === 'pending' ? 'check' : 'card'}
              title={bankView === 'all' ? EMPTY_MESSAGES[activeTab] : 'Nothing in this view'}
              body={activeTab === 'pending' ? 'You are all caught up. New payment requests from sales appear here for review.' : undefined}
              action={activeTab === 'pending' ? (
                <button onClick={() => { setFormPrefill(null); setShowForm(true) }} className="boe-btn boe-btn-secondary" style={{ padding: '6px 14px', fontSize: '13px' }}>
                  + New request
                </button>
              ) : undefined}
            />
          )
        ) : (
          <PaymentsTable
            destinations={shownDestinations}
            rows={visible}
            isAdmin={isAdmin}
            userId={userId}
            cutoff={cutoffMs}
            highlightId={highlightId}
            onRowClick={handleRowClick}
            onEdit={r => setEditRequest(r)}
            againstHref={againstHref}
            salesView={salesView}
            totals={totals}
            bankMarks={bankMarks}
            piWaiting={piWaiting}
            adminNotes={adminNotes}
            onAdminNote={isAdmin ? setNoteFor : undefined}
            onDelete={openDelete}
          />
        )}
        </div>

        {/* ── Paging ──
            Rendered only when there is more than one page, so a short queue
            looks exactly as it always has. ?tab= and ?request= deep links are
            unaffected: the tab is a filter, and a request that is not on the
            loaded page is fetched by its own id. */}
        {!listLoading && pages > 1 && !bankCheckOpen && (
          <nav
            aria-label="Payment request pages"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px',
              padding: '10px 12px', borderTop: `1px solid ${colors.border}`,
            }}
          >
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="boe-btn boe-btn-ghost"
              style={{ padding: '5px 12px', fontSize: '12px', opacity: page <= 1 ? 0.5 : 1, cursor: page <= 1 ? 'not-allowed' : 'pointer' }}
            >
              Previous
            </button>
            <span style={{ fontSize: '12px', color: colors.secondary, fontVariantNumeric: 'tabular-nums' }}>
              Page {page} of {pages}
            </span>
            <button
              onClick={() => setPage(p => Math.min(pages, p + 1))}
              disabled={page >= pages}
              className="boe-btn boe-btn-ghost"
              style={{ padding: '5px 12px', fontSize: '12px', opacity: page >= pages ? 0.5 : 1, cursor: page >= pages ? 'not-allowed' : 'pointer' }}
            >
              Next
            </button>
          </nav>
        )}

      </div>

      {/* ── Modals ── */}
      {showForm && (
        <NewPaymentConfirmationModal
          userId={userId}
          supabase={supabase}
          initialClientName={formPrefill?.clientName}
          initialSalesNote={formPrefill?.salesNote}
          contextLabel={formPrefill?.contextLabel}
          initialPayment={formPrefill?.payment}
          onClose={() => { setShowForm(false); setFormPrefill(null) }}
          onSaved={() => { setShowForm(false); setFormPrefill(null); refreshAfterMutation() }}
        />
      )}
      {detailRequest && (
        <DetailsModal
          request={detailRequest}
          onClose={() => setDetailRequest(null)}
          isAdmin={isAdmin}
          mayCorrectPayments={caps.canCorrectOrReversePayment}
          mayApprovePayments={caps.canApprovePayment}
          mayDecideOwnPayments={caps.canDecideOwnPayment}
          awaitsCash={awaitsCompanyCash(detailRequest.payment_mode, detailCash.data?.get(detailRequest.id))}
          userId={userId}
          supabase={supabase}
          // The bank-statement panel: ONLY for a holder of finance.reconcile.
          bankPanel={caps.canReconcileBank && detailRequest.status !== 'rejected' ? (
            <BankMatchPanel
              supabase={supabase}
              payment={detailRequest}
              mark={detailMark?.id === detailRequest.id ? detailMark.mark : undefined}
              markFailed={detailMark?.id === detailRequest.id && detailMark.failed}
              canVerify={canVerifyPayment(detailRequest.status, caps.canApprovePayment)
                && !isOwnPaymentDecision(detailRequest.submitted_by, userId, caps.canDecideOwnPayment)}
              canVerifyUrgent={isAdmin && detailRequest.status === 'pending_approval'}
              runsTo={accountRunsTo(pendingBank?.coverage, detailRequest.payment_mode)}
              onChanged={() => setBankReload(n => n + 1)}
              // The window stays open: the payment is now in the credit's account, so the bank is read again for it.
              onAccountChanged={account => {
                setDetailMark(null)
                setDetailRequest(r => (r ? { ...r, payment_mode: account } : r))
                refreshAfterMutation()
              }}
              onVerified={() => {
                announcePaymentVerified(detailRequest)
                setDetailRequest(null)
                refreshAfterMutation()
                queryClient.invalidateQueries({ queryKey: RECEIVED_PAYMENTS_COUNTS_KEY })
              }}
              // A request merged into the payment already confirmed: it leaves this list, the old payment keeps going.
              onMerged={result => {
                announcePaymentMerged(result)
                setDetailRequest(null)
                refreshAfterMutation()
                queryClient.invalidateQueries({ queryKey: RECEIVED_PAYMENTS_COUNTS_KEY })
              }}
            />
          ) : undefined}
          // The admin's private note box: ONLY for an admin, saved in place (the popup stays open).
          adminNotePanel={adminNotes !== undefined ? (
            <PaymentAdminNoteSlot supabase={supabase} paymentId={detailRequest.id} notes={adminNotes} onSaved={handleNoteSaved} />
          ) : undefined}
          // A decision, a correction or a custody entry closes the popup and reloads
          // the list; a verification also moves the Confirmed Payments count.
          onCorrected={() => {
            setDetailRequest(null)
            refreshAfterMutation()
            queryClient.invalidateQueries({ queryKey: RECEIVED_PAYMENTS_COUNTS_KEY })
          }}
          // Details hands off to the same two modals the table uses; only one
          // Finance modal is open at a time, so it closes as they open.
          onEdit={r => { setDetailRequest(null); setEditRequest(r) }}
          onDelete={r => { setDetailRequest(null); openDelete(r) }}
        />
      )}
      {/* THE NOTE POPUP from the list's note icon: opens only once the notes are read (the icon is off until then). */}
      {isAdmin && noteFor && adminNotes !== undefined && typeof adminNotes !== 'string' && (
        <PaymentAdminNoteDialog
          supabase={supabase}
          payment={noteFor}
          initial={adminNotes.get(noteFor.id)?.note ?? ''}
          onSaved={handleNoteSaved}
          onClose={() => setNoteFor(null)}
        />
      )}
      {editRequest && (
        <EditPaymentModal
          request={editRequest}
          isAdmin={isAdmin}
          supabase={supabase}
          onClose={() => setEditRequest(null)}
          onSaved={() => { setEditRequest(null); refreshAfterMutation() }}
        />
      )}
      {/* DELETE PAYMENT REQUEST — the shared modal (Requirement 4), admin-only
          for any status. This page tracks no allocation-links data of its own
          (that read lives on Received Payments), so allocationSummary is
          withheld rather than guessed. */}
      {deleteOwnRequest && (
        <DeleteOwnPaymentRequestModal
          payment={deleteOwnRequest}
          formatAmount={fmtAmount}
          onDelete={id => deleteOwnPaymentRequest(supabase, id)}
          lockClient={supabase}
          onClose={() => setDeleteOwnRequest(null)}
          onDeleted={id => {
            // Gone from this screen at once; the re-read below confirms it and
            // brings every tab count into line.
            setRequests(prev => prev.filter(x => x.id !== id))
            setDeleteOwnRequest(null)
            refreshAfterMutation()
            queryClient.invalidateQueries({ queryKey: RECEIVED_PAYMENTS_COUNTS_KEY })
          }}
        />
      )}
      {deleteRequest && (
        <DeletePaymentModal
          payment={deleteRequest}
          allocationSummary={null}
          formatAmount={fmtAmount}
          formatDate={fmtDate}
          modeLabel={mode => paymentDestinationLabel(mode, deleteRequest.received_in)}
          onClose={() => setDeleteRequest(null)}
          onDeleted={() => { setDeleteRequest(null); refreshAfterMutation() }}
        />
      )}

    </FinanceLayout>
  )
}
