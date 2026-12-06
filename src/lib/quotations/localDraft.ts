// Unsaved work on a quotation, kept in this browser as it is typed (owner, 6 Dec 2026: the browser's Back button lost the prices of a
// quotation that was 60% priced). Nothing here touches the database: Save is still what everybody else sees, and the copy never leaves
// this computer. It is not a save on a timer because quotation_save replaces every line (the ids change, so the boxes being typed in
// would be redrawn), refuses a half-typed product, and writes a History line each time.
// shortcut: a copy nobody comes back to stays in the browser (a few KB each), prune by age if the 5 MB store ever fills.

import type { Header } from './api'
import type { QuoteArea, QuoteLine } from './math'

export type LocalDraft = { v: 1; at: string; base_updated_at: string; header: Header; areas: QuoteArea[]; lines: QuoteLine[] }

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
// Private windows and blocked storage throw on the read of the property itself.
const browserStore = (): Store | null => { try { return window.localStorage } catch { return null } }

/** Per person and per quotation: on a shared computer one person's typing is never handed to another. */
export const draftKey = (userId: string, quotationId: string) => `boe:quotation-draft:${userId}:${quotationId}`

/** False when it could not be kept (storage full or blocked): the page then works as it did before. */
export function writeDraft(key: string, d: Omit<LocalDraft, 'v'>, s: Store | null = browserStore()): boolean {
  try { if (!s) return false; s.setItem(key, JSON.stringify({ v: 1, ...d })); return true } catch { return false }
}

export function readDraft(key: string, s: Store | null = browserStore()): LocalDraft | null {
  try {
    const d = JSON.parse(s?.getItem(key) ?? 'null') as LocalDraft | null
    return d && d.v === 1 && typeof d.at === 'string' && typeof d.base_updated_at === 'string' && !!d.header && Array.isArray(d.areas) && Array.isArray(d.lines) ? d : null
  } catch { return null }
}

export function clearDraft(key: string, s: Store | null = browserStore()) {
  try { s?.removeItem(key) } catch { /* nothing to clear */ }
}

/**
 * What to do with a kept copy when the quotation opens: 'restore' when it was typed over the copy the server still has, 'ask' when the
 * quotation was saved again after it (by somebody else, or in another tab), because saving it would replace what was saved since.
 * Compared as instants: the same time reaches the page written two ways (the read and the answer of a save).
 */
export function draftAction(d: LocalDraft | null, serverUpdatedAt: string): 'restore' | 'ask' | null {
  if (!d) return null
  return Date.parse(d.base_updated_at) === Date.parse(serverUpdatedAt) ? 'restore' : 'ask'
}

/** "6 Dec, 3:42 pm", in India's time like every other time in the app. */
export const draftWhen = (at: string) =>
  new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
