// ── Orders and Finance: where am I? ──────────────────────────────────────────
//
// The pure half of the two module sidebars. Which entry is lit for a path, and
// what the header should say while a route is still loading, are decided here —
// no React, no router — so a test can read the rules directly instead of
// rendering a sidebar to find out.
//
// WHY THIS EXISTS. Each layout used to decide "active" inline, and the answers
// had gaps a reader could see:
//
//   * an Order record (/orders/<id>) lit NOTHING, although it is a Confirmed
//     Order and the reader got there from Confirmed Orders;
//   * a PI record (/orders/drafts/<id>) and Upload PI (/orders/import) are both
//     steps of the PI Drafts workflow, and only the first lit it;
//   * Finance compared the path EXACTLY, so every sub-route of Confirmed Payments
//     and the retired Payments to Verify page lit nothing.
//
// NOTHING HERE DECIDES ACCESS. A lit entry is a statement about location. Each
// route's own guard and the database still decide what opens.

export type OrdersNavKey = 'dashboard' | 'drafts' | 'confirmed' | 'bdpi' | 'clickup' | 'dispatch_plan' | 'sales_performance' | 'pod' | 'finishes' | 'packaging'
export type FinanceNavKey = 'requests' | 'confirmed' | 'expenses' | 'bank' | 'reimbursements' | 'handovers' | 'founders'

// The destinations themselves (labels, paths, icons) stay in OrdersLayout and
// FinanceLayout, where several retirement tests read them; this file only
// decides which of them is lit.

function segments(pathname: string): string[] {
  return pathname.split('?')[0].split('#')[0].split('/').filter(Boolean)
}

/**
 * The Orders entry a path belongs to, or null.
 *
 *   /orders                     → dashboard
 *   /orders/drafts, /drafts/<id>, /orders/import  → drafts (the PI workflow)
 *   /orders/all, /orders/<id>   → confirmed
 *   /orders/notifications       → null (its own sidebar entry lights itself)
 *   /orders/requests…           → null (retired; its notice offers the exits)
 */
export function activeOrdersNav(pathname: string): OrdersNavKey | null {
  const [root, section] = segments(pathname)
  if (root !== 'orders') return null
  if (section === undefined) return 'dashboard'
  if (section === 'drafts' || section === 'import') return 'drafts'
  if (section === 'all') return 'confirmed'
  // Old orders kept as BDPI (20270503000000): the list and each record.
  if (section === 'bdpi') return 'bdpi'
  // Draft Orders (ClickUp), 20270713000000: the list, an order, the import.
  if (section === 'clickup') return 'clickup'
  // The Dispatch plan, 20271027000000.
  if (section === 'dispatch-plan') return 'dispatch_plan'
  // Sales performance, 20271033000000.
  if (section === 'sales-performance') return 'sales_performance'
  // Finishes for Operations (20271067000000).
  if (section === 'finishes') return 'finishes'
  if (section === 'packaging') return 'packaging'
  // My pod, a junior's limited list (20271056000000).
  if (section === 'pod') return 'pod'
  // customize-learning sits under Resources (admin), not among the destinations.
  if (section === 'notifications' || section === 'requests' || section === 'customize-learning') return null
  // Anything else directly under /orders is an Order record.
  return 'confirmed'
}

/**
 * The Finance entry a path belongs to, or null.
 *
 *   /finance, /finance/payments-to-verify  → requests (the same request-stage
 *                                            records; the latter is retired from
 *                                            the sidebar but still answers)
 *   /finance/received…                     → confirmed
 *   /finance/expenses, /expenses/new       → expenses (the quick-entry route is
 *                                            a step of the same section, so the
 *                                            entry is lit when somebody lands on
 *                                            it from a home-screen shortcut)
 *   /finance/bank                          → bank (Bank Statements)
 *   /finance/reimbursements                → reimbursements (every reimbursement ever done)
 *   /finance/founders                      → founders (Founders' payouts)
 *   /finance/notifications                 → null
 */
export function activeFinanceNav(pathname: string): FinanceNavKey | null {
  const [root, section] = segments(pathname)
  if (root !== 'finance') return null
  if (section === undefined || section === 'payments-to-verify') return 'requests'
  if (section === 'received') return 'confirmed'
  if (section === 'expenses') return 'expenses'
  if (section === 'bank') return 'bank'
  if (section === 'reimbursements') return 'reimbursements'
  if (section === 'handovers') return 'handovers'
  if (section === 'founders') return 'founders'
  return null
}

/**
 * What the header says while a route is still loading — the SAME words the page
 * will say when it arrives, so nothing jumps. A PI record's final title is its
 * client's name, which cannot be known before the read; "PI Draft" is what that
 * page already shows while it loads.
 */
export function pendingModuleTitle(pathname: string): string {
  const [root, section, id] = segments(pathname)
  if (root === 'finance') {
    if (section === undefined) return 'Payment Requests'
    if (section === 'received') return 'Confirmed Payments'
    if (section === 'payments-to-verify') return 'Payments to Verify'
    // The quick-entry route's own heading, so the shell does not say "Expenses"
    // for a frame and then change to "Add Expense" once the page lands.
    if (section === 'expenses') return id === 'new' ? 'Add Expense' : 'Expenses'
    if (section === 'bank') return 'Bank Statements'
    if (section === 'reimbursements') return 'Reimbursements'
    if (section === 'handovers') return 'Cash journeys'
    if (section === 'founders') return "Founders' payouts"
    if (section === 'notifications') return 'Notifications'
    return 'Finance'
  }
  if (root === 'orders') {
    if (section === undefined) return 'Orders'
    if (section === 'drafts') return id ? 'PI Draft' : 'PI Drafts'
    if (section === 'all') return 'Confirmed Orders'
    if (section === 'import') return 'Upload PI'
    if (section === 'notifications') return 'Notifications'
    if (section === 'requests') return 'Order Requests'
    // The same words the Draft Orders (ClickUp) pages say once they land.
    if (section === 'clickup') return id === 'import' ? 'Import from ClickUp backup' : id ? 'Old order' : 'Old Orders ClickUp'
    return 'Confirmed Order'
  }
  return ''
}
