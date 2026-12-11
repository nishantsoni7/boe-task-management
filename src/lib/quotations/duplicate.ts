// Duplicate a quotation (owner, 10 Dec 2026). No SQL: a new draft is started from a lead (quotation_start, which fills the client's
// details from the lead), then the source's rooms, products, prices and terms are saved into it (quotation_save, which gives the rooms
// new ids). Pictures are shared, not copied: the storage rule refuses to delete a file any line still names.

import { fetchQuotation, renameQuotation, saveDoc, saveQuotation, startQuotation, type Header, type Quotation } from './api'
import type { createClient } from '@/lib/supabase/client'

type Supabase = ReturnType<typeof createClient>

/** What describes the client and the venue: on a different lead these come from that lead, never from the quotation copied. */
export const CLIENT_FIELDS = [
  'client_name', 'project_name', 'contact_name', 'contact_phone', 'contact_role', 'client_type', 'client_email', 'company_name',
  'client_gstin', 'supply_state', 'gst_mode', 'delivery_city', 'project_type', 'seats', 'internal_notes',
] as const satisfies readonly (keyof Header)[]

/** The copy's header: everything from the source on the same lead; on a different lead the client's part from the new lead. */
export function copyHeader(source: Header, fresh: Header, sameLead: boolean): Header {
  if (sameLead) return { ...source }
  const h: Record<string, unknown> = { ...source }
  for (const k of CLIENT_FIELDS) h[k] = fresh[k]
  return h as Header
}

/** Makes the copy and returns its id. `leadId` is the source's own lead for "same lead". `name` names the copy (20271007000000); the
 *  source's name is never copied, or two quotations for one client would read the same. */
export async function duplicateQuotation(s: Supabase, source: Quotation, leadId: string, ownerId: string | null, name = ''): Promise<string> {
  const id = await startQuotation(s, leadId, { ownerId, source: `Copy of ${source.quote_no}` })
  const fresh = await fetchQuotation(s, id)
  const header = copyHeader(source.header, fresh.header, leadId === source.lead_id)
  try {
    await saveQuotation(s, id, saveDoc(header, source.areas, source.lines, fresh.updated_at))
  } catch (e) {
    // The empty draft stays; say so, so nobody wonders where it came from.
    throw new Error(`${fresh.quote_no} was started but its products could not be copied (${e instanceof Error ? e.message : String(e)}). Open it from the list and delete it, then try again.`)
  }
  if (name.trim()) {
    try { await renameQuotation(s, id, name) } catch (e) {
      throw new Error(`${fresh.quote_no} was made with all its products, but its name could not be saved (${e instanceof Error ? e.message : String(e)}). Rename it from the list.`)
    }
  }
  return id
}
