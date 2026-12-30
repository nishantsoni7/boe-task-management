import type { EffectivePermission } from './types'
import { CATALOG_MANAGER_SECTIONS } from './catalogManager'
import { IMAGE_EDITOR_SECTIONS } from './imageEditor'

// Which section each page of a module belongs to, for the modules whose sections are given one by one (Access page).
// Read by ModuleSectionGuard and by the module's own menu, so a page and its menu entry cannot disagree. The database
// (or the module's routes) refuses the data by itself; this decides what is drawn.

type ModulePage = {
  href: string
  /** The stored actions the page needs besides `view`, all of them. */
  needs: readonly string[]
}

/** The first page a person may open is where the module opens for them. A page not named belongs to the nearest one above it. */
export const MODULE_PAGES: Readonly<Record<string, readonly ModulePage[]>> = {
  image_editor: [
    ...IMAGE_EDITOR_SECTIONS.map(s => ({ href: s.href, needs: [s.key] })),
    { href: '/image-editor/usage', needs: [] }, // administrators only; the page checks for itself
  ],
  catalog_manager: CATALOG_MANAGER_SECTIONS.map(s => ({ href: s.href, needs: [s.key] })),
  inventory: [
    { href: '/inventory', needs: ['use_stock'] },
    { href: '/inventory/fabrics', needs: ['use_fabric_library'] },
    { href: '/inventory/finishes', needs: ['use_fabric_library'] },
    { href: '/inventory/vendor-prices', needs: [] }, // the owner only; the page and the database check for themselves
    { href: '/inventory/fabric-stock', needs: ['use_fabric_stock'] },
  ],
  quotations: [
    { href: '/quotations', needs: ['use_quotations'] },
    { href: '/quotations/fabric-stock', needs: ['use_fabric_stock'] },
    { href: '/quotations/reports', needs: ['use_quotations', 'view_reports'] },
  ],
  // Checked by the Orders guard itself (src/app/orders/layout.tsx), which decides for the signed-in person.
  orders: [
    { href: '/orders', needs: ['use_orders'] },
    { href: '/orders/dispatch-plan', needs: ['view_dispatch_plan'] },
    { href: '/orders/sales-performance', needs: ['view_sales_performance'] },
    { href: '/orders/bdpi', needs: ['use_bdpi'] },
    { href: '/orders/customize-learning', needs: ['train_customize_image'] },
    { href: '/orders/notifications', needs: [] },
    { href: '/orders/clickup', needs: [] }, // administrators only; the page checks for itself
  ],
  finance: [
    { href: '/finance', needs: ['use_payments'] },
    { href: '/finance/expenses', needs: ['use_expenses'] },
    { href: '/finance/bank', needs: ['reconcile'] },
    { href: '/finance/reimbursements', needs: ['reimburse'] },
    { href: '/finance/handovers', needs: ['use_cash_journeys'] },
    { href: '/finance/founders', needs: ['founder_payouts'] }, // no administrator branch; the page checks for itself
    { href: '/finance/notifications', needs: [] },
  ],
}

type Held = readonly EffectivePermission[]

const holds = (role: string | null | undefined, held: Held, needs: readonly string[]) =>
  role === 'admin' || (!!role && ['view', ...needs].every(key => held.some(p => p.actionKey === key && p.allowed)))

/** May this person open this address? The page named longest wins, so /inventory/fabrics/1 is the Fabric Library. */
export function mayOpenPage(moduleKey: string, path: string, role: string | null | undefined, held: Held): boolean {
  const page = (MODULE_PAGES[moduleKey] ?? [])
    .filter(p => path === p.href || path.startsWith(`${p.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]
  return holds(role, held, page?.needs ?? [])
}

/** Where the module opens for this person, or null when they hold none of its sections. */
export function firstPage(moduleKey: string, role: string | null | undefined, held: Held): string | null {
  return (MODULE_PAGES[moduleKey] ?? []).find(p => p.needs.length > 0 && holds(role, held, p.needs))?.href ?? null
}
