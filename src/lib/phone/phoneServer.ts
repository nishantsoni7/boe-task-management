// The phone screens' data: one function per screen, called by /api/phone/[screen].
//
// WHO SEES WHAT IS NOT DECIDED HERE. Tasks, payments, expenses, orders, announcements and cash are read AS THE
// SIGNED-IN PERSON (`user`, their own token), so the database applies the same rules as the desktop pages.
// Attendance runs on the service role like every attendance route: the team's day is for an administrator, and
// anybody else is only ever asked about by their own id.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Caller } from '@/lib/security/attendancePayrollApiAuth'
import { getEffectivePermissionsForUser } from '@/lib/permissions/resolver'
import { canAccessManagementModule } from '@/lib/permissions/moduleVisibility'
import { deriveFinanceCapabilities } from '@/lib/permissions/finance'
import { mayOpenPage } from '@/lib/permissions/sections'
import type { EffectivePermission } from '@/lib/permissions/types'
import { participatesInPayroll } from '@/lib/payroll/participation'
import { listRequests, readRequestForReview } from '@/lib/attendance/requestHandlers'
import { REQUEST_STATUS_LABEL } from '@/lib/attendance/requests'
import { askWords, clock12, isOverdue as requestOverdue, noticeLabel, weekdayDate, whenWords } from '@/lib/attendance/requestWords'
import { workingDaysBefore } from '@/lib/attendance/monthCalendar'
import { readMachineDay, isMachineDayParam, type MachineDayEntry, type MachineDayStatus, type MachineDayView } from '@/lib/minop/machineDayView'
import { buildMyTaskBuckets } from '@/lib/tasks/myTaskTabs'
import { OPEN_HANDOVER_STATUSES, handoverRole, readHandovers } from '@/lib/finance/handover'
import { parseDashboardSummary, dueLine, type ScheduleRow } from '@/lib/orders/orderDashboardSummary'
import type { MyAnnouncement } from '@/lib/announcements'
import { istMinutesOfDay, istMonthStart, istToday } from '@/lib/istDate'
import { fetchAllRows, unwrapPagedRows } from '@/lib/supabasePaging'
import { formatINR } from '@/lib/currency'
import type { Task } from '@/lib/types'
import type { QueueRow, Shift } from '@/components/attendanceRequests/RequestReviewDrawer'
import type {
  PhoneAttendance, PhoneAttendanceScreen, PhoneGroup, PhoneHome, PhoneMe, PhoneMoney, PhoneOrders, PhoneRequest, PhoneRow, PhoneScreen, PhoneTasks, PhoneTone,
} from './types'

const LIST_LIMIT = 50

export class PhoneRefusal extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

/** A client that reads as the signed-in person: every row is decided by the database for them. */
export function clientForToken(token: string): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

// ─── Who is asking ───────────────────────────────────────────────────────────

type Access = { me: PhoneMe; finance: ReturnType<typeof deriveFinanceCapabilities> }

async function readAccess(caller: Caller, user: SupabaseClient): Promise<Access> {
  const [permissions, profile] = await Promise.all([
    getEffectivePermissionsForUser(user, caller.id).catch(() => new Map<string, EffectivePermission[]>()),
    caller.svc.from('users').select('full_name, payroll_active, is_deleted').eq('id', caller.id).maybeSingle(),
  ])
  const held = (key: string) => permissions.get(key) ?? []
  const opens = (moduleKey: string) =>
    canAccessManagementModule({ role: caller.role, moduleKey, isModuleActive: true, permissions: held(moduleKey) })
  const finance = deriveFinanceCapabilities(caller.role, held('finance'))
  return {
    finance,
    me: {
      id: caller.id,
      firstName: String(profile.data?.full_name ?? '').trim().split(' ')[0],
      isAdmin: caller.isAdmin,
      operations: held('task_management').some(p => p.actionKey === 'use_operations_screen' && p.allowed),
      tabs: {
        attendance: caller.isAdmin || (!!profile.data && participatesInPayroll(profile.data)),
        tasks: opens('task_management'),
        money: opens('finance') && (finance.canUsePayments || finance.canUseExpenses),
        orders: opens('orders') && mayOpenPage('orders', '/orders', caller.role, held('orders')),
      },
    },
  }
}

// ─── Attendance ──────────────────────────────────────────────────────────────

const clock = (at: string | null) => (at ? clock12(istMinutesOfDay(at)) : null)

const DAY_TAG: Partial<Record<MachineDayStatus, [string, PhoneTone]>> = {
  in_office: ['In office', 'good'],
  left: ['Left', 'plain'],
  no_punch_yet: ['No punch yet', 'bad'],
  no_punch: ['No punch', 'bad'],
  cant_tell: ['Can’t tell yet', 'plain'],
  on_leave: ['On leave', 'plain'],
  morning_missing: ['Morning punch missing', 'warn'],
  evening_missing: ['Evening punch missing', 'warn'],
  no_machine_id: ['No Machine ID', 'warn'],
}

/** "Yesterday 9:58 am to 6:32 pm", so an absence today reads against the working day before. */
function dayBeforeWords(entry: MachineDayEntry | undefined, day: string): string | undefined {
  if (!entry) return undefined
  const [from, to] = [clock(entry.checkInAt), clock(entry.checkOutAt)]
  if (from) return `${weekdayDate(day)}: ${from}${to ? ` to ${to}` : ''}`
  if (entry.status === 'on_leave') return `${weekdayDate(day)}: on leave`
  return entry.status === 'no_punch' ? `${weekdayDate(day)}: no punch` : undefined
}

export function attendanceGroups(view: Pick<MachineDayView, 'entries'>, before: Pick<MachineDayView, 'entries' | 'date'> | null): PhoneGroup[] {
  const last = new Map((before?.entries ?? []).map(e => [e.userId, e]))
  const row = (e: MachineDayEntry): PhoneRow => {
    const [from, to] = [clock(e.checkInAt), clock(e.checkOutAt)]
    const [tag, tone] = DAY_TAG[e.status] ?? []
    const times = [from && `In ${from}`, to && `Out ${to}`].filter(Boolean).join(' · ')
    return { id: e.userId, title: e.name, sub: times || (before ? dayBeforeWords(last.get(e.userId), before.date) : undefined), tag, tone }
  }
  const of = (test: (e: MachineDayEntry) => boolean) => view.entries.filter(test)
  const late = of(e => (e.lateMinutes ?? 0) > 0)
  const check = of(e => e.group === 'needs_look')
  const group = (key: string, label: string, entries: MachineDayEntry[], tone: PhoneTone, empty: string): PhoneGroup =>
    ({ key, label, count: entries.length, tone: entries.length ? tone : 'plain', rows: entries.map(row), empty })
  return [
    group('no_punch', 'Not come', of(e => e.group === 'no_punch'), 'bad', 'Everybody expected has punched in.'),
    group('came', 'Came', of(e => e.group === 'in_office' || e.group === 'left'), 'good', 'Nobody has punched in yet.'),
    {
      ...group('late', 'Late', late, 'warn', 'Nobody came late.'),
      rows: late.map(e => ({ ...row(e), tag: `${e.lateMinutes} min late`, tone: 'warn' as const })),
    },
    group('on_leave', 'On leave', of(e => e.group === 'on_leave'), 'plain', 'Nobody is on leave.'),
    // Only when there is something to look at: a punch missing, or a person with no Machine ID.
    ...(check.length ? [group('check', 'Check', check, 'warn', '')] : []),
  ]
}

function dayNote(view: MachineDayView): string | null {
  if (view.entries.length > 0 && view.entries.every(e => e.status === 'day_off')) return 'This is a day off.'
  if (view.date === view.today && view.health.state === 'stopped') return 'The attendance machine is not sending, so nobody can be called absent.'
  return null
}

export function requestRow(r: QueueRow, today: string): PhoneRow {
  const ask = askWords(r, today)
  return {
    id: r.id,
    title: `${(r.employee?.full_name ?? 'Employee').split(' ')[0]} ${ask[0].toLowerCase()}${ask.slice(1)}`,
    sub: `${whenWords(r, today)}${requestOverdue(r, today) ? ' · day passed, not decided' : ''}`,
    tag: noticeLabel(r.informed_before_shift),
    tone: r.informed_before_shift ? 'good' : 'bad',
    href: `/phone/request?request=${r.id}`,
  }
}

const REQUEST_TONE: Record<QueueRow['status'], PhoneTone> = { pending: 'warn', approved: 'good', rejected: 'bad', cancelled: 'plain' }

async function readRequests(caller: Caller, scope: 'queue' | null): Promise<QueueRow[]> {
  const res = await listRequests(caller, scope, scope ? 'pending' : null)
  if (res.status !== 200) throw new Error(String(res.body.error))
  return (res.body.requests ?? []) as QueueRow[]
}

async function readTeamDay(caller: Caller, date: string, withDayBefore: boolean) {
  const day = workingDaysBefore(date, 1)[0]
  const [view, before, requests] = await Promise.all([
    readMachineDay(caller.svc, date),
    withDayBefore && isMachineDayParam(day, istToday()) ? readMachineDay(caller.svc, day).catch(() => null) : null,
    readRequests(caller, 'queue'),
  ])
  return {
    kind: 'team' as const,
    date: view.date, today: view.today, earliest: view.earliest,
    note: dayNote(view),
    groups: attendanceGroups(view, before),
    // An administrator never decides their own, so it is not waiting for them.
    requests: requests.filter(r => r.employee_id !== caller.id).map(r => requestRow(r, view.today)),
  }
}

async function readAttendance(caller: Caller, date: string | null): Promise<PhoneAttendance> {
  const today = istToday()
  if (caller.isAdmin) {
    if (date !== null && !isMachineDayParam(date, today)) throw new PhoneRefusal(400, 'Pick a day the machine covers.')
    return readTeamDay(caller, date ?? today, true)
  }
  const own = await readRequests(caller, null)
  return {
    kind: 'own',
    requests: own.slice(0, 20).map(r => ({
      id: r.id, title: askWords(r, today), sub: whenWords(r, today),
      tag: REQUEST_STATUS_LABEL[r.status], tone: REQUEST_TONE[r.status], href: '/my-attendance',
    })),
  }
}

// ─── Tasks ───────────────────────────────────────────────────────────────────

const TASK_COLUMNS = 'id, title, status, is_urgent, due_date, acknowledged_at, created_at, last_update_at, waiting_on_type, assigned_to, created_by, delegated_by'

function taskRow(t: Task, today: string): PhoneRow {
  const due = t.due_date?.slice(0, 10)
  const [tag, tone]: [string, PhoneTone] = !due ? ['No date', 'plain'] : due < today ? ['Overdue', 'bad'] : due === today ? ['Today', 'warn'] : [weekdayDate(due), 'plain']
  return { id: t.id, title: t.title, sub: due && due < today ? `Was due ${weekdayDate(due)}` : undefined, tag, tone, href: `/tasks/${t.id}` }
}

// The same two reads as My Tasks (useMyTasks) and Assigned By Me (useAssignedByMe).
async function readMyTasks(user: SupabaseClient, id: string): Promise<Task[]> {
  const { data, error } = await user.from('tasks').select(TASK_COLUMNS)
    .eq('assigned_to', id).neq('status', 'cancelled').neq('status', 'completed').neq('task_type', 'quotation_request')
    .order('due_date', { ascending: true, nullsFirst: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as Task[]
}

export function taskGroups(mine: Task[], given: Task[], today: string, nowMs: number): PhoneGroup[] {
  const buckets = buildMyTaskBuckets(mine, { todayStr: today, nowMs })
  const overdue = buckets.overdue_actionable
  const now = buckets.today_actionable
  const taken = new Set([...overdue, ...now].map(t => t.id))
  const later = mine.filter(t => !taken.has(t.id))
  const group = (key: string, label: string, tasks: Task[], tone: PhoneTone, empty: string): PhoneGroup =>
    ({ key, label, count: tasks.length, tone: tasks.length ? tone : 'plain', rows: tasks.slice(0, LIST_LIMIT).map(t => taskRow(t, today)), empty })
  return [
    group('overdue', 'Overdue', overdue, 'bad', 'Nothing is overdue.'),
    group('today', 'Today', now, 'warn', 'Nothing is due today.'),
    group('later', 'Other', later, 'plain', 'No other open tasks.'),
    group('given', 'With others', given, 'plain', 'You have no open tasks with other people.'),
  ]
}

async function readTasks(user: SupabaseClient, id: string): Promise<PhoneGroup[]> {
  const [mine, given] = await Promise.all([
    readMyTasks(user, id),
    user.from('tasks').select(TASK_COLUMNS).eq('created_by', id).not('assigned_to', 'is', null).neq('assigned_to', id)
      .neq('status', 'completed').neq('status', 'cancelled').order('due_date', { ascending: true, nullsFirst: false }),
  ])
  if (given.error) throw new Error(given.error.message)
  return taskGroups(mine, (given.data ?? []) as unknown as Task[], istToday(), Date.now())
}

// ─── Money ───────────────────────────────────────────────────────────────────

type PaymentRow = { id: string; client_name: string | null; amount: number | string; order_number: string | null; payment_mode: string | null; created_at: string }

async function readPayments(user: SupabaseClient, canApprove: boolean): Promise<PhoneMoney['payments']> {
  const { data, count, error } = await user.from('finance_payment_requests')
    .select('id, client_name, amount, order_number, payment_mode, created_at', { count: 'exact' })
    .eq('status', 'pending_approval').order('created_at', { ascending: true }).order('id').limit(LIST_LIMIT)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as PaymentRow[]
  return {
    title: canApprove ? 'Payments to confirm' : 'Payments waiting for approval',
    count: count ?? rows.length,
    rows: rows.map(p => ({
      id: p.id, title: p.client_name || 'No client name',
      sub: [p.order_number && `Order ${p.order_number}`, `sent ${weekdayDate(istToday(new Date(p.created_at)))}`].filter(Boolean).join(' · '),
      amount: formatINR(Number(p.amount)), href: `/finance?tab=all&request=${p.id}`,
    })),
  }
}

type ExpenseRow = {
  id: string; expense_date: string; amount: number | string; paid_to: string | null; paid_from: string | null
  category: { name: string } | null; bills: { id: string }[] | null
}

/** Exact to the paisa: summed as whole paise, never as fractions of a rupee. */
export const sumRupees = (rows: { amount: number | string }[]) => rows.reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0) / 100

async function readExpenses(user: SupabaseClient): Promise<PhoneMoney['expenses']> {
  const today = istToday()
  const rows = unwrapPagedRows('phone expenses', await fetchAllRows<ExpenseRow>((from, to) => user.from('expenses')
    .select('id, expense_date, amount, paid_to, paid_from, category:expense_categories(name), bills:expense_bill_attachments(id)')
    .is('deleted_at', null).is('bills.removed_at', null).gte('expense_date', istMonthStart(today)).lte('expense_date', today)
    .order('expense_date', { ascending: false }).order('id', { ascending: false }).range(from, to) as never))
  return {
    month: formatINR(sumRupees(rows)),
    today: formatINR(sumRupees(rows.filter(r => r.expense_date === today))),
    company: formatINR(sumRupees(rows.filter(r => r.paid_from === 'company'))),
    personal: formatINR(sumRupees(rows.filter(r => r.paid_from === 'personal'))),
    rows: rows.slice(0, 10).map(r => ({
      id: r.id, title: r.paid_to || r.category?.name || 'Expense',
      sub: [r.expense_date === today ? 'Today' : weekdayDate(r.expense_date), r.category?.name, r.bills?.length ? 'bill added' : 'bill missing'].filter(Boolean).join(' · '),
      amount: formatINR(Number(r.amount)),
    })),
  }
}

// ─── Orders ──────────────────────────────────────────────────────────────────

export function orderGroups(raw: unknown): PhoneGroup[] {
  const parsed = parseDashboardSummary(raw)
  if (!parsed.ok || !parsed.summary.overview) throw new Error('The orders could not be read.')
  const ov = parsed.summary.overview
  const row = (tone: PhoneTone) => (r: ScheduleRow): PhoneRow => ({
    id: r.orderId, title: r.clientName ? `${r.displayNumber} · ${r.clientName}` : r.displayNumber,
    sub: [r.dueDate && `Due ${weekdayDate(r.dueDate)}`, r.salesperson].filter(Boolean).join(' · ') || undefined,
    tag: dueLine(r), tone, href: `/orders/${r.orderId}`,
  })
  return [
    { key: 'late', label: 'Late', count: ov.delayed.orders, tone: ov.delayed.orders ? 'bad' : 'plain', rows: ov.delayedList.map(row('bad')), empty: 'No running order is late.' },
    { key: 'soon', label: 'Due in 7 days', count: ov.dueSoon.orders, tone: ov.dueSoon.orders ? 'warn' : 'plain', rows: ov.dueSoonList.map(row('warn')), empty: 'Nothing is due in the next 7 days.' },
    { key: 'ready', label: 'Production ready', count: ov.aligned.orders, tone: 'plain', rows: ov.alignedList.map(row('plain')), empty: 'No order is ready for production yet.' },
    { key: 'running', label: 'All running', count: ov.running.orders, tone: 'plain', rows: [], empty: 'Open the full list to see every running order.' },
  ]
}

async function readOrders(user: SupabaseClient): Promise<PhoneGroup[]> {
  const { data, error } = await user.rpc('orders_dashboard_summary')
  if (error) throw new Error(error.message)
  return orderGroups(data)
}

// ─── Home ────────────────────────────────────────────────────────────────────

async function readHome(caller: Caller, user: SupabaseClient, access: Access): Promise<PhoneHome> {
  const { me, finance } = access
  const failed: string[] = []
  // One part failing must not blank the rest, and is said by name.
  const part = async <T>(name: string, wanted: boolean, read: () => Promise<T>): Promise<T | null> => {
    if (!wanted) return null
    try { return await read() } catch (error) {
      console.error(`[phone/home] ${name}:`, error instanceof Error ? error.message : 'unknown error')
      failed.push(name)
      return null
    }
  }
  const [attendance, payments, tasks, news, cash] = await Promise.all([
    part('Attendance', caller.isAdmin, () => readTeamDay(caller, istToday(), false)),
    part('Payments', me.tabs.money && finance.canApprovePayment, () => readPayments(user, true)),
    part('Tasks', me.tabs.tasks, async () => {
      const [overdue, today] = taskGroups(await readMyTasks(user, caller.id), [], istToday(), Date.now())
      return [...overdue.rows, ...today.rows].slice(0, 5)
    }),
    part('Announcements', true, async () => {
      const { data, error } = await user.rpc('my_announcements')
      if (error) throw new Error(error.message)
      return ((data ?? []) as MyAnnouncement[]).find(a => !a.read_at) ?? null
    }),
    part('Cash handed to you', true, async () => {
      const { data, error } = await user.rpc('finance_handover_list', { p_statuses: [...OPEN_HANDOVER_STATUSES], p_only_mine: true, p_limit: 20, p_offset: 0, p_id: null })
      if (error) throw new Error(error.message)
      return readHandovers(data).filter(h => handoverRole(h, caller.id) === 'recipient' && h.canAccept)
    }),
  ])

  const waiting: PhoneRow[] = [
    ...(news ? [{ id: news.id, title: news.title, sub: 'Announcement', tag: 'New', tone: 'warn' as const, href: `/announcements/${news.id}` }] : []),
    ...(cash ?? []).map(h => ({ id: h.id, title: `${h.giverName} handed you cash`, sub: 'Accept it when you have it', amount: formatINR(h.totalAmount), href: `/handover/${h.id}` })),
    ...(attendance?.requests ?? []),
    ...(payments && payments.count > 0
      ? [{ id: 'payments', title: `${payments.count} ${payments.count === 1 ? 'payment' : 'payments'} to confirm`, sub: 'Finance', href: '/phone/money' }]
      : []),
  ]
  return { me, attendance, waiting, tasks: tasks ?? [], failed }
}

// ─── The door ────────────────────────────────────────────────────────────────

export async function readPhoneScreen(
  screen: PhoneScreen, caller: Caller, user: SupabaseClient, params: { date: string | null; request: string | null },
): Promise<PhoneHome | PhoneAttendanceScreen | PhoneTasks | PhoneMoney | PhoneOrders | PhoneRequest> {
  // Attendance needs nothing from the permissions read, so the two run together.
  if (screen === 'attendance') {
    const [{ me }, attendance] = await Promise.all([readAccess(caller, user), readAttendance(caller, params.date)])
    return { me, attendance }
  }
  if (screen === 'request') {
    const [{ me }, res] = await Promise.all([readAccess(caller, user), readRequestForReview(caller, params.request ?? '')])
    if (res.status !== 200) throw new PhoneRefusal(res.status, String(res.body.error))
    return { me, ...(res.body as unknown as { request: QueueRow; shift: Shift | null; own: boolean; workPending: string | null; month: PhoneRequest['month'] }) }
  }

  const access = await readAccess(caller, user)
  const { me, finance } = access
  if (screen === 'home') return readHome(caller, user, access)
  if (!me.tabs[screen]) throw new PhoneRefusal(403, 'This is not enabled for your account.')
  if (screen === 'tasks') return { me, groups: await readTasks(user, caller.id) }
  if (screen === 'orders') return { me, groups: await readOrders(user) }
  const [expenses, payments] = await Promise.all([
    finance.canUseExpenses ? readExpenses(user) : null,
    finance.canUsePayments ? readPayments(user, finance.canApprovePayment) : null,
  ])
  return { me, canAddExpense: finance.canAddExpense, expenses, payments }
}
