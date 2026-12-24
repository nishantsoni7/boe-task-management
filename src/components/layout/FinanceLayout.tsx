'use client'

import { PageBackButton } from '@/components/layout/PageBackButton'
import { useState, useCallback } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { ArrowLeftRight, CheckSquare, CreditCard, Bell, Receipt, Landmark, HandCoins, Wallet, PiggyBank } from 'lucide-react'
import type { UserProfile } from '@/lib/types'
import { BoeBrandIcon } from './BoeBrandIcon'
import { ModuleSwitchButton, useModuleSwitch } from './ModuleSwitchButton'
import { useRefresh } from '@/contexts/RefreshContext'
import { ViewModeBanner, ViewModeSidebarSection } from '@/components/layout/AdminViewModeControls'
import { NotificationsNavItem } from '@/components/layout/NotificationsNavItem'
import { useUnreadFinanceNotifications } from '@/hooks/queries/useUnreadNotifications'
import {
  useReceivedPaymentsCounts,
  RECEIVED_PAYMENTS_COUNTS_KEY,
} from '@/hooks/queries/useReceivedPaymentsCounts'
import { useQueryClient } from '@tanstack/react-query'
import { activeFinanceNav, type FinanceNavKey } from '@/lib/navigation/moduleNav'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useDisplaySubject } from '@/hooks/queries/useDisplaySubject'
import { useModulePages } from '@/hooks/queries/useModulePages'
import { deriveFinanceCapabilities } from '@/lib/permissions/finance'
import { ShellHomeLink, ShellNavLink, ShellRefreshButton } from './ModuleShellControls'
import { SidebarPinButton, railShellClass, useSidebarPinned } from './RailControls'
import { HandoverBanner } from '@/components/finance/HandoverBanner'
import { UnclosedFundsCard } from '@/components/finance/UnclosedFundsCard'
import { HandoverModal } from '@/components/finance/HandoverModal'
import { useOpenHandovers } from '@/hooks/queries/useHandovers'
import { PhoneHeaderMenu } from './PhoneHeaderMenu'

/**
 * The one Received Payments list — now ONE nav entry, no `?view=` sub-items.
 *
 * ONLY TWO PRIMARY PAYMENT SECTIONS, per the current requirement: Payment
 * Requests and Confirmed Payments. Payments to Verify is no longer a separate
 * top-level entry — verifying is already covered from Payment Requests — and
 * the four Confirmed Payments sub-views (All / Orders / PI Drafts / Available)
 * are retired from the sidebar in favour of an IN-PAGE filter bar over
 * `confirmed_allocation_status` (see ReceivedPaymentsView.tsx). Neither route
 * is deleted — /finance/payments-to-verify still renders and still works for
 * anyone who lands on it directly — only the sidebar entries are gone.
 */
export const RECEIVED_PAYMENTS_PATH = '/finance/received'

/**
 * The expense log, and the quick-entry route inside it.
 *
 * MONEY GOING OUT, AND STRUCTURALLY SEPARATE FROM THE TWO PAYMENT SECTIONS
 * ABOVE. An expense has no customer, no PI, no Order, no allocation and no
 * verification; it shares neither a table nor a workflow with a received
 * payment. It is a third Finance section, not a third view of the payments.
 */
export const EXPENSES_PATH = '/finance/expenses'
export const ADD_EXPENSE_PATH = '/finance/expenses/new'

/**
 * Bank statements and reconciliation. Drawn only for a holder of the protected
 * finance.reconcile (admins included); the route and the database ask again.
 */
export const BANK_STATEMENTS_PATH = '/finance/bank'

/**
 * Every expense reimbursement ever recorded. Drawn only for a holder of the
 * protected finance.reimburse (admins included); the route and the database ask
 * again.
 */
export const REIMBURSEMENTS_PATH = '/finance/reimbursements'

/**
 * Every cash handover, open or closed. Open handovers are ALSO drawn as a banner
 * on every Finance page (HandoverBanner), so this entry is the history, and its
 * red count is the number of open handovers the viewer is part of.
 */
export const HANDOVERS_PATH = '/finance/handovers'

/**
 * Founders' payouts: money paid into the partners' and their families'
 * accounts. Drawn only for a holder of the protected finance.founder_payouts —
 * administrators NOT included; the page and the database ask again.
 */
export const FOUNDER_PAYOUTS_PATH = '/finance/founders'

/** The one count the sidebar draws for everybody. Module-level, so its identity is stable. */
const SIDEBAR_COUNTED_VIEWS = ['all'] as const

/**
 * Whoever can allocate a payment also sees how many confirmed payments still hold money to allocate: the
 * work that used to be listed only in the Control Center's Action Queue. One more head count (no rows),
 * asked for nobody else, so a person who cannot act on it pays nothing for it.
 */
const ALLOCATOR_COUNTED_VIEWS = ['all', 'available'] as const

type FinanceLayoutProps = {
  profile: UserProfile | null
  title: string
  subtitle?: string
  actions?: React.ReactNode
  onSignOut: () => void
  onRefresh?: () => Promise<void>
  /**
   * True only for the loading frame (FinanceRouteFallback): the sidebar's Confirmed Payments count is
   * not read until the real page has mounted, so it does not run beside the page's own first reads.
   */
  holdCounts?: boolean
  children: React.ReactNode
}

export function FinanceLayout({
  profile,
  title,
  subtitle,
  actions,
  onSignOut,
  onRefresh,
  holdCounts = false,
  children,
}: FinanceLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [refreshing,  setRefreshing]  = useState(false)
  const [handoverOpen, setHandoverOpen] = useState(false)
  // Desktop-with-a-mouse only: the sidebar rests as an icon rail and opens over
  // the page on hover, unless pinned. Elsewhere this changes nothing.
  const [railPinned, toggleRailPinned] = useSidebarPinned()
  const router  = useRouter()
  const toOrders = useModuleSwitch('orders')
  const pathname = usePathname()
  // While a page is still loading it has no profile of its own yet; the
  // session-scoped context already holds the same row (it is the one the module
  // switch reads), so the account block at the foot of the sidebar is drawn
  // from the first frame instead of appearing when the page lands. Display only.
  const { profile: sessionProfile, role: sessionRole, permissionsByModule } = usePermissionContext()
  const financeCaps = deriveFinanceCapabilities(sessionRole, permissionsByModule.get('finance') ?? [])
  // The sections are given one by one (20271065000000), for the displayed person.
  const { mayOpen } = useModulePages('finance')
  // Cash journeys is a section of its own (finance.use_cash_journeys). It follows the DISPLAYED person, so an
  // administrator previewing that employee with View As sees what they see; outside
  // a preview the subject is the signed-in user. Until the permissions have resolved
  // it stays drawn, so nothing flickers away for the people who keep it. The
  // open-handover BANNER below is deliberately not hidden: it is how somebody
  // offered cash is told.
  const displaySubject = useDisplaySubject()
  const showCashJourneys = !displaySubject.ready || deriveFinanceCapabilities(
    displaySubject.subjectRole,
    displaySubject.subjectPermissionsByModule.get('finance') ?? [],
  ).canSeeCashJourneys
  const canReconcileBank = financeCaps.canReconcileBank
  const canReimburseExpenses = financeCaps.canReimburseExpenses
  const canSeeFounderPayouts = financeCaps.canSeeFounderPayouts
  const { triggerRefresh } = useRefresh()
  const queryClient = useQueryClient()
  const openHandovers = useOpenHandovers()

  // Finance-only unread count — drives both the sidebar "Notifications" badge and
  // the pulsing alert block below. Shares the notifications query cache, so
  // marking read anywhere clears it via the existing invalidation.
  const unreadFinance = useUnreadFinanceNotifications()

  // Neutral volume count for the Confirmed Payments entry. Not an unread
  // count: opening the page never changes it.
  // Only "all" is drawn, so only "all" is counted — one head query, not four.
  const receivedCounts = useReceivedPaymentsCounts(financeCaps.canAllocatePayment ? ALLOCATOR_COUNTED_VIEWS : SIDEBAR_COUNTED_VIEWS, !holdCounts && mayOpen(RECEIVED_PAYMENTS_PATH))

  const handleRefresh = useCallback(async () => {
    if (refreshing) return
    setRefreshing(true)
    // The Refresh control re-reads the page; the sidebar count is part of the
    // same picture, so it is invalidated in the same breath rather than being
    // left to staleTime.
    queryClient.invalidateQueries({ queryKey: RECEIVED_PAYMENTS_COUNTS_KEY })
    if (onRefresh) {
      await onRefresh()
    } else {
      triggerRefresh()
      router.refresh()
    }
    setRefreshing(false)
  }, [refreshing, onRefresh, triggerRefresh, router, queryClient])

  // ── NOTHING RE-FETCHES WHEN THE TAB COMES BACK ──
  //
  // THE CAUSE, NAMED. There was a `visibilitychange` listener here that called
  // handleRefresh() every time this document became visible again. OrdersLayout
  // removed its copy of the same listener and explained why; Finance kept one,
  // which is why an Order page survived an alt-tab and a Finance page did not.
  //
  // What it actually did, on every return however brief:
  //
  //   * called the page's own onRefresh — for Confirmed Payments and Payments
  //     to Verify that is loadRequests(), which sets listLoading and repaints
  //     the table, so a glance at another tab threw away the scroll position
  //     and made the rows jump under a reader's cursor;
  //   * invalidated RECEIVED_PAYMENTS_COUNTS_KEY, so the sidebar badges went
  //     blank and came back;
  //   * ran router.refresh() on any page that passes no onRefresh, remounting
  //     the tree — which is what closed an open modal and discarded a
  //     half-typed correction note;
  //   * captured handleRefresh from the FIRST render (empty dependency array,
  //     with an eslint-disable to keep it quiet), so what it called was not
  //     necessarily the handler the screen had by then.
  //
  // Returning to a tab is not a request for anything. Filters, pagination,
  // scroll, an open modal and a partly-typed form all survive it now.
  //
  // WHAT STILL UPDATES THE SCREEN, unchanged: the Refresh control in the header
  // (handleRefresh, which also invalidates the counts); every mutation, which
  // reloads the list it changed; verification, allocation and reversal, for the
  // same reason; a real navigation, which mounts; and a page's own load on
  // mount. React Query is configured with refetchOnWindowFocus: false in
  // Providers.tsx, so there is ONE answer to "does focus refetch": no.
  //
  // SESSION EXPIRY IS UNTOUCHED. That is the Supabase client's business and
  // AuthIdentityBoundary's, not this layout's, and neither is changed here.
  // Nothing is replaced with polling.

  const navTo = (path: string) => {
    router.push(path)
    setSidebarOpen(false)
  }

  // EXACTLY TWO PRIMARY PAYMENT SECTIONS. Payment Requests is a structurally
  // separate record with its own lifecycle, not a view of the payments table
  // and nothing to do with the retired Order Requests. Confirmed Payments is
  // the one list of money that has arrived — its former four `?view=`
  // sub-items (All / Orders / PI Drafts / Available) are retired from the
  // sidebar in favour of the in-page allocation-status filter bar, and the
  // former standalone "Payments to Verify" entry is gone too: verifying a
  // payment is already reachable from Payment Requests, so a third top-level
  // section for it duplicated a workflow rather than adding one. `badge` is
  // undefined only while the count query is in flight, or when the
  // classification columns are not yet in the database — a real zero is
  // rendered as no badge at all (see the `> 0` guard below), matching the
  // Confirmed Payments page's own empty state rather than showing a "0" next
  // to a page that has nothing on it.
  //
  // WHICH ONE IS LIT is activeFinanceNav's decision (src/lib/navigation/
  // moduleNav.ts). It used to be an exact path match, so no sub-route of
  // Confirmed Payments, and not the retired Payments to Verify page, lit anything.
  const navItems: { label: string; path: string; icon: React.ReactNode; key: FinanceNavKey; badge?: number; alertBadge?: number; alertLabel?: string }[] = [
    ...(mayOpen('/finance') ? [{ label: 'Payment Requests',  path: '/finance',              icon: <CheckSquare size={15} strokeWidth={1.8} />, key: 'requests' as const },
    { label: 'Confirmed Payments', path: RECEIVED_PAYMENTS_PATH,  icon: <CreditCard size={15} strokeWidth={1.8} />, key: 'confirmed' as const, badge: receivedCounts.all,
      // Work waiting on an allocator, not volume: money with an unallocated balance. Drawn in the alert style
      // when above zero (it then stands in for the grey total), absent for everybody who cannot allocate.
      alertBadge: financeCaps.canAllocatePayment ? receivedCounts.available : undefined,
      alertLabel: 'payments with money still to allocate' }] : []),
    // MONEY GOING OUT. Not a third payment section — see EXPENSES_PATH above.
    // No badge: an expense log has no queue and nothing waiting on anybody, so a
    // number beside it would count rows rather than report work.
    ...(mayOpen(EXPENSES_PATH)
      ? [{ label: 'Expenses',      path: EXPENSES_PATH,           icon: <Receipt size={15} strokeWidth={1.8} />,    key: 'expenses' as const }]
      : []),
    // Money in the bank against money recorded. A drawing rule only: no badge,
    // and the entry is absent (not disabled) for anybody without finance.reconcile.
    ...(canReconcileBank
      ? [{ label: 'Bank Statements', path: BANK_STATEMENTS_PATH, icon: <Landmark size={15} strokeWidth={1.8} />, key: 'bank' as const }]
      : []),
    // Every reimbursement done so far. Absent (not disabled) without finance.reimburse.
    ...(canReimburseExpenses
      ? [{ label: 'Reimbursements', path: REIMBURSEMENTS_PATH, icon: <HandCoins size={15} strokeWidth={1.8} />, key: 'reimbursements' as const }]
      : []),
    // Cash handed between people, each needing acceptance.
    ...(showCashJourneys
      ? [{ label: 'Cash journeys', path: HANDOVERS_PATH, icon: <Wallet size={15} strokeWidth={1.8} />, key: 'handovers' as const, alertBadge: openHandovers.mine.length }]
      : []),
    // The founders' own money. Absent (not disabled) without an explicit
    // finance.founder_payouts grant — being an admin is not enough.
    ...(canSeeFounderPayouts
      ? [{ label: "Founders' payouts", path: FOUNDER_PAYOUTS_PATH, icon: <PiggyBank size={15} strokeWidth={1.8} />, key: 'founders' as const }]
      : []),
  ]
  const activeKey = activeFinanceNav(pathname)

  return (
    <div className={railShellClass(railPinned)}>

      {/* Mobile overlay */}
      <div
        className={`boe-sidebar-overlay${sidebarOpen ? ' open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      {/* Sidebar */}
      <aside className={`boe-sidebar${sidebarOpen ? ' open' : ''}`}>

        {/* Brand header */}
        <div className="boe-sidebar-brand" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BoeBrandIcon />
            <div className="boe-rail-label">
              <div className="boe-sidebar-brand-name">BOE One</div>
              <div className="boe-sidebar-brand-sub">Finance</div>
            </div>
          </div>
          <ShellHomeLink />
        </div>

        {/* Nav — real links (see ModuleShellControls): new tab, aria-current,
            and Next prefetches each destination's code while it is on screen. */}
        <nav className="boe-sidebar-section" aria-label="Finance">
          {navItems.map(item => (
            <ShellNavLink
              key={item.path}
              href={item.path}
              label={item.label}
              icon={item.icon}
              active={item.key === activeKey}
              onNavigate={() => setSidebarOpen(false)}
              trailing={
                /* Neutral volume badge — grey on grey, never the red
                   unread-alert styling. Hidden at a real zero: a badge
                   reading "0" beside a page with nothing on it describes
                   the same fact twice, once as a number and once as the
                   page's own empty state. */
                typeof item.alertBadge === 'number' && item.alertBadge > 0 ? (
                  <span className="boe-handover-nav-count boe-nav-count" aria-label={`${item.alertBadge} ${item.alertLabel ?? 'open'}`} title={item.alertLabel ? `${item.alertBadge} ${item.alertLabel}` : undefined}>{item.alertBadge}</span>
                ) : typeof item.badge === 'number' && item.badge > 0 ? (
                  <span className="boe-nav-count" style={{
                    marginLeft: 'auto', flexShrink: 0,
                    fontSize: '12px', fontWeight: 700, color: '#4C5352',
                    background: '#E4DED7', borderRadius: '999px',
                    padding: '1px 6px', lineHeight: '15px', minWidth: '17px', textAlign: 'center',
                  }}>
                    {item.badge > 999 ? '999+' : item.badge}
                  </span>
                ) : undefined
              }
            />
          ))}

          {/* Permanent Notifications entry — always visible, badge only when
              unread. Scoped to Finance's own notification types, and routes to
              Finance's own notifications page (not the global one). */}
          <NotificationsNavItem
            onNavigate={() => setSidebarOpen(false)}
            count={unreadFinance}
            href="/finance/notifications"
          />
        </nav>

        {/* ── Notification alert block — same pulsing indicator as Task Management,
            shown only when Finance has unread notifications. ── */}
        {unreadFinance > 0 && (
          <div className="boe-rail-hide" style={{ padding: '0 10px 14px' }}>
            <button
              onClick={() => navTo('/finance/notifications')}
              className="boe-notif-alert"
            >
              <div className="boe-notif-alert-bell">
                <Bell size={24} strokeWidth={1.8} color="#B9472E" />
              </div>
              <div style={{
                fontSize: '28px', fontWeight: 800, color: '#303536', lineHeight: 1,
              }}>
                {unreadFinance > 99 ? '99+' : unreadFinance}
              </div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#4C5352' }}>
                unread {unreadFinance === 1 ? 'notification' : 'notifications'}
              </div>
              <div style={{
                fontSize: '12px', fontWeight: 600, color: '#B9472E',
                letterSpacing: '0.05em', textTransform: 'uppercase',
              }}>
                Tap to review →
              </div>
            </button>
          </div>
        )}

        {/* Bottom profile section */}
        <div className="boe-sidebar-foot">
          <SidebarPinButton pinned={railPinned} onToggle={toggleRailPinned} />
          <ViewModeSidebarSection
            profile={profile ?? sessionProfile}
            onSignOut={onSignOut}
            accountSettingsHref="/account?returnTo=/finance"
          />
        </div>

      </aside>

      {/* Main content */}
      <div className="boe-main-content">

        {/* Page header */}
        <div className="boe-page-header">
          <button
            className="boe-menu-toggle"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
          >
            ☰
          </button>
          <PageBackButton />
          <div className="boe-page-title-group">
            <h1 className="boe-page-title">{title}</h1>
            {subtitle && <div className="boe-page-subtitle">{subtitle}</div>}
          </div>
          {/* flexWrap + flexShrink let the wider action row (switch + primary +
              refresh) wrap cleanly on narrow screens instead of being clipped
              by .boe-main-content's overflow-x: hidden. Desktop is unaffected. */}
          <div className="boe-header-actions" style={{ flexWrap: 'wrap', flexShrink: 1 }}>
            <ModuleSwitchButton target="orders" />
            {actions}
            {showCashJourneys && (
              <button type="button" className="boe-btn boe-btn-secondary boe-desktop-only" onClick={() => setHandoverOpen(true)}>
                <Wallet size={15} strokeWidth={1.8} /> Hand over cash
              </button>
            )}
            <ShellRefreshButton refreshing={refreshing} onRefresh={handleRefresh} />
            {/* ON A PHONE (owner, 2026-11-05) Hand over cash sits in the ⋯ menu,
                so the header stays one row. */}
            <PhoneHeaderMenu
              label="More actions"
              items={[
                ...(showCashJourneys
                  ? [{ key: 'handover', label: 'Hand over cash', icon: <Wallet size={18} strokeWidth={1.8} />, onSelect: () => setHandoverOpen(true) }]
                  : []),
                ...(toOrders.visible ? [{ key: 'switch', label: toOrders.label, icon: <ArrowLeftRight size={18} strokeWidth={1.8} />, onSelect: () => router.push(toOrders.route) }] : []),
              ]}
            />
          </div>
        </div>

        {/* Page body */}
        <div className="boe-page-body">
          <ViewModeBanner />
          {/* One line when it can be: the closed "Other open handovers" sits
              beside the money line (.boe-finance-notices). */}
          <div className="boe-finance-notices">
            <HandoverBanner />
            {showCashJourneys && <UnclosedFundsCard />}
          </div>
          {children}
        </div>

      </div>

      {handoverOpen && <HandoverModal onClose={() => setHandoverOpen(false)} />}
    </div>
  )
}
