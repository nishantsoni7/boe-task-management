'use client'

// ── /finance/expenses — the expense log, and the capture inbox ──────────────
//
// TWO TABS, AND THE SECOND ONE IS NOT A SECOND EXPENSE LIST.
//
//   Expenses       the log that replaces the spreadsheet: newest first, five
//                  filters, a total under whatever is on screen, Add, Edit and
//                  Delete.
//   Needs Details  captures waiting for the rest of their details. A DIFFERENT
//                  TABLE — public.expense_drafts — and nothing in it counts
//                  towards the total above, the category totals, the Smart
//                  suggestion's learning or any report. Not because this file
//                  filters it out: because the expense query does not read that
//                  table and never could.
//
// A DELETED EXPENSE IS NOT HERE AT ALL. The list query asks the database for
// `deleted_at is null`, the total re-applies the same rule, and the learning set
// the Smart suggestion is built from asks for it a third time. A removed expense
// is absent from every figure on this page.
//
// EVERY ROW IT SHOWS IS RLS'S DECISION. The queries below ask for expenses and
// drafts; the database returns the ones this caller may see — their own, or
// every expense if they hold the protected finance.view_all or the narrower
// finance.view_all_expenses (drafts: view_all only). Nothing here filters by
// person, and nothing here could grant sight of a row the database withheld.
//
// A table on a desktop, cards on a phone, decided by the width the list ACTUALLY
// HAS rather than the viewport — the Finance sidebar is a fixed 260px down to
// 768px, so a 1024px window leaves a container the table does not fit. The same
// rule, and the same reasoning, as ConfirmedPaymentsList.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Clock, Download, Eye, Mic, Paperclip, Pencil, Plus, Search, SlidersHorizontal, Trash2 } from 'lucide-react'
import { QuickRangeSelect } from '@/components/ui/QuickRangeSelect'
import { colors } from '@/lib/tokens'
import { createClient } from '@/lib/supabase/client'
import { FinanceLayout } from '@/components/layout/FinanceLayout'
import { FinanceRouteFallback } from '@/components/layout/ModuleRouteFallback'
import { FinanceModal } from '@/app/finance/components/FinanceModalShell'
import { Toast, useToast } from '@/components/ui/toast'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { deriveFinanceCapabilities, NO_FINANCE_CAPABILITIES } from '@/lib/permissions/finance'
import { formatMoney, localTodayIso } from '@/lib/finance/piPaymentView'
import type { UserProfile } from '@/lib/types'
import {
  EMPTY_EXPENSE_FILTERS,
  EXPENSE_PAYMENT_MODES,
  RETIRED_EXPENSE_PAYMENT_MODES,
  expenseFiltersActive,
  expensePaymentModeLabel,
  expenseSearchClause,
  expenseTotal,
  orderedDateRange,
  withExpenseSearch,
  selectableCategories,
  type ExpenseCategory,
  type ExpenseFilters,
  type ExpenseListRow,
  type ExpenseRow,
} from '@/lib/finance/expenses'
import { mayDeleteExpense, mayEditExpense } from '@/lib/finance/expenseDeletion'
import type { ExpenseHistoryEntry } from '@/lib/finance/expenseCategoryMatch'
import {
  NEEDS_DETAILS_LABEL,
  QUICK_CAPTURE_LABEL,
  QUICK_CAPTURE_SAVED_MESSAGE,
  mayActOnDraft,
  pendingDraftCount,
  type ExpenseDraftRow,
} from '@/lib/finance/expenseDrafts'
import { ExpenseForm, type ExpensePayer, type ExpenseSaveOutcome } from './ExpenseForm'
import { ExpenseErrorBoundary } from './ExpenseErrorBoundary'
import { DeleteExpenseModal } from './DeleteExpenseModal'
import { NeedsDetailsList } from './NeedsDetailsList'
import { QuickCapture } from './QuickCapture'
import {
  PAID_FROM_VIEW_OPTIONS,
  REIMBURSEMENT_BATCH_MAX,
  REIMBURSEMENT_FILTER_OPTIONS,
  REIMBURSEMENT_ICON_LABEL,
  REIMBURSEMENT_PANEL_OPTIONS,
  REIMBURSEMENT_STATE_LABEL,
  isReimbursable,
  mayAddBillAsPayer,
  maySelectWith,
  mayRecordForOthers,
  mayRecordReimbursement,
  paidFromView,
  reimbursementPanelValue,
  reimbursementState,
  selectionPayer,
  selectionTotal,
  withPaidBy,
  withPaidFromView,
  type ExpenseReimbursementReceipt,
  type ReimbursementFilter,
} from '@/lib/finance/expenseReimbursements'
import {
  ExpenseDetailModal,
  RecordReimbursementModal,
  ReimbursementBatchModal,
  STATE_TONE,
} from './ExpenseReimbursementModals'
import {
  downloadWorkbook,
  expenseExportFileName,
  expenseSheet,
  reimbursementExportFileName,
} from '@/lib/finance/expenseReimbursementExport'
import { loadBatchesByIds, loadReimbursementSheets } from '@/app/finance/reimbursements/reimbursementData'

/**
 * How many rows one read returns.
 *
 * Phase 1 has no paging — the whole filtered result is held, so the total under
 * the list is the total OF THAT RESULT and not of a page. The cap exists so a
 * first load on a table that has grown for years cannot become an unbounded
 * read; when it bites, the list says so in as many words and the total says
 * which rows it describes. It is never silently short.
 */
export const EXPENSE_LIST_LIMIT = 500

/**
 * How many earlier expenses the Smart suggestion learns from.
 *
 * SEPARATE FROM THE LIST, and deliberately so: the list is whatever the filters
 * asked for, and a suggestion must not change because somebody narrowed the
 * dates to September. This is one small read of the most recent expenses —
 * three columns, no names, no joins — and it is the matcher's entire training
 * set.
 */
export const EXPENSE_HISTORY_LIMIT = 400

const LIST_COLUMNS =
  'id, expense_date, amount, payment_mode, paid_to, category_id, remark, created_by, created_at, updated_at, updated_by, deleted_at, deleted_by, paid_from, paid_by, reimbursement_id'

/**
 * THE ONE EMBED THE LIST NEEDS: only the ids of LIVE bills — enough for the
 * list's paperclip and for the "missing bill" filter, which is an anti-join on it.
 *
 * THE REIMBURSEMENT IS NOT EMBEDDED. The batch row carries the whole payment's
 * total, count and note and is readable by Finance only; everybody reads their
 * own expense's reimbursement through expense_reimbursement_receipts(), one row
 * per expense with that expense's own amount. See loadExpenses.
 */
const LIST_EMBEDS = 'bills:expense_bill_attachments(id)'

/** A list row, with the bill embed and its own reimbursement receipt. */
type ExpenseViewRow = ExpenseListRow & {
  reimbursement?: ExpenseReimbursementReceipt | null
  bills?: { id: string }[]
}

/** The room Paid to needs before the table is worth drawing. */
export const EXPENSE_PAID_TO_MIN_PX = 200

/**
 * THE TABLE'S COLUMNS, AND THE WIDTHS THE THRESHOLD IS COMPUTED FROM.
 *
 * EVERY COLUMN CARRIES A WIDTH, and each width is that column's FLOOR: its
 * longest ordinary value plus padding. With no auto column, `table-layout: fixed`
 * shares the spare width across all eight in proportion, so a wide window spaces
 * them evenly instead of pouring it all into Paid to (owner, 2026-10-31, the same
 * recipe as CONFIRMED_PAYMENT_COLUMNS).
 *
 * Paid from holds one word and one icon, so the reimbursement state needs no
 * column of its own. Actions holds three small icon buttons.
 */
export const EXPENSE_TABLE_COLUMNS = [
  { key: 'date',        label: 'Date',        align: 'left',  width: '96px' },
  { key: 'amount',      label: 'Amount',      align: 'right', width: '96px' },
  { key: 'paid_to',     label: 'Paid to',     align: 'left',  width: `${EXPENSE_PAID_TO_MIN_PX}px` },
  { key: 'paid_from',   label: 'Paid from',   align: 'left',  width: '100px' },
  { key: 'category',    label: 'Category',    align: 'left',  width: '156px' },
  { key: 'mode',        label: 'Mode',        align: 'left',  width: '106px' },
  { key: 'recorded_by', label: 'Recorded by', align: 'left',  width: '100px' },
  { key: 'actions',     label: 'Actions',     align: 'right', width: '98px' },
] as const

/**
 * The narrowest CONTAINER the eight-column table fits in: the floors plus the
 * card's 2px of border.
 *
 * ARITHMETIC, NOT A GUESS. An early version used the width a 1024px window
 * leaves, which is what the LIST has, not what the TABLE needs, and the payee
 * truncated to a character or two.
 *
 * What that means in practice, with 48px of page padding: the table needs a
 * window of about 1,070px beside the 64px rail, or about 1,265px with the 260px
 * sidebar pinned. Narrower windows, tablets and phones get cards. Nothing is
 * ever clipped and nothing ever scrolls sideways.
 */
export const EXPENSE_TABLE_MIN_CONTAINER_PX =
  EXPENSE_TABLE_COLUMNS.reduce((sum, column) => sum + parseInt(column.width, 10), 0) + 2

/**
 * Table or cards, from the width the list ACTUALLY HAS.
 *
 * NOT THE VIEWPORT. The Finance sidebar is a fixed 260px down to 768px, so the
 * viewport says nothing useful about the room this list has. Measuring the
 * container is also what makes a list inside a modal and a list on a full page
 * agree without either knowing about the other.
 *
 * NULL — before the first measurement — is CARDS, because cards fit any width.
 * The first frame can therefore never clip a column or scroll sideways.
 */
export function expenseListMode(containerWidth: number | null): 'table' | 'cards' {
  if (containerWidth === null) return 'cards'
  return containerWidth >= EXPENSE_TABLE_MIN_CONTAINER_PX ? 'table' : 'cards'
}

/** The two tabs, as a value the render branches on. */
export type ExpenseTab = 'expenses' | 'drafts'

function fmtDate(value: string): string {
  const at = new Date(`${value}T00:00:00`)
  if (Number.isNaN(at.getTime())) return value
  return at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function ExpensesView() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  // Resolved by the Finance ModuleGuard before this screen renders: a cache hit, not a request (2026-11-12).
  const { profile: sessionProfile, permissionsByModule } = usePermissionContext()
  const { toast, show, dismiss } = useToast()

  const [pageLoading, setPageLoading] = useState(true)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [caps, setCaps] = useState(NO_FINANCE_CAPABILITIES)

  const [tab, setTab] = useState<ExpenseTab>('expenses')

  const [categories, setCategories] = useState<ExpenseCategory[]>([])
  const [rows, setRows] = useState<ExpenseViewRow[]>([])
  const [total, setTotal] = useState(0)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [history, setHistory] = useState<ExpenseHistoryEntry[]>([])

  const [drafts, setDrafts] = useState<ExpenseDraftRow[]>([])
  const [draftsLoading, setDraftsLoading] = useState(true)
  const [draftsError, setDraftsError] = useState<string | null>(null)

  const [filters, setFilters] = useState<ExpenseFilters>(EMPTY_EXPENSE_FILTERS)
  const [searchTerm, setSearchTerm] = useState('')

  const [adding, setAdding] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [editing, setEditing] = useState<ExpenseRow | null>(null)
  const [deleting, setDeleting] = useState<ExpenseRow | null>(null)
  const [completing, setCompleting] = useState<ExpenseDraftRow | null>(null)

  // ── Reimbursement ──
  const [payers, setPayers] = useState<ExpensePayer[]>([])
  const [detail, setDetail] = useState<ExpenseViewRow | null>(null)
  const [batchId, setBatchId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [recording, setRecording] = useState(false)
  // The "Filters" panel: category, mode, payment source, who paid, missing bill.
  const [filtersOpen, setFiltersOpen] = useState(false)
  // The reimbursement just recorded, kept on screen so its Excel file and the
  // history page are one tap away after the toast has gone.
  const [justRecorded, setJustRecorded] = useState<{ id: string; count: number; total: string; reference: string } | null>(null)
  const [downloading, setDownloading] = useState<'list' | 'batch' | null>(null)
  const [pendingSummary, setPendingSummary] = useState<{ count: number; total: string; capped: boolean } | null>(null)

  const handleSignOut = useCallback(async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }, [supabase, router])

  // ── Names, resolved once ───────────────────────────────────────────────────
  //
  // Category names come from the categories already loaded for the picker, and
  // the recorder's name from one read of the people on the rows in hand. Neither
  // is joined in the list query: PostgREST would need an embedded resource whose
  // own RLS could silently drop the row's parent, and a list that loses a row
  // because its author is not readable is worse than one that prints an id.
  const [people, setPeople] = useState<Map<string, string>>(new Map())

  const loadCategories = useCallback(async (): Promise<ExpenseCategory[]> => {
    const { data, error } = await supabase
      .from('expense_categories')
      .select('id, name, is_active')
      .order('name')
    if (error) return []
    const list = (data ?? []) as ExpenseCategory[]
    setCategories(list)
    return list
  }, [supabase])

  /**
   * THE SMART SUGGESTION'S TRAINING SET, read once and separately.
   *
   * `deleted_at is null` is asked of the DATABASE, so a removed expense never
   * reaches the browser to be learned from; the matcher re-applies the same rule
   * over whatever it is handed. Drafts cannot appear here at all — this reads
   * public.expenses, and a draft is not in it.
   */
  const loadHistory = useCallback(async () => {
    const { data, error } = await supabase
      .from('expenses')
      .select('category_id, paid_to, remark, deleted_at')
      .is('deleted_at', null)
      .order('expense_date', { ascending: false })
      .limit(EXPENSE_HISTORY_LIMIT)
    // A failed read means no suggestions, never wrong ones.
    setHistory(error ? [] : ((data ?? []) as ExpenseHistoryEntry[]))
  }, [supabase])

  const loadDrafts = useCallback(async () => {
    setDraftsLoading(true)
    setDraftsError(null)
    const { data, error } = await supabase
      .from('expense_drafts')
      .select('*')
      // ONLY THE PENDING ONES. A finalized draft became an expense and a
      // discarded one was not wanted; both stay in the table for audit and
      // neither belongs in an inbox.
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) {
      setDraftsError('The captures could not be loaded. Use Refresh to try again.')
      setDrafts([])
    } else {
      setDrafts((data ?? []) as ExpenseDraftRow[])
    }
    setDraftsLoading(false)
  }, [supabase])

  // A load token, so a slow response for an older filter cannot land on top of a
  // newer one and repaint the list with rows nobody asked for.
  const loadToken = useRef(0)

  const loadExpenses = useCallback(async () => {
    const token = ++loadToken.current
    setListLoading(true)
    setListError(null)

    const range = orderedDateRange(filters)
    let query = supabase
      .from('expenses')
      .select(`${LIST_COLUMNS}, ${LIST_EMBEDS}`, { count: 'exact' })
      // ── DELETED EXPENSES ARE NOT IN THE LIST, THE FILTERS OR THE TOTAL ──
      // Asked of the database rather than filtered in the browser, so the
      // `count` beside the rows is a count of LIVE expenses and the total under
      // them describes the same set. A removed expense is absent from every
      // figure on this page.
      .is('deleted_at', null)
      .order('expense_date', { ascending: false })
      .order('id', { ascending: false })
      .limit(EXPENSE_LIST_LIMIT)

    if (range.from) query = query.gte('expense_date', range.from)
    if (range.to) query = query.lte('expense_date', range.to)
    if (filters.categoryId) query = query.eq('category_id', filters.categoryId)
    if (filters.paymentMode) query = query.eq('payment_mode', filters.paymentMode)
    const searchClause = expenseSearchClause(filters.search)
    if (searchClause) query = query.or(searchClause)

    // ── WHO PAID, AND WHETHER IT HAS BEEN PAID BACK ──
    // Company-paid is never pending: pending is `personal` AND not linked to a
    // reimbursement, and the database refuses to link a company-paid expense.
    // "Not recorded" is its own filter — an older expense is never counted as
    // either source.
    switch (filters.reimbursement) {
      case 'company': query = query.eq('paid_from', 'company'); break
      case 'personal': query = query.eq('paid_from', 'personal'); break
      case 'pending': query = query.eq('paid_from', 'personal').is('reimbursement_id', null); break
      case 'reimbursed': query = query.not('reimbursement_id', 'is', null); break
      case 'unknown': query = query.is('paid_from', null); break
    }
    if (filters.paidBy) query = query.eq('paid_by', filters.paidBy)
    // Only LIVE bills are embedded; "missing bill" is the anti-join on them.
    query = query.is('bills.removed_at', null)
    if (filters.missingBill) query = query.is('bills', null)

    const { data, error, count } = await query
    if (token !== loadToken.current) return

    if (error) {
      // "The read failed" and "there are none" must never look the same on a
      // money screen. The empty state below branches on this.
      setListError('The expenses could not be loaded. Use Refresh to try again.')
      setRows([])
      setTotal(0)
      setListLoading(false)
      return
    }

    const loaded = (data ?? []) as unknown as ExpenseViewRow[]
    setTotal(count ?? loaded.length)

    // EACH REIMBURSED EXPENSE'S OWN RECEIPT — date, reference, its own amount,
    // who recorded it. Never the batch's total or its other expenses.
    const reimbursedIds = loaded.filter(r => r.reimbursement_id).map(r => r.id)
    if (reimbursedIds.length > 0) {
      const { data: receipts } = await supabase
        .rpc('expense_reimbursement_receipts', { p_expense_ids: reimbursedIds })
      if (token !== loadToken.current) return
      const byExpense = new Map(((receipts ?? []) as ExpenseReimbursementReceipt[]).map(r => [r.expense_id, r]))
      for (const row of loaded) row.reimbursement = byExpense.get(row.id) ?? null
    }

    // The payer and whoever recorded the reimbursement are named too.
    const ids = [...new Set(loaded.flatMap(r =>
      [r.created_by, r.paid_by, r.reimbursement?.recorded_by].filter((x): x is string => !!x)))]
    if (ids.length > 0) {
      const { data: users } = await supabase
        .from('users')
        .select('id, full_name')
        .in('id', ids)
      if (token !== loadToken.current) return
      setPeople(new Map((users ?? []).map((u: { id: string; full_name: string | null }) =>
        [u.id, u.full_name ?? ''])))
    }

    setRows(loaded.map(r => ({ ...r, category_name: null, created_by_name: null })))
    // A selection only ever holds rows that are on screen AND still pending.
    setSelected(prev => new Set(loaded.filter(r => prev.has(r.id) && isReimbursable(r)).map(r => r.id)))
    setListLoading(false)
  }, [supabase, filters])

  /**
   * PENDING REIMBURSEMENT, IN ONE FIGURE — independent of the filters, so Finance
   * always sees what is owed. Amounts only; the exact sum is taken here. Capped
   * like the list, and says so when the cap bites.
   */
  const loadPendingSummary = useCallback(async () => {
    const { data, error, count } = await supabase
      .from('expenses')
      .select('amount', { count: 'exact' })
      .is('deleted_at', null)
      .eq('paid_from', 'personal')
      .is('reimbursement_id', null)
      .limit(2000)
    if (error) { setPendingSummary(null); return }
    const list = (data ?? []) as { amount: string | number }[]
    setPendingSummary({ count: count ?? list.length, total: selectionTotal(list), capped: (count ?? 0) > list.length })
  }, [supabase])

  const loadPayers = useCallback(async () => {
    const { data } = await supabase
      .from('users')
      .select('id, full_name')
      .eq('is_active', true)
      .order('full_name')
    setPayers(((data ?? []) as { id: string; full_name: string | null }[])
      .map(u => ({ id: u.id, name: u.full_name || '—' })))
  }, [supabase])

  // ── Bootstrap ──────────────────────────────────────────────────────────────

  useEffect(() => {
    let active = true
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.replace('/login'); return }
      if (!active) return
      setUserId(session.user.id)

      const [{ data: me }, perms] = await Promise.all([
        Promise.resolve({ data: sessionProfile }),
        Promise.resolve(permissionsByModule.get('finance') ?? []),
        loadCategories(),
        loadExpenses(),
        loadDrafts(),
        loadHistory(),
        loadPayers(),
        loadPendingSummary(),
      ])
      if (!active) return
      setProfile(me as UserProfile)
      // Capabilities start at NONE and widen only once the resolver answers, so
      // no Add, Edit or Delete control can appear before it is authorized.
      setCaps(deriveFinanceCapabilities((me as UserProfile | null)?.role, perms))
      setPageLoading(false)
    }
    void init()
    return () => { active = false }
    // Runs once: the filter-driven reload is the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The search box is DEBOUNCED — the filter it feeds is a database query, so
  // without this every keystroke would be a round trip. The other controls are
  // each one deliberate click and are applied at once.
  useEffect(() => {
    // withExpenseSearch keeps the same object when nothing changed, so the
    // mount-time tick does not reload a list that is already loading.
    const at = setTimeout(() => setFilters(prev => withExpenseSearch(prev, searchTerm)), 300)
    return () => clearTimeout(at)
  }, [searchTerm])

  const firstLoad = useRef(true)
  useEffect(() => {
    if (firstLoad.current) { firstLoad.current = false; return }
    void loadExpenses()
  }, [filters, loadExpenses])

  // ── Derived ────────────────────────────────────────────────────────────────

  const categoryName = useMemo(() => {
    const byId = new Map(categories.map(c => [c.id, c.name]))
    return (id: string) => byId.get(id) ?? '—'
  }, [categories])

  const narrowed = expenseFiltersActive(filters)
  // The panel's own filters, so its button can say how many are on. Search shows
  // its own word and the Paid from switch is on the line, but everything in the
  // panel is out of sight, so all of it is counted, the dates included.
  const panelFilterCount = [
    filters.dateFrom || filters.dateTo, filters.categoryId, filters.paymentMode,
    reimbursementPanelValue(filters.reimbursement), filters.paidBy,
    filters.missingBill ? 'on' : '',
  ].filter(Boolean).length
  const source = paidFromView(filters.reimbursement)
  const filtered = panelFilterCount > 0 || filters.search.trim() !== ''
  const shownTotal = expenseTotal(rows)
  const capped = total > rows.length
  const pendingCount = pendingDraftCount(drafts)

  // Names from the rows in hand first, then from the payer list.
  const personName = useCallback((id: string | null | undefined): string => {
    if (!id) return '—'
    if (id === userId) return 'You'
    return people.get(id) || payers.find(p => p.id === id)?.name || '—'
  }, [people, payers, userId])

  // ── Selecting pending expenses to reimburse ──
  // Offered only on the Pending filter and only to Finance users who may record
  // a reimbursement (finance.reimburse + company-wide sight) — exactly who
  // record_expense_reimbursement() admits.
  const mayRecord = mayRecordReimbursement(caps)
  const selecting = mayRecord && filters.reimbursement === 'pending'
  const selectedRows = rows.filter(r => selected.has(r.id))
  // ONE PAYER AT A TIME. Once one expense is ticked, only that payer's pending
  // expenses can join it; the others' boxes are disabled. The database refuses a
  // mixed selection too (EXPENSE_REIMBURSEMENT_MIXED_PAYERS).
  const maySelect = (row: ExpenseRow) => selected.has(row.id) || maySelectWith(row, selectedRows)
  const toggleSelected = (row: ExpenseRow) => setSelected(prev => {
    const next = new Set(prev)
    const current = rows.filter(r => prev.has(r.id))
    if (next.has(row.id)) next.delete(row.id)
    else if (maySelectWith(row, current) && next.size < REIMBURSEMENT_BATCH_MAX) next.add(row.id)
    return next
  })
  const selectablePending = rows.filter(isReimbursable)
  // "Select all" only when everything shown is one payer's — narrow by "Paid by" first.
  const onePayerShown = selectablePending.length > 0 && selectionPayer(selectablePending) !== null
  const selectAllShown = () => {
    if (!onePayerShown) return
    setSelected(new Set(selectablePending.slice(0, REIMBURSEMENT_BATCH_MAX).map(r => r.id)))
  }
  const selectedPayer = selectionPayer(selectedRows)

  // ── Excel ──
  // The list exactly as filtered and shown (pending, reimbursed, anything) — the
  // rows are the ones already read under this person's row-level security.
  const downloadList = async () => {
    if (downloading) return
    setDownloading('list')
    try {
      const label = REIMBURSEMENT_FILTER_OPTIONS.find(o => o.value === (filters.reimbursement ?? ''))?.label ?? 'all'
      await downloadWorkbook(
        expenseExportFileName(label, localTodayIso()),
        [expenseSheet(rows, { categoryName: id => categoryName(id ?? ''), personName })],
      )
    } catch {
      show('The Excel file could not be made. Try again.', 'error')
    } finally {
      setDownloading(null)
    }
  }

  // The reimbursement just recorded: its summary and its lines.
  const downloadJustRecorded = async () => {
    if (downloading || !justRecorded) return
    setDownloading('batch')
    try {
      const batches = await loadBatchesByIds(supabase, [justRecorded.id])
      const sheets = await loadReimbursementSheets(supabase, batches)
      await downloadWorkbook(reimbursementExportFileName({ challan: justRecorded.reference }, localTodayIso()), sheets)
    } catch (e) {
      show(e instanceof Error ? e.message : 'The Excel file could not be made. Try again.', 'error')
    } finally {
      setDownloading(null)
    }
  }

  const clearFilters = () => {
    setSearchTerm('')
    setFilters(EMPTY_EXPENSE_FILTERS)
  }

  const afterSave = (outcome: ExpenseSaveOutcome, andAnother: boolean) => {
    const billNote = outcome.billsFailed
      ? ` — ${outcome.billsFailed} bill${outcome.billsFailed === 1 ? '' : 's'} could not be uploaded; add from the expense's details`
      : ''
    show(outcome.mode === 'edit'
      ? `Expense corrected — ${formatMoney(outcome.amount)} to ${outcome.paidTo}`
      : `Expense saved — ${formatMoney(outcome.amount)} to ${outcome.paidTo}${billNote}`)
    void loadExpenses()
    void loadPendingSummary()
    // THE SUGGESTION LEARNS FROM WHAT WAS JUST FILED, on the next form that
    // opens. This is the whole of "it gets better as more expenses are
    // finalized" — one more row in the training set, no model, no retraining.
    void loadHistory()
    if (outcome.mode === 'complete') {
      // The capture has left the inbox. Re-read rather than removing it here:
      // the database decided, and the badge should agree with the database.
      void loadDrafts()
      setCompleting(null)
      return
    }
    if (!andAnother) { setAdding(false); setEditing(null) }
  }

  // An expense is corrected or removed by the person who recorded it, or by a
  // holder of the protected finance.manage — and never once it has been
  // deleted. Exactly what the two UPDATE policies and the guard trigger allow,
  // so a button drawn here matches what the database will accept.
  const actor = { userId, canManageFinance: caps.canManageFinance }
  const mayEdit = (row: ExpenseRow) => mayEditExpense(row, actor)
  // A reimbursed expense is not deletable: the database's guard refuses it until
  // the reimbursement is reversed, so no button is drawn for it.
  const mayDelete = (row: ExpenseRow) => mayDeleteExpense(row, actor) && !row.reimbursement_id

  if (pageLoading) return <FinanceRouteFallback />

  return (
    <FinanceLayout
      profile={profile}
      title="Expenses"
      subtitle="Money paid out"
      onSignOut={handleSignOut}
      onRefresh={async () => {
        await loadCategories()
        await loadExpenses()
        await loadDrafts()
        await loadHistory()
        await loadPendingSummary()
      }}
      actions={caps.canCreatePaymentRecord && (
        <div className="fin-hdr-icons" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button onClick={() => setCapturing(true)} className="boe-btn boe-btn-ghost boe-desktop-only">
            {QUICK_CAPTURE_LABEL}
          </button>
          <button onClick={() => setAdding(true)} className="boe-btn boe-btn-primary boe-desktop-only">
            Add Expense
          </button>
          {/* On a phone the header keeps one row: the same two actions as icons. */}
          <button type="button" onClick={() => setCapturing(true)} className="boe-phone-only boe-header-icon"
            aria-label={QUICK_CAPTURE_LABEL} title={QUICK_CAPTURE_LABEL}>
            <Mic size={18} strokeWidth={2} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setAdding(true)} className="boe-phone-only boe-header-icon boe-header-icon--add"
            aria-label="Add Expense" title="Add Expense">
            <Plus size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      )}
    >
      {/* ── ONE LINE OF CONTROLS (owner, 2026-10-31) ──
          The tabs, the Paid from switch, the total of what is on screen, what is
          owed, and three quiet tools. Everything used less often is inside
          Filters and takes no room until it is asked for.

          Needs Details carries a count because it IS a queue — something is
          waiting for this person, which is exactly the fact a badge should
          report. The Expenses tab carries none: a log is not a queue, and a
          number beside it would count rows rather than report work. */}
      <div className="expense-controls">
        <div
          role="tablist"
          aria-label="Expenses and captures"
          data-testid="expense-tabs"
          className="expense-tabs"
        >
          <TabButton
            id="expenses" label="Expenses" active={tab === 'expenses'}
            onClick={() => setTab('expenses')}
          />
          <TabButton
            id="drafts" label={NEEDS_DETAILS_LABEL} active={tab === 'drafts'}
            badge={pendingCount}
            onClick={() => setTab('drafts')}
          />
        </div>

        {tab === 'expenses' && (
          <>
            {/* ── PAID FROM ── A way of reading the same list, so it stays on the
                line. Each word carries the colour it has in the table. */}
            <div role="group" aria-label="Paid from" data-testid="expense-source-switch" className="expense-source-switch">
              {PAID_FROM_VIEW_OPTIONS.map(option => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={source === option.value}
                  data-source={option.value || 'all'}
                  className="expense-source-option"
                  onClick={() => setFilters(prev => withPaidFromView(prev, option.value))}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="expense-figures">
              {/* ── The total of what is on screen ──
                  Stated as what it is. When the cap has bitten it says which rows
                  it describes rather than presenting a partial figure as the
                  whole. DELETED EXPENSES ARE NOT IN IT: the query excluded them
                  and expenseTotal excludes them again. */}
              <div aria-live="polite" className="expense-total">
                <span>
                  {listLoading
                    ? 'Loading…'
                    : listError
                      ? 'Total unavailable'
                      : capped
                        ? `Total of the ${rows.length} most recent shown, of ${total}`
                        : `${total} ${total === 1 ? 'expense' : 'expenses'}${filtered ? ' · filtered' : ''}`}
                </span>
                <strong>{listLoading || listError ? '—' : formatMoney(shownTotal)}</strong>
              </div>

              {/* ── WHAT IS OWED ── Independent of the filters. One tap narrows the
                  list to exactly these, which is where they are selected. A second
                  tap comes back. */}
              {pendingSummary && pendingSummary.count > 0 && (
                <>
                  <span className="expense-divider" aria-hidden="true" />
                  <button
                    type="button"
                    data-testid="pending-reimbursement-summary"
                    aria-pressed={filters.reimbursement === 'pending'}
                    title={`${pendingSummary.count} ${pendingSummary.count === 1 ? 'expense' : 'expenses'} not reimbursed yet`}
                    onClick={() => setFilters(prev => ({ ...prev, reimbursement: prev.reimbursement === 'pending' ? '' : 'pending' }))}
                    className="expense-owed"
                  >
                    <Clock size={15} strokeWidth={2} aria-hidden="true" />
                    <span>
                      {REIMBURSEMENT_ICON_LABEL.pending}
                      {pendingSummary.capped ? ' (total of the first 2000)' : ''}
                    </span>
                    <strong>{formatMoney(pendingSummary.total)}</strong>
                  </button>
                </>
              )}
            </div>

            <span className="expense-divider" aria-hidden="true" />

            {/* ── SEARCH, FILTERS, EXCEL ── Search is a magnifier until it is used,
                and stays open while it holds a word, so a narrowed list always
                shows why. It is always in the tab order. */}
            <div className="expense-tools" role="search" aria-label="Filter expenses">
              <label className={`boe-list-search expense-search${searchTerm ? ' is-filled' : ''}`} title="Search">
                <Search size={16} strokeWidth={1.8} aria-hidden="true" style={{ flexShrink: 0 }} />
                <input
                  type="search"
                  aria-label="Search by paid-to name or remark"
                  placeholder="Search paid to or remark"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
                {searchTerm && (
                  <button type="button" onClick={() => setSearchTerm('')} aria-label="Clear search" className="boe-list-search-clear">✕</button>
                )}
              </label>

              {/* ONE BUTTON for everything else. Absent filters cost no space. */}
              <button
                type="button"
                className="expense-tool"
                data-testid="expense-filters-button"
                aria-label={panelFilterCount > 0 ? `Filters, ${panelFilterCount} on` : 'Filters'}
                aria-haspopup="dialog"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen(open => !open)}
              >
                <SlidersHorizontal size={15} strokeWidth={1.8} aria-hidden="true" />
                <span className="expense-tool-word">Filters</span>
                {panelFilterCount > 0 && (
                  <span style={{
                    minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '9px', fontSize: '11px', fontWeight: 700,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    background: colors.brand, color: '#FFFFFF',
                  }}>{panelFilterCount}</span>
                )}
              </button>
              {filtersOpen && (
                <>
                  <div aria-hidden="true" className="expense-filter-away" onClick={() => setFiltersOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                  <div
                    className="expense-filter-panel"
                    role="dialog"
                    aria-label="More filters"
                    onKeyDown={e => { if (e.key === 'Escape') setFiltersOpen(false) }}
                    style={{
                      position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 41,
                      width: 'min(384px, calc(100vw - 32px))', padding: '12px',
                      display: 'flex', flexDirection: 'column', gap: '8px',
                      background: colors.base, border: `1px solid ${colors.border}`, borderRadius: '10px',
                      boxShadow: '0 8px 24px rgba(48,53,54,0.14)',
                    }}
                  >
                    <label className="expense-filter-row">
                      <span>Quick range</span>
                      <QuickRangeSelect
                        className="boe-input expense-filter-select"
                        style={{ flex: 'none', width: '100%', height: '36px', fontSize: '13px' }}
                        from={filters.dateFrom}
                        to={filters.dateTo}
                        onPick={(dateFrom, dateTo) => setFilters(prev => ({ ...prev, dateFrom, dateTo }))}
                      />
                    </label>

                    {/* ONE ROW for the date range: from – to. */}
                    <div role="group" aria-label="Expense date" className="expense-filter-row">
                      <span>Dates</span>
                      <span className="expense-filter-dates">
                        <input
                          type="date" aria-label="Expenses on or after"
                          value={filters.dateFrom}
                          onChange={e => setFilters(prev => ({ ...prev, dateFrom: e.target.value }))}
                        />
                        <span aria-hidden="true">–</span>
                        <input
                          type="date" aria-label="Expenses on or before"
                          value={filters.dateTo}
                          onChange={e => setFilters(prev => ({ ...prev, dateTo: e.target.value }))}
                        />
                      </span>
                    </div>

                    <label className="expense-filter-row">
                      <span>Category</span>
                      <select
                        className="boe-input expense-filter-select"
                        style={{ flex: 'none', width: '100%', height: '36px', fontSize: '13px' }}
                        aria-label="Filter by category"
                        value={filters.categoryId}
                        onChange={e => setFilters(prev => ({ ...prev, categoryId: e.target.value }))}
                      >
                        <option value="">All categories</option>
                        {selectableCategories(categories, filters.categoryId || null).map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </label>

                    <label className="expense-filter-row">
                      <span>Mode</span>
                      <select
                        className="boe-input expense-filter-select"
                        style={{ flex: 'none', width: '100%', height: '36px', fontSize: '13px' }}
                        aria-label="Filter by payment mode"
                        value={filters.paymentMode}
                        onChange={e => setFilters(prev => ({ ...prev, paymentMode: e.target.value }))}
                      >
                        <option value="">All modes</option>
                        {EXPENSE_PAYMENT_MODES.map(m => (
                          <option key={m.value} value={m.value}>{m.label}</option>
                        ))}
                        {/* Not offered on a new expense, but older ones carry them. */}
                        <optgroup label="Older">
                          {RETIRED_EXPENSE_PAYMENT_MODES.map(m => (
                            <option key={m.value} value={m.value}>{m.label}</option>
                          ))}
                        </optgroup>
                      </select>
                    </label>

                    <label className="expense-filter-row">
                      <span>Reimbursement</span>
                      <select
                        className="boe-input expense-filter-select"
                        style={{ flex: 'none', width: '100%', height: '36px', fontSize: '13px' }}
                        aria-label="Filter by reimbursement"
                        data-testid="expense-reimbursement-filter"
                        value={reimbursementPanelValue(filters.reimbursement)}
                        onChange={e => setFilters(prev => ({ ...prev, reimbursement: e.target.value as ReimbursementFilter }))}
                      >
                        {REIMBURSEMENT_PANEL_OPTIONS.map(o => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </label>

                    {/* Only for company-wide sight of expenses (view_all or
                        view_all_expenses): anybody else sees their own expenses only,
                        and a list of every colleague would be clutter. */}
                    {caps.canViewAllExpenses && (
                      <label className="expense-filter-row">
                        <span>Who paid</span>
                        <select
                          className="boe-input expense-filter-select"
                          style={{ flex: 'none', width: '100%', height: '36px', fontSize: '13px' }}
                          aria-label="Filter by who paid"
                          value={filters.paidBy ?? ''}
                          onChange={e => setFilters(prev => withPaidBy(prev, e.target.value))}
                        >
                          <option value="">Anyone</option>
                          {payers.map(p => (
                            <option key={p.id} value={p.id}>{p.id === userId ? `${p.name} (me)` : p.name}</option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="expense-filter-check">
                      <input
                        type="checkbox"
                        checked={!!filters.missingBill}
                        onChange={e => setFilters(prev => ({ ...prev, missingBill: e.target.checked }))}
                      />
                      Missing bill
                    </label>

                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <button type="button" onClick={clearFilters} className="boe-btn boe-btn-ghost" disabled={!narrowed}
                        style={{ minHeight: '36px', fontSize: '12.5px' }}>
                        Clear filters
                      </button>
                      <button type="button" onClick={() => setFiltersOpen(false)} className="boe-btn boe-btn-primary"
                        style={{ minHeight: '36px', fontSize: '12.5px' }}>
                        Done
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Filters hide what they do, so the way out of them stays in sight. */}
              {panelFilterCount > 0 && !filtersOpen && (
                <button type="button" onClick={clearFilters} className="expense-tool">
                  Clear
                </button>
              )}

              {/* The list as filtered, in Excel. For people who reimburse only. */}
              {mayRecord && (
                <button
                  type="button"
                  className="expense-tool"
                  data-testid="download-expense-list"
                  aria-label={downloading === 'list' ? 'Preparing the Excel file' : 'Download Excel'}
                  title={downloading === 'list' ? 'Preparing…' : 'Download Excel'}
                  aria-busy={downloading === 'list'}
                  disabled={downloading !== null || listLoading || !!listError || rows.length === 0}
                  onClick={() => void downloadList()}
                >
                  <Download size={16} strokeWidth={1.8} aria-hidden="true" />
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {tab === 'drafts' ? (
        <div className="boe-card" style={{ overflow: 'hidden' }}>
          {userId && (
            <NeedsDetailsList
              rows={drafts}
              loading={draftsLoading}
              error={draftsError}
              personName={(id: string) => people.get(id) ?? '—'}
              mayAct={row => mayActOnDraft(row, actor)}
              onComplete={setCompleting}
              onDiscarded={row => {
                show('Capture discarded')
                setDrafts(prev => prev.filter(d => d.id !== row.id))
                void loadDrafts()
              }}
              supabase={supabase}
              userId={userId}
            />
          )}
        </div>
      ) : (
        <>
          {/* ── JUST REIMBURSED ── the file of exactly that payment, and the history. */}
          {mayRecord && justRecorded && (
            <div role="status" data-testid="reimbursement-recorded" style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
              marginBottom: '10px', padding: '10px 12px', borderRadius: '8px',
              border: `1px solid ${STATE_TONE.reimbursed.border}`, background: STATE_TONE.reimbursed.bg,
            }}>
              <span style={{ fontSize: '12.5px', color: STATE_TONE.reimbursed.fg, fontWeight: 600, minWidth: 0 }}>
                Challan {justRecorded.reference} · {justRecorded.count} {justRecorded.count === 1 ? 'expense' : 'expenses'} · {formatMoney(justRecorded.total)} reimbursed
              </span>
              <span style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button type="button" className="boe-btn boe-btn-primary" disabled={downloading !== null}
                  data-testid="download-just-recorded" onClick={() => void downloadJustRecorded()}
                  style={{ minHeight: '40px', fontSize: '12.5px' }}>
                  {downloading === 'batch' ? 'Preparing…' : 'Download this reimbursement (Excel)'}
                </button>
                <button type="button" className="boe-btn boe-btn-ghost" onClick={() => router.push('/finance/reimbursements')}
                  style={{ minHeight: '40px', fontSize: '12.5px' }}>
                  All reimbursements
                </button>
                <button type="button" className="boe-btn boe-btn-ghost" aria-label="Dismiss" onClick={() => setJustRecorded(null)}
                  style={{ minHeight: '40px', fontSize: '12.5px' }}>
                  ✕
                </button>
              </span>
            </div>
          )}

          {capped && !listLoading && !listError && (
            <div role="status" style={{
              marginBottom: '10px', padding: '9px 12px', borderRadius: '8px',
              border: `1px solid ${colors.border}`, background: colors.amberTint,
              fontSize: '12px', color: colors.secondary, lineHeight: 1.5,
            }}>
              Showing the {rows.length} most recent of {total} matching expenses. Narrow the
              dates to see the rest, and for a complete total of a period.
            </div>
          )}

          <div className="boe-card" style={{ overflow: 'hidden' }}>
            {/* ONE MALFORMED ROW MUST NOT COST THE WHOLE PAGE. The filters,
                the total and the tabs above stay usable. */}
            <ExpenseErrorBoundary label="list">
            <ExpenseList
              rows={rows}
              loading={listLoading}
              error={listError}
              narrowed={narrowed}
              categoryName={categoryName}
              personName={(id: string) => people.get(id) ?? '—'}
              mayEdit={mayEdit}
              mayDelete={mayDelete}
              onEdit={setEditing}
              onDelete={setDeleting}
              onClearFilters={clearFilters}
              onOpen={row => setDetail(row as ExpenseViewRow)}
              payerName={personName}
              selectable={selecting}
              selected={selected}
              onToggleSelected={toggleSelected}
              maySelect={maySelect}
            />
            </ExpenseErrorBoundary>
          </div>

          {/* ── THE SELECTION ── Only on the Pending filter, only for Finance. */}
          {selecting && !listLoading && !listError && rows.length > 0 && (
            <div className="expense-selection-bar" data-testid="expense-selection-bar" role="region" aria-label="Selected for reimbursement">
              <span style={{ fontSize: '12.5px', color: colors.secondary, minWidth: 0 }}>
                <strong style={{ color: colors.primary }}>{selectedRows.length}</strong> selected ·{' '}
                <strong style={{ color: colors.primary, fontVariantNumeric: 'tabular-nums' }}>{formatMoney(selectionTotal(selectedRows))}</strong>
                {selectedRows.length > 0
                  ? <> · to <strong style={{ color: colors.primary }}>{personName(selectedPayer)}</strong></>
                  : <span style={{ color: colors.muted }}> · one payer per reimbursement</span>}
              </span>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {selectedRows.length === 0 ? (
                  onePayerShown ? (
                    <button type="button" className="boe-btn boe-btn-ghost" onClick={selectAllShown} style={{ minHeight: '40px', fontSize: '12.5px' }}>
                      Select all shown
                    </button>
                  ) : (
                    <span style={{ fontSize: '12px', color: colors.muted, alignSelf: 'center' }}>
                      Choose a person under Who paid in Filters to select all
                    </span>
                  )
                ) : (
                  <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setSelected(new Set())} style={{ minHeight: '40px', fontSize: '12.5px' }}>
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  className="boe-btn boe-btn-primary"
                  disabled={selectedRows.length === 0}
                  onClick={() => setRecording(true)}
                  style={{ minHeight: '40px', fontSize: '12.5px' }}
                >
                  Record reimbursement
                </button>
              </div>
            </div>
          )}
          {selecting && !listLoading && !listError && rows.length > 0 && (
            <div className="expense-selection-spacer" aria-hidden="true" />
          )}
        </>
      )}

      {recording && (
        <RecordReimbursementModal
          supabase={supabase}
          rows={selectedRows}
          personName={personName}
          onClose={() => setRecording(false)}
          onRecorded={result => {
            setRecording(false)
            setSelected(new Set())
            show(`Reimbursement recorded — ${result.count} ${result.count === 1 ? 'expense' : 'expenses'}, ${formatMoney(result.total)}`)
            setJustRecorded({ id: result.reimbursementId, count: result.count, total: result.total, reference: result.reference })
            void loadExpenses()
            void loadPendingSummary()
          }}
        />
      )}

      {detail && userId && (
        <ExpenseDetailModal
          supabase={supabase}
          expense={detail}
          reimbursement={detail.reimbursement ?? null}
          userId={userId}
          categoryName={categoryName(detail.category_id)}
          personName={personName}
          // THE PAYER MAY ADD THE MISSING BILL to a personal expense Finance
          // entered for them (can_add_expense_bill), and remove only a bill
          // they uploaded themselves; nobody removes one once it is reimbursed.
          mayAttach={mayEdit(detail) || mayAddBillAsPayer(detail, userId)}
          mayRemoveBills={mayEdit(detail)}
          mayRemoveOwnBills={mayAddBillAsPayer(detail, userId)}
          onClose={() => setDetail(null)}
          // The whole batch is Finance's to open; everybody else sees their own
          // expense's receipt in the details and no link to the batch.
          onOpenReimbursement={caps.canViewAllFinance ? (id => { setDetail(null); setBatchId(id) }) : undefined}
          onBillsChanged={() => void loadExpenses()}
        />
      )}

      {batchId && (
        <ReimbursementBatchModal
          supabase={supabase}
          reimbursementId={batchId}
          personName={personName}
          mayReverse={mayRecord}
          onClose={() => setBatchId(null)}
          onReversed={() => {
            show('Reimbursement reversed — its expenses are pending again')
            setDetail(null)
            void loadExpenses()
            void loadPendingSummary()
          }}
        />
      )}

      {adding && userId && (
        <FinanceModal title="Add Expense" onClose={() => setAdding(false)} width="560px" closeOnBackdropClick={false}>
          <ExpenseForm
            supabase={supabase}
            userId={userId}
            mode="add"
            categories={categories}
            history={history}
            onCategoryCreated={c => setCategories(prev => [...prev, c])}
            payers={payers}
            canRecordForOthers={mayRecordForOthers(caps)}
            onSaved={afterSave}
            onCancel={() => setAdding(false)}
            showSaveAndAddAnother
            autoFocus
          />
        </FinanceModal>
      )}

      {capturing && userId && (
        <FinanceModal title={QUICK_CAPTURE_LABEL} onClose={() => setCapturing(false)} width="480px" closeOnBackdropClick={false}>
          <QuickCapture
            supabase={supabase}
            userId={userId}
            autoFocus
            onSaved={() => {
              show(QUICK_CAPTURE_SAVED_MESSAGE)
              setCapturing(false)
              setTab('drafts')
              void loadDrafts()
            }}
            onCancel={() => setCapturing(false)}
          />
        </FinanceModal>
      )}

      {editing && userId && (
        <FinanceModal
          title="Correct Expense"
          onClose={() => setEditing(null)}
          width="560px"
          closeOnBackdropClick={false}
        >
          {/* A CRASH HERE USED TO TAKE THE WHOLE PAGE. Now it costs the
              modal, and the list behind it keeps working. */}
          <ExpenseErrorBoundary label="edit" onReset={() => setEditing(null)}>
            <ExpenseForm
              supabase={supabase}
              userId={userId}
              mode="edit"
              expense={editing}
              categories={categories}
              history={history}
              onCategoryCreated={c => setCategories(prev => [...prev, c])}
              payers={payers}
              canRecordForOthers={mayRecordForOthers(caps)}
              onSaved={afterSave}
              onCancel={() => setEditing(null)}
            />
          </ExpenseErrorBoundary>
        </FinanceModal>
      )}

      {/* ── COMPLETING A CAPTURE OPENS THE ORDINARY FORM ──
          Same fields, same validation, same Smart suggestion, same final
          review. Only the write differs, and only because it must be one
          transaction. */}
      {completing && userId && (
        <FinanceModal
          title="Complete capture"
          onClose={() => setCompleting(null)}
          width="560px"
          closeOnBackdropClick={false}
        >
          {/* THE SAME GUARD AS EDIT. This form is also prefilled from a stored
              row (parsed_amount arrives as a NUMBER), and before #179 it
              crashed the whole route exactly as Edit did. */}
          <ExpenseErrorBoundary label="complete" onReset={() => setCompleting(null)}>
            <ExpenseForm
              supabase={supabase}
              userId={userId}
              mode="complete"
              draft={completing}
              categories={categories}
              history={history}
              onCategoryCreated={c => setCategories(prev => [...prev, c])}
              payers={payers}
              canRecordForOthers={mayRecordForOthers(caps)}
              onSaved={afterSave}
              onCancel={() => setCompleting(null)}
            />
          </ExpenseErrorBoundary>
        </FinanceModal>
      )}

      {deleting && userId && (
        <DeleteExpenseModal
          supabase={supabase}
          userId={userId}
          expense={deleting}
          categoryName={categoryName(deleting.category_id)}
          onClose={() => setDeleting(null)}
          onDeleted={row => {
            setDeleting(null)
            show(`Expense deleted — ${formatMoney(row.amount)} to ${row.paid_to}`)
            // THE LIST AND THE TOTAL UPDATE IMMEDIATELY. Removed from the rows
            // in hand first so the figure changes in the same frame as the
            // toast, then re-read so the count beside it comes from the
            // database rather than from arithmetic here.
            setRows(prev => prev.filter(r => r.id !== row.id))
            setTotal(prev => Math.max(0, prev - 1))
            void loadExpenses()
            void loadPendingSummary()
            // AND IT STOPS TEACHING THE MATCHER. Re-read, so the next
            // suggestion is computed without it.
            void loadHistory()
          }}
        />
      )}

      <Toast toast={toast} onDismiss={dismiss} />
    </FinanceLayout>
  )
}

// ── One tab ──────────────────────────────────────────────────────────────────

function TabButton({ id, label, active, badge, onClick }: {
  id: string
  label: string
  active: boolean
  badge?: number
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="tab"
      id={`expense-tab-${id}`}
      aria-selected={active}
      onClick={onClick}
      className="expense-tab"
    >
      {label}
      {/* Hidden at a real zero: a badge showing 0 is a thing to read and
          dismiss, every time, forever. */}
      {typeof badge === 'number' && badge > 0 && (
        <span
          data-testid="needs-details-badge"
          style={{
            minWidth: '19px', height: '19px', padding: '0 5px', borderRadius: '8px',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '12px', fontWeight: 700,
            background: 'rgba(196,138,26,0.16)', color: '#805B0D',
          }}
        >
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  )
}

// ── Table or cards, by the room actually available ───────────────────────────

type ListProps = {
  rows: ExpenseListRow[]
  loading: boolean
  error: string | null
  narrowed: boolean
  categoryName: (id: string) => string
  personName: (id: string) => string
  mayEdit: (row: ExpenseRow) => boolean
  mayDelete: (row: ExpenseRow) => boolean
  onEdit: (row: ExpenseRow) => void
  onDelete: (row: ExpenseRow) => void
  onClearFilters: () => void
  /** Open the expense's details — payment source, reimbursement and bills. */
  onOpen?: (row: ExpenseListRow) => void
  /** Names the payer; falls back to personName. */
  payerName?: (id: string | null | undefined) => string
  /** Checkboxes, for selecting pending expenses to reimburse. */
  selectable?: boolean
  selected?: ReadonlySet<string>
  onToggleSelected?: (row: ExpenseRow) => void
  /** Whether this row may join the selection (pending, and the same payer). */
  maySelect?: (row: ExpenseRow) => boolean
}

/**
 * THE PAID FROM CELL (owner, 2026-10-31): one word in its own colour, and for a
 * personal expense one icon. The two icons differ in shape as well as colour.
 * Pointing at it names who paid and the state; `words` prints the state beside
 * the icon where there is no pointer, on the phone cards.
 *
 * AN OLDER EXPENSE SHOWS A DASH. It never said where the money came from, so it
 * is not drawn as Company or as Personal.
 */
function PaidFromMark({ row, payer, words }: { row: ExpenseListRow; payer: string; words?: boolean }) {
  const state = reimbursementState(row)
  if (state === 'unknown') {
    return (
      <span
        data-reimbursement-state={state}
        role="img"
        aria-label={REIMBURSEMENT_STATE_LABEL.unknown}
        title={REIMBURSEMENT_STATE_LABEL.unknown}
        style={{ color: colors.muted }}
      >
        —
      </span>
    )
  }
  if (state === 'company') {
    return <span data-reimbursement-state={state} style={{ fontWeight: 600, color: colors.blue }}>Company</span>
  }
  const status = REIMBURSEMENT_ICON_LABEL[state]
  const iconName = words
    ? { 'aria-hidden': true }
    : { role: 'img', 'aria-label': `${status}, paid by ${payer}` }
  return (
    <span
      data-reimbursement-state={state}
      title={`Paid by ${payer} · ${status}`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}
    >
      <span style={{ fontWeight: 600, color: colors.brandInk }}>Personal</span>
      {state === 'reimbursed'
        ? <CircleCheck size={15} strokeWidth={2} fill={colors.green} color={colors.base} style={{ flexShrink: 0 }} {...iconName} />
        : <Clock size={15} strokeWidth={2} color={colors.amber} style={{ flexShrink: 0 }} {...iconName} />}
      {words && <span style={{ fontSize: '12px', color: colors.secondary, whiteSpace: 'nowrap' }}>{status}</span>}
    </span>
  )
}

/** A paperclip when a bill is attached, and nothing when it is not. */
function BillMark({ row }: { row: ExpenseListRow & { bills?: { id: string }[] } }) {
  if ((row.bills?.length ?? 0) === 0) return null
  return <Paperclip size={12} strokeWidth={2} color={colors.muted} aria-label="Bill attached" role="img" style={{ flexShrink: 0 }} />
}

export function ExpenseList(props: ListProps) {
  const [containerWidth, setContainerWidth] = useState<number | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width
      if (typeof width === 'number') setContainerWidth(Math.floor(width))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const asTable = expenseListMode(containerWidth) === 'table'

  const { loading, error, rows, narrowed } = props

  return (
    <div ref={containerRef} data-expense-list={asTable ? 'table' : 'cards'} style={{ width: '100%' }}>
      {loading ? (
        <EmptyState title="Loading expenses…" />
      ) : error ? (
        <EmptyState title={error} tone="error" />
      ) : rows.length === 0 ? (
        narrowed ? (
          <EmptyState
            title="No expenses match these filters."
            action={<button onClick={props.onClearFilters} className="boe-btn boe-btn-ghost" style={{ minHeight: '44px' }}>Clear filters</button>}
          />
        ) : (
          <EmptyState title="No expenses recorded yet." body="Use Add Expense to record the first one." />
        )
      ) : asTable ? (
        <ExpenseTable {...props} />
      ) : (
        <ExpenseCards {...props} />
      )}
    </div>
  )
}

function EmptyState({ title, body, action, tone }: {
  title: string; body?: string; action?: React.ReactNode; tone?: 'error'
}) {
  return (
    <div style={{
      padding: '36px 20px', textAlign: 'center',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px',
    }}>
      <div style={{ fontSize: '13px', fontWeight: 600, color: tone === 'error' ? '#B42332' : colors.secondary }}>
        {title}
      </div>
      {body && <div style={{ fontSize: '12px', color: colors.muted }}>{body}</div>}
      {action}
    </div>
  )
}

const TH: React.CSSProperties = {
  height: '30px', padding: '0 12px', textAlign: 'left',
  fontSize: '12px', fontWeight: 500, color: colors.muted,
  textTransform: 'uppercase', letterSpacing: '0.07em',
  borderBottom: `1px solid ${colors.border}`, whiteSpace: 'nowrap',
}
// 36px ROWS. Text that needs a second line still gets one and the row grows.
const TD: React.CSSProperties = {
  height: '36px', padding: '3px 12px', borderBottom: `1px solid ${colors.border}`,
  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
}
// The right-aligned Amount would otherwise touch the left-aligned payee.
const AFTER_AMOUNT: React.CSSProperties = { paddingLeft: '20px' }
// TEXT CELLS (payee, category, mode, recorder) WRAP ONTO A SECOND LINE rather
// than being cut with an ellipsis: the owner could not read "Physical Mar…".
// Date, amount and actions stay on one line; their columns are sized for them.
const TD_TEXT: React.CSSProperties = {
  ...TD, whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip', overflowWrap: 'anywhere',
  verticalAlign: 'middle', lineHeight: 1.35,
}

function SelectBox({ row, selected, onToggle, maySelect }: {
  row: ExpenseListRow
  selected: boolean
  onToggle?: (row: ExpenseRow) => void
  maySelect?: (row: ExpenseRow) => boolean
}) {
  const enabled = selected || (maySelect ? maySelect(row) : isReimbursable(row))
  return (
    <input
      type="checkbox"
      checked={selected}
      disabled={!enabled}
      onChange={() => onToggle?.(row)}
      aria-label={`Select ${formatMoney(row.amount)} paid to ${row.paid_to} for reimbursement`}
      style={{ width: '18px', height: '18px', margin: 0, cursor: enabled ? 'pointer' : 'default' }}
    />
  )
}

export function ExpenseTable({
  rows, categoryName, personName, mayEdit, mayDelete, onEdit, onDelete,
  onOpen, payerName, selectable, selected, onToggleSelected, maySelect,
}: ListProps) {
  return (
    // FIXED LAYOUT, so the columns sit where the header says they are whatever
    // the rows contain, and a long payee wraps instead of widening the table
    // past its container.
    <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
      <thead>
        <tr>
          {selectable && <th style={{ ...TH, width: '40px' }}><span className="expense-sr-only">Select</span></th>}
          {EXPENSE_TABLE_COLUMNS.map(column => (
            <th
              key={column.key}
              style={{
                ...TH,
                textAlign: column.align,
                ...(column.key === 'paid_to' ? AFTER_AMOUNT : {}),
                width: column.width,
              }}
            >
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(row => (
          <tr key={row.id} className="expense-row">
            {selectable && (
              <td style={{ ...TD, textAlign: 'center', padding: '3px 8px' }}>
                <SelectBox row={row} selected={!!selected?.has(row.id)} onToggle={onToggleSelected} maySelect={maySelect} />
              </td>
            )}
            <td style={{ ...TD, fontSize: '12px', color: colors.secondary, paddingRight: '4px' }}>{fmtDate(row.expense_date)}</td>
            <td style={{
              ...TD, fontSize: '13.5px', fontWeight: 700, color: colors.primary,
              textAlign: 'right', fontVariantNumeric: 'tabular-nums',
            }}>
              {formatMoney(row.amount)}
            </td>
            <td
              style={{ ...TD_TEXT, ...AFTER_AMOUNT, fontSize: '13px', color: colors.primary }}
              title={row.paid_from === 'personal' ? `${row.paid_to} · paid by ${(payerName ?? personName)(row.paid_by ?? '')}` : row.paid_to}
            >
              <span style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '2px 6px', minWidth: 0 }}>
                {onOpen ? (
                  <button
                    type="button"
                    onClick={() => onOpen(row)}
                    className="expense-open-link"
                    aria-label={`Open the expense of ${formatMoney(row.amount)} paid to ${row.paid_to}`}
                  >
                    {row.paid_to}
                  </button>
                ) : (
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.paid_to}</span>
                )}
                <BillMark row={row} />
              </span>
            </td>
            <td style={{ ...TD, fontSize: '12.5px' }}>
              <PaidFromMark row={row} payer={(payerName ?? personName)(row.paid_by ?? '')} />
            </td>
            <td style={{ ...TD_TEXT, fontSize: '12.5px', color: colors.secondary }} title={categoryName(row.category_id)}>
              {categoryName(row.category_id)}
            </td>
            <td style={{ ...TD_TEXT, fontSize: '12.5px', color: colors.secondary }}>
              {expensePaymentModeLabel(row.payment_mode)}
            </td>
            <td style={{ ...TD_TEXT, fontSize: '12.5px', color: colors.tertiary }} title={personName(row.created_by)}>
              {personName(row.created_by)}
            </td>
            <td style={{ ...TD, textAlign: 'right', padding: '0 4px 0 0' }}>
              {onOpen || mayEdit(row) || mayDelete(row) ? (
                <div style={{ display: 'flex', gap: '2px', justifyContent: 'flex-end', alignItems: 'center' }}>
                  {/* THREE ICONS, AND EACH IS NAMED: the words are in `title` for
                      a pointer and in aria-label for a screen reader. The tall
                      word buttons were what held every row at 57px. */}
                  {/* VIEW IS FOR EVERYBODY WHO CAN SEE THE ROW: it opens the
                      details window (remark, bills, reimbursement) and changes
                      nothing. */}
                  {onOpen && (
                    <button
                      type="button"
                      onClick={() => onOpen(row)}
                      className="expense-row-icon"
                      aria-label={`View the expense of ${formatMoney(row.amount)} paid to ${row.paid_to}`}
                      title="View"
                      data-testid="expense-view"
                    >
                      <Eye size={15} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  )}
                  {mayEdit(row) && (
                    <button
                      type="button"
                      onClick={() => onEdit(row)}
                      className="expense-row-icon"
                      aria-label={`Correct the expense of ${formatMoney(row.amount)} paid to ${row.paid_to}`}
                      title="Edit"
                    >
                      <Pencil size={15} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  )}
                  {mayDelete(row) && (
                    <button
                      type="button"
                      onClick={() => onDelete(row)}
                      className="expense-row-icon expense-row-icon-danger"
                      aria-label={`Delete the expense of ${formatMoney(row.amount)} paid to ${row.paid_to}`}
                      title="Delete"
                    >
                      <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ) : <span style={{ fontSize: '12px', color: colors.muted, paddingRight: '8px' }}>—</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ── The mobile list ──────────────────────────────────────────────────────────
//
// SAME DATA, SAME DECISIONS. Nothing a desktop reader sees is hidden here: the
// amount and payee lead, the date, mode and category sit under them, the remark
// is on its own line, and Edit and Delete are full-height tap targets rather
// than squeezed links.

export function ExpenseCards({
  rows, categoryName, personName, mayEdit, mayDelete, onEdit, onDelete,
  onOpen, payerName, selectable, selected, onToggleSelected, maySelect,
}: ListProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {rows.map(row => (
        <div
          key={row.id}
          style={{
            padding: '12px 14px', borderBottom: `1px solid ${colors.border}`,
            display: 'flex', flexDirection: 'column', gap: '6px',
            background: selected?.has(row.id) ? colors.raised : undefined,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px' }}>
            {selectable && (
              <span style={{ alignSelf: 'center', flexShrink: 0, display: 'flex' }}>
                <SelectBox row={row} selected={!!selected?.has(row.id)} onToggle={onToggleSelected} maySelect={maySelect} />
              </span>
            )}
            {onOpen ? (
              <button
                type="button"
                onClick={() => onOpen(row)}
                className="expense-open-link"
                style={{ flex: 1, fontSize: '13.5px', fontWeight: 600 }}
                aria-label={`Open the expense of ${formatMoney(row.amount)} paid to ${row.paid_to}`}
              >
                {row.paid_to}
              </button>
            ) : (
              <span style={{
                fontSize: '13.5px', fontWeight: 600, color: colors.primary,
                minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {row.paid_to}
              </span>
            )}
            <span style={{
              fontSize: '14.5px', fontWeight: 700, color: colors.primary,
              flexShrink: 0, fontVariantNumeric: 'tabular-nums',
            }}>
              {formatMoney(row.amount)}
            </span>
          </div>

          <div style={{ fontSize: '12px', color: colors.muted, lineHeight: 1.5 }}>
            {fmtDate(row.expense_date)} · {categoryName(row.category_id)} · {expensePaymentModeLabel(row.payment_mode)}
          </div>

          {(reimbursementState(row) !== 'unknown' || ((row as ExpenseViewRow).bills?.length ?? 0) > 0) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: colors.muted, minWidth: 0 }}>
              {reimbursementState(row) !== 'unknown' && (
                <PaidFromMark row={row} payer={(payerName ?? personName)(row.paid_by ?? '')} words />
              )}
              <BillMark row={row} />
              {row.paid_from === 'personal' && (
                <span style={{ fontSize: '12px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  paid by {(payerName ?? personName)(row.paid_by ?? '')}
                </span>
              )}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ fontSize: '12px', color: colors.muted, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {personName(row.created_by)}
            </span>
            <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
              {onOpen && (
                <button
                  type="button"
                  onClick={() => onOpen(row)}
                  className="boe-btn boe-btn-ghost"
                  style={{ minHeight: '40px', padding: '6px 14px', fontSize: '12.5px' }}
                  aria-label={`View the expense of ${formatMoney(row.amount)} paid to ${row.paid_to}`}
                  data-testid="expense-view"
                >
                  View
                </button>
              )}
              {mayEdit(row) && (
                <button
                  onClick={() => onEdit(row)}
                  className="boe-btn boe-btn-ghost"
                  style={{ minHeight: '40px', padding: '6px 14px', fontSize: '12.5px' }}
                  aria-label={`Correct the expense of ${formatMoney(row.amount)} paid to ${row.paid_to}`}
                >
                  Edit
                </button>
              )}
              {mayDelete(row) && (
                <button
                  onClick={() => onDelete(row)}
                  className="boe-btn boe-btn-ghost"
                  style={{ minHeight: '40px', padding: '6px 12px', fontSize: '12.5px', color: '#B42332' }}
                  aria-label={`Delete the expense of ${formatMoney(row.amount)} paid to ${row.paid_to}`}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

// Exported for the quick-entry page's "Add Expense" affordance, so both surfaces
// say the same words.
export const ADD_EXPENSE_LABEL = 'Add Expense'
export { Plus as AddExpenseIcon }
