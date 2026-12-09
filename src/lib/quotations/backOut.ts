// THE CLIENT BACKS OUT (owner, 2026-12-08, decision 4): deleting a PI made from a quotation reopens that quotation
// (the database does it, 20271003000000) and then asks where the lead goes: back to Negotiation, or Dead with a reason.
//
// The quotation and lead are read BEFORE the delete, because the link is gone after it. Moving the lead uses the
// lead's own door (move_sales_lead, which lets a Converted lead go back without asking anything); Dead also marks the
// reopened quotation Lost with the same reason, so a dead lead does not keep an open quotation.

import { fetchLeadInfo, setStatus } from './api'
import { moveLead } from '@/lib/salesLeads/api'
import type { DeadReason } from '@/lib/salesLeads/board'
import type { createClient } from '@/lib/supabase/client'

type Supabase = ReturnType<typeof createClient>

export type BackOutLead = { id: string; name: string; stage: string; mayWork: boolean }
export type BackOutContext = { quotationId: string; quoteNo: string; lead: BackOutLead | null }
export type BackOutChoice = { to: 'negotiation' } | { to: 'dead'; reason: DeadReason; note: string }

/**
 * Which quotation this PI was made from, and its lead. Null when it was not made from a quotation, or the reader may not
 * see it. The lead is null when the reader may not see it (no Sales access) or it cannot be read: the delete still goes on.
 */
export async function readBackOut(supabase: Supabase, submissionId: string): Promise<BackOutContext | null> {
  const { data, error } = await supabase.rpc('quotation_for_pi', { p_submission_id: submissionId })
  const q = data as { id?: unknown; quote_no?: unknown } | null
  if (error || !q || typeof q.id !== 'string' || typeof q.quote_no !== 'string') return null
  let lead: BackOutLead | null = null
  try {
    const l = (await fetchLeadInfo(supabase, q.id)).lead
    if (l) lead = { id: l.id, name: l.name ?? 'the lead', stage: l.stage, mayWork: l.may_work }
  } catch { /* no lead to ask about */ }
  return { quotationId: q.id, quoteNo: q.quote_no, lead }
}

/** The line the delete dialog adds, so nobody is surprised by what happens to the quotation. */
export const backOutNotice = (c: BackOutContext) =>
  `Made from quotation ${c.quoteNo}. Deleting it opens ${c.quoteNo} again, so it can be changed and made into a PI later.`

/** Ask where the lead goes only when it is still Converted and the reader may move it. */
export const asksWhereLeadGoes = (c: BackOutContext | null): c is BackOutContext & { lead: BackOutLead } =>
  !!c?.lead && c.lead.stage === 'converted' && c.lead.mayWork

/** After a delete that does not ask: what the success line says. */
export const backOutDone = (c: BackOutContext | null, plain: string) => (c ? `${plain} ${c.quoteNo} is open again.` : plain)

/** Moves the lead, and for Dead marks the quotation Lost with the same reason. Returns what to tell the person. */
export async function moveAfterBackOut(supabase: Supabase, c: BackOutContext & { lead: BackOutLead }, choice: BackOutChoice): Promise<string> {
  if (choice.to === 'negotiation') {
    await moveLead(supabase, c.lead.id, 'negotiation', 'converted', { nextStep: 'Talk to the client again' })
    return `${c.lead.name} is back in Negotiation, and ${c.quoteNo} is open again.`
  }
  await moveLead(supabase, c.lead.id, 'dead', 'converted', { reason: choice.reason, note: choice.note })
  try {
    await setStatus(supabase, c.quotationId, 'lost', choice.note, choice.reason)
  } catch {
    return `${c.lead.name} is now Dead. ${c.quoteNo} could not be marked Lost: open it and mark it Lost.`
  }
  return `${c.lead.name} is now Dead, and ${c.quoteNo} is marked Lost.`
}
