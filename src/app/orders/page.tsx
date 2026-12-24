'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { useRouter } from 'next/navigation'
import { Pin } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { OrdersRouteFallback } from '@/components/layout/ModuleRouteFallback'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import {
  deriveOrdersCapabilities,
  type OrdersCapabilities,
} from '@/lib/permissions/orders'
import {
  NO_ORDER_DASHBOARD_COUNTS,
  orderDashboardCards,
  type OrderDashboardCounts,
} from '@/lib/orders/orderDashboard'
import {
  DASHBOARD_ERROR_BODY,
  DASHBOARD_ERROR_HEADING,
  DASHBOARD_LOADING_LABEL,
  DASHBOARD_RETRY_LABEL,
  FOCUS_ADD_LABEL,
  SCOPED_VIEW_NOTE,
  parseDashboardSummary,
  type BoardKey,
  type DashboardSummary,
} from '@/lib/orders/orderDashboardSummary'
import { ActionBoard, OverviewCards, firstBoardWithRows } from '@/components/orders/dashboard/OverviewSection'
import { PI_DRAFT_LIST_STATUSES } from '@/lib/orders/draftsView'
import { DocumentActionQueue } from '@/components/orders/DocumentActionQueue'
import { FactoryFocusSection, FocusRemovedNotices } from '@/components/orders/dashboard/FactoryFocusSection'
import { AdvanceSection, AlignmentSection, FabricFinishSection, StatusStrip } from '@/components/orders/dashboard/AttentionSections'
import { ModulePageSkeleton } from '@/components/layout/ModulePageSkeleton'
import { RevenueSection } from '@/components/orders/dashboard/RevenueSection'
import { AdminDashboardView } from '@/components/orders/dashboard/AdminDashboardView'
import { FlaggedPiStrip } from '@/components/orders/dashboard/FlaggedPiStrip'
import { startDecisionRead, type EarlyDecisionRead } from '@/components/orders/dashboard/DecisionQueue'
import { useViewAs } from '@/contexts/ViewAsContext'
import { useOrderPod } from '@/hooks/queries/useOrderPod'
import { podJuniors } from '@/lib/orders/orderPod'
import { SalespersonDashboardView } from '@/components/orders/dashboard/SalespersonDashboardView'
import { UnsentDraftsStrip } from '@/components/orders/dashboard/UnsentDraftsStrip'
import { OperationsDashboardView, OperationsResponses, type OpsHandoffsState } from '@/components/orders/dashboard/OperationsDashboardView'
import { DASHBOARD_HANDOFF_COLUMNS, ordersWithSales, type DashboardHandoff } from '@/lib/orders/operationsHandoff'
import { handoffInfoByOrder } from '@/lib/orders/operationsCards'
import { loadOrdersBackWithOperations } from '@/lib/orders/backWithOperations'
import {
  OPS_ERROR_BODY,
  OPS_ERROR_HEADING,
  parseOperationsRead,
  type ChangeResponse,
  type OperationsRead,
} from '@/lib/orders/operationsDashboard'
import {
  SP_ERROR_BODY,
  SP_ERROR_HEADING,
  SP_RETRY_LABEL,
  isDashboardFunctionMissing,
  resolvePersonalRead,
  type SalespersonDashboard,
} from '@/lib/orders/salespersonDashboard'

const NO_ANSWERS: readonly ChangeResponse[] = []

// ── What the summary read is in ───────────────────────────────────────────────

type SummaryState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; summary: DashboardSummary }

// The salesperson's own dashboard. `other` = this reader is not a salesperson (or the read
// is not on this database yet), so the dashboard below is the one they always had.
type PersonalState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'other' }
  | { kind: 'ready'; data: SalespersonDashboard }

// The Operations team's own read (20270401000000). `absent` = the function is not on this
// database yet, so the dashboard below is the one they always had.
type OperationsState =
  | { kind: 'loading' }
  | { kind: 'absent' }
  | { kind: 'error' }
  | { kind: 'ready'; read: OperationsRead }

export default function OrdersDashboardPage() {
  const [pageLoading, setPageLoading] = useState(true)
  // The signed-in person's row and permissions, resolved once by the Orders gate
  // (usePermissionContext) and read here from that cache rather than asked again.
  const { profile, role, permissionsByModule } = usePermissionContext()
  // Drives the Upload PI entry point. Empty until the permissions are known, so
  // Drives what the dashboard offers (review, approve). Empty until the permissions are known, so
  // the review controls each enforce their own grant server-side, because hiding
  // a control is not access control.
  const ordersCaps = useMemo<OrdersCapabilities>(
    () => deriveOrdersCapabilities(role, permissionsByModule.get('orders') ?? []),
    [role, permissionsByModule],
  )
  const [summary,     setSummary]     = useState<SummaryState>({ kind: 'loading' })
  const [personal,    setPersonal]    = useState<PersonalState>({ kind: 'loading' })
  // A senior's other views (20271056000000): 'mine' is `personal` above; 'pod' or a junior's id is read when chosen.
  const [podView,     setPodView]     = useState<string>('mine')
  const [podRead,     setPodRead]     = useState<PersonalState>({ kind: 'loading' })
  const [operations,  setOperations]  = useState<OperationsState>({ kind: 'loading' })
  // The orders that have come back to Operations (owner, 2026-11-15), for the "New update" mark on the
  // Operations dashboard. Read only for the Operations team; empty for everybody else and on a failed read.
  const [backWithOps, setBackWithOps] = useState<ReadonlySet<string>>(new Set())
  const [counts,      setCounts]      = useState<OrderDashboardCounts>(NO_ORDER_DASHBOARD_COUNTS)
  // Who holds each live handoff and who approved it, from the same read as the queue counts (read after the first draw).
  // The Operations dashboard names the approver and tells "with the approver" from "with Sales" with it.
  const [opsHandoffs, setOpsHandoffs] = useState<OpsHandoffsState>({ kind: 'loading' })
  // The owner's "Select an order" control opens the Factory Focus form.
  const [focusFormOpen, setFocusFormOpen] = useState(false)
  // The board's open tab; null until somebody picks one, when it is the first with rows.
  const [boardTab, setBoardTab] = useState<BoardKey | null>(null)
  // Counts the page's refreshes, so the flagged-PI strip (its own read, 20270611000000) is read again with them.
  const [reloadTick, setReloadTick] = useState(0)
  // The approver's cards' read, started in the first batch (loadData). Set with the summary so a refresh swaps both at once.
  const [early, setEarly] = useState<EarlyDecisionRead | null>(null)

  const router   = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { viewAsUserId } = useViewAs()
  const juniors = podJuniors(useOrderPod(), profile?.id)
  // A read that has been overtaken by a newer one must not overwrite it.
  const latest = useRef(0)
  const latestPod = useRef(0)

  const openPodView = async (view: string) => {
    const ticket = ++latestPod.current
    setPodView(view)
    if (view === 'mine') return
    setPodRead({ kind: 'loading' })
    const res = await supabase.rpc('salesperson_orders_dashboard', view === 'pod' ? { p_pod: true } : { p_person: view })
    if (ticket === latestPod.current) setPodRead(resolvePersonalRead(res))
  }

  /**
   * THE DASHBOARD'S DATA — ONE SUMMARY READ, and the few queue counts beside it.
   *
   * public.orders_dashboard_summary() (20270221000000) returns Factory Focus, the
   * action groups and revenue in one round trip, computed by the database over the
   * Orders THIS reader may open — including any visibility scope the owner set for
   * them in Control Center. Revenue arrives only for a reader who sees every Order;
   * for anybody else it is null, so nothing is fetched and hidden — it is never sent.
   * Factory Focus arrives for everybody with Orders entry, with detail only for the
   * Orders they may open.
   *
   * ALL OF IT TOGETHER, and none of it depends on another's answer.
   *
   * A FAILED OR UNREADABLE SUMMARY IS AN ERROR STATE, NEVER ZEROS. The lists
   * drawn from it are what tells somebody an order needs them.
   */
  const loadData = async (viewerId: string) => {
    const ticket = ++latest.current
    setSummary(prev => (prev.kind === 'ready' ? prev : { kind: 'loading' }))

    // FIVE READS AT ONCE WITH THE PROFILE, NOT NINE (2026-10-22). On the live site a request
    // that waits beside others finishes about 70 ms later for each one, so nine at once took
    // about 770 ms. The links to other queues (PI Drafts, the operations handoffs) sit at the
    // foot of the page; they are read after it has drawn (loadQueueCounts below), and a link
    // whose count has not landed is simply not drawn yet.
    const dashboardReads = Promise.all([
      // THE SALESPERSON'S OWN DASHBOARD (20270228000000): the caller's own orders only, scoped by the
      // database to auth.uid(). { applicable: false } for everybody who is not a salesperson.
      supabase.rpc('salesperson_orders_dashboard'),

      supabase.rpc('orders_dashboard_summary'),

      // THE OPERATIONS READ (20270401000000): changes waiting for this reader's answer, the answers
      // already given, and Orders / Dispatches by month. One round trip, beside the summary.
      supabase.rpc('operations_orders_dashboard'),

      // WHICH ORDERS HAVE COME BACK TO OPERATIONS: one small read (lib/orders/backWithOperations.ts), in the
      // same group so the dashboard waits no longer. Only the Operations team is shown the mark.
      profile?.team === 'operations' ? loadOrdersBackWithOperations(supabase) : Promise.resolve(new Set<string>()),
    ])

    // THE APPROVER'S CARDS START HERE, NOT AFTER THE READS ABOVE (2026-11-21). Their list used to mount only once the
    // summary had landed, read its rows, then read the names and payment chips: three rounds in a row, each 200+ ms
    // from India. Started now (after the three reads above, so those are sent first), its rows are on their way
    // while the summary is, and the list asks only for what depends on them afterwards. The same reads under the
    // reader's own rights; only the moment moves. Nobody else starts it, and nothing is read under View As.
    const started = ordersCaps.canApproveOrderSubmission && !viewAsUserId
      ? startDecisionRead(supabase, { viewerId, isAdmin: ordersCaps.canApproveOrderSubmission, canReviewChanges: profile?.role === 'admin' })
      : null

    const [
      personalRes,
      summaryRes,
      operationsRes,
      backRes,
    ] = await dashboardReads

    if (ticket !== latest.current) return
    setEarly(started)
    setBackWithOps(backRes)

    // A FAILED READ IS AN ERROR, NEVER ZEROS. Only "this function is not on this database yet" leaves
    // the existing dashboard in place; every other failure is shown.
    setPersonal(resolvePersonalRead(personalRes))

    if (operationsRes.error) {
      setOperations(isDashboardFunctionMissing(operationsRes.error) ? { kind: 'absent' } : { kind: 'error' })
    } else {
      const parsedOps = parseOperationsRead(operationsRes.data)
      setOperations(parsedOps.ok ? { kind: 'ready', read: parsedOps.read } : { kind: 'error' })
    }

    if (summaryRes.error) {
      setSummary({ kind: 'error' })
    } else {
      const parsed = parseDashboardSummary(summaryRes.data)
      setSummary(parsed.ok ? { kind: 'ready', summary: parsed.summary } : { kind: 'error' })
    }

    // The queue links come after the page has drawn. Not awaited: nothing on screen waits for them.
    void loadQueueCounts(viewerId, ticket)
  }

  /**
   * THE LINKS TO OTHER QUEUES, read after the first draw.
   *
   * PI Drafts, in exactly the statuses /orders/drafts lists (the same constant, so the link and the
   * page it opens can never describe different sets), and the operations handoffs: live, undecided
   * ones addressed to THIS reader, to nobody, and the ones flagged for clarification. ONE read of the
   * undecided handoffs (a short list, scoped by RLS to Orders the reader may open) stands in for the
   * three head counts it used to be; the three numbers are taken from it. Same definitions as before:
   *   awaiting and addressed to the reader · awaiting and addressed to nobody · flagged.
   *
   * The operations handoff degrades to ABSENT. The table arrives with 20261229000000; against a
   * database without it the read is refused and an absent count draws no card rather than a false
   * "nothing waits".
   */
  const loadQueueCounts = async (viewerId: string, ticket: number) => {
    const [{ count: draftCount }, handoffsRes] = await Promise.all([
      supabase.from('order_submissions').select('*', { count: 'exact', head: true })
        .in('status', PI_DRAFT_LIST_STATUSES as unknown as string[]),
      supabase.from('order_operations_handoffs').select(DASHBOARD_HANDOFF_COLUMNS)
        .in('status', ['awaiting', 'clarification_needed']).is('superseded_at', null),
    ])
    if (ticket !== latest.current) return
    const all = handoffsRes.error ? null : ((handoffsRes.data ?? []) as unknown as DashboardHandoff[])
    setOpsHandoffs(all ? { kind: 'ready', byOrder: handoffInfoByOrder(all) } : { kind: 'failed' })
    // Returned to Sales (2026-11-13): said apart, never counted as waiting on Operations.
    const withSales = all ? ordersWithSales(all) : new Set<string>()
    const live = all ? all.filter(h => !withSales.has(h.order_id)) : null
    setCounts({
      ...NO_ORDER_DASHBOARD_COUNTS,
      piDrafts:             draftCount ?? undefined,
      operationsReview:     live ? live.filter(h => h.status === 'awaiting' && h.assigned_to === viewerId).length : undefined,
      operationsUnassigned: live ? live.filter(h => h.status === 'awaiting' && h.assigned_to === null).length : undefined,
      operationsFlagged:    live ? live.filter(h => h.status === 'clarification_needed').length : undefined,
      operationsWithSales:  all ? withSales.size : undefined,
    })
  }

  // The profile and the Orders capabilities are already known when this page
  // mounts: the Orders gate (layout.tsx) resolved them before rendering it, so
  // only the dashboard's own data is read here. pageLoading still holds every
  // control back until that has landed.
  useEffect(() => {
    const init = async () => {
      if (!profile) return
      await loadData(profile.id)
      setPageLoading(false)
    }
    init()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  if (pageLoading) return <OrdersRouteFallback />

  const reload = () => {
    setReloadTick(t => t + 1)
    if (podView !== 'mine') void openPodView(podView)
    return loadData(profile?.id ?? '00000000-0000-0000-0000-000000000000')
  }

  // The queue links: only what somebody is asked to WORK, and only where the
  // reader is offered it. One decision, made in one place
  // (src/lib/orders/orderDashboard.ts).
  const ready = summary.kind === 'ready' ? summary.summary : null
  // THE APPROVER'S DASHBOARD (2026-11-20): four cards by who holds the next move, then one revenue strip.
  // The PI Drafts link is dropped for them: "New PIs to approve" is the same queue, in full.
  const approverView = ordersCaps.canApproveOrderSubmission && !!ready?.overview
  const queues = orderDashboardCards({ counts, orders: ordersCaps }).filter(q => !(approverView && q.key === 'pi_drafts'))
  const shownPersonal = podView === 'mine' ? personal : podRead
  const personalView = personal.kind === 'ready' || personal.kind === 'error'
  // The Operations team gets its own dashboard once the database offers it.
  const operationsView = !personalView && profile?.team === 'operations' && operations.kind !== 'absent'

  return (
    <OrdersLayout
      profile={profile}
      title="Orders"
      onSignOut={handleSignOut}
      onRefresh={reload}
      actions={
        <>
          {/* No Upload PI (owner, 2026-12-15): a new PI starts only from Lead Management (Convert on the lead). */}
          {/* ── FACTORY FOCUS, FOR THE OWNER ── opens the selection form. The database
              refuses anybody else, so this is only a courtesy. */}
          {!personalView && !operationsView && ready?.viewer.canManageFocus && !viewAsUserId ? (
            // ON A PHONE (owner, 2026-11-05) this is a 44px pin icon, so the header stays one row.
            <button type="button" className="boe-btn boe-btn-ghost orders-hdr-iconbtn" title={FOCUS_ADD_LABEL} onClick={() => setFocusFormOpen(true)}>
              <span className="boe-phone-only" aria-hidden="true"><Pin size={18} strokeWidth={1.9} /></span>
              <span className="orders-hdr-label">{FOCUS_ADD_LABEL}</span>
            </button>
          ) : null}
        </>
      }
    >
      {personalView ? (
        // ── THE SALESPERSON'S OWN DASHBOARD ── three figures, four complete lists, nothing else.
        <div className="od-stack">
          {/* A SENIOR'S POD ── mine, one junior, or everybody together. View only: the database lets nobody act for a junior. */}
          {juniors.length > 0 ? (
            <div className="fin-tabs" role="tablist" aria-label="Whose orders">
              {[{ id: 'mine', name: 'Mine' }, ...juniors, { id: 'pod', name: 'Whole pod' }].map(v => (
                <button key={v.id} type="button" role="tab" className="fin-tab" aria-selected={podView === v.id} onClick={() => void openPodView(v.id)}>
                  {v.name}
                </button>
              ))}
            </div>
          ) : null}
          {/* A PI Operations flagged waits on them: first, above everything. Draws nothing when none does. */}
          {podView === 'mine' ? <>
          <FlaggedPiStrip supabase={supabase} viewingAs={!!viewAsUserId} reloadKey={reloadTick} />
          {/* PI drafts they made and have not submitted (owner, 2026-12-08). Draws nothing when there is none. */}
          <UnsentDraftsStrip supabase={supabase} userId={profile?.id ?? null} viewingAs={!!viewAsUserId} reloadKey={reloadTick} />
          </> : null}
          {shownPersonal.kind === 'ready' ? (
            <SalespersonDashboardView data={shownPersonal.data} own={podView === 'mine'} />
          ) : shownPersonal.kind === 'loading' ? (
            <div aria-busy="true" aria-label={DASHBOARD_LOADING_LABEL}>
              <ModulePageSkeleton variant="orders-dashboard" label={DASHBOARD_LOADING_LABEL} />
            </div>
          ) : (
            <div className="od-error" role="alert">
              <h2 className="od-error-title">{SP_ERROR_HEADING}</h2>
              <p>{SP_ERROR_BODY}</p>
              <button type="button" className="boe-btn boe-btn-primary" onClick={reload}>
                {SP_RETRY_LABEL}
              </button>
            </div>
          )}
        </div>
      ) : operationsView ? (
        // ── THE OPERATIONS TEAM'S DASHBOARD ── needs your action (new orders, changes to answer) and watching.
        summary.kind === 'ready' && operations.kind === 'ready' ? (
          <OperationsDashboardView
            summary={summary.summary}
            read={operations.read}
            backWithOps={backWithOps}
            handoffs={opsHandoffs}
            supabase={supabase}
            onAnswered={reload}
            readOnlyReason={viewAsUserId ? 'View As is read-only' : null}
          />
        ) : summary.kind === 'loading' || operations.kind === 'loading' ? (
          <div aria-busy="true" aria-label={DASHBOARD_LOADING_LABEL}>
            <ModulePageSkeleton variant="orders-dashboard" label={DASHBOARD_LOADING_LABEL} />
          </div>
        ) : (
          <div className="od-error" role="alert">
            <h2 className="od-error-title">{OPS_ERROR_HEADING}</h2>
            <p>{OPS_ERROR_BODY}</p>
            <button type="button" className="boe-btn boe-btn-primary" onClick={reload}>
              {DASHBOARD_RETRY_LABEL}
            </button>
          </div>
        )
      ) : (
      <div className="od-stack">
        {/* ── PIs OPERATIONS FLAGGED ── that this reader must answer, first. The approver's own list
            ("Needs your decision" below) carries them for an approver, so no second copy there. */}
        {summary.kind === 'ready' && !approverView ? (
          <FlaggedPiStrip supabase={supabase} viewingAs={!!viewAsUserId} reloadKey={reloadTick} />
        ) : null}
        {/* ── PI DRAFTS TO FINISH ── the reader's own drafts not submitted yet (owner, 2026-12-08): an approver
            who makes a PI forgets a draft as easily as anybody. Draws nothing when there is none. */}
        {summary.kind === 'ready' ? (
          <UnsentDraftsStrip supabase={supabase} userId={profile?.id ?? null} viewingAs={!!viewAsUserId} reloadKey={reloadTick} />
        ) : null}
        {/* ── WHAT OPERATIONS ANSWERED ── advice on changes to orders in production, for a reader who is not on the
            approver's cards (there the answers that still ask something are rows of "Clarifications from
            Operations"). Draws nothing when there are none or the read is not available. */}
        {operations.kind === 'ready' && operations.read.viewer.isApprover && !approverView ? (
          <OperationsResponses responses={operations.read.responses} />
        ) : null}
        {/* ── REVENUE, THEN THE STATUS STRIP ── the headline first, then one glance at what needs
            stepping in. Revenue only when the read returned it: the database sends it to a reader
            who sees every Order. */}
        {ready?.overview && !approverView ? (
          // ── THE AT-A-GLANCE CARDS ── lead the page once the database offers the overview.
          <OverviewCards
            summary={ready}
            onOpen={key => {
              setBoardTab(key)
              document.getElementById('od-board')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
          />
        ) : null}
        {ready && !ready.overview ? <RevenueSection revenue={ready.revenue} /> : null}
        {ready && !ready.overview ? <StatusStrip summary={ready} /> : null}
        {ready && !ready.viewer.seesAllOrders ? <p className="od-note">{SCOPED_VIEW_NOTE}</p> : null}

        {summary.kind === 'ready' ? (
          <>
            {/* ── FACTORY FOCUS ── directly under the title. Draws nothing when there are
                no active selections (the owner's header control opens the form), and only
                the removal reason for the salesperson it concerns. */}
            <FocusRemovedNotices focus={summary.summary.focus} />
            <FactoryFocusSection
              focus={summary.summary.focus}
              supabase={supabase}
              readOnlyReason={viewAsUserId ? 'View As is read-only' : null}
              addOpen={focusFormOpen}
              onCloseAdd={() => setFocusFormOpen(false)}
              onChanged={reload}
            />
          </>
        ) : null}

        {/* ── WHAT NEEDS INTERVENTION ── */}
        {summary.kind === 'loading' ? (
          <div aria-busy="true" aria-label={DASHBOARD_LOADING_LABEL}>
            <ModulePageSkeleton variant="orders-dashboard" label={DASHBOARD_LOADING_LABEL} />
          </div>
        ) : summary.kind === 'error' ? (
          <div className="od-error" role="alert">
            <h2 className="od-error-title">{DASHBOARD_ERROR_HEADING}</h2>
            <p>{DASHBOARD_ERROR_BODY}</p>
            <button type="button" className="boe-btn boe-btn-primary" onClick={reload}>
              {DASHBOARD_RETRY_LABEL}
            </button>
          </div>
        ) : (
          approverView ? (
            // ── THE APPROVER'S DASHBOARD ── four cards (new PIs, changes on running orders, clarifications from
            // Operations, waiting on others), then revenue. "Orders to watch" is no longer drawn.
            // The cards read their own rows (PIs, revised PIs, flagged PIs, documents) under the reader's RLS.
            <AdminDashboardView
              summary={summary.summary}
              // Operations' answers are rows of the approver's cards; a stable empty list keeps the cards' read from re-running.
              answers={operations.kind === 'ready' ? operations.read.responses : NO_ANSWERS}
              supabase={supabase}
              viewerId={profile?.id ?? null}
              isAdmin={ordersCaps.canApproveOrderSubmission}
              // The same rule the Order page uses to offer a change request's review: View As never lends authority.
              canReviewChanges={profile?.role === 'admin' && !viewAsUserId}
              viewingAs={!!viewAsUserId}
              early={early}
            />
          ) : summary.summary.overview ? (
            <>
              {/* ── THE ACTION BOARD ── one list at a time, then revenue. */}
              <div id="od-board">
                <ActionBoard
                  summary={summary.summary}
                  active={boardTab ?? firstBoardWithRows(summary.summary)}
                  onSelect={setBoardTab}
                />
              </div>
              <RevenueSection revenue={summary.summary.revenue} />
            </>
          ) : (
            <>
              {/* Each list draws only when it has rows; the strip above carries the zeros. */}
              <AlignmentSection summary={summary.summary} />
              <AdvanceSection summary={summary.summary} />
              <FabricFinishSection summary={summary.summary} />
            </>
          )
        )}

        {/* ── Needs your action: Design Files and Client PO submissions
            (20270112000000), filtered to this reader's role. Draws nothing when
            nothing waits. ── */}
        <DocumentActionQueue
          supabase={supabase}
          viewerId={profile?.id ?? null}
          // The admin decision on documents and revised PIs is orders.approve_order
          // (Control Center), not users.role — the RPCs ask the same (20270120000000).
          isAdmin={ordersCaps.canApproveOrderSubmission}
          viewingAs={!!viewAsUserId}
          // The approver's "Needs your decision" already lists what waits on them.
          hideNeedsYou={approverView}
          // The two reads the approver's first batch already started: this list takes them instead of asking again.
          early={early ?? undefined}
          formatWhen={iso => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        />

        {/* ── Other queues ── small links to the pages that resolve them. */}
        {queues.length > 0 ? (
          <nav className="od-queues" aria-label="Other queues">
            {queues.map(q => (
              <Link key={q.key} href={q.href} className="od-queue-link" data-tone={q.tone}>
                <span className="od-queue-label">{q.label}</span>
                <span className="od-queue-count">{q.value === null ? '—' : q.value}</span>
                <span className="od-queue-sub">{q.sub}</span>
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
      )}
    </OrdersLayout>
  )
}
