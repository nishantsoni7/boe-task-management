// A SAVED COPY OF SELECTED SCREENS, SO A REVISIT PAINTS AT ONCE (2026-11-15, page speed, persisted cache phase A).
//
// The shared query cache dies with the tab, so every visit started empty and waited for the database. This keeps
// a copy of a SHORT, NAMED list of query results on the device and puts it back at the next visit, where it is
// shown immediately and then refreshed in the background (a restored entry is old, so every screen that uses it
// asks again at once). Owner decisions (15 Nov): the launcher and own profile, task lists, Orders and PI lists, Sales
// leads and quotations MAY be kept (phase A: the launcher, the profile and task lists; phase B: Sales leads and the quotations list); Finance, Payroll,
// Attendance and salary data NEVER.
//
// THE RULES THIS FILE ENFORCES
//  - ONE PERSON'S COPY AT A TIME. The saved copy names its owner; it is restored only for that person, and is
//    wiped on sign-out, when somebody else signs in, when it is older than 12 hours, or when it cannot be read.
//  - AN ALLOWLIST, NOT A BLOCKLIST. Only the query families named in ALLOWED_FAMILIES are ever saved, and only when
//    the key carries the owner's id. A family added later is NOT saved until somebody adds it here on purpose.
//    FORBIDDEN_WORDS is a second wall: a key that mentions money, pay, attendance or punches is refused even if a
//    careless edit put its family on the list.
//  - DISPLAY ONLY. A restored result is old on purpose (its timestamp is when it was fetched), so nothing that
//    decides access may trust it: usePermissionContext reports `ready` only for an answer fetched in THIS page
//    session and keeps `displayReady` for painting.
//  - NEVER A FAILURE. Every storage call is guarded; a full disk, a private window or a corrupt value just means no
//    saved copy. A kill switch (localStorage 'boe-qcache-off' = '1') turns the whole thing off without a deploy.

import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from '@tanstack/react-query'

// 2 (2026-11-17): copies saved under 1 hold Sets as {} (My Tasks crashed on the pinned list); they are deleted, never read.
export const PERSIST_VERSION = 2
export const PERSIST_KEY = `boe-qcache:v${PERSIST_VERSION}`
const OLD_PERSIST_KEYS = ['boe-qcache:v1'] as const
export const PERSIST_KILL_SWITCH_KEY = 'boe-qcache-off'
export const PERSIST_MAX_AGE_MS = 12 * 60 * 60 * 1000
export const PERSIST_MAX_BYTES = 1_500_000
export const PERSIST_THROTTLE_MS = 2_000

/**
 * The first element of a query key, for each family that may be saved. Phase A: the launcher and the profile
 * (permission-context holds the person's own modules and role; profile their name and team; app-modules-visibility
 * and module-order the card list), and the person's own task lists.
 */
export const ALLOWED_FAMILIES: ReadonlySet<string> = new Set([
  'permission-context',
  'profile',
  'app-modules-visibility',
  'module-order',
  'task-order',
  'top-tasks',
  'tasks',
])

/** A second wall: a key that mentions any of these is never saved, whatever family it claims to be. */
export const FORBIDDEN_WORDS = /finance|payroll|attendance|salary|payment|credit|punch|bank|expense|reimburs|payslip|wage/i

/** The tasks family also holds completed-task archives with filters; phase A saves only the person's open list. */
const isOwnOpenTaskList = (key: readonly unknown[]) => key[0] !== 'tasks' || (key[1] === 'assigned-to' && key.length === 3)

/**
 * Phase B (Sales). These keys carry no person's id, so the "owner's id in the key" rule cannot apply. They are safe for
 * the same reason everything here is: the saved copy names ONE owner, is restored only for that owner, and the in-memory
 * cache is cleared whenever the signed-in person changes (Providers.tsx), so nothing in it was ever fetched as somebody
 * else. Listed by hand: Sales leads' list, people, board and My Day; the quotations list. NOT the held WhatsApp chats,
 * a single lead's detail or phone check, the team figures, or the quotation access answer (that one decides who may edit).
 * A list saved with a search typed is skipped: a number someone looked up is not worth keeping.
 */
const SALES_PARTS: ReadonlySet<string> = new Set(['list', 'people', 'board', 'my-day'])
function isSalesOrQuotationKey(key: readonly unknown[]): boolean {
  if (key[0] === 'sales-leads') return typeof key[1] === 'string' && SALES_PARTS.has(key[1]) && (key[1] !== 'list' || key[key.length - 1] === '')
  // Phase C: the PI Drafts list (src/app/orders/drafts/page.tsx, PI_DRAFTS_KEY), and the Draft Orders (ClickUp) list
  // (2026-12-16, DRAFT_LIST_KEY in src/app/orders/clickup/callDrafts.ts). The list only, never one order.
  if (key[0] === 'orders') return (key[1] === 'pi-drafts-list' || key[1] === 'clickup-list') && key.length === 2
  return key[0] === 'quotations' && key[1] === 'list'
}

export function isPersistableKey(key: readonly unknown[], userId: string): boolean {
  if (typeof key[0] !== 'string') return false
  const salesLike = isSalesOrQuotationKey(key)
  if (!salesLike) {
    if (!ALLOWED_FAMILIES.has(key[0])) return false
    if (!key.includes(userId)) return false
    if (!isOwnOpenTaskList(key)) return false
  }
  let text: string
  try { text = JSON.stringify(key) } catch { return false }
  return !FORBIDDEN_WORDS.test(text)
}

// ── Storage, guarded ─────────────────────────────────────────────────────────

export type PersistStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function deviceStorage(): PersistStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

export function persistEnabled(storage: PersistStorage | null): storage is PersistStorage {
  if (!storage) return false
  try { return storage.getItem(PERSIST_KILL_SWITCH_KEY) !== '1' } catch { return false }
}

// A Map (the permission context holds one) and a Set (My Tasks' pinned ids, useTopTasks) are not JSON; each travels as
// a tagged list and comes back as itself.
const MAP_TAG = '$map'
const SET_TAG = '$set'
const replacer = (_k: string, v: unknown) =>
  (v instanceof Map ? { [MAP_TAG]: [...v.entries()] } : v instanceof Set ? { [SET_TAG]: [...v] } : v)
const reviver = (_k: string, v: unknown) => {
  if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 1) {
    if (MAP_TAG in (v as object)) return new Map((v as Record<string, [unknown, unknown][]>)[MAP_TAG])
    if (SET_TAG in (v as object)) return new Set((v as Record<string, unknown[]>)[SET_TAG])
  }
  return v
}

/**
 * Whether a result comes back from the saved copy exactly as it went in: plain objects, arrays, strings, finite numbers,
 * booleans, null, and the tagged Map and Set. Anything else (a Date, a class instance, a function, NaN, an undefined in a
 * list) would come back in another shape and could crash its screen, so that result is simply not saved.
 */
export function survivesSaving(v: unknown, depth = 0): boolean {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true
  if (typeof v === 'number') return Number.isFinite(v)
  if (typeof v !== 'object' || depth > 40) return false
  if (Array.isArray(v)) return v.every(x => survivesSaving(x, depth + 1))
  if (v instanceof Map) return [...v].every(([k, x]) => survivesSaving(k, depth + 1) && survivesSaving(x, depth + 1))
  if (v instanceof Set) return [...v].every(x => survivesSaving(x, depth + 1))
  const proto = Object.getPrototypeOf(v)
  if (proto !== Object.prototype && proto !== null) return false
  // An undefined property is dropped by JSON and reads as undefined again: the same.
  return Object.values(v).every(x => x === undefined || survivesSaving(x, depth + 1))
}

type Saved = { v: number; owner: string; savedAt: number; state: DehydratedState }

export function wipePersistedCache(storage: PersistStorage | null): void {
  if (!storage) return
  for (const key of [PERSIST_KEY, ...OLD_PERSIST_KEYS]) {
    try { storage.removeItem(key) } catch { /* nothing to do */ }
  }
}

/** Write the allowlisted, successful, recent results of `qc` for `userId`. Returns the bytes saved (0 = nothing). */
export function savePersistedCache(
  qc: QueryClient,
  userId: string,
  storage: PersistStorage | null,
  now: number = Date.now(),
): number {
  if (!persistEnabled(storage)) return 0
  try {
    const keep = (q: Query) =>
      q.state.status === 'success'
      && q.state.data != null
      && now - q.state.dataUpdatedAt <= PERSIST_MAX_AGE_MS
      && isPersistableKey(q.queryKey, userId)
      && survivesSaving(q.state.data)
    const state = dehydrate(qc, { shouldDehydrateQuery: keep })

    // KEEP WHAT IS ALREADY SAVED BUT NO LONGER IN MEMORY. The in-memory cache forgets a result five minutes after the
    // last screen using it is gone; saving only what is in memory would then delete a list from the saved copy while
    // the person is still working elsewhere, and the next day's visit would find nothing. A result still under 12 hours
    // old that this person saved earlier stays, unless a newer one for the same key is in memory.
    try {
      const raw = storage.getItem(PERSIST_KEY)
      const before = raw ? (JSON.parse(raw, reviver) as Saved) : null
      if (before && before.v === PERSIST_VERSION && before.owner === userId && Array.isArray(before.state?.queries)) {
        const inMemory = new Set(state.queries.map(q => q.queryHash))
        for (const q of before.state.queries) {
          if (!inMemory.has(q.queryHash) && isPersistableKey(q.queryKey, userId) && q.state.data != null
            && now - (q.state.dataUpdatedAt ?? 0) <= PERSIST_MAX_AGE_MS) state.queries.push(q)
        }
      }
    } catch { /* an unreadable earlier copy is simply not merged */ }
    if (state.queries.length === 0) { wipePersistedCache(storage); return 0 }

    // Over the size cap: drop the biggest results first until it fits.
    const sized = state.queries.map(query => ({ query, size: JSON.stringify(query, replacer).length }))
    sized.sort((a, b) => a.size - b.size)
    let total = sized.reduce((n, s) => n + s.size, 0)
    while (total > PERSIST_MAX_BYTES && sized.length > 0) total -= (sized.pop() as { size: number }).size
    if (sized.length === 0) { wipePersistedCache(storage); return 0 }

    const text = JSON.stringify({ v: PERSIST_VERSION, owner: userId, savedAt: now, state: { ...state, queries: sized.map(s => s.query) } } satisfies Saved, replacer)
    storage.setItem(PERSIST_KEY, text)
    return text.length
  } catch {
    wipePersistedCache(storage) // a full disk or a value that would not serialise: no saved copy, never an error
    return 0
  }
}

/**
 * Put the saved copy back into `qc` if, and only if, it belongs to `userId`, is under 12 hours old and reads cleanly.
 * Anything else is wiped. Returns how many results were restored.
 */
export function restorePersistedCache(
  qc: QueryClient,
  userId: string,
  storage: PersistStorage | null,
  now: number = Date.now(),
): number {
  if (!persistEnabled(storage)) return 0
  let raw: string | null
  try { raw = storage.getItem(PERSIST_KEY) } catch { return 0 }
  if (!raw) return 0
  try {
    const saved = JSON.parse(raw, reviver) as Saved
    const ok = saved && saved.v === PERSIST_VERSION && saved.owner === userId
      && typeof saved.savedAt === 'number' && now - saved.savedAt <= PERSIST_MAX_AGE_MS
      && saved.state && Array.isArray(saved.state.queries)
    if (!ok) { wipePersistedCache(storage); return 0 }
    // Re-checked on the way IN as well as on the way out: a copy written by an older build, or edited by hand,
    // still cannot bring back a family that is not on the list today.
    const queries = saved.state.queries.filter(q =>
      isPersistableKey(q.queryKey, userId) && now - (q.state.dataUpdatedAt ?? 0) <= PERSIST_MAX_AGE_MS && q.state.data !== undefined)
    hydrate(qc, { ...saved.state, queries })
    // A PUT-BACK RESULT IS ALWAYS ASKED AGAIN (17 Nov 2026). It keeps the time it was fetched, so a copy saved a few
    // seconds earlier still counted as fresh (the permission answer is fresh for 30 s): nothing asked again, and
    // ModuleGuard, which waits for an answer fetched in THIS visit, waited for ever on Quotations (#886, reverted #887).
    // Marking each one invalidated makes every screen that shows it fetch at once (an open one now, the rest on mount).
    // Only the entries that took the saved data: a newer answer already in memory is left alone.
    const restoredAt = new Map(queries.map(q => [q.queryHash, q.state.dataUpdatedAt]))
    // cancelRefetch false: a screen that already started its read keeps it; the default cancelled it and sent it again,
    // so every page asked twice for the permissions and the profile (measured live, 17 Nov 2026).
    void qc.invalidateQueries(
      { predicate: q => restoredAt.has(q.queryHash) && q.state.dataUpdatedAt === restoredAt.get(q.queryHash) },
      { cancelRefetch: false },
    )
    return queries.length
  } catch {
    wipePersistedCache(storage)
    return 0
  }
}

// ── Keeping it current ───────────────────────────────────────────────────────

export type Persister = {
  /** Start for this person: restore their saved copy (if `restore`) and begin saving changes. Idempotent per person. */
  attach: (userId: string, options?: { restore?: boolean }) => void
  /** Stop saving (sign-out, another person). Does not wipe. */
  detach: () => void
  /** Remove the saved copy from the device. */
  wipe: () => void
}

export function createPersister(
  qc: QueryClient,
  storage: PersistStorage | null = deviceStorage(),
  clock: { now: () => number; schedule: (run: () => void, ms: number) => unknown; cancel: (handle: unknown) => void } = {
    now: () => Date.now(),
    schedule: (run, ms) => setTimeout(run, ms),
    cancel: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
): Persister {
  let owner: string | null = null
  let stop: (() => void) | null = null

  const detach = () => { stop?.(); stop = null; owner = null }

  return {
    attach(userId, options = {}) {
      if (owner === userId) return
      detach()
      if (!persistEnabled(storage)) return
      // A copy from an older version is never read, only deleted (version 1 held Sets in the wrong shape).
      for (const key of OLD_PERSIST_KEYS) { try { storage.removeItem(key) } catch { /* nothing to do */ } }
      if (options.restore !== false) restorePersistedCache(qc, userId, storage, clock.now())
      owner = userId

      let timer: unknown = null
      const flush = () => { timer = null; savePersistedCache(qc, userId, storage, clock.now()) }
      const unsubscribe = qc.getQueryCache().subscribe(event => {
        if (event.type !== 'updated' && event.type !== 'added' && event.type !== 'removed') return
        // Wake only for a result that could be saved: polling and refreshes of everything else must not cost a save.
        if (!isPersistableKey(event.query.queryKey, userId)) return
        if (timer === null) timer = clock.schedule(flush, PERSIST_THROTTLE_MS)
      })
      const onHide = () => { if (document.visibilityState === 'hidden') flush() }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onHide)
      stop = () => {
        unsubscribe()
        if (timer !== null) clock.cancel(timer)
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onHide)
      }
    },
    detach,
    wipe: () => wipePersistedCache(storage),
  }
}
