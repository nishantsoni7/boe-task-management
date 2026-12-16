import { NextRequest, NextResponse } from 'next/server'

import { createClient } from '@/lib/supabase/server'
import { isUuid } from '@/lib/orders/submissionPayload'
import { CLICKUP_DRAFT_BUCKET, draftFilePath, type DraftFile } from '@/lib/orders/clickupDrafts'
import { ORDER_FILES_BUCKET } from '@/lib/orders/draftsView'
import { readDraftBdpi } from '@/lib/orders/clickupDraftBdpi'
import { createBdpi } from '@/lib/orders/bdpiStore'
import { fail, requireDraftsAdmin } from '../../guard'

// POST /api/orders/clickup-drafts/{id}/payment-plan → { id, bdpiNo, notes }
// Starts payments and dispatch for a Draft Order: the Excel its products were saved from becomes a BDPI under the same
// order number, with the Payment plan, the lots and Finance's receipts every old order has. One per order number: the
// database refuses a second one. Administrator only (guard.ts), and create_bdpi asks edit_payment_plan as the person.

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) return fail(400, 'BAD_REQUEST', 'This order id is not valid.')
  const gate = await requireDraftsAdmin()
  if (!gate.ok) return gate.response

  const [draftR, sheetR] = await Promise.all([
    gate.service.from('clickup_draft_orders').select('clickup_id, order_no, client_name, files').eq('id', id).maybeSingle(),
    gate.service.from('clickup_order_sheets').select('state, file_id').eq('draft_id', id).maybeSingle(),
  ])
  if (draftR.error || sheetR.error) {
    console.error('[clickup-drafts] payment plan lookup failed', { code: (draftR.error ?? sheetR.error)!.code })
    return fail(500, 'DB_ERROR', 'The order could not be read. Please try again.')
  }
  const draft = draftR.data
  if (!draft) return fail(404, 'NOT_FOUND', 'This draft order does not exist.')
  const file = ((draft.files ?? []) as DraftFile[]).find(f => f.id === sheetR.data?.file_id)
  if (sheetR.data?.state !== 'saved' || !file) return fail(422, 'NO_PRODUCTS', 'The products of this order are not saved, so there is nothing to plan.')

  const download = await gate.service.storage.from(CLICKUP_DRAFT_BUCKET).download(draftFilePath(draft.clickup_id, file.id))
  if (download.error || !download.data) return fail(500, 'FILE_NOT_READ', 'The Excel could not be opened. Please try again.')
  const bytes = new Uint8Array(await download.data.arrayBuffer())
  const built = await readDraftBdpi(bytes, { oldOrderNo: draft.order_no, clientName: draft.client_name, workbookName: file.name })
  if (!built.ok) return fail(422, 'PI_NOT_COMPLETE', built.reason)

  const saved = await createBdpi(await createClient(), gate.service.storage.from(ORDER_FILES_BUCKET), built, { bytes, name: file.name })
  if (!saved.ok) return fail(saved.status, 'BDPI_REFUSED', saved.message)
  return NextResponse.json({ id: saved.id, bdpiNo: saved.bdpiNo, notes: saved.notes })
}
