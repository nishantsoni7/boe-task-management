import { NextRequest, NextResponse } from 'next/server'

import { isUuid } from '@/lib/orders/submissionPayload'
import { isFileId, type DraftFile } from '@/lib/orders/clickupDrafts'
import { convertDraft, readSavedSheet } from '@/lib/orders/clickupSheetStore'
import { fail, isMissing, NOT_SET_UP, requireDraftsAdmin } from '../../guard'

// GET  /api/orders/clickup-drafts/{id}/pi-sheet          → the order's SAVED product list (picture, code, name, size,
//      material, quantity, rate, total, the totals). The Excel is not opened: /convert read it once (20271026000000).
// POST /api/orders/clickup-drafts/{id}/pi-sheet { file } → read that Excel of the order instead, save it, and answer
//      the same. An Excel that cannot be read changes nothing.
// Administrator only (guard.ts).

export const runtime = 'nodejs'
export const maxDuration = 60

type Context = { params: Promise<{ id: string }> }

async function findDraft({ params }: Context) {
  const { id } = await params
  if (!isUuid(id)) return { ok: false as const, response: fail(400, 'BAD_REQUEST', 'This link is not valid.') }
  const gate = await requireDraftsAdmin()
  if (!gate.ok) return gate
  const { data, error } = await gate.service.from('clickup_draft_orders').select('id, clickup_id, files').eq('id', id).maybeSingle()
  if (error) {
    if (isMissing(error)) return { ok: false as const, response: NOT_SET_UP() }
    console.error('[clickup-drafts] pi-sheet lookup failed', { code: error.code })
    return { ok: false as const, response: fail(500, 'DB_ERROR', 'The order could not be found. Please try again.') }
  }
  if (!data) return { ok: false as const, response: fail(404, 'NOT_FOUND', 'This order does not exist.') }
  return { ...gate, draft: { id: data.id as string, clickup_id: data.clickup_id as string, files: (data.files ?? []) as DraftFile[] } }
}

async function answer(service: Parameters<typeof readSavedSheet>[0], draft: { id: string; files: DraftFile[] }) {
  try {
    return NextResponse.json(await readSavedSheet(service, draft.id, draft.files), { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    console.error('[clickup-drafts] saved sheet read failed', e instanceof Error ? e.message : 'unknown error')
    return fail(500, 'DB_ERROR', 'The products could not be read. Please try again.')
  }
}

export async function GET(_req: NextRequest, context: Context) {
  const found = await findDraft(context)
  return found.ok ? answer(found.service, found.draft) : found.response
}

export async function POST(req: NextRequest, context: Context) {
  const found = await findDraft(context)
  if (!found.ok) return found.response
  const body = await req.json().catch(() => null) as { file?: unknown } | null
  const { service, draft } = found
  if (!isFileId(body?.file) || !draft.files.some(f => f.id === body.file)) return fail(400, 'BAD_REQUEST', 'This file is not part of this order.')
  try {
    // The key the job left stays, so a pick neither hides nor repeats the job's own work on this order.
    const { data: sheet, error } = await service.from('clickup_order_sheets').select('claim_key').eq('draft_id', draft.id).maybeSingle()
    if (error) throw new Error(`sheet key (${error.code})`)
    const result = await convertDraft(service,
      { draft_id: draft.id, clickup_id: draft.clickup_id, files: draft.files, picked_file_id: null, read_key: (sheet?.claim_key as string | null) ?? null },
      { fileId: body.file, userId: found.userId })
    if (result.state !== 'saved') return fail(422, 'NOT_READ', result.reason ?? 'This Excel could not be read as a PI.')
  } catch (e) {
    console.error('[clickup-drafts] pick failed', e instanceof Error ? e.message : 'unknown error')
    return fail(500, 'NOT_SAVED', 'This Excel could not be saved. Please try again.')
  }
  return answer(service, draft)
}
