import { actionDependencyChain, entryActionForModule } from './levels'
import { isActionEnforced } from './enforcement'
import { isSelfServiceModule } from '../moduleAccess'

// What the Access page offers, and what each choice writes.
//
// THE MODEL (owner, 24 Dec 2026): pick a module, pick a person, switch on the sections they need, tick the smaller
// permissions under each. A module with no sections of its own is one switch, "Open", with its ticks underneath.
// There are no levels: a switch or a tick is one stored action.
//
// Only what the app really reads is offered (enforcement.ts). accessCatalog.test.ts fails when an enforced action has
// no words here, or when words name an action nothing reads, so registration and words cannot drift apart silently.
//
// Nothing here decides a permission. The resolver decides; these are the administrator's reading glasses.

export type TickWords = {
  /** What the tick says. */
  label: string
  /** One sentence: what the holder can do that others cannot. */
  meaning: string
  /** A short warning beside the label. */
  tag?: 'Uses credits' | 'Money'
  /**
   * Granted per person even to an Administrator, because the database door has
   * no role branch (today: orders.approve_order). Mirrors ADMIN_EDITABLE_ACTIONS.
   */
  perPerson?: boolean
}

export type SectionWords = {
  /** The stored action that opens the section. */
  key: string
  label: string
  meaning: string
  /** The actions ticked under it. */
  ticks: string[]
  /** A department whose people see everything here without the `view_all` tick (a rule in the database, not a grant). */
  everyoneIn?: { team: string; says: string }
}

export type RelatedSetting = {
  /** The decision, in the administrator's words. */
  label: string
  /** Where it is changed. */
  where: string
  href: string
}

export type ModuleWords = {
  /** One line under the module name. */
  blurb: string
  /** What opening the module gives, before any tick. */
  open: string
  /** Set when the module's sections are switched on one by one. */
  sections?: SectionWords[]
  ticks: Record<string, TickWords>
  /** Shown under the module name when the module keeps a second rule outside the engine. */
  note?: string
  /** Entry is on for everyone unless switched off (module_permission_actions.default_allowed). */
  defaultOn?: boolean
  /**
   * Offered only on an Administrator's sheet. The owner's decision of
   * 2026-10-29 for Employee Records: a non-admin grant opens a launcher card
   * onto a screen that refuses them, so it is withheld until it has something
   * to offer.
   */
  adminOnly?: boolean
  /** Settings elsewhere in the Control Center that decide something about this module. */
  related?: RelatedSetting[]
}

const CC = '/admin/control-center'

export const MODULE_WORDS: Record<string, ModuleWords> = {
  orders: {
    blurb: 'PI Drafts, Confirmed Orders, production and dispatch.',
    sections: [
      {
        key: 'use_orders', label: 'Orders and PIs', meaning: 'Dashboard, Confirmed Orders and PI Drafts they are named on, plus their Order Visibility scope',
        ticks: [
          'create', 'view_all', 'approve_order', 'approve_advance_exception', 'manage', 'align_production', 'view_payment_plan',
          'edit_payment_plan', 'record_dispatch', 'view_pi_commission', 'can_be_order_assignee',
        ],
        everyoneIn: { team: 'operations', says: 'Sees every order, because they are in Operations' },
      },
      { key: 'view_dispatch_plan', label: 'Dispatch plan', meaning: 'See the shared monthly plan, upload the pending sheet and print the factory sheet. Told when the plan is shared or changed', ticks: ['plan_dispatch'] },
      { key: 'view_sales_performance', label: 'Sales performance', meaning: 'See every salesperson’s sales by month against their target, their share, advance due and PIs, with talking points', ticks: [] },
      { key: 'use_bdpi', label: 'Sample BDPI', meaning: 'See the old orders that were never in the app, with what each client paid and owes', ticks: ['edit_bdpi'] },
      { key: 'train_customize_image', label: 'Customize image training', meaning: 'Review AI attempts, write house rules and approve examples for Edit PI', ticks: [] },
    ],
    open: 'Open Order Management',
    ticks: {
      create: { label: 'Make and submit PI Drafts', meaning: 'Import or create a PI Draft, submit it and revise it.' },
      view_all: { label: 'See all company orders', meaning: 'Every Order and PI in the company, with their activity and amendments, not only the ones they are named on.' },
      approve_order: { label: 'Approve PI / Confirm Order', meaning: 'Review a submitted PI: send it back, reject it, or approve it into a numbered Order. Their own submissions approve themselves.', perPerson: true },
      approve_advance_exception: { label: 'Approve advance exception', meaning: 'Accept or refuse an advance below the standard 40%, on a PI or an Order.' },
      align_production: { label: 'Align a legacy order for production', meaning: 'Only for orders with no PI handoff. Orders with a handoff are aligned by the Operations reviewer.' },
      view_pi_commission: { label: 'See PI middleman commission', meaning: 'Who is paid and how much, on every PI they did not prepare or review.' },
      view_payment_plan: { label: 'See the Payment plan', meaning: 'How much more the client must pay before each dispatch, on a Confirmed Order.' },
      edit_payment_plan: { label: 'Change the Payment plan', meaning: 'Set and change the dispatch lots and their amounts. Changing a lot already marked dispatched stays Admin only.' },
      record_dispatch: { label: 'Record dispatches', meaning: 'Record what left on an Order they can open, and add its invoice, e-way bill and other papers. Changing goods or the date afterwards stays Admin only.' },
      plan_dispatch: { label: 'Make and change the plan', meaning: 'Decide which orders the factory packs each month, in what order, and share it.' },
      edit_bdpi: { label: 'Add and change them', meaning: 'Upload an old PI and keep its dispatch lots and payments up to date.' },
      manage: { label: 'Amend or cancel any Confirmed Order', meaning: 'Change or cancel orders they do not own.' },
      can_be_order_assignee: { label: 'Counts as a sales candidate', meaning: 'Treated like the Sales department for Order Visibility and the salesperson dashboards, while outside Sales. Sales members count without it.' },
    },
    related: [
      { label: 'Reviews PI handoffs for Operations', where: 'Orders › Operations handoff', href: `${CC}/operations-handoff` },
      { label: 'Whose orders each salesperson sees', where: 'Orders › Order visibility (owner only)', href: `${CC}/order-visibility` },
    ],
  },
  finance: {
    blurb: 'Payments received, verification, allocations, payment requests, bank statements and cash custody.',
    open: 'Open Finance',
    sections: [
      {
        key: 'use_payments', label: 'Payments', meaning: 'Payment Requests and Confirmed Payments they are named on. Adding a payment on a PI or an Order needs this too',
        ticks: ['create', 'approve', 'view_all', 'allocate', 'allocate_correct', 'verify_own_payment', 'manage', 'delete'],
      },
      { key: 'use_expenses', label: 'Expenses', meaning: 'The expenses they recorded or paid', ticks: ['add_expense', 'view_all_expenses', 'manage_expenses'] },
      { key: 'reconcile', label: 'Bank statements', meaning: 'Upload bank statements and match bank credits to payments. Brings “See all company payments” with it', ticks: [] },
      { key: 'reimburse', label: 'Reimbursements', meaning: 'Pay staff back for expenses and reverse it; see every reimbursement. Brings “See all company expenses” with it', ticks: [] },
      { key: 'use_cash_journeys', label: 'Cash journeys', meaning: 'Where their cash is, and the Hand over cash button. Somebody handed cash is told and can accept it even with this off', ticks: ['view_all_cash'] },
      { key: 'founder_payouts', label: 'Founders’ payouts', meaning: 'See and record the money paid into the partners’ and their families’ accounts, and the tax planner. Administrators do not get it by role', ticks: [] },
    ],
    ticks: {
      create: { label: 'Record payments', meaning: 'Record a payment, and add a bank credit as a Confirmed Payment.' },
      add_expense: { label: 'Add expenses', meaning: 'Record an expense with its bill, and add a category.' },
      manage_expenses: { label: 'Edit or delete others’ expenses', meaning: 'Change or delete an expense somebody else recorded, and record one in another person’s name.', tag: 'Money' },
      view_all_cash: { label: 'See everyone’s cash', meaning: 'Who holds how much of the company’s cash, and every handover.', tag: 'Money' },
      approve: { label: 'Verify or reject a payment', meaning: 'Verify, reject or ask for clarification on a payment.', tag: 'Money' },
      view_all: { label: 'See all company payments', meaning: 'Every payment and request in the company.' },
      view_all_expenses: { label: 'See all company expenses', meaning: 'Every expense in the company, with its bills to view and download. Reading only: nobody’s expense can be edited or deleted with it, and no payments are shown.' },
      allocate: { label: 'Allocate payments', meaning: 'Decide which PI or Order a verified payment belongs to.', tag: 'Money' },
      allocate_correct: { label: 'Correct allocations', meaning: 'Move or undo an allocation that has already been recorded.', tag: 'Money' },
      verify_own_payment: { label: 'Verify own payments', meaning: 'Record and verify a payment in one step, and decide payments they recorded themselves.', tag: 'Money' },
      manage: { label: 'Correct anyone’s payment records', meaning: 'Link, unlink and correct payment records entered by others.', tag: 'Money' },
      delete: { label: 'Delete others’ unapproved requests', meaning: 'Remove another person’s payment request before it is verified. Deleting a confirmed payment stays Admin only.' },
    },
  },
  task_management: {
    blurb: 'Create, assign and track tasks across the team.',
    open: 'Work the tasks assigned to them or created by them',
    ticks: {
      view_quotations: { label: 'See quotation requests and prices', meaning: 'Customer contact details and quoted commercial terms on quotation tasks.' },
      manage_quotations: { label: 'Submit quotation requests', meaning: 'Create and send quotation requests.' },
      receive_quotations: { label: 'Receive quotation requests', meaning: 'Appears in Send to on the request form and makes the quotations sent to them.' },
      use_follow_ups: { label: 'Use Follow-ups', meaning: 'A private list of things to follow up with people, with discussion notes. Administrators do not get it by role.' },
      use_simple_tasks: { label: 'Use the simple task screen', meaning: 'Offers the new, simpler task screen, with Messages. The tasks and who may see them stay the same.' },
      use_operations_screen: { label: 'Use the Operations screen', meaning: 'Opens a smaller screen with only messages, tasks and the team, straight after sign-in. The tasks and who may see them stay the same.' },
      read_all_messages: { label: 'Read everybody\'s messages', meaning: 'Reads every private message between two people on the simple task screen. Administrators do not get it by role.' },
    },
  },
  meetings: {
    blurb: 'Structured order-review meetings, SKU updates and follow-ups.',
    open: 'See the meetings they lead, created or attended',
    ticks: {
      create: { label: 'Create meetings', meaning: 'Start a meeting, and remove a draft one.' },
      edit: { label: 'Update any open meeting they can see', meaning: 'Record updates, add orders and SKU lines, and import a PI workbook.' },
      manage: { label: 'See and run every meeting', meaning: 'Every meeting in the company, and the authority to complete or reopen one.' },
      delete: { label: 'Delete meetings', meaning: 'Remove any draft meeting.' },
    },
  },
  vendors: {
    blurb: 'Outsourcing vendor base and a log of every visit, with photographs and location.',
    open: 'Read every vendor, visit, photograph and note',
    ticks: {
      create: { label: 'Add vendors and log visits', meaning: 'Add a vendor, and log a visit with its photographs.' },
      edit: { label: 'Edit vendor profiles', meaning: 'Correct a profile, and move a vendor between Potential and Contacted.' },
      approve: { label: 'Decide the later stages', meaning: 'Move a vendor to the later stages, archive or restore, set the back-dating limit and see Visit Activity.' },
      view_all: { label: 'See Visit Activity (read only)', meaning: 'The visit report, without the authority to decide anything.' },
    },
  },
  inventory: {
    blurb: 'Furniture stock for sale, the Fabric Library and the fabric rolls in stock.',
    sections: [
      { key: 'use_stock', label: 'Ready Stock', meaning: 'See every product, request a booking and follow their own requests', ticks: ['create', 'edit', 'approve', 'delete'] },
      { key: 'use_fabric_library', label: 'Fabric Library', meaning: 'See the fabric catalogs shown to sales, with shades and rates', ticks: ['manage_fabrics'] },
      { key: 'use_fabric_stock', label: 'Fabric Stock', meaning: 'See the fabric rolls in stock, copied from the ERP every night', ticks: [] },
    ],
    open: 'Open Stock & Materials',
    ticks: {
      create: { label: 'Add products', meaning: 'Add a product to stock.' },
      edit: { label: 'Edit products', meaning: 'Change a product, its stage and its condition.' },
      approve: { label: 'Accept or reject booking requests', meaning: 'Confirm, reject or reverse any booking request.' },
      delete: { label: 'Delete products', meaning: 'Remove a product from stock (kept in history).' },
      manage_fabrics: { label: 'Manage the Fabric Library', meaning: 'Add BOE Standard fabric catalogs and shade photos, change their rates for the client, and show or hide them to sales.' },
    },
  },
  exhibition_leads: {
    blurb: 'Capture visitors at an exhibition and follow them up afterwards.',
    open: 'Capture leads and work the ones they hold; appear in the ranking',
    ticks: {
      view_all: { label: 'See every lead', meaning: 'Read-only sight of everyone’s leads and sheets; the holder is left out of the ranking.' },
    },
  },
  sales: {
    blurb: 'My day, the Lead Board and the Lead Master.',
    open: 'Work their own leads',
    ticks: {
      create: { label: 'Add a lead', meaning: 'Add a new lead or a new enquiry.' },
      edit: { label: 'Correct a lead’s details', meaning: 'Change the details of a lead.' },
      assign: { label: 'Allot leads', meaning: 'Choose who holds a lead and change it later, and step in on any lead. Sees every lead. The screen asks before an existing name is changed.' },
      view_all: { label: 'See all leads', meaning: 'A manager’s sight of everyone’s leads and the Lead Master. Reads only: it does not log or move a lead.' },
    },
  },
  marketing: {
    blurb: 'Meta Ads: what the ads cost and which to keep.',
    open: 'Read everything in Marketing',
    ticks: {
      edit: { label: 'Set the spending cap and target', meaning: 'Set the monthly spending cap and the target cost per enquiry.', tag: 'Money' },
    },
  },
  pricing: {
    blurb: 'The price book, and Training where the price of a product is taught.',
    open: 'Read the price book and the training cases',
    ticks: {
      create: { label: 'Teach prices', meaning: 'Teach a training case, change any case and submit it.' },
    },
  },
  quotations: {
    blurb: 'Quotations by room type, priced, printed and shared with the client.',
    sections: [
      { key: 'use_quotations', label: 'Quotations', meaning: 'Read their own quotations and requests', ticks: ['create', 'edit', 'view_all', 'view_reports'] },
      { key: 'use_fabric_stock', label: 'Fabric Stock', meaning: 'See the fabric rolls in stock, the same list as in Stock & Materials', ticks: [] },
    ],
    open: 'Open Quotations',
    ticks: {
      create: { label: 'Start quotations', meaning: 'Start a new quotation.' },
      edit: { label: 'Change and share quotations', meaning: 'Change and share their own quotations.' },
      view_all: { label: 'See all quotations', meaning: 'A manager’s sight of every salesperson’s quotations. With “Change and share quotations”, also change them (the pricing desk).' },
      view_reports: { label: 'See Reports', meaning: 'The Reports page: what was made, sent, won and lost, for the quotations they can see.' },
    },
  },
  seo: {
    blurb: 'Google rankings, competitors, the plan and the weekly review.',
    open: 'Read everything in SEO',
    ticks: {
      edit: { label: 'Update Vision board items', meaning: 'Update an item on the Vision board.' },
      approve: { label: 'Answer strategy changes', meaning: 'Accept or refuse a proposed strategy change.' },
    },
  },
  hiring: {
    blurb: 'Resume bank: every job applicant, sorted by department and role.',
    open: 'Read every candidate, resume, salary and note',
    ticks: {
      create: { label: 'Add candidates', meaning: 'Add a candidate, upload resumes and import a job portal file.' },
      edit: { label: 'Correct a candidate', meaning: 'Change a candidate’s details.' },
      approve: { label: 'Manage departments and roles', meaning: 'Add, rename and switch off the departments and roles people are hired for.' },
    },
  },
  repairs: {
    blurb: 'Problems after delivery, and repair vendors by city.',
    open: 'See the repairs they reported, the repairs on orders they can see, and the vendors',
    ticks: {
      create: { label: 'Report repairs', meaning: 'Report a problem on an order, old ClickUp orders included, and save repair vendors.' },
      edit: { label: 'Handle repairs', meaning: 'Customer service: see every repair, plan it, start it and mark it resolved.' },
      approve: { label: 'Approve repairs', meaning: 'See every repair, and approve or reject its plan and cost.' },
    },
  },
  portfolio: {
    blurb: 'Past and running projects with their city, category and photos.',
    open: 'See every project and its photos',
    ticks: {
      create: { label: 'Add projects', meaning: 'Add a project and its photos.' },
      edit: { label: 'Change projects', meaning: 'Change or remove a project, and add or remove photos.' },
    },
  },
  catalog_manager: {
    blurb: 'Product catalogues and the Hotel Catalog.',
    sections: [
      { key: 'use_product_catalogues', label: 'Product catalogues', meaning: 'See every product and photo, and save the catalogue PDF', ticks: ['create', 'edit'] },
      { key: 'use_hotel_catalog', label: 'Hotel Catalog', meaning: 'See every collection and its pictures', ticks: ['make_catalog_pictures', 'approve'] },
    ],
    open: 'Open the Catalog Manager',
    ticks: {
      create: { label: 'Add products', meaning: 'Add a product and its photos.' },
      edit: { label: 'Change the catalogue', meaning: 'Change, hide or remove products, replace photos, arrange sections and families, and change the settings.' },
      approve: { label: 'Lock designs and delete a collection', meaning: 'Lock and unlock a design, change the standard sizes and delete a collection.' },
      make_catalog_pictures: { label: 'Make and change pictures', meaning: 'Start a collection, add photographs, make and change its pictures.', tag: 'Uses credits' },
    },
  },
  assets_access: {
    blurb: 'Assigned devices and the access register.',
    defaultOn: true,
    open: 'See their own assets and access records, accept handovers, request a change',
    ticks: {
      create: { label: 'Add assets', meaning: 'Add an asset record. Also sees the whole company inventory.' },
      edit: { label: 'Edit assets', meaning: 'Change an asset record. Also sees the whole company inventory.' },
      assign: { label: 'Hand out assets', meaning: 'Give an available asset to an employee (and see the whole inventory).' },
      manage: { label: 'Return, transfer or write off assets', meaning: 'Transfer, return, mark lost or recovered, repair, retire or restore, and decide change requests.' },
      manage_access_records: { label: 'Manage the access register', meaning: 'Read, add and edit every employee’s login and credential records.' },
      manage_asset_catalogue: { label: 'Manage the asset catalogue', meaning: 'Add, rename and retire the categories and products assets are filed under.' },
      delete: { label: 'Delete asset records', meaning: 'Remove an asset that has no history yet. Purging one with history stays Admin only.' },
    },
  },
  performance: {
    blurb: 'Daily performance scores, EOD reports and trends.',
    open: 'See their own score, month, daily history and EOD report',
    ticks: {
      view_team: { label: 'Team Performance', meaning: 'Scores, rankings and EOD discipline of the people in their department.' },
      view_all: { label: 'Every employee in Team Performance', meaning: 'The whole company, not only their own department.' },
    },
    related: [
      { label: 'Included in Performance (measured, not access)', where: 'People › Employee', href: `${CC}/people` },
    ],
  },
  sample_tracking: {
    blurb: 'Request catalogues, track dispatch and returns.',
    open: 'Raise a sample request, and see and edit their own requests',
    ticks: {
      dispatch: { label: 'Dispatch samples', meaning: 'Move an approved request to Dispatched; also see every request.' },
      receive: { label: 'Receive samples back', meaning: 'Mark a dispatched sample Returned; also see every request.' },
      mark_lost: { label: 'Mark a sample lost', meaning: 'Mark a dispatched sample Lost; also see every request.' },
      close: { label: 'See every sample request', meaning: 'Widens the list to every request. There is no Close action today, whatever the key is called.' },
    },
  },
  customer_review_requests: {
    blurb: 'Draft reviews for customers; the candidate chooses the WhatsApp recipient.',
    open: 'Book review cards and run the workflow for a chosen recipient',
    ticks: {
      verify: { label: 'Verify reviews and generate drafts', meaning: 'Say a review was really checked, read other people’s tests, and hand one back.' },
    },
    note: 'Administrators hold this module through role rows, not the usual Admin short-circuit: a team “Blocked” rule would close it for an Admin in that team.',
  },
  image_editor: {
    blurb: 'Studio pictures and fabric catalog pictures.',
    sections: [
      { key: 'use_studio', label: 'Studio Image', meaning: 'Turn a factory photo into a studio picture', ticks: ['create'] },
      { key: 'use_fabric_images', label: 'Fabric Catalog Images', meaning: 'Turn swatch photos into catalog pictures. Free to use', ticks: [] },
    ],
    open: 'Open the Image Editor',
    ticks: {
      create: { label: 'Make pictures', meaning: 'Generate studio pictures.', tag: 'Uses credits' },
    },
  },
  incentives: {
    blurb: 'Monthly sales incentive: targets, bands and payouts.',
    open: 'See their own numbers; a senior also sees the juniors of their pod',
    ticks: {
      edit: { label: 'Enter incentive details', meaning: 'Fill in the client kind and who assisted, on their own orders.' },
      view_all: { label: 'See every salesperson’s numbers', meaning: 'Everyone’s numbers, including middleman commission amounts.', tag: 'Money' },
      approve_incentives: { label: 'Approve incentive details', meaning: 'Verify and approve what a salesperson entered. Nobody approves their own sale.', tag: 'Money' },
      manage: { label: 'Manage people, targets and pods', meaning: 'Set the people, targets, pods and rule versions.', tag: 'Money' },
    },
    related: [{ label: 'Who sees their own payslip', where: 'Staff experience › Own payslips', href: `${CC}/own-payslips` }],
  },
  showroom_qr: {
    blurb: 'QR-based showroom enquiries and quotations.',
    open: 'Open the Showroom admin screens',
    ticks: {},
    note: 'Two rules guard this door: this grant AND the Module Visibility rule (Sales department) that the Showroom admin screens still read. Retiring the second is a separate change.',
  },
  employee_records: {
    blurb: 'Opens the Employees screen. Everything inside is Admin only.',
    adminOnly: true,
    open: 'Shows the launcher card; everything behind it is for administrators',
    ticks: {},
  },
}

export function moduleWords(moduleKey: string): ModuleWords | null {
  return MODULE_WORDS[moduleKey] ?? null
}

/** Attendance and Payroll: self-service only, never granted here. */
export function isSelfServiceModuleKey(moduleKey: string): boolean {
  return isSelfServiceModule(moduleKey)
}

/** Whether this module appears on a person's sheet at all. */
export function isModuleOfferedTo(moduleKey: string, role: string | null | undefined): boolean {
  if (isSelfServiceModule(moduleKey)) return false
  if (MODULE_WORDS[moduleKey]?.adminOnly) return role === 'admin'
  return true
}

// ── What is offered ──────────────────────────────────────────────────────────

export type AccessTick = TickWords & { actionKey: string }
export type AccessSection = { key: string; label: string; meaning: string; ticks: AccessTick[] }
type Held = Readonly<Record<string, boolean>>

const entryOf = (actionKeys: readonly string[]) => entryActionForModule(actionKeys) ?? 'view'

/** The switches of a module, each with the ticks under it. Only registered, enforced actions with words are offered. */
export function sectionsFor(moduleKey: string, moduleName: string, actionKeys: readonly string[]): AccessSection[] {
  const words = MODULE_WORDS[moduleKey]
  const tick = (actionKey: string): AccessTick[] =>
    words?.ticks[actionKey] && actionKeys.includes(actionKey) && isActionEnforced(moduleKey, actionKey)
      ? [{ actionKey, ...words.ticks[actionKey] }]
      : []
  if (words?.sections) {
    return words.sections.filter(s => actionKeys.includes(s.key)).map(s => ({ ...s, ticks: s.ticks.flatMap(tick) }))
  }
  return [{
    key: entryOf(actionKeys),
    label: `Open ${moduleName}`,
    meaning: words?.open ?? '',
    ticks: Object.keys(words?.ticks ?? {}).flatMap(tick),
  }]
}

export const ticksOf = (sections: readonly AccessSection[]): AccessTick[] => sections.flatMap(s => s.ticks)

/** The sections this person may open. A stored section is dormant while the module itself is off. */
export function openSections(sections: readonly AccessSection[], actionKeys: readonly string[], held: Held): AccessSection[] {
  return held[entryOf(actionKeys)] === true ? sections.filter(s => held[s.key] === true) : []
}

// ── What a choice writes ─────────────────────────────────────────────────────

/** Every registered action off, unoffered ones included, so nothing left behind can come alive later. */
export function desiredOff(actionKeys: readonly string[]): Record<string, boolean> {
  return Object.fromEntries(actionKeys.map(a => [a, false]))
}

/** Every section and tick on. */
export function desiredEverything(sections: readonly AccessSection[], actionKeys: readonly string[], held: Held): Record<string, boolean> {
  const map: Record<string, boolean> = { ...held, [entryOf(actionKeys)]: true }
  for (const s of sections) {
    map[s.key] = true
    for (const t of s.ticks) map[t.actionKey] = true
  }
  return map
}

/** An action on, with every permission it builds on and the sections those sit in. */
function bring(map: Record<string, boolean>, sections: readonly AccessSection[], actionKeys: readonly string[], actionKey: string) {
  for (const a of [actionKey, ...actionDependencyChain(actionKey)]) {
    if (!actionKeys.includes(a)) continue
    map[a] = true
    const section = sections.find(s => s.ticks.some(t => t.actionKey === a))
    if (section) map[section.key] = true
  }
}

/** Actions off, with whatever was built on them, in any section. */
function drop(map: Record<string, boolean>, actionKeys: readonly string[], gone: readonly string[]) {
  for (const a of actionKeys) if (gone.includes(a) || actionDependencyChain(a).some(dep => gone.includes(dep))) map[a] = false
}

/** One section on or off. On brings what it needs; off takes its ticks with it, and the last section off closes the module. */
export function desiredWithSection(
  sections: readonly AccessSection[], actionKeys: readonly string[], sectionKey: string, on: boolean, held: Held,
): Record<string, boolean> {
  const entry = entryOf(actionKeys)
  // A module that is off starts empty: an old dormant grant must not wake up with the first switch.
  const map: Record<string, boolean> = held[entry] === true ? { ...held } : desiredOff(actionKeys)
  if (on) {
    map[entry] = true
    bring(map, sections, actionKeys, sectionKey)
    return map
  }
  drop(map, actionKeys, [sectionKey, ...(sections.find(s => s.key === sectionKey)?.ticks ?? []).map(t => t.actionKey)])
  return sections.some(s => map[s.key] === true) ? map : desiredOff(actionKeys)
}

/** One tick on or off. On brings what it needs (its section, and any permission it builds on); off takes what needs it. */
export function desiredWithTick(
  sections: readonly AccessSection[], actionKeys: readonly string[], actionKey: string, on: boolean, held: Held,
): Record<string, boolean> {
  const map: Record<string, boolean> = { ...held, [actionKey]: on }
  if (on) {
    map[entryOf(actionKeys)] = true
    bring(map, sections, actionKeys, actionKey)
    return map
  }
  drop(map, actionKeys, [actionKey])
  return map
}

// ── Saying it in words ───────────────────────────────────────────────────────

/** Join labels the way a sentence does: "A, B and C". */
export function joinWords(labels: readonly string[]): string {
  if (labels.length <= 1) return labels[0] ?? ''
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
}

/** A person's access to a module in a few words: "Everything", "Only Hotel Catalog", "Open, and 3 of 13 more". */
export function accessSummary(sections: readonly AccessSection[], actionKeys: readonly string[], held: Held): string {
  const on = openSections(sections, actionKeys, held)
  if (on.length === 0) return 'No access'
  const giving = ticksOf(sections)
  const ticked = ticksOf(on).filter(t => held[t.actionKey] === true)
  if (sections.length > 1) {
    if (on.length < sections.length) return `Only ${joinWords(on.map(s => s.label))}`
    return ticked.length === giving.length ? 'Everything' : `All ${sections.length} sections`
  }
  if (giving.length === 0) return 'Can open'
  if (ticked.length === 0) return 'Can open, nothing more'
  if (ticked.length === giving.length) return 'Everything'
  return ticked.length <= 2 ? joinWords(ticked.map(t => t.label)) : `${ticked[0].label} and ${ticked.length - 1} more`
}

/** What saving will mean for the person, in one sentence. */
export function resultSentence(
  name: string, moduleName: string, sections: readonly AccessSection[], actionKeys: readonly string[], held: Held,
): string {
  const on = openSections(sections, actionKeys, held)
  if (on.length === 0) return `${name} will not see ${moduleName} at all.`
  if (sections.length > 1) {
    return `${name} will open ${moduleName} and see ${on.length < sections.length ? 'only ' : ''}${joinWords(on.map(s => s.label))}.`
  }
  const ticked = ticksOf(on).filter(t => held[t.actionKey] === true).length
  const extra = ticked === 0 ? '' : `, with ${ticked} extra ${ticked === 1 ? 'permission' : 'permissions'}`
  return `${name} will open ${moduleName}${extra}.`
}

/** The switches and ticks that would be taken away, by label. */
export function takenAway(sections: readonly AccessSection[], before: Held, after: Held): string[] {
  return [...sections.map(s => ({ key: s.key, label: s.label })), ...ticksOf(sections).map(t => ({ key: t.actionKey, label: t.label }))]
    .filter(x => before[x.key] === true && after[x.key] !== true)
    .map(x => x.label)
}
