// ── A reference picture of a fabric or finish (20270431000000) ─────────────
//
// Stores ONE picture under the PI's own fabric-finish key —
// submissions/{pi}/fabric-finish/{line}/{sha256}.{ext}, the shape the save
// function's check requires — and returns the key. Nothing on the PI changes:
// the picture becomes part of a finish choice only when the line is saved
// (order_submission_fabric_finish_save_typed), which re-checks the key.
//
// Private, like every product image: the order-files bucket has no public
// read, and this uploads with the service role only after the database has
// said the person may type on this PI's sheet.

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isUuid, MAX_IMAGE_OBJECT_BYTES } from '@/lib/orders/submissionPayload'
import { LINE_KEY, storeFabricFinishPicture } from '@/lib/orders/fabricFinishPicture'

export const runtime = 'nodejs'

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: code, message }, { status })

export async function POST(req: NextRequest) {
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return fail(401, 'UNAUTHORIZED', 'Please sign in again.')

  let form: FormData
  try { form = await req.formData() } catch { return fail(400, 'BAD_REQUEST', 'The picture could not be read.') }
  const submissionId = String(form.get('submissionId') ?? '')
  const itemSequence = String(form.get('itemSequence') ?? '').trim()
  const file = form.get('file')
  if (!isUuid(submissionId) || !LINE_KEY.test(itemSequence) || !(file instanceof Blob)) {
    return fail(400, 'BAD_REQUEST', 'The picture could not be read.')
  }
  if (file.size === 0 || file.size > MAX_IMAGE_OBJECT_BYTES) {
    return fail(400, 'PHOTO_SIZE', 'A picture must be between 1 byte and 10 MB.')
  }

  const stored = await storeFabricFinishPicture(authClient as never, submissionId, itemSequence, new Uint8Array(await file.arrayBuffer()), form.get('proof') === '1')
  if (!stored.ok) return fail(stored.status, stored.code, stored.message)
  return NextResponse.json({ ok: true, storage_path: stored.storagePath, sha256: stored.sha256, mime_type: stored.mimeType })
}
