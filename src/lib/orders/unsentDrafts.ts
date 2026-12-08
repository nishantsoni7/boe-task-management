// PI DRAFTS NOT SUBMITTED YET (owner, 2026-12-08: "nobody forgets").
//
// Marking a lead Converted makes its PI draft (Lead Board rule 45). A draft that is then left alone reaches nobody:
// management sees a PI only once it is submitted. So the person who made a draft is reminded of it in two places
// until it is submitted or deleted: a card in the Modules For you column and a strip on their Orders dashboard.
//
// ONE READ FOR BOTH, under the reader's own RLS (order_submissions_select lets a person read what they created),
// so neither place can name a PI the reader may not open, and the two can never disagree. No SQL was added.
// A PI returned to Sales (needs_changes) is not listed here: it has its own card and strip.
//
// Pure apart from the query builder, so the test runner can execute it.

import type { SupabaseClient } from '@supabase/supabase-js'

export type UnsentDraftRow = {
  id: string
  client_name: string | null
  bill_to_name: string | null
  draft_reference: string | null
  created_at: string
}

/** The reader's own drafts, oldest first: the longest forgotten leads. `count` comes back with the rows. */
export const unsentDraftsQuery = (supabase: SupabaseClient, userId: string, limit: number) => supabase
  .from('order_submissions')
  .select('id, client_name, bill_to_name, draft_reference, created_at', { count: 'exact' })
  .eq('status', 'draft')
  .eq('created_by', userId)
  .is('deletion_claim_token', null)
  .order('created_at', { ascending: true })
  .limit(limit)

/** Whole seconds since the draft was made; 0 for a date that cannot be read. */
export function draftAgeSeconds(r: Pick<UnsentDraftRow, 'created_at'>, now: number): number {
  const made = Date.parse(r.created_at)
  return Number.isFinite(made) ? Math.max(0, Math.floor((now - made) / 1000)) : 0
}

/** From the third day (two full days left alone) the reminder turns red, like a PI returned to Sales. */
export const isDraftOverdue = (seconds: number): boolean => seconds >= 2 * 86400

export const draftClient = (r: UnsentDraftRow): string => r.client_name || r.bill_to_name || 'Client not recorded'

/** `Made 3 days ago`, `Made 5 h ago`, `Made just now`. */
export function draftAgeText(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  if (days >= 1) return `Made ${days} ${days === 1 ? 'day' : 'days'} ago`
  const hours = Math.floor(seconds / 3600)
  return hours >= 1 ? `Made ${hours} h ago` : 'Made just now'
}

/** `1 PI draft to finish`, `3 PI drafts to finish`. */
export const unsentDraftsTitle = (n: number): string => `${n} PI ${n === 1 ? 'draft' : 'drafts'} to finish`
export const UNSENT_DRAFTS_HINT = 'Not submitted yet, so management has not seen it. Open it and follow the four steps.'
export const UNSENT_DRAFT_NEXT = 'Add the order details and the payment, then submit it for approval.'
export const UNSENT_DRAFTS_LOAD_FAILED = 'Your PI drafts to finish could not be loaded. Refresh to try again.'
