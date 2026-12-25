// A photo the client adds to a change they ask for. Stored only while their link works; it is attached when the change is sent.
// shortcut: no count limit per link, add one if a link is ever abused.
import { NextRequest, NextResponse } from 'next/server'
import { adminClient } from '@/lib/supabase/admin'
import { finishError, type ClientSheet } from '@/lib/orders/finishApprovals'
import { MAX_IMAGE_OBJECT_BYTES } from '@/lib/orders/submissionPayload'
import { writeFinishPicture } from '@/lib/orders/fabricFinishPicture'

export const runtime = 'nodejs'

const fail = (status: number, message: string) => NextResponse.json({ message }, { status })

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const admin = adminClient()
  if (!admin.ok) return fail(500, 'This page is not ready. Please ask your salesperson.')
  if (Number(req.headers.get('content-length') ?? 0) > MAX_IMAGE_OBJECT_BYTES + 10_000) return fail(400, 'The photo is too large. Please send one under 10 MB.')
  const { data, error } = await admin.client.rpc('order_finish_public', { p_token: token, p_opened: false })
  const sheet = data as ClientSheet | null
  if (error || !sheet || !sheet.items.some(i => i.state === 'with_client')) return fail(404, finishError('FINISH_LINK_OFF'))
  const file = (await req.formData().catch(() => null))?.get('file')
  if (!(file instanceof Blob)) return fail(400, 'The photo could not be read.')
  const stored = await writeFinishPicture(sheet.submission_id, 'client', new Uint8Array(await file.arrayBuffer()))
  return stored.ok ? NextResponse.json({ path: stored.storagePath }) : fail(stored.status, stored.message)
}
