import { NextRequest, NextResponse } from 'next/server'

import type { DraftFile } from '@/lib/orders/clickupDrafts'
import { readSavedSheet } from '@/lib/orders/clickupSheetRead'
import { isUuid } from '@/lib/orders/submissionPayload'
import { fail, isMissing, NOT_SET_UP, requireDraftsAdmin } from '../guard'

// GET /api/orders/clickup-drafts/{id} → { order, piSheet }  one draft order, everything, with its BDPI (payments and
// dispatch) and its SAVED product list, in ONE answer so the page fills at once. The Excel is not opened here.
// Administrator only (guard.ts).

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) return fail(400, 'BAD_REQUEST', 'This order id is not valid.')
  const gate = await requireDraftsAdmin()
  if (!gate.ok) return gate.response

  const { data, error } = await gate.service.from('clickup_draft_orders').select('*, sheet:clickup_order_sheets(state, subtotal, line_count)').eq('id', id).maybeSingle()
  if (error) {
    if (isMissing(error)) return NOT_SET_UP()
    console.error('[clickup-drafts] read failed', { code: error.code })
    return fail(500, 'DB_ERROR', 'The order could not be read. Please try again.')
  }
  if (!data) return fail(404, 'NOT_FOUND', 'This draft order does not exist.')
  // BDPI and Finance keep an old order number trimmed and in capitals; a draft's is digits only (parseSaveOrder).
  const [bdpi, piSheet] = await Promise.all([
    data.order_no ? gate.service.from('bdpi_records').select('id, bdpi_no').eq('old_order_no', data.order_no).maybeSingle() : null,
    // Not fatal either: the order opens, and the page says the products could not be read.
    readSavedSheet(gate.service, id, (data.files ?? []) as DraftFile[]).catch(e => {
      console.error('[clickup-drafts] saved sheet read failed', e instanceof Error ? e.message : 'unknown error')
      return null
    }),
  ])
  // Not fatal: the order still opens, and a second BDPI for the same number is refused by the database.
  if (bdpi?.error) console.error('[clickup-drafts] BDPI lookup failed', { code: bdpi.error.code })
  return NextResponse.json({ order: { ...data, bdpi: bdpi?.data ?? null }, piSheet }, { headers: { 'Cache-Control': 'private, no-store' } })
}
