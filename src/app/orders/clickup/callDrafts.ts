// One fetch helper for the Draft Orders (ClickUp) pages: the routes answer
// { error, message } on a refusal, and the message is already in plain words.
//
// What was read is KEPT (owner, 16 Dec 2026), so reopening the list or an order shows it at once and refreshes behind.
// The list also goes into the saved copy on the device (lib/queryPersist/persistedCache.ts); an order stays in memory.

/** Cache keys. 'clickup-list' is named in persistedCache.ts. */
export const DRAFT_LIST_KEY = ['orders', 'clickup-list'] as const
export const DRAFT_ORDERS_KEY = ['orders', 'clickup-order'] as const
/** Under the hour the picture links are signed for. */
export const DRAFT_KEEP_MS = 30 * 60 * 1000

/** callDrafts for React Query: a refusal or failure is thrown, carrying the route's code. */
export async function readDrafts<T>(url: string): Promise<T> {
  const r = await callDrafts<T>(url)
  if (!r.ok) throw Object.assign(new Error(r.message), { code: r.code })
  return r.body
}

/** Refused, not merely unreachable: what was kept must no longer be shown. */
export const isRefusal = (e: unknown) => ['FORBIDDEN', 'UNAUTHORIZED'].includes((e as { code?: string } | null)?.code ?? '')

export async function callDrafts<T>(
  url: string,
  body?: unknown,
): Promise<{ ok: true; body: T } | { ok: false; message: string; code?: string }> {
  try {
    const res = await fetch(url, body === undefined ? undefined : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({})) as { message?: string; error?: string }
    if (!res.ok) return { ok: false, message: json.message ?? 'Something went wrong. Please try again.', code: json.error }
    return { ok: true, body: json as T }
  } catch {
    return { ok: false, message: 'Check your connection and try again.' }
  }
}
