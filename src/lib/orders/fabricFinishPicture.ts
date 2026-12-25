// ── Storing a fabric / finish reference picture under a PI line (20270431000000) ──
//
// submissions/{pi}/fabric-finish/{line}/{sha256}.{ext}, the shape the save
// function's check requires. Written with the service role only after the
// database has said the person (authClient) may type on this PI's sheet.
// Used by /api/orders/fabric-finish/image and by a quotation's choices
// carried onto its new PI (src/lib/quotations/choicesToPi.ts).

import type { SupabaseClient } from '@supabase/supabase-js'
import { adminClient } from '@/lib/supabase/admin'
import { sha256Hex, MAX_IMAGE_OBJECT_BYTES } from '@/lib/orders/submissionPayload'
import { sniffImageFormat } from '@/lib/xlsxMediaOptimizer'

const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp', pdf: 'pdf' } as const
const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' } as const
/** The line's identity as the key allows it: an item number or a row id. */
export const LINE_KEY = /^[A-Za-z0-9._-]{1,60}$/

export type StoredPicture =
  | { ok: true; storagePath: string; sha256: string; mimeType: string }
  | { ok: false; status: number; code: string; message: string }

export async function storeFabricFinishPicture(
  authClient: SupabaseClient, submissionId: string, itemSequence: string, bytes: Uint8Array,
  /** A client's approval may be proved by the signed PDF (20271067000000). */
  allowPdf = false,
): Promise<StoredPicture> {
  // Who may: the person who may type on this PI's sheet now, as the database decides.
  const may = await authClient.rpc('can_edit_order_submission_fabric_finish', { p_submission_id: submissionId })
  // Operations adds only the picture of a shade it suggests instead (20271067000000).
  const ops = may.data === true ? null : await authClient.rpc('order_finish_is_ops', { p_submission: submissionId })
  if (may.data !== true && ops?.data !== true) {
    return { ok: false, status: 403, code: 'FORBIDDEN', message: 'You cannot change the fabric and finish details of this PI.' }
  }
  return writeFinishPicture(submissionId, itemSequence, bytes, allowPdf)
}

/** The write alone: the caller has already checked who may (the staff route above, or the client's link). */
export async function writeFinishPicture(submissionId: string, itemSequence: string, bytes: Uint8Array, allowPdf = false): Promise<StoredPicture> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_OBJECT_BYTES) {
    return { ok: false, status: 400, code: 'PHOTO_SIZE', message: 'A picture must be between 1 byte and 10 MB.' }
  }
  const pdf = allowPdf && String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-'
  const format = pdf ? 'pdf' : sniffImageFormat(bytes)
  if (format !== 'pdf' && format !== 'png' && format !== 'jpeg' && format !== 'webp') {
    return { ok: false, status: 400, code: 'PHOTO_TYPE', message: allowPdf ? 'The proof must be a photo (PNG, JPEG, WebP) or a PDF.' : 'A picture must be a PNG, JPEG or WebP image.' }
  }
  const sha256 = sha256Hex(bytes)
  const storagePath = `submissions/${submissionId}/fabric-finish/${itemSequence}/${sha256}.${EXT[format]}`

  const admin = adminClient()
  if (!admin.ok) return { ok: false, status: 500, code: 'SERVER_NOT_CONFIGURED', message: 'Picture upload is not configured on this deployment.' }
  // Content-addressed: the same bytes for the same line are the same key, so a
  // retried upload is not a second picture.
  const { error } = await admin.client.storage.from('order-files')
    .upload(storagePath, bytes, { contentType: MIME[format], upsert: true })
  if (error) return { ok: false, status: 500, code: 'PHOTO_NOT_STORED', message: 'The picture could not be stored. Please try again.' }
  return { ok: true, storagePath, sha256, mimeType: MIME[format] }
}
