import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { notificationKeys, type UnreadCountShape } from '@/lib/notificationCache'
import type { NotificationCategory } from '@/lib/notifications'
import { batchedCountGet } from '@/lib/notifications/batchedCounts'
import { useDisplaySubject } from '@/hooks/queries/useDisplaySubject'
import {
  readPersistedUnreadCount,
  writePersistedUnreadCount,
} from '@/lib/notificationCountCache'

// Module-scoped unread badge counts. Query keys and endpoints are UNCHANGED —
// they come from `notificationKeys` so these queries and the mutations that
// patch/invalidate them can never drift apart. TanStack dedupes to one fetch
// per key no matter how many sidebars, bottom navs or launcher cards mount the
// same hook, which is what makes this ONE request rather than one per surface.
//
// Note the task key is ['notifications', 'count'] with no category suffix:
// that is the historic key every module sidebar has read since before
// categories existed, and notificationKeys.count('task') preserves it.
//
// `enabled` exists for a caller who is not allowed the feed: they would get a
// 403, and a badge that is never rendered should not be asking for it on every
// page load. Defaults to true, so every existing caller is unchanged.
//
// ── WHY THE COUNT IS PERSISTED ──────────────────────────────────────────────
//
// The in-memory cache dies with the tab, so a hard refresh left every badge
// with nothing to show until a round trip came back. The last good value is
// written to localStorage (count, version and timestamp — never any
// notification content; see notificationCountCache.ts) and seeded here as
// `initialData`, so the number the user last saw is on screen in the first
// render.
//
// `initialDataUpdatedAt` is the seeded value's OWN timestamp, not now. That is
// the whole trick: TanStack compares it against `staleTime`, finds the value
// older than 30s, and fires the background revalidation immediately — while
// still rendering the seeded number. Passing `initialData` without it would
// mark the query fresh and suppress the request, which is the opposite of what
// this is for. A refetch never clears `data`, so a slow or failing revalidation
// leaves the last known count on screen rather than blanking it.

export type UnreadCountState = {
  /** Undefined ONLY when nothing is known yet — no cache and no response. Render a placeholder. */
  count: number | undefined
  /** True while the first value (cached or fetched) is still unknown. */
  isPending: boolean
  isError: boolean
}

/**
 * The full state, for a caller that must tell "not known yet" from "zero".
 * The launcher card uses this; the badges use the number-returning wrappers.
 */
export function useUnreadCountState(
  category: NotificationCategory,
  enabled = true,
): UnreadCountState {
  // THE BADGE BELONGS TO THE DISPLAY SUBJECT. Outside View As that is the
  // signed-in user and this is exactly what it was; while an administrator
  // previews an employee it is that employee, because a count rendered under
  // "Viewing as Dhruv" that shows the ADMIN's own unread total is the precise
  // mixing this work exists to remove.
  //
  // The id is also the CACHE identity: it keys the persisted seed and the query
  // below, so entering and leaving View As swaps counts rather than blending
  // them, and one person's number is never persisted under another's name.
  //
  // It is NOT authorization. The request carries the id; the server decides from
  // the session whether this caller may read that employee's feed — see
  // resolveViewAsSubject in src/app/api/notifications/route.ts.
  const { subjectUserId: userId, viewMode } = useDisplaySubject()
  const seed = readPersistedUnreadCount(userId, category)

  const { data, isPending, isError } = useQuery<UnreadCountShape>({
    // Suffixed with the SUBJECT ONLY while actually previewing. Outside View As
    // this MUST be the bare notificationKeys.count(category) — the exact key
    // patchUnreadCount/setUnreadCount/reconcile in notificationMutations.ts
    // read and write on every delete and mark-read. Appending `userId`
    // unconditionally (it is never null once the actor is ready, viewMode or
    // not) put every ordinary session's badge under a key its own mutations
    // never addressed, so a successful delete's count patch silently missed
    // the real cache entry and the badge sat stale until the next 30s
    // revalidation. While previewing, the suffix still isolates the employee's
    // count from the administrator's own cached badge; no mutation ever runs
    // in that state (useNotificationMutations returns no-ops while readOnly),
    // so there is nothing there for it to miss.
    queryKey: viewMode ? [...notificationKeys.count(category), userId] : notificationKeys.count(category),
    // Waits for the id so the seed and the eventual write agree about whose
    // count this is. The request itself is authorised server-side from the
    // session, never from this value.
    enabled: enabled && !!userId,
    queryFn: async () => {
      // Asked beside the other module counts of a cold Modules page as ONE request (batchedCounts.ts);
      // anywhere else it is this one URL, fetched as it always was.
      const res = await batchedCountGet(
        `/api/notifications?count=1&category=${category}`
        + (viewMode && userId ? `&subjectUserId=${encodeURIComponent(userId)}` : ''),
      )
      // A failed count keeps the badge at its last known value rather than
      // flashing 0 — a badge is ambient decoration, and showing "nothing to
      // see" because of a network blip is worse than showing a stale number.
      if (res.status < 200 || res.status >= 300) throw new Error(`Unread count request failed (HTTP ${res.status})`)
      return res.body as unknown as UnreadCountShape
    },
    staleTime: 30 * 1000,
    ...(seed ? { initialData: { unreadCount: seed.count }, initialDataUpdatedAt: seed.at } : {}),
  })

  // Persist whatever is currently displayed. Driven by `data` rather than by
  // the fetch, so an optimistic mark-read or delete — which writes this same
  // cache entry through patchUnreadCount/setUnreadCount — is persisted too,
  // without every mutation needing to know that persistence exists.
  useEffect(() => {
    if (!userId || data === undefined) return
    writePersistedUnreadCount(userId, category, data.unreadCount)
  }, [userId, category, data])

  return { count: data?.unreadCount, isPending, isError }
}

/** Badge number. Unknown reads as 0, which is what a badge hidden at zero wants. */
function useUnreadCount(category: NotificationCategory, enabled = true): number {
  return useUnreadCountState(category, enabled).count ?? 0
}

/**
 * Task Management's unread badge count — the default for every module sidebar.
 * `enabled = false` skips the request, for a sidebar that shows its own module's count instead.
 */
export function useUnreadNotifications(enabled = true): number {
  return useUnreadCount('task', enabled)
}

/** Finance-scoped unread badge count. */
export function useUnreadFinanceNotifications(): number {
  return useUnreadCount('finance')
}

/** Orders-scoped unread badge count. */
export function useUnreadOrderNotifications(): number {
  return useUnreadCount('order')
}

/** Assets & Access-scoped unread badge count. */
export function useUnreadAssetNotifications(): number {
  return useUnreadCount('asset')
}

/**
 * Attendance & Payroll issue count — ONE number shared by both sidebars.
 *
 * The Attendance and Payroll shells call this same hook against the same query
 * key, so TanStack serves both from a single fetch and the two badges cannot
 * show different numbers. That is the point of one category rather than two.
 *
 * Admin-only server-side: a non-admin gets 403, the query throws, and the badge
 * stays at 0 — which is also why the nav entry is only rendered for an admin.
 */
export function useUnreadAttendancePayrollNotifications(enabled = true): number {
  return useUnreadCount('attendance_payroll', enabled)
}

/**
 * Review Workflow unread count. Every row in the feed is addressed to a
 * verifier, so the sidebar asks only when the viewer resolves `verify`.
 */
export function useUnreadReviewNotifications(enabled = true): number {
  return useUnreadCount('review', enabled)
}

/**
 * Inventory unread count: booking requests waiting for an approver, and the decisions on a salesperson's own
 * requests. Every row is addressed to the person reading it, so every Inventory user asks.
 */
export function useUnreadInventoryNotifications(enabled = true): number {
  return useUnreadCount('inventory', enabled)
}

/**
 * Incentives unread count: help requests waiting for a senior's answer, and what happened to a salesperson's notes. Every
 * row is addressed to the person reading it, so every Incentives user asks.
 */
export function useUnreadIncentiveNotifications(enabled = true): number {
  return useUnreadCount('incentive', enabled)
}

export function useSalesUnreadNotifications() {
  return useUnreadCount('sales', true)
}
