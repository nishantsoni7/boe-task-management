// POST /api/quotations/delete  { id }
//
// Deleting a quotation (owner, 20 Nov 2026) and, since 22 Dec 2026 (owner), the picture files only it held: product pictures, reference
// pictures and choice swatches (a stock fabric pick copies its swatch, so every pick used to leave two files behind). quotation_delete runs
// with the CALLER'S session, so the database decides who may delete what, exactly as before. Only after it succeeds does the service client
// remove, from both picture buckets, the paths nothing still holds (quotation_pictures_unused, 20271048000000: a duplicate shares its
// original's pictures). A failed clean-up never fails the delete: the files just stay, as they always did.
//
// Answers: 200 { ok: true }; otherwise { message, code? } with the database's own words, which classifyError turns into the sentence shown.

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { adminClient } from '@/lib/supabase/admin'
import { isUuid } from '@/lib/orders/submissionPayload'
import { QUOTATION_BUCKET, fetchQuotation } from '@/lib/quotations/api'
import { ORIGINALS_BUCKET, picturePathsOf } from '@/lib/quotations/pictureStore'

export const runtime = 'nodejs'

const say = (status: number, message: string) => NextResponse.json({ message }, { status })

export async function POST(req: NextRequest) {
  const s = await createClient()
  const { data: { user } } = await s.auth.getUser()
  if (!user) return say(401, 'Please sign in again.')

  const body = await req.json().catch(() => null) as { id?: unknown } | null
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!isUuid(id)) return say(400, 'That quotation id is not valid.')

  // Read before the delete, as the caller: one they cannot see gives no paths, and the delete below answers for it.
  const paths = await fetchQuotation(s as never, id).then(q => picturePathsOf(q.lines), () => [] as string[])

  const { error } = await s.rpc('quotation_delete', { p_id: id })
  if (error) return NextResponse.json({ message: error.message, code: error.code }, { status: error.code === '42501' ? 403 : 400 })

  if (paths.length) {
    try {
      const admin = adminClient()
      if (!admin.ok) throw new Error(`missing ${admin.missing.join(', ')}`)
      const { data: unused, error: e } = await admin.client.rpc('quotation_pictures_unused', { p_paths: paths })
      if (e) throw new Error(e.message)
      if (Array.isArray(unused) && unused.length) {
        for (const bucket of [ORIGINALS_BUCKET, QUOTATION_BUCKET]) {
          const { error: rm } = await admin.client.storage.from(bucket).remove(unused as string[])
          if (rm) throw new Error(`${bucket}: ${rm.message}`)
        }
      }
    } catch (e) {
      console.error('[quotations/delete] pictures kept', id, e instanceof Error ? e.message : e)
    }
  }
  return NextResponse.json({ ok: true })
}
