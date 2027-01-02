'use client'

import type { FinishWork } from '@/lib/orders/finishApprovalsApi'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useSignedInUserId } from '@/hooks/queries/usePermissionContext'
import { useDisplaySubject } from '@/hooks/queries/useDisplaySubject'
import { useUnclosedFunds } from '@/hooks/queries/useCashJourneys'
import type { ForYouAccess, ForYouItemKey } from '@/lib/modules/forYouCatalogue'
import { itemApplies } from '@/lib/modules/forYouCatalogue'
import { readFlaggedPis, type FlaggedPi } from '@/lib/orders/flaggedPis'
import { bundledRead } from '@/lib/modules/forYouBundle'
import type { Waiting as RepairWaiting } from '@/lib/repairs/repairs'
import type { WaitingAnswer, WaitingPart } from '@/lib/incentive/waiting'
import { isDashboardFunctionMissing } from '@/lib/orders/salespersonDashboard'
import { unsentDraftsQuery, type UnsentDraftRow } from '@/lib/orders/unsentDrafts'
import { dueRates, type DueRate, type RateRow } from '@/lib/pricing/rateReview'
import {
  FOR_YOU_PAYMENT_SCAN_LIMIT,
  FOR_YOU_READ_LIMIT,
  changeRequestCard,
  flaggedCard,
  incentiveApprovalsCard,
  incentiveDetailsCard,
  incentiveHelpCard,
  incentiveOfferCard,
  isOpenForOperations,
  operationsCard,
  paymentRequestCard,
  piApprovalCard,
  piDraftCard,
  ratesDueCard,
  dispatchPlanCard,
  finishCards, hiringInterviewCards, repairCards,
  type MyRoundRow,
  closeMonthCard,
  sheetOldCard,
  sentBackCard,
  verifyCardApplies,
  type ChangeRequestRow,
  type OperationsRow,
  type PaymentRequestRow,
  type PiApprovalRow,
  type SentBackRow,
  type WorkCard,
  type WorkItemKey,
} from '@/lib/modules/forYouWork'

// The records waiting on the viewer, for the For you column. One short read per
// item, each under the reader's own RLS, each running only while that item is on
// for this person: an item that is off costs no request. Not while previewing
// somebody else, like every other card in the column.

type WorkRead<T> = { rows: T[]; total: number }

type Answer = { data: unknown; count: number | null; error: { message?: string } | null }

async function read<T>(query: PromiseLike<Answer>): Promise<WorkRead<T>> {
  const { data, count, error } = await query
  if (error) throw new Error(error.message || 'Could not load this list.')
  const rows = (data ?? []) as T[]
  return { rows, total: count ?? rows.length }
}

function useWorkRead<T>(item: WorkItemKey | 'pi_revision_waiting', userId: string | null | undefined, enabled: boolean, ask: () => PromiseLike<Answer>) {
  return useQuery<WorkRead<T>>({
    queryKey: ['for-you', 'work', item, userId ?? null],
    enabled,
    queryFn: () => read<T>(ask()),
    staleTime: 30_000,
    refetchInterval: 60_000,
  })
}

const NAMES = 'submitted_by_user:users!submitted_by(full_name)'

// Longest waiting first, like the approver's dashboard. Also the number on the Order Management tile (modules/page.tsx),
// from the same cache entry, so the card and the tile cannot disagree. Clear all hides the card and never this total.
export function usePisWaitingApproval(userId: string | null | undefined, enabled: boolean) {
  return useWorkRead<PiApprovalRow>('pi_waiting_approval', userId, enabled, () => createClient()
    .from('order_submissions')
    .select(`id, client_name, bill_to_name, draft_reference, submitted_at, created_at, ${NAMES}`, { count: 'exact' })
    .eq('status', 'submitted')
    .order('submitted_at', { ascending: true })
    .limit(FOR_YOU_READ_LIMIT) as unknown as PromiseLike<Answer>)
}

// Revised PIs on running Orders waiting for an approver: the tile adds them to the PIs above. The same rule as Orders'
// "Needs your decision" (splitRevisionQueue, `pending`); once approved it waits on Operations, not on the approver. A count only.
export function useRevisedPisWaiting(userId: string | null | undefined, enabled: boolean) {
  return useWorkRead<never>('pi_revision_waiting', userId, enabled, () => createClient()
    .from('order_pi_versions')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending') as unknown as PromiseLike<Answer>)
}

export type WorkGroup = {
  item: WorkItemKey
  /** Every card read, for Clear all to filter. */
  cards: WorkCard[]
  /** Records beyond the ones read. */
  unread: number
  moreHref: string
  moreLabel: (n: number) => string
  failed: boolean
  failedLabel: string
}

export function useForYouWork(on: (key: ForYouItemKey) => boolean, access: ForYouAccess): WorkGroup[] {
  const { data: userId } = useSignedInUserId()
  const { viewMode } = useDisplaySubject()
  const wanted = (key: WorkItemKey) => !!userId && !viewMode && on(key) && itemApplies(key, access)

  // Newest first: a new request must show, whatever is still waiting. Read wider
  // than the cards shown: each is then kept only if the viewer can act on it
  // (verifyCardApplies), which needs the cash still on its way (the same read
  // as the panel's cash cards, shared by its key).
  // shortcut: pending payments beyond the scan limit are counted, never judged; raise the limit if that many ever wait.
  const unclosed = useUnclosedFunds()
  const payments = useWorkRead<PaymentRequestRow>('payment_request', userId, wanted('payment_request'), () => {
    const pending = createClient()
      .from('finance_payment_requests')
      .select(`id, client_name, amount, payment_mode, created_at, updated_at, submitted_by, ${NAMES}`, { count: 'exact' })
      .eq('status', 'pending_approval')
    return (access.decidesOwnPayments ? pending : pending.neq('submitted_by', userId!))
      .order('created_at', { ascending: false })
      .limit(FOR_YOU_PAYMENT_SCAN_LIMIT) as unknown as PromiseLike<Answer>
  })
  // Only an everyone's-cash read lists every payment on its way: any other
  // answer cannot say a cash-route payment has arrived.
  const inTransit = unclosed.data?.scope === 'all' ? new Set(unclosed.data.payments.map(p => p.paymentId)) : null
  const verifiable = (payments.data?.rows ?? []).filter(row => verifyCardApplies(row, {
    userId: userId ?? '',
    decidesOwnPayments: access.decidesOwnPayments,
    viewerIsCustodian: unclosed.data?.viewerIsCustodian ?? false,
    inTransit,
  }))

  const sentBack = useWorkRead<SentBackRow>('payment_sent_back', userId, wanted('payment_sent_back'), () => createClient()
    .from('finance_payment_requests')
    .select('id, human_payment_id, request_number, client_name, amount, clarification_requested_at, updated_at', { count: 'exact' })
    .eq('status', 'needs_clarification')
    .eq('submitted_by', userId!)
    .order('updated_at', { ascending: false })
    .limit(FOR_YOU_READ_LIMIT) as unknown as PromiseLike<Answer>)

  const piApprovals = usePisWaitingApproval(userId, wanted('pi_waiting_approval'))

  // The reader's own PI drafts not submitted yet (owner, 2026-12-08), oldest first: the same read as the Orders dashboard strip.
  const piDrafts = useWorkRead<UnsentDraftRow>('pi_draft_unsent', userId, wanted('pi_draft_unsent'), () =>
    unsentDraftsQuery(createClient(), userId!, FOR_YOU_READ_LIMIT) as unknown as PromiseLike<Answer>)

  const changes = useWorkRead<ChangeRequestRow>('order_change_request', userId, wanted('order_change_request'), () => createClient()
    .from('order_change_requests')
    .select(`
      id, order_id, order_number_snapshot, request_type, created_at,
      order:orders!order_id(client_name),
      requested_by_user:users!requested_by(full_name)
    `, { count: 'exact' })
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(FOR_YOU_READ_LIMIT) as unknown as PromiseLike<Answer>)

  const operations = useWorkRead<OperationsRow>('pi_waiting_operations', userId, wanted('pi_waiting_operations'), () => createClient()
    .from('order_operations_handoffs')
    .select(`
      id, order_id, version_number, approved_at, created_at,
      order:orders!order_id(client_name, display_number, status)
    `, { count: 'exact' })
    .eq('status', 'awaiting')
    .eq('assigned_to', userId!)
    .is('superseded_at', null)
    .order('approved_at', { ascending: true })
    .limit(FOR_YOU_READ_LIMIT) as unknown as PromiseLike<Answer>)

  // The ONE definition of who must answer a flagged PI is the database's (my_flagged_pis, 20270611000000); a
  // database without it answers nothing. Oldest first: the longest-held Order leads.
  const flagged = useWorkRead<FlaggedPi>('pi_flagged_by_operations', userId, wanted('pi_flagged_by_operations'), () => bundledRead('flagged', () => createClient()
    .rpc('my_flagged_pis'))
    .then(({ data, error }: { data: unknown; error: { code?: string; message?: string } | null }) => (isDashboardFunctionMissing(error)
      ? { data: [], count: 0, error: null }
      : { data: error ? null : readFlaggedPis(data), count: null, error })) as unknown as PromiseLike<Answer>)

  // Rates to review (phase 4): the two lists the rates page reads (Pricing view), judged here by rateReview.ts. Slow to change,
  // so read every 10 minutes, not every minute. A failed read shows as one, like the others.
  const rates = useQuery<WorkRead<DueRate>>({
    queryKey: ['for-you', 'work', 'pricing_rates_due', userId ?? null],
    enabled: wanted('pricing_rates_due'),
    queryFn: async () => {
      const s = createClient()
      const [woods, metals, parts] = await Promise.all([s.rpc('pricing_woods_list'), s.rpc('pricing_metals_list'), s.rpc('pricing_part_rates_list')])
      const error = woods.error ?? metals.error
      if (error) throw new Error(error.message || 'Could not load the rates.')
      // The chair's own rates (20270829000000): a failed read here leaves them out and keeps the wood and metal reminders. A rate
      // is named with its detail, because two share a name ("Polish, armchair").
      const partRows = ((parts.error ? [] : parts.data) ?? []) as (RateRow & { detail?: string })[]
      const rows = dueRates((woods.data ?? []) as RateRow[], (metals.data ?? []) as RateRow[], Date.now(), partRows.map(r => ({ ...r, name: r.detail ? `${r.name} (${r.detail})` : r.name })))
      return { rows, total: rows.length }
    },
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
  })

  // Hiring piece 4b: the rounds this person sits on (any signed-in person; the database returns only their own). The
  // clock is read when the answer arrives, so "within the hour" refreshes with the minute poll.
  const rounds = useQuery<{ rows: MyRoundRow[]; at: number } | null>({
    queryKey: ['for-you', 'work', 'hiring_interviews', userId ?? null],
    enabled: wanted('hiring_interviews'),
    queryFn: async () => {
      // With the rest of the For you column when they ask together (forYouBundle.ts); alone, its own read.
      const { data, error } = await bundledRead('hiring_interviews', () => createClient().rpc('my_hiring_interviews'))
      if (isDashboardFunctionMissing(error)) return null
      if (error) throw new Error(error.message || 'Could not read your interviews.')
      return { rows: (data ?? []) as MyRoundRow[], at: Date.now() }
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  })

  // The client's finish approvals (20271067000000). shortcut: its own request, move into for_you_bundle when that function is next changed.
  const finishes = useQuery<FinishWork | null>({
    queryKey: ['for-you', 'work', 'order_finishes', userId ?? null],
    enabled: wanted('order_finishes'),
    queryFn: async () => {
      const { data, error } = await createClient().rpc('order_finish_my_work')
      if (isDashboardFunctionMissing(error)) return null
      if (error) throw new Error(error.message || 'Could not read the finish approvals.')
      return data as FinishWork
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })

  // Repairs (20271098000000). shortcut: its own request, move into for_you_bundle when that function is next changed.
  const repairs = useQuery<RepairWaiting[]>({
    queryKey: ['for-you', 'work', 'repairs', userId ?? null],
    enabled: wanted('repairs'),
    queryFn: async () => {
      const { data, error } = await createClient().rpc('repair_waiting')
      if (isDashboardFunctionMissing(error)) return []
      if (error) throw new Error(error.message || 'Could not read the repairs waiting for you.')
      return data as RepairWaiting[]
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })

  // The Dispatch plan (20271027000000, reminders 20271028000000): ONE read answers its three cards. The database says
  // whether this person has a shared change they have not opened, a month to close, or a sheet over 7 days old.
  // A database without the function answers nothing.
  type PlanDue = { changed: { version: number; changedAt: string | null } | null; closeMonth: string | null; sheetAt: string | null }
  const plan = useQuery<PlanDue | null>({
    queryKey: ['for-you', 'work', 'dispatch_plan', userId ?? null],
    enabled: wanted('dispatch_plan_changed') || wanted('dispatch_plan_close_month') || wanted('dispatch_plan_sheet_old'),
    queryFn: async () => {
      const { data, error } = await bundledRead('dispatch_plan', () => createClient().rpc('dispatch_plan_for_you'))
      if (isDashboardFunctionMissing(error)) return null
      if (error) throw new Error(error.message || 'Could not read the Dispatch plan.')
      const d = data as { due?: boolean; version?: number; changedAt?: string | null; closeMonth?: string; sheetAt?: string } | null
      return {
        changed: d?.due ? { version: Number(d.version) || 0, changedAt: d.changedAt ?? null } : null,
        closeMonth: d?.closeMonth ?? null,
        sheetAt: d?.sheetAt ?? null,
      }
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })

  // The reader's own final offer, until they accept it (20271060000000). It travels in the bundle: no extra request.
  // A database without the function answers nothing.
  const offer = useQuery<{ id: string; version: number; locked_at: string } | null>({
    queryKey: ['for-you', 'work', 'incentive_offer', userId ?? null],
    enabled: wanted('incentive_offer'),
    queryFn: async () => {
      const { data, error } = await bundledRead('incentive_offer', () => createClient().rpc('incentive_offer_for_you'))
      if (isDashboardFunctionMissing(error)) return null
      if (error) throw new Error(error.message || 'Could not read your offer.')
      return (data ?? null) as { id: string; version: number; locked_at: string } | null
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })

  // Sales Incentives (piece 3c-A): ONE read for whichever of the three cards is on, through /api/incentives/waiting (the
  // engine runs on the server, so the rule table never reaches the browser). The key starts with 'incentive' on purpose:
  // the module's own saves invalidate ['incentive'], so a card clears as soon as the thing it names is dealt with.
  const incentiveItem: Record<WaitingPart, WorkItemKey> = {
    details: 'incentive_details_needed', approvals: 'incentive_approvals_waiting', help: 'incentive_help_asked',
  }
  const incentiveParts = (Object.keys(incentiveItem) as WaitingPart[]).filter(part => wanted(incentiveItem[part]))
  const incentives = useQuery<WaitingAnswer>({
    queryKey: ['incentive', 'for-you', userId ?? null, incentiveParts.join(',')],
    enabled: incentiveParts.length > 0,
    queryFn: async () => {
      const res = await fetch(`/api/incentives/waiting?parts=${incentiveParts.join(',')}`, { cache: 'no-store' })
      if (!res.ok) throw new Error('Could not load your incentive items.')
      return (await res.json()) as WaitingAnswer
    },
    staleTime: 60_000,
    refetchInterval: 2 * 60_000,
  })
  const incentive = (part: WaitingPart) => {
    const answer = incentives.data?.[part]
    return { waiting: answer?.ok ? answer.waiting : null, failed: incentives.isError || (!!answer && !answer.ok) }
  }
  const inDetails = incentive('details')
  const inApprovals = incentive('approvals')
  const inHelp = incentive('help')

  const unread = (read: WorkRead<unknown> | undefined) => Math.max(0, (read?.total ?? 0) - (read?.rows.length ?? 0))

  const groups: WorkGroup[] = [
    {
      item: 'payment_request',
      cards: verifiable.map(paymentRequestCard),
      unread: unread(payments.data),
      moreHref: '/finance?tab=pending',
      moreLabel: n => `${n} more payment ${n === 1 ? 'request' : 'requests'} →`,
      // A failed cash read hides every cash-route payment, so it says so too.
      failed: payments.isError || unclosed.isError,
      failedLabel: 'Payment requests',
    },
    {
      item: 'payment_sent_back',
      cards: (sentBack.data?.rows ?? []).map(sentBackCard),
      unread: unread(sentBack.data),
      moreHref: '/finance?tab=clarification',
      moreLabel: n => `${n} more sent back →`,
      failed: sentBack.isError,
      failedLabel: 'Payments sent back to you',
    },
    {
      item: 'pi_waiting_approval',
      cards: (piApprovals.data?.rows ?? []).map(piApprovalCard),
      unread: unread(piApprovals.data),
      moreHref: '/orders',
      moreLabel: n => `${n} more ${n === 1 ? 'PI' : 'PIs'} waiting →`,
      failed: piApprovals.isError,
      failedLabel: 'PIs waiting for approval',
    },
    {
      item: 'pi_draft_unsent',
      cards: (piDrafts.data?.rows ?? []).map(r => piDraftCard(r)),
      unread: unread(piDrafts.data),
      moreHref: '/orders/drafts',
      moreLabel: n => `${n} more ${n === 1 ? 'draft' : 'drafts'} to finish →`,
      failed: piDrafts.isError,
      failedLabel: 'PI drafts to finish',
    },
    {
      item: 'pi_flagged_by_operations',
      // Only what waits on this reader; an approver's watch rows (Sales holds them) are on the Orders dashboard.
      cards: (flagged.data?.rows ?? []).filter(r => r.mine).map(flaggedCard),
      unread: 0,
      moreHref: '/orders',
      moreLabel: n => `${n} more flagged →`,
      failed: flagged.isError,
      failedLabel: 'PIs flagged by Operations',
    },
    {
      item: 'order_change_request',
      cards: (changes.data?.rows ?? []).map(changeRequestCard),
      unread: unread(changes.data),
      moreHref: '/orders',
      moreLabel: n => `${n} more ${n === 1 ? 'request' : 'requests'} →`,
      failed: changes.isError,
      failedLabel: 'Order change requests',
    },
    {
      item: 'pi_waiting_operations',
      cards: (operations.data?.rows ?? []).filter(isOpenForOperations).map(operationsCard),
      unread: unread(operations.data),
      moreHref: '/orders',
      moreLabel: n => `${n} more waiting →`,
      failed: operations.isError,
      failedLabel: 'PIs waiting for Operations',
    },
    {
      item: 'order_finishes',
      cards: finishes.data ? finishCards(finishes.data) : [],
      unread: 0,
      moreHref: '/orders/all',
      moreLabel: n => `${n} more orders →`,
      failed: finishes.isError,
      failedLabel: 'Fabric and finish approvals',
    },
    {
      item: 'repairs',
      cards: repairCards(repairs.data ?? []),
      unread: 0,
      moreHref: '/repairs?tab=mine',
      moreLabel: n => `${n} more repairs →`,
      failed: repairs.isError,
      failedLabel: 'Repairs waiting for you',
    },
    {
      item: 'hiring_interviews',
      cards: hiringInterviewCards(rounds.data?.rows ?? [], rounds.data?.at ?? 0),
      unread: 0,
      moreHref: '/my-interviews',
      moreLabel: () => 'My Interviews →',
      failed: rounds.isError,
      failedLabel: 'Interviews you take',
    },
    {
      item: 'dispatch_plan_changed',
      cards: dispatchPlanCard(plan.data?.changed ?? null),
      unread: 0,
      moreHref: '/orders/dispatch-plan',
      moreLabel: () => 'Open the plan →',
      failed: plan.isError,
      failedLabel: 'Dispatch plan changed',
    },
    {
      item: 'dispatch_plan_close_month',
      cards: closeMonthCard(plan.data?.closeMonth ?? null),
      unread: 0,
      moreHref: '/orders/dispatch-plan',
      moreLabel: () => 'Open Track →',
      failed: plan.isError,
      failedLabel: 'Close the month',
    },
    {
      item: 'dispatch_plan_sheet_old',
      cards: sheetOldCard(plan.data?.sheetAt ?? null),
      unread: 0,
      moreHref: '/orders/dispatch-plan',
      moreLabel: () => 'Upload sheet →',
      failed: plan.isError,
      failedLabel: 'Upload the pending sheet',
    },
    {
      item: 'pricing_rates_due',
      cards: ratesDueCard(rates.data?.rows ?? []),
      unread: 0,
      moreHref: '/pricing/woods',
      moreLabel: () => 'Review rates →',
      failed: rates.isError,
      failedLabel: 'Rates to review',
    },
    {
      item: 'incentive_offer',
      cards: incentiveOfferCard(offer.data ?? null),
      unread: 0,
      moreHref: '/my-offer',
      moreLabel: () => 'Open your offer →',
      failed: offer.isError,
      failedLabel: 'Offer to accept',
    },
    {
      item: 'incentive_details_needed',
      cards: inDetails.waiting ? incentiveDetailsCard(inDetails.waiting) : [],
      unread: 0,
      moreHref: '/my-incentive',
      moreLabel: () => 'Open My Incentive →',
      failed: inDetails.failed,
      failedLabel: 'Incentive details needed',
    },
    {
      item: 'incentive_help_asked',
      cards: inHelp.waiting ? incentiveHelpCard(inHelp.waiting) : [],
      unread: 0,
      moreHref: '/my-incentive/help',
      moreLabel: () => 'Open Help requests →',
      failed: inHelp.failed,
      failedLabel: 'Senior help to confirm',
    },
    {
      item: 'incentive_approvals_waiting',
      cards: inApprovals.waiting ? incentiveApprovalsCard(inApprovals.waiting) : [],
      unread: 0,
      moreHref: '/my-incentive/approvals',
      moreLabel: () => 'Open Approvals →',
      failed: inApprovals.failed,
      failedLabel: 'Incentive notes waiting',
    },
  ]

  // A list left over from when the item was on is not shown.
  return groups.filter(group => wanted(group.item))
}
