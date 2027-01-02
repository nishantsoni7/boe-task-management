// What the permission engine ACTUALLY decides, per module.
//
// The Access Control screen tells an administrator whether the permissions they
// are about to save will do anything. That claim has to be true, because the
// alternative is the failure this project has already hit once: on 2026-07-16
// ten employees were granted create/edit on Assets & Access while nothing
// consulted the engine, the grants looked real, and migration 20260721000000
// then made them live all at once — see 20260723000000, which exists to undo
// it.
//
// A single enforced/not-enforced flag cannot state the truth here, because two
// modules are enforced only in part. `orders` honours the engine for module
// ENTRY and for assignee eligibility while every other action is still decided
// by users.role; saying "Active" there would tell an administrator that ticking
// Approve does something. It does not.
//
// Each entry below is grounded in code that was read, not inferred from a
// module's maturity. When a module cuts over, update it here — this is the one
// place that answers the question.

export type EnforcementState =
  /** Every action this module registers is checked by app code, RLS, or an RPC. */
  | 'enforced'
  /** Some actions are checked; the rest are stored but decide nothing. */
  | 'partial'
  /** Saved and resolvable, but no code path consults them yet. */
  | 'prepared'
  /** Not used at all: the module is governed by the admin role by design. */
  | 'role_only'

export type ModuleEnforcement = {
  state: EnforcementState
  /** For `partial`, the actions that really are checked. */
  enforcedActions?: readonly string[]
  /** One sentence an administrator can act on. */
  detail: string
}

export const MODULE_ENFORCEMENT: Record<string, ModuleEnforcement> = {
  // RLS on assets / employee_assets (20260721000000, corrected 20260723000000),
  // the custody RPCs via assert_asset_custody_permission (20260725000000), the
  // own-records boundary (20260810000000), and the capability derivation in
  // src/lib/permissions/assetsAccess.ts.
  //
  // MODULE ENTRY was the hole in this claim: deriveAssetsAccessCapabilities
  // computed canAccessAssetsModule and no page or layout ever read it, while
  // the launcher gated on app_modules ('live'). "Active" therefore overstated
  // coverage by exactly the parent gate. src/app/assets-access/layout.tsx now
  // supplies it, which is what makes this entry true rather than aspirational.
  //
  // `manage_access_records` (20261028000000) joins the list already enforced:
  // the three administrative policies on access_records read
  // can_manage_access_records(), the RESTRICTIVE module entry gate still stands
  // in front of them, and the screen reads the same answer through
  // deriveAssetsAccessCapabilities().canManageAccess.
  //
  // `manage_asset_catalogue` (20270220000000) likewise: catalogue rows have no
  // client write privilege at all, the four write RPCs check
  // can_manage_asset_catalogue() first, and the screen reads
  // deriveAssetsAccessCapabilities().canManageCatalogue.
  assets_access: {
    state: 'enforced',
    detail: 'Every action is enforced — in the database and in the screen.',
  },

  // RLS via can_view_meeting() / can_edit_meeting() (20260814000000), the
  // import and template routes, and src/lib/permissions/meetings.ts.
  //
  // CORRECTED 2026-10-29: `export` is registered but read by nothing — no
  // route, policy or capability consults it — so the module is partial.
  meetings: {
    state: 'partial',
    enforcedActions: ['view', 'create', 'edit', 'delete', 'manage'],
    detail: 'Opening the module, create, edit, delete and manage (every meeting; complete or reopen) are enforced in the database and in the screen. Export decides nothing.',
  },

  // Both actions this module registers are enforced in the database before they
  // are enforced anywhere else (20261017000000):
  //   use    → the route guard's resolve_permission call, the SELECT policy on
  //            customer_review_test_cards (through
  //            can_use_customer_review_test_cards()), the screenshot and
  //            storage policies, book_customer_review_test_card(), and the
  //            holder branch of transition_customer_review_test_card().
  //   verify → the verified/returned branch of that same transition function,
  //            and can_view_customer_review_test_card_row(), which is what lets
  //            a verifier read tests they did not run.
  // In the screen: src/app/customer-reviews/layout.tsx (entry), the launcher
  // card, and src/lib/permissions/customerReviewOutreach.ts.
  //
  // NOTE ON THE KEY. The module key is still `customer_review_requests` while
  // the tables are named for test cards. That is deliberate — the key is what
  // existing Control Center grants are written against — and it is stated here
  // because this file is where somebody tracing enforcement would notice the
  // mismatch and wonder whether it is a bug.
  //
  // PREREQUISITE: this claim holds once 20261017000000 is APPLIED. The module
  // is unreachable until then — the resolver returns no rows for an
  // unregistered module, so nobody resolves either action and the guard denies
  // everyone, administrators included.
  customer_review_requests: {
    state: 'enforced',
    detail: 'Every action is enforced — in the database and in the screen.',
  },
  // Every action is enforced, and the whole list an ability needs is checked server-side. The Image Editor stores nothing, so it has no tables and
  // therefore no RESTRICTIVE parent gate from 20260905000000 to inherit; the
  // gate lives in src/lib/permissions/imageEditor.ts and in the two API routes
  // instead. That is why 'create' is never checked on its own here — the
  // dormant-child state (view off, create on) must grant nothing.
  //
  // Entry: src/app/image-editor/layout.tsx via ModuleGuard. Sections (use_studio, use_fabric_images;
  // 20271059000000): ModuleSectionGuard in the same layout, and every route below.
  // Fabric Catalog Images has no route of its own: it runs in the browser, so its page guard is the whole door.
  // Generation: POST /api/image-editor/studio, before the upload is read.
  // Download re-encode: POST /api/image-editor/convert, the section only — it
  // re-encodes an image the caller already holds and calls no provider.
  // The Hotel Catalog moved to the Catalog Manager on 30 Dec 2026; its routes keep their /api/image-editor/catalog address.
  image_editor: {
    state: 'enforced',
    detail: 'Each section and its paid action are enforced in the screen and in the API. All of them require module entry and their own section.',
  },

  // Every read and write goes through a SECURITY DEFINER function that checks
  // admin-or-view itself (exhibition_leads_actor), and the three tables carry the
  // RESTRICTIVE module_entry_open('exhibition_leads') gate.
  // Entry: src/app/exhibition-leads/layout.tsx via ModuleGuard.
  exhibition_leads: {
    state: 'enforced',
    detail: 'View is enforced in the screen and in the database; leads are scoped to their current owner, and Admin sees all. View All Leads is enforced in the database (read functions only; every write still needs Admin or ownership) and in the screens; a holder is left out of the ranking.',
  },

  // Every read is the table RLS (RESTRICTIVE module_entry_open('vendors') plus vendors_can_read()) or a
  // SECURITY DEFINER function that calls vendors_actor(); every write is one of those functions, and the
  // tables refuse direct writes. Entry: src/app/vendors/layout.tsx via ModuleGuard.
  // CORRECTED 2026-10-29: since 20270429000000 the later stages, archive and
  // restore, the back-dating limit and Visit Activity follow `approve` (and
  // `view_all` for the read-only report), not the Admin role. `export` only
  // decides whether the download button is drawn; no function checks it.
  vendors: {
    state: 'partial',
    enforcedActions: ['view', 'create', 'edit', 'approve', 'view_all'],
    detail: 'View, Create, Edit and Approve (later stages, archive/restore, back-dating, Visit Activity) are enforced in the database functions; View Visit Activity is enforced in the report function. Export only shows the download button. A visit is append-only (trigger).',
  },

  // Every read is the table RLS (RESTRICTIVE module_entry_open('hiring') plus hiring_can_read()) or a SECURITY
  // DEFINER function that calls hiring_require(); every write is one of those functions, and the tables refuse direct
  // writes. The hiring-files bucket's policies read the same access. Entry: src/app/hiring/layout.tsx via ModuleGuard.
  // Interviewers (piece 4a) need no Hiring access: /my-interviews is sign-in only and its functions return only the
  // rounds the caller sits on (interview tables are closed to the browser).
  // Entry: src/app/catalog-manager/layout.tsx via ModuleGuard, then ModuleSectionGuard for the section on screen.
  // Product catalogues: table and storage RLS call catalog_manager_can() (view, the section, then the action;
  // 20271092000000) and module_entry_open('catalog_manager').
  // Hotel Catalog (from the Image Editor, 30 Dec 2026): /api/image-editor/catalog/collections/**, /master/** and /sizes
  // via authorizeCatalogCaller (the section to read, make_catalog_pictures to make pictures, approve to lock a design,
  // change the standard sizes, publish to the client's catalogue or delete a collection). Its tables are closed to the browser.
  catalog_manager: {
    state: 'enforced',
    detail: 'Product catalogues: View, Create and Edit are enforced by the table and photo storage policies. Hotel Catalog: the section, its paid action and Lock designs are enforced in the screen and in the API.',
  },

  // Table and storage RLS call repairs_can() and module_entry_open('repairs'); planning, approving and resolving happen only in
  // database functions that ask it again (20271098000000). Entry: src/app/repairs/layout.tsx.
  repairs: {
    state: 'enforced',
    detail: 'View, Create, Edit and Approve are enforced in the database. A repair with a waiting or refused approval cannot be started, and nothing is deleted.',
  },
  // Table and storage RLS call portfolio_can() and module_entry_open('portfolio'). Entry: src/app/portfolio/layout.tsx.
  portfolio: {
    state: 'enforced',
    detail: 'View, Create and Edit are enforced by the table and photo storage policies. A project is hidden, never deleted.',
  },

  hiring: {
    state: 'enforced',
    detail: 'View, Create, Edit and Approve (departments and roles) are enforced in the database functions and in the resume storage policies. The history is append-only (trigger).',
  },

  // Every read is the table RLS (RESTRICTIVE module_entry_open('inventory') plus per-table policies) or a
  // SECURITY DEFINER function that calls inventory_actor(); every write is one of those functions, and the
  // tables refuse direct writes. Entry: src/app/inventory/layout.tsx via ModuleGuard.
  inventory: {
    state: 'enforced',
    detail: 'View is enforced in the screen and in the database (products and own requests). Create, Edit and Delete are enforced in the save/delete functions; Approve is enforced in the decision/reversal functions and in the RLS that exposes every request. The overbooking guard is a CHECK on the product row. Manage Fabrics is enforced in the fabric_* save functions and the fabric-swatches upload policy; Stock, Fabric Library and Fabric Stock are separate sections, each refused in the screen and in the database (module_section_open).',
  },

  // Sales: every read is RLS on the sales_lead* tables (module_entry_open('sales') and sales_lead_visible) or a SECURITY
  // DEFINER function that calls sales_leads_require() and applies the same rule; browsers cannot write them. `create` is
  // checked in create_sales_lead and record_sales_lead_enquiry, `edit` in update_sales_lead, `assign` in
  // allot_sales_lead, `view_all` in sales_lead_sees_all. Working a lead needs the holder, Admin or `assign`
  // (sales_lead_for_work). Entry: src/app/sales/layout.tsx via ModuleGuard.
  sales: {
    state: 'enforced',
    detail: 'View (your own leads) is enforced in the screen and in the database. View All (every lead, read only), Create (add a lead), Edit (correct its details) and Assign (allot a lead and step in on it) are enforced in the database functions.',
  },

  // Pricing: the price book is read-only functions behind module_entry_open('pricing'). Training (20270720000000)
  // is three closed tables; every read and write is a SECURITY DEFINER function that calls pricing_training_actor():
  // `create` is checked in pricing_training_save / _submit / _message and the photo upload: anyone holding it may change
  // and submit any case (20270724000000). Entry: src/app/pricing/layout.tsx via ModuleGuard.
  pricing: {
    state: 'enforced',
    detail: 'View is enforced in the screen and in the database. Create (teach, change and submit a training case) is enforced in the database functions.',
  },

  // Marketing, Meta Ads: every read is RLS on the meta_* tables (module_entry_open('marketing')). Browsers cannot
  // write to them; the daily sync writes with the service role (GET /api/integrations/meta/sync, CRON_SECRET), and
  // `edit` is checked inside meta_set_targets. Entry: src/app/marketing/layout.tsx via ModuleGuard.
  marketing: {
    state: 'enforced',
    detail: 'View is enforced in the screen and in the database. Edit (set the spending cap and the target cost) is enforced in the database function.',
  },

  // Every read is RLS on the seo_* tables (module_entry_open('seo')). Browsers cannot write to the tables: `edit` is
  // checked in seo_update_plan_item and `approve` in seo_decide_proposal. The sessions write through
  // POST /api/integrations/seo/ingest, with its own secret. Entry: src/app/seo/layout.tsx via ModuleGuard.
  seo: {
    state: 'enforced',
    detail: 'View is enforced in the screen and in the database. Edit (update a Vision board item) and Approve (answer a strategy change) are enforced in the database functions.',
  },

  // The quotation tables are closed to every client role; every read and write is a SECURITY DEFINER function
  // (quotation_list / _get / _create / _save / _set_status / _share) that checks module entry, then the action.
  // The client link is quotation_public(token), the only function open to anon. Entry: src/app/quotations/layout.tsx.
  quotations: {
    state: 'enforced',
    detail: 'View, Create, Edit and View all are enforced in the database functions; the tables cannot be read or written directly. Quotations and Fabric Stock are separate sections, refused in the screen and in the database. See Reports is a page switch: the report only counts quotations its reader may already open.',
  },

  // Incentives (20270831000000, 20270831000100): every table is closed to client roles and every door re-checks the
  // caller. EXPLICIT GRANT ONLY: actor_has_permission has no administrator branch, so an administrator who was not
  // granted an action is refused it; only module entry is kept by role. No screen exists yet.
  incentives: {
    state: 'enforced',
    detail: 'View, Edit, View all, Manage, Approve and Owner tools are enforced in the database functions, by explicit grant only (administrators are not let in by role; Owner tools also checks the owner\'s own account); the tables cannot be read or written directly.',
  },

  // sample_dispatches RLS resolves the four lifecycle actions
  // (20260665_cutover_sample_tracking_rls_to_resolver.sql).
  //
  // 'view' IS NOW ACTUALLY ENFORCED. Until this correction the entry here
  // claimed "the Sample Tracking screen resolves 'view'", and that was false:
  // /samples had no guard at all, the launcher gated on
  // app_modules.visibility_type ('live', therefore everyone), and the page
  // fetched sample_dispatches on mount. The false claim survived because —
  // unlike Orders, Finance, Meetings and Assets — nothing in enforcement.test.ts
  // asserted it against the source. There is a test now.
  //
  // Entry: src/app/samples/layout.tsx via ModuleGuard, plus the parent gate in
  // RLS from 20260904000000.
  //
  // create/edit/delete/approve/export/manage stay registered for completeness
  // and are still checked nowhere.
  sample_tracking: {
    state: 'partial',
    enforcedActions: ['view', 'dispatch', 'receive', 'mark_lost', 'close'],
    detail: 'Opening the module, and the dispatch/receive/mark-lost/close actions, are enforced. The others are saved but not yet used.',
  },

  // 'view' via src/app/orders/layout.tsx and the launcher; assignee
  // eligibility via 20260697000000. The three protected actions were added by
  // 20260901000000_finance_orders_permission_enforcement.sql:
  //   approve → convert_order_request_to_order, reject_order_request,
  //             request_order_request_clarification
  //   manage  → assert_order_amender, the choke point for amend_order and
  //             cancel_order
  //   delete  → admin_delete_order_request, plus the controlled cleanup path
  // create/edit stay on the existing ownership rules.
  // 'view_all' added by 20260903000000: it is what the two blanket SELECT
  // policies on orders and order_activity_log now require. Before that
  // migration those policies keyed on 'view', so module entry silently carried
  // company-wide sight — the defect this corrects.
  // 'approve_order' added by 20260908000000: it is the authority to review an
  // imported PI submission, checked by request_order_submission_changes() and
  // by the order_submissions / order-files visibility rules.
  //
  // 'approve' AND 'can_be_order_assignee' ARE GONE from this list because the
  // module no longer declares them (20261007000000 retires the Order Request
  // workflow and 20261008000000's sibling change removes the two options). They
  // were enforced by convert_order_request_to_order, reject_order_request,
  // request_order_request_clarification and is_eligible_order_assignee — every
  // one of which is now revoked from all client roles or unreachable. An entry
  // claiming they are enforced would be describing an authority nobody can
  // exercise.
  //
  // 'create' is enforced for the SUBMISSION path: create_order_submission() and
  // submit_order_submission() both require it. Edit still follows the
  // ownership rules on a PI Draft, so this entry cannot claim edit is enforced
  // module-wide.
  //
  // CORRECTED 2026-10-29 against the code (docs/app-context/modules/09):
  //   create                     create / submit / revise a PI (20270115, 20270212, 20270227)
  //   approve_advance_exception  the advance-exception doors (20270227 and earlier)
  //   align_production           align_order_for_production (20261119, 20261229)
  //   view_pi_commission         the commission policies (20270122)
  //   train_customize_image      can_train_customize_image() (20270420)
  //   can_be_order_assignee      is_eligible_order_assignee(): who counts as a
  //                              sales candidate for Order Visibility and the
  //                              salesperson dashboards (20260697, 20270221).
  //                              Re-registered under that honest meaning on the
  //                              owner's decision of 2026-10-29.
  //   delete                     is NOT enforced: its only reader was
  //                              admin_delete_order_request, which the retired
  //                              Order Request workflow no longer reaches. PI
  //                              deletion is ownership + status + the admin role
  //                              (src/lib/orders/submissionDeletion.ts).
  orders: {
    state: 'partial',
    enforcedActions: [
      'view', 'create', 'view_all', 'approve_order', 'approve_advance_exception', 'align_production',
      'view_pi_commission', 'manage', 'train_customize_image', 'view_payment_plan', 'edit_payment_plan',
      'record_dispatch', 'can_be_order_assignee', 'plan_dispatch', 'view_dispatch_plan', 'view_sales_performance',
      'use_orders', 'use_bdpi', 'edit_bdpi',
    ],
    detail: 'Five sections, each refused in the screen and in the database: Orders and PIs, Dispatch plan, Sales performance, Sample BDPI, Customize image training. Opening the module, creating and submitting PIs, seeing all company orders, PI review, advance exceptions, production alignment, commission sight, amend/cancel, the Payment plan, the Dispatch plan, Sales performance, Customize-image training and sales-candidate standing are enforced. Edit follows PI ownership; Export and Delete decide nothing.',
  },

  // Cut over by the same migration:
  //   approve → approve_finance_payment_request(), plus the reject/clarify
  //             UPDATE policy
  //   manage  → the four link/unlink RPCs, the correction UPDATE policy, and
  //             the post-approval guard trigger's exemption
  //   delete  → the unapproved-delete policy
  // view/create/edit remain ownership-based on purpose — see section 5 of that
  // migration.
  //
  // PREREQUISITE for both entries above: the claims hold only once
  // 20260901000000 is APPLIED. The screens already resolve these capabilities,
  // so shipping the frontend ahead of the migration would offer controls the
  // database still refuses.
  // 'view_all' added by 20260903000000 as a new RLS policy on
  // finance_payment_requests and its activity log. Additive: Finance never had
  // a blanket SELECT policy, so ownership-scoped visibility is unchanged for
  // anyone without it.
  // 'view' added: src/app/finance/layout.tsx now resolves it instead of reading
  // app_modules.visibility_type. Note the split this creates and keep it
  // straight — `view` is MODULE ENTRY, and which payment records a person then
  // sees is still decided by the ownership policies plus 'view_all'.
  // CORRECTED 2026-10-29 against the code: the money authorities registered
  // after this entry was written are all read by the database —
  //   allocate / allocate_correct   20260918000000 → 20270407000000
  //   verify_own_payment            20270120000000
  //   reconcile                     20270329000000, 20270330000000
  //   reimburse                     can_record_expense_reimbursement (20270403000000)
  //   create                        record an expense / add a bank credit as a
  //                                 Confirmed Payment (20270205120000, 20270419000000)
  //   founder_payouts               assert_founder_payouts_door (20270501000000),
  //                                 with NO admin branch
  //   view_all_expenses             expenses_view_all_expenses_select and
  //                                 can_view_expense (20270904000000)
  //   use_payments, use_expenses, use_cash_journeys, add_expense, manage_expenses, view_all_cash
  //                                 the sections and what was split from create, manage and view_all (20271065000000).
  //                                 use_cash_journeys closes the page and everyone's cash; a person's own cash stays
  //                                 readable, so they can always answer a handover
  // Edit and Export are still read by nothing.
  finance: {
    state: 'partial',
    enforcedActions: [
      'view', 'create', 'approve', 'manage', 'delete', 'view_all',
      'allocate', 'allocate_correct', 'verify_own_payment', 'reconcile', 'reimburse',
      'founder_payouts', 'view_all_expenses',
      'use_payments', 'use_expenses', 'use_cash_journeys', 'add_expense', 'manage_expenses', 'view_all_cash',
    ],
    detail: 'Opening the module, each of its sections, recording, verification, correction, deleting unapproved requests, company-wide sight, company-wide sight of expenses only, allocation, own-payment verification, bank reconciliation, reimbursement, the founders’ payouts and sight of everyone’s cash are enforced. Which records you see still follows ownership; Edit and Export decide nothing.',
  },

  // The quotation actions are enforced in the app — the navigation, the
  // /tasks/quotation-requests routes and the quotation fields on task detail.
  // They are deliberately NOT enforced by RLS: a quotation request is assigned
  // work, and hiding the row would take an assignee's own task away from them.
  // See the limitation recorded in docs/Module Docs/ACCESS_CONTROL_V1.md.
  // view/create/edit/delete/export/manage remain unchecked for this module.
  // 'view' added: /dashboard and /tasks are behind ModuleGuard, and the
  // launcher card resolves the same grant. Module ENTRY is enforced; what a
  // person can do once inside still follows the existing task rules.
  task_management: {
    state: 'partial',
    // receive_quotations IS enforced by the database: a request can only be assigned to a holder (or an administrator),
    // by the tasks_quotation_request_receiver trigger (20270804000000).
    enforcedActions: ['view', 'view_quotations', 'manage_quotations', 'receive_quotations', 'use_follow_ups', 'use_simple_tasks', 'use_operations_screen', 'read_all_messages'],
    detail: 'Opening the module and the three quotation permissions are enforced. The other Task Management actions are saved but not yet used.',
  },

  // The three modules below were 'prepared' — "saved, nothing consults it yet" —
  // because nothing did. Each now has exactly ONE enforced action, module entry,
  // via its ModuleGuard layout and the matching launcher card. Everything inside
  // them is still governed by the pre-existing role checks, so 'partial' with a
  // single enforced action is the honest label, not 'enforced'.

  // Entry: src/app/showroom-admin/layout.tsx. The customer-facing /showroom tree
  // is public by design and is not part of this module's gate.
  showroom_qr: {
    state: 'partial',
    enforcedActions: ['view'],
    detail: 'Opening the module is enforced. Create, edit and manage are saved but not yet used.',
  },

  // Entry: src/app/admin/members/layout.tsx, in front of the page's own
  // admin-role bounce, which is unchanged.
  employee_records: {
    state: 'partial',
    enforcedActions: ['view'],
    detail: 'Opening the module is enforced. Everything inside is still admin-only by role.',
  },

  // Entry: src/app/performance/layout.tsx, covering /performance and
  // /performance/team. The team route stays authorized server-side as well.
  // The three that decide access are all enforced, in the screen AND in the API:
  //
  //   view       Personal Performance. src/app/performance/layout.tsx via
  //              ModuleGuard, and — the half that makes the claim true —
  //              GET/POST /api/performance, POST /api/daily-log (submitting an
  //              EOD) and the self branch of GET /api/performance-metrics,
  //              /api/daily-log and /api/performance-audit, all through
  //              canReadPerformanceOf in src/lib/permissions/performance.ts.
  //   view_team  src/app/performance/team/layout.tsx, plus
  //              GET /api/performance-metrics/team and GET /api/eod-logs/team.
  //   view_all   the scope filter applied to the employee list inside those two
  //              team routes, before any metric is computed, and to the target
  //              of every per-employee read. No query parameter widens it.
  //
  // create/edit/export/manage remain saved and unused — Performance has no
  // record anyone creates, edits or exports, and `manage` gates nothing. They
  // are left registered rather than removed because existing grants reference
  // them; this entry is `partial` for that reason and not because any access
  // decision is unenforced.
  performance: {
    state: 'partial',
    enforcedActions: ['view', 'view_team', 'view_all'],
    detail: 'Personal Performance, Team Performance and View All Employees are all enforced — in the screen and in the API. Create, Edit, Export and Manage are saved but decide nothing.',
  },

  // Management Attendance and Payroll read the whole company and are admin-only
  // by an explicit product decision, enforced by resolveManagementAccess and by
  // the /api/attendance and /api/payroll routes. No grant here can open them,
  // and none is intended to. Self-service (/my-attendance, /my-payroll) is a
  // separate surface that does not consult this module at all.
  attendance: {
    state: 'role_only',
    detail: 'Not used. Attendance management is admin-only, and these permissions cannot grant it.',
  },
  payroll: {
    state: 'role_only',
    detail: 'Not used. Payroll management is admin-only, and these permissions cannot grant it.',
  },
}

const DEFAULT_ENFORCEMENT: ModuleEnforcement = {
  state: 'prepared',
  detail: 'Saved but not yet used in this module.',
}

export function moduleEnforcement(moduleKey: string): ModuleEnforcement {
  return MODULE_ENFORCEMENT[moduleKey] ?? DEFAULT_ENFORCEMENT
}

/** Short badge text. Deliberately never says "Active" for a partial module. */
export const ENFORCEMENT_BADGE_LABEL: Record<EnforcementState, string> = {
  enforced: 'Active',
  partial: 'Partly active',
  prepared: 'Prepared',
  role_only: 'Not used',
}

/** Whether a specific action is checked anywhere today. */
export function isActionEnforced(moduleKey: string, actionKey: string): boolean {
  const enforcement = moduleEnforcement(moduleKey)
  if (enforcement.state === 'enforced') return true
  if (enforcement.state === 'partial') return !!enforcement.enforcedActions?.includes(actionKey)
  return false
}
