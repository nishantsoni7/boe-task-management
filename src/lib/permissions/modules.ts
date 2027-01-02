import { registerModule } from './registry'

// Catalog of every module currently shipped in the app, mirroring the seed
// data in supabase/migrations/20260660_create_permission_engine.sql exactly
// (module_key, display_name, description, and supported actions).
//
// This file is a temporary stand-in for "modules register themselves."
// None of these features have an owning module file yet — they're spread
// across many route/page files — so there's nowhere else to put this today.
// When a module's own code is touched, move its registerModule() call out
// of here and into that module's source, and delete the entry below.
//
// Importing this file (for its side effects) is what populates the
// in-process registry that scripts/sync-permissions.ts reads from.

registerModule({
  moduleKey: 'task_management',
  displayName: 'Task Management',
  description: 'Create, assign, and track tasks across the team.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    { actionKey: 'export', displayName: 'Export' },
    { actionKey: 'manage', displayName: 'Manage' },
    // Quotation requests carry customer contact details and, where the
    // workflow grows them, quoted commercial terms. Ordinary Task Management
    // access must not reach them, so both are PROTECTED (see levels.ts) and
    // Custom-only. Registered by 20260903000000.
    { actionKey: 'view_quotations',   displayName: 'View Quotations & Prices' },
    { actionKey: 'manage_quotations', displayName: 'Submit Quotation Requests' },
    // Who a quotation request may be sent to (besides an administrator). Protected, Custom-only. Registered by
    // 20270804000000.
    { actionKey: 'receive_quotations', displayName: 'Receive Quotation Requests' },
    // A private follow-up list. Protected, explicit grant only (20270910000000).
    { actionKey: 'use_follow_ups', displayName: 'Use Follow-ups' },
    // The simple task screen, switched on person by person. Protected, explicit grant only (20271106000000).
    { actionKey: 'use_simple_tasks', displayName: 'Use the simple task screen' },
    // The same tasks laid out for Operations. Protected, explicit grant only (20271112000000).
    { actionKey: 'use_operations_screen', displayName: 'Use the Operations screen' },
    // Protected, explicit grant only (20271109000000).
    { actionKey: 'read_all_messages', displayName: 'Read everybody\'s messages' },
  ],
})

registerModule({
  moduleKey: 'sample_tracking',
  displayName: 'Sample Tracking',
  description: 'Request catalogs, track dispatch and returns.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    { actionKey: 'approve', displayName: 'Approve' },
    { actionKey: 'export', displayName: 'Export' },
    { actionKey: 'manage', displayName: 'Manage' },
    // Custom actions added in Phase 3B to let this module's catalog fully
    // express the legacy employee_permissions keys (samples_dispatch,
    // samples_receive, samples_lost, samples_close). As of Phase 3F
    // (20260665_cutover_sample_tracking_rls_to_resolver.sql), these are the
    // live enforcement actions — sample_dispatches RLS and the Sample
    // Tracking app code call resolve_permission() against these keys.
    // employee_permissions/has_permission() remain in the schema, unused,
    // for rollback only.
    { actionKey: 'dispatch', displayName: 'Dispatch' },
    { actionKey: 'receive', displayName: 'Receive' },
    { actionKey: 'mark_lost', displayName: 'Mark Lost' },
    { actionKey: 'close', displayName: 'Close' },
  ],
})

registerModule({
  moduleKey: 'assets_access',
  displayName: 'Assets & Access',
  description: 'Assigned devices and access records.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    // 'manage' means the custody corrections reserved for administration —
    // returning an asset and marking one lost. Giving an available asset to
    // an employee was split out into its own action by 20260725000000,
    // because handing a laptop to a colleague and writing one off are not the
    // same decision. Custom action (is_system = false), like Sample
    // Tracking's dispatch/receive.
    { actionKey: 'manage', displayName: 'Manage' },
    { actionKey: 'assign', displayName: 'Assign Assets' },
    // The Access Register — read, add and edit the login/access records of
    // every employee. Its own key, and deliberately NOT folded into 'manage'
    // or 'assign': those are asset custody and asset assignment, and the
    // reason 'assign' was split out of 'manage' in the first place
    // (20260725000000) was that one key had come to mean unrelated decisions.
    // Employee credentials are the least appropriate thing to add to that
    // pile. Custom action (is_system = false), PROTECTED (see levels.ts), and
    // denied by default. Registered by 20261028000000.
    { actionKey: 'manage_access_records', displayName: 'Manage Access Records' },
    // The asset CATALOGUE — add, rename, retire and reactivate categories and
    // the products within them. Its own key: it decides what KINDS of asset
    // exist, which is not the same decision as creating, editing or handing
    // out an individual asset, and it carries none of those. Custom action,
    // PROTECTED, denied by default. Registered by 20270220000000.
    { actionKey: 'manage_asset_catalogue', displayName: 'Manage Asset Catalogue' },
  ],
})

registerModule({
  moduleKey: 'attendance',
  displayName: 'Attendance',
  description: 'Employee attendance records, uploads, and leave history.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    { actionKey: 'approve', displayName: 'Approve' },
    { actionKey: 'export', displayName: 'Export' },
    { actionKey: 'manage', displayName: 'Manage' },
  ],
})

registerModule({
  moduleKey: 'payroll',
  displayName: 'Payroll',
  description: 'Payroll runs, salary breakdowns, and payslips.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'approve', displayName: 'Approve' },
    { actionKey: 'export', displayName: 'Export' },
    { actionKey: 'manage', displayName: 'Manage' },
    { actionKey: 'admin', displayName: 'Admin' },
  ],
})

registerModule({
  moduleKey: 'showroom_qr',
  displayName: 'Showroom QR',
  description: 'QR-based showroom inquiries and quotations.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'manage', displayName: 'Manage' },
  ],
})

registerModule({
  moduleKey: 'employee_records',
  displayName: 'Employee Records',
  description: 'Employee profiles, roles, and team assignments.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    { actionKey: 'export', displayName: 'Export' },
    { actionKey: 'manage', displayName: 'Manage' },
    { actionKey: 'admin', displayName: 'Admin' },
  ],
})

registerModule({
  moduleKey: 'performance',
  displayName: 'Performance',
  description: 'Daily performance scores and trends.',
  actions: [
    // PERSONAL PERFORMANCE, and module entry. Own score, own month, own daily
    // history, own EOD and self-rating. Read as "Personal Performance" in
    // Control Center through the module-scoped label map — see
    // src/app/api/control-center/permissions/employees/[id]/route.ts.
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'export', displayName: 'Export' },
    { actionKey: 'manage', displayName: 'Manage' },
    // TEAM PERFORMANCE — /performance/team and the management dataset behind
    // it. Registered by 20261109000000. Until then this was `users.role`
    // in canViewTeamPerformance(), so a Manager could not be given the module
    // without the management screen and could not be given the management
    // screen without becoming a Manager. Protected: no access level grants it.
    { actionKey: 'view_team', displayName: 'Team Performance' },
    // FULL TEAM VISIBILITY — every eligible employee rather than the caller's
    // own department. Separate from view_team for the same reason Orders and
    // Finance register `view_all` separately (20260903000000): opening the
    // management screen and seeing the whole company in it are two decisions.
    //
    // The display name is the GLOBAL vocabulary and must stay that way —
    // syncPermissionRegistry upserts permission_actions on conflict
    // (action_key), so a performance-specific label here would rename Orders'
    // and Finance's `view_all` too. Control Center shows this module's as
    // "View All Employees" through the module-scoped label map, the same
    // mechanism MODULE_SCOPED_ACTION_WORDS uses for Orders versus Finance.
    { actionKey: 'view_all', displayName: 'View All Records' },
  ],
})

registerModule({
  moduleKey: 'finance',
  displayName: 'Finance',
  description: 'Payment requests and financial records.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    { actionKey: 'approve', displayName: 'Approve' },
    { actionKey: 'export', displayName: 'Export' },
    { actionKey: 'manage', displayName: 'Manage' },
    // Company-wide sight of every payment record. Separate from 'view', which
    // is module entry plus the ownership-scoped rows the Finance RLS policies
    // already allow. SELECT authority only — it implies no mutation.
    // Registered by 20260903000000.
    { actionKey: 'view_all', displayName: 'View All Payments & Finance' },
    // Deciding which PI or Order a verified payment belongs to, and undoing that
    // decision. Two actions, not one: attaching money to a piece of business and
    // rewriting an attachment that has already been reported are different
    // authorities, and neither is finance.approve — which stays the verification
    // authority. Both are protected (see levels.ts). Registered by 20260918000000.
    { actionKey: 'allocate', displayName: 'Allocate Payments' },
    { actionKey: 'allocate_correct', displayName: 'Correct Payment Allocations' },
    // A payment its holder records is verified in the same action, and they
    // may decide a pending payment they recorded themselves. Needs 'approve'
    // (levels.ts). Protected. Registered by 20270120000000.
    { actionKey: 'verify_own_payment', displayName: 'Verify Own Payments' },
    // Uploading the bank statements and matching bank credits to payments. The
    // statements show every balance and counterparty, so it is protected and
    // needs view_all (levels.ts). Registered by 20270329000000.
    { actionKey: 'reconcile', displayName: 'Reconcile Bank Statements' },
    // Recording and reversing expense reimbursements (challan payments to staff).
    // Protected; needs view_all (levels.ts). Separate from `manage`, which also
    // rewrites other people's expenses. Registered by 20270403000000.
    { actionKey: 'reimburse', displayName: 'Reimburse Expenses' },
    // Founders' payouts: money paid into the partners' and their families'
    // accounts, for income tax. Protected, and the database door has NO admin
    // branch, so an administrator holds it only when granted. Seeded for the
    // owner account alone. Registered by 20270501000000.
    { actionKey: 'founder_payouts', displayName: "Founders' Payouts" },
    // The sections of Finance and what sits under them (20271065000000). `create`,
    // `manage` and `view_all` above mean payments only since then. Bank statements,
    // Reimbursements and Founders' payouts are sections too, opened by `reconcile`,
    // `reimburse` and `founder_payouts`. hide_cash_journeys is retired: its grants
    // stay in the database and nothing reads them.
    { actionKey: 'use_payments', displayName: 'Use Payments' },
    { actionKey: 'use_expenses', displayName: 'Use Expenses' },
    { actionKey: 'add_expense', displayName: 'Add Expenses' },
    // Reading every expense and its bills, and nothing else. Registered by 20270904000000.
    { actionKey: 'view_all_expenses', displayName: 'View All Expenses' },
    { actionKey: 'manage_expenses', displayName: 'Manage All Expenses' },
    { actionKey: 'use_cash_journeys', displayName: 'Use Cash Journeys' },
    { actionKey: 'view_all_cash', displayName: 'View All Cash' },
  ],
})

// Meetings owns its own source file (src/lib/permissions/meetings.ts derives
// its capabilities), but the registration stays here with the rest of the
// catalog so `npm run permissions:check` still sees one complete list.
// Mirrors the seed in supabase/migrations/20260814000000_create_meetings_module.sql.
registerModule({
  moduleKey: 'meetings',
  displayName: 'Meetings',
  description: 'Structured order-review meetings, SKU updates, and follow-ups.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    { actionKey: 'export', displayName: 'Export' },
    // 'manage' is what separates a manager from an attendee: it grants sight of
    // every meeting in the company, and the authority to complete or reopen
    // one. See src/lib/permissions/meetings.ts.
    { actionKey: 'manage', displayName: 'Manage' },
  ],
})

// Review Workflow Test (Internal) owns its own capability file
// (src/lib/permissions/customerReviewOutreach.ts), but the registration stays
// here with the rest of the catalog so `npm run permissions:check` still sees
// one complete list. The row it mirrors was seeded by
// supabase/migrations/20261017000000_customer_review_outreach.sql and was moved
// onto the display text below by
// supabase/migrations/20261111000000_permission_module_labels_follow_the_registry.sql.
//
// THE KEY AND BOTH ACTION KEYS ARE DELIBERATELY UNCHANGED. This module's
// purpose changed — it is now an internal rehearsal of a workflow whose
// recipient the tester chooses — but `customer_review_requests`, `use` and
// `verify` are the identifiers every existing Control Center grant is written
// against, and renaming them would silently revoke all of them. The DISPLAY
// name is what a human reads, and it has been reworded twice: to "Review
// Workflow Test (Internal)" when the module became a rehearsal, and back to
// "Review Workflow" when it stopped describing itself to its users that way.
//
// The ACTION display names below were reworded with it, and the corresponding
// permission_actions rows still read "Use Customer Review Outreach" and
// "Verify & Close Review Requests". They are deliberately left that way: that
// column is global per action key rather than per module, nothing in the
// application or in SQL reads it, and Control Center carries its own labels.
// There is no drift a person can see, and no sync could fix it here without
// also rewriting `view_all` for Members, Finance and Orders from one another.
//
// TWO ACTIONS, AND NO `view`. Unlike every other module here, entry is `use`:
// there is no read-only audience for a tester's own booked cards, so a third
// "can open it and do nothing" grant would name an empty screen. `verify` is
// the separate authority to say a test was actually checked and to hand one
// back — protected (see levels.ts), because nobody should acquire it by picking
// a level from a dropdown, and dependent on `use`, because a verifier who
// cannot open the module cannot verify anything.
registerModule({
  moduleKey: 'customer_review_requests',
  displayName: 'Review Workflow',
  description: 'Draft reviews for customers to use. The candidate chooses the WhatsApp recipient. Nothing is posted publicly, and BOE does not send the message automatically.',
  actions: [
    { actionKey: 'use',    displayName: 'Use Review Workflow' },
    { actionKey: 'verify', displayName: 'Verify Reviews & Generate Drafts' },
  ],
})

// PI Drafts (/orders/drafts) is not a separate module — it lives under the same
// /orders route tree and inherits this module's 'view' permission via the shared
// src/app/orders/layout.tsx guard.
//
// TWO ACTIONS WERE REMOVED WHEN THE ORDER REQUEST WORKFLOW WAS RETIRED, because
// each existed only to authorize a step in it and each is now an Access Control
// option that grants nothing:
//
//   approve                 meant "convert an Order Request into an Order", and
//                           was checked by convert_order_request_to_order,
//                           reject_order_request and
//                           request_order_request_clarification
//                           (20260901000000). All three are revoked from every
//                           client role by 20261007000000 §4, and the database
//                           refuses the writes they would attempt.
//   can_be_order_assignee   meant "may be NAMED as an Order Request assignee",
//                           read by is_eligible_order_assignee from the request
//                           forms. No request can be created or edited, so
//                           nothing reads it.
//
// GRANTS ALREADY MADE ARE NOT DELETED by removing the options — this registry
// decides what may be OFFERED, not what exists — and a grant nothing reads
// confers nothing. Offering them would be the defect: an administrator would be
// choosing an authority that cannot be exercised, and would reasonably believe
// they had given somebody something.
//
// approve_order is UNAFFECTED and is the live review authority. It was
// deliberately never `approve` for exactly this reason: reusing that action
// would have handed PI approval to everyone who could convert an Order Request,
// silently, and the retirement would now be taking it away again just as
// silently.
registerModule({
  moduleKey: 'orders',
  displayName: 'Order Management',
  description: 'PI Drafts, confirmed orders, production and dispatch.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    { actionKey: 'export', displayName: 'Export' },
    { actionKey: 'manage', displayName: 'Manage' },
    // Authority to review an imported PI submission — the workbook an employee
    // uploads with no official order number — and to approve it into a numbered
    // Order. Registered by 20260908000000. This is now the ONLY approval
    // authority in the module's pre-Order workflow.
    { actionKey: 'approve_order', displayName: 'Approve PI / Confirm Order' },
    // Authority to decide an ADVANCE EXCEPTION on a submitted PI — whether BOE
    // will start the order on less than its standard 40% advance, zero
    // included. Registered by 20260913000000.
    //
    // DELIBERATELY NOT approve_order. That one means "review this PI": send it
    // back, reject it, and approve it. Whether to accept a lower
    // advance is a commercial decision about money at risk, and reusing
    // approve_order would have handed it, silently and retroactively, to
    // everybody who can already send a PI back. The two are independent in both
    // directions: holding this grants no PI review, no order visibility, no
    // Finance sight and no payment access.
    { actionKey: 'approve_advance_exception', displayName: 'Approve Advance Exception' },
    // Authority to ALIGN a Confirmed Order for production — to say the factory
    // can make it, in the time and at the cost the deal assumes. Registered by
    // 20261119000000. Every Order is born Not Aligned; this is the Head of
    // Manufacturing's decision and nobody else's, which is why it is neither
    // approve_order (commercial approval) nor manage. Confers no order
    // visibility of its own.
    { actionKey: 'align_production', displayName: 'Align Order for Production' },
    // Sight of a PI's MIDDLEMAN COMMISSION — who is paid and how much — on
    // every PI. Registered by 20270122000000. The PI's
    // salesperson/submitter, its assigned reviewer and active admins see it
    // without this; nobody else does, whatever they hold: Order visibility,
    // view_all, approve_order and Finance verification all stop short of it.
    { actionKey: 'view_pi_commission', displayName: 'View PI Middleman Commission' },
    // Company-wide sight of every order. Until 20260903000000, plain 'view'
    // carried this through the blanket SELECT policies added by 20260685000000
    // and 20260686000000 — module entry and seeing the whole company were the
    // same grant. They are now separate decisions: 'view' opens the module and
    // leaves record visibility to the ownership policies, and this action is
    // what widens it. Confers no edit, approve, manage, delete, assignee
    // eligibility, or any Finance or quotation sight.
    { actionKey: 'view_all', displayName: 'View All Company Orders' },
    // Teach Customize image (Edit PI): review attempts, write house rules,
    // approve examples on /orders/customize-learning. Registered by
    // 20270420000000, deny-by-default; admins hold it through the admin branch.
    { actionKey: 'train_customize_image', displayName: 'Train Customize image' },
    // Payment plan on a Confirmed Order: how much more the client must pay
    // before a dispatch. Registered by 20270428000000, deny-by-default; admins
    // hold both through the admin branch. Viewing and saving are separate;
    // changing a lot after it was marked dispatched stays admin only.
    { actionKey: 'view_payment_plan', displayName: 'View Payment plan' },
    { actionKey: 'edit_payment_plan', displayName: 'Edit Payment plan' },
    // Recording a dispatch and its papers on a Confirmed Order. Registered by
    // 20270520000000, deny-by-default; admins hold it through the admin branch.
    // Deliberately not edit_payment_plan: Sales record dispatches without
    // seeing what each client owes. Confers no Order visibility of its own.
    { actionKey: 'record_dispatch', displayName: 'Record dispatch' },
    // The Dispatch plan (/orders/dispatch-plan), 20271027000000, deny-by-default.
    // plan_dispatch makes and shares the monthly plan; view_dispatch_plan sees
    // the shared plan, uploads Operations' pending sheet, prints the factory sheet.
    { actionKey: 'plan_dispatch', displayName: 'Plan dispatch' },
    { actionKey: 'view_dispatch_plan', displayName: 'View dispatch plan' },
    // Sales performance (/orders/sales-performance), 20271033000000, deny-by-default:
    // every salesperson's sales against target, for the head of sales.
    { actionKey: 'view_sales_performance', displayName: 'View sales performance' },
    // The sections that had no action of their own (20271064000000): Orders and PIs, and Sample BDPI with its editing.
    { actionKey: 'use_orders', displayName: 'Use Orders and PIs' },
    { actionKey: 'use_bdpi', displayName: 'View Sample BDPI' },
    { actionKey: 'edit_bdpi', displayName: 'Edit Sample BDPI' },
    // RE-REGISTERED 2026-10-29 under its honest meaning, on the owner's
    // decision. The retirement comment above was right that no Order Request
    // reads this key any more — but the database still does:
    // is_eligible_order_assignee() (20260697000000) answers "is this person a
    // SALES CANDIDATE" as active AND (team = 'sales' OR holds this grant), and
    // Order Visibility (20270221000000) and the salesperson dashboards
    // (20270228000000, 20270328000200) are built on that answer. Hidden, it
    // was a grant nobody could see or change from the Control Center; the
    // owner chose to show it for what it is. Protected (levels.ts) and
    // Custom-only: it confers no Orders capability in the app
    // (deriveOrdersCapabilities ignores it), only standing in the database.
    { actionKey: 'can_be_order_assignee', displayName: 'Counts as a sales candidate' },
  ],
})

registerModule({
  moduleKey: 'image_editor',
  displayName: 'Image Editor',
  description: 'Turn factory furniture photographs into catalogue studio images.',
  actions: [
    // BOTH display names are the GLOBAL vocabulary, deliberately.
    //
    // syncPermissionRegistry upserts permission_actions on conflict
    // (action_key) and writes display_name with it, so a per-module label here
    // would not be per-module at all: `npm run permissions:sync` would rename
    // `create` to "Use" for Task Management, Meetings, Orders and everything
    // else that has it.
    //
    // Control Center shows this module's `create` as "Use" through the
    // module-scoped label map in
    // src/app/api/control-center/permissions/employees/[id]/route.ts, which is
    // the same mechanism MODULE_SCOPED_ACTION_WORDS already uses to say what
    // `view_all` means in Orders versus Finance.
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    // One switch per section (20271059000000). `view` stays the module door and `create` is Studio Image's paid
    // action. The Hotel Catalog moved to the Catalog Manager on 30 Dec 2026 (20271092000000): `approve`,
    // `use_hotel_catalog` and `make_catalog_pictures` are retired here. Their grants stay in the database and
    // nothing reads them.
    { actionKey: 'use_studio', displayName: 'Use Studio Image' },
    { actionKey: 'use_fabric_images', displayName: 'Use Fabric Catalog Images' },
  ],
})

registerModule({
  moduleKey: 'exhibition_leads',
  displayName: 'Exhibition Leads',
  description: 'Capture visitors at an exhibition and follow them up afterwards.',
  actions: [
    // One action. `view` opens the module and lets the holder add leads and work
    // the leads they currently own; Admin (role) sees and manages everything.
    // Rows are written only by SECURITY DEFINER functions that read auth.uid(),
    // so there is no separate create/edit grant to drift out of step.
    { actionKey: 'view', displayName: 'View' },
    // Read-only sight of EVERYONE's leads (the All Exhibition Leads list and any lead's sheet, with its
    // photograph) for someone who is not Admin — and out of the ranking while held. Confers no edit,
    // reassign, archive, export or ranking access. Registered by 20270309000000; off for everybody
    // until an administrator grants it.
    { actionKey: 'view_all', displayName: 'View All Records' },
  ],
})

registerModule({
  moduleKey: 'vendors',
  displayName: 'Vendors',
  description: 'Outsourcing vendor base and a log of every vendor visit, with photographs and location.',
  actions: [
    // view: open the module and read every vendor, visit, photograph and note (Viewer). Read-only.
    // Registered by 20270426000000; off for everybody until an administrator grants it to a person.
    { actionKey: 'view', displayName: 'View' },
    // create: add a vendor and log a visit. edit: change a vendor's profile and move it between Potential and
    // Contacted (Contributor). Registered by 20270429000000, which also gave both to everyone who then held view.
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    // approve: decide the later stages (prospect, under evaluation, approved, on hold, rejected), archive and
    // restore a vendor, set the date until which past visits may be entered, and see Visit Activity (Manager).
    { actionKey: 'approve', displayName: 'Approve' },
    // export: download the vendor list as a file (Manager).
    { actionKey: 'export', displayName: 'Export' },
    // view_all: see the Visit Activity screen without being able to decide anything. Protected, so a preset
    // never hands it out: it is granted per person (Custom), e.g. to a colleague who oversees the team.
    { actionKey: 'view_all', displayName: 'View Visit Activity' },
  ],
})

registerModule({
  moduleKey: 'hiring',
  displayName: 'Hiring',
  description: 'Resume bank: every job applicant, sorted by department and role, searchable for years.',
  actions: [
    // view: open the resume bank and read every candidate, resume and note (Viewer). Registered by 20271034000000;
    // off for everybody until an administrator grants it to a person.
    { actionKey: 'view', displayName: 'View' },
    // create: add candidates, upload resumes and import a portal's spreadsheet. edit: correct a candidate and add or
    // remove their files (Contributor).
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    // approve: add, rename and switch off departments and roles (Manager).
    { actionKey: 'approve', displayName: 'Approve' },
  ],
})

registerModule({
  moduleKey: 'repairs',
  displayName: 'Repairs',
  description: 'Problems after delivery, and repair vendors by city.',
  actions: [
    // Registered by 20271098000000; off for everybody until an administrator grants it to a person.
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'approve', displayName: 'Approve' },
  ],
})

registerModule({
  moduleKey: 'portfolio',
  displayName: 'Portfolio',
  description: 'Past and running projects with their city, category and photos.',
  actions: [
    // Registered by 20271080000000; off for everybody until an administrator grants it to a person.
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
  ],
})

registerModule({
  moduleKey: 'catalog_manager',
  displayName: 'Catalog Manager',
  description: 'Product catalogues: products, photos, grouping and the print-ready PDF.',
  actions: [
    // Registered by 20271091000000; off for everybody until an administrator grants it to a person.
    { actionKey: 'view', displayName: 'View' },
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    // One switch per section (20271092000000). `view` stays the module door; `create` and `edit` belong to
    // Product catalogues. The Hotel Catalog came from the Image Editor with its paid action and `approve`
    // (lock a design, change the standard sizes, delete a collection).
    { actionKey: 'use_product_catalogues', displayName: 'Use Product Catalogues' },
    { actionKey: 'use_hotel_catalog', displayName: 'Use Hotel Catalog' },
    { actionKey: 'make_catalog_pictures', displayName: 'Make Hotel Catalog pictures' },
    { actionKey: 'approve', displayName: 'Approve' },
  ],
})

registerModule({
  moduleKey: 'inventory',
  displayName: 'Stock & Materials',
  description: 'Furniture stock for sale, booking requests, and the fabrics and finishes BOE offers.',
  actions: [
    // view: open the module, see every product, ask to book stock and follow their own requests.
    { actionKey: 'view', displayName: 'View' },
    // create / edit / delete: the product record itself (the Manager). Delete is a soft delete.
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    { actionKey: 'delete', displayName: 'Delete' },
    // approve: see EVERY booking request and confirm, reject or reverse them. Registered by 20270313000000;
    // off for everybody until an administrator grants it.
    { actionKey: 'approve', displayName: 'Approve' },
    // manage_fabrics: the Fabric Library (20271019000000): add and change BOE Standard catalogs, shades, photos and
    // rates. Protected, granted per person (the owner names Nitish and the person who shoots the swatches).
    { actionKey: 'manage_fabrics', displayName: 'Manage Fabrics' },
    // The three sections, given one by one (20271062000000). Each is dormant without view.
    { actionKey: 'use_stock', displayName: 'Use Stock' },
    { actionKey: 'use_fabric_library', displayName: 'Use Fabric Library' },
    { actionKey: 'use_fabric_stock', displayName: 'Use Fabric Stock' },
  ],
})

// Sales, Marketing and Pricing were registered together (20270515000000) and open a Coming soon page until the owner
// sets out what each one does. Off for everybody until an administrator grants it.
// Sales: the Lead Master first (20270524000000 adds create, edit and assign), then the Lead Board (20270525000000 adds
// view_all and this description).
registerModule({
  moduleKey: 'sales',
  displayName: 'Sales',
  description: 'Sales: My day, the Lead Board and the Lead Master.',
  actions: [
    // view: open the module and work your own leads.
    { actionKey: 'view', displayName: 'View' },
    // view_all: read everyone's leads, a manager's sight. Protected (levels.ts), and it reads: it does not work a lead.
    { actionKey: 'view_all', displayName: 'View All Leads' },
    // create: add a lead. edit: correct a lead's details (number, source, name, email, place, requirement).
    { actionKey: 'create', displayName: 'Create' },
    { actionKey: 'edit', displayName: 'Edit' },
    // assign: allot a lead to a sales candidate and change who holds it. Protected (levels.ts), so a preset never
    // hands it out: it is granted per person in Control Center.
    { actionKey: 'assign', displayName: 'Assign Leads' },
  ],
})

// Marketing: Meta Ads first (20270522000000 adds `edit` and this description; the tables are 20270522000100).
registerModule({
  moduleKey: 'marketing',
  displayName: 'Marketing',
  description: 'Marketing, starting with Meta Ads.',
  actions: [
    // view: open the module and read it.
    { actionKey: 'view', displayName: 'View' },
    // edit: set the monthly spending cap and the target cost per enquiry.
    { actionKey: 'edit', displayName: 'Edit' },
  ],
})

registerModule({
  moduleKey: 'pricing',
  displayName: 'Pricing',
  description: 'Pricing: the price book and suggested prices, learned from approved PIs and quotations.',
  actions: [
    { actionKey: 'view', displayName: 'View' },
    // Training (20270720000000): teach a case, i.e. list what a product's price is made of and send it for checking.
    { actionKey: 'create', displayName: 'Create' },
  ],
})

// Quotations, phase 1: build a quotation by room type, price it, print it and share a client link. Registered by
// 20270614000000; off for everybody until an administrator grants it. Every write is a checked database function.
registerModule({
  moduleKey: 'quotations',
  displayName: 'Quotations',
  description: 'Build quotations by room type, price them and share a client link.',
  actions: [
    // view: open the module and see your own quotations.
    { actionKey: 'view', displayName: 'View' },
    // create: start a quotation; change and share your own.
    { actionKey: 'create', displayName: 'Create' },
    // edit: change quotations you can see (with view_all: anybody's).
    { actionKey: 'edit', displayName: 'Edit' },
    // view_all: see every salesperson's quotations.
    { actionKey: 'view_all', displayName: 'View All' },
    // The two sections, given one by one, and the Reports page (20271062000000). Each is dormant without view.
    { actionKey: 'use_quotations', displayName: 'Use Quotations' },
    { actionKey: 'use_fabric_stock', displayName: 'Use Fabric Stock' },
    { actionKey: 'view_reports', displayName: 'View Reports' },
  ],
})

// SEO: Google rankings, competitors, the 30/60-day board and the Monday review, filled by the owner's scheduled
// sessions. Registered by 20270518000000 and 20270519000000; off for everybody until an administrator grants it.
registerModule({
  moduleKey: 'seo',
  displayName: 'SEO',
  description: 'Google rankings, competitors, the plan and the weekly review.',
  actions: [
    // view: open the module and read it.
    { actionKey: 'view', displayName: 'View' },
    // edit: update a Vision board item.
    { actionKey: 'edit', displayName: 'Edit' },
    // approve: answer a proposed strategy change.
    { actionKey: 'approve', displayName: 'Approve' },
  ],
})

// Incentives: the monthly sales incentive (targets, bands, per-order caps, payouts). Registered by 20270831000000
// and 20270831000100. NOBODY holds anything by default and the Admin role is not let in by role: pay information,
// explicit grants only (the same rule as Founders' payouts). Every write and read is a checked database function.
registerModule({
  moduleKey: 'incentives',
  displayName: 'My Role & Pay',
  description: 'Monthly sales incentive: targets, bands, per-order caps and payouts.',
  actions: [
    // view: open the module; see your own numbers (a senior also sees the juniors of their pod).
    { actionKey: 'view', displayName: 'View' },
    // edit: enter the incentive details (client kind, assisted-by) of your own orders.
    { actionKey: 'edit', displayName: 'Edit' },
    // view_all: see every salesperson's numbers, including middleman commission amounts. Protected.
    { actionKey: 'view_all', displayName: 'View All' },
    // manage: people, targets, pods and rule versions. Protected.
    { actionKey: 'manage', displayName: 'Manage' },
    // approve_incentives: verify and approve what a salesperson entered. Protected; nobody approves their own sale.
    { actionKey: 'approve_incentives', displayName: 'Approve Incentive Details' },
    // owner_tools: the owner's private workings pages and calculator. Protected, and the database also checks the
    // owner's own account, so a grant to anybody else opens nothing (20271044000000).
    { actionKey: 'owner_tools', displayName: 'Owner Tools' },
  ],
})
