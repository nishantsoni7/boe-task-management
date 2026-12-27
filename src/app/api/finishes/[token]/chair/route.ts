// The chair in a shade, for the client: the link's token is the key, and only a choice on that sheet can be asked for.

import { NextRequest, NextResponse } from 'next/server'
import { adminClient } from '@/lib/supabase/admin'
import { isUuid } from '@/lib/orders/submissionPayload'
import { onChair, type ClientSheet } from '@/lib/orders/finishApprovals'
import { STANDARD_BUCKET } from '@/lib/orders/finishApprovalsApi'
import { chairPicture, jpegResponse } from '@/lib/finishes/picture'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const fail = (status: number) => NextResponse.json({ message: 'The picture could not be shown.' }, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const q = req.nextUrl.searchParams, item = q.get('item') ?? '', n = Number(q.get('n'))
  if (!/^[0-9a-f]{64}$/.test(token) || !isUuid(item) || !Number.isInteger(n) || n < 0 || n > 2) return fail(404)
  const admin = adminClient()
  if (!admin.ok) return fail(500)
  const { data } = await admin.client.rpc('order_finish_public', { p_token: token, p_opened: false })
  const found = (data as ClientSheet | null)?.items.find(i => i.id === item)
  const o = found?.options[n]
  if (!found || !o || !onChair(found.material, o)) return fail(404)
  // The Order keeps a marked copy, so the chair is painted from the shade's clean photo; the copy serves a shade since renamed.
  const own = await admin.client.from('finish_standards').select('image_path').eq('material', found.material).eq('code', o.code ?? '').maybeSingle()
  const file = own.data
    ? await admin.client.storage.from(STANDARD_BUCKET).download(own.data.image_path as string)
    : await admin.client.storage.from('order-files').download(o.image_path!)
  if (!file.data) return fail(404)
  try {
    return jpegResponse(await chairPicture(Buffer.from(await file.data.arrayBuffer()), o.name, found.material, o.finish ?? null, 'client'))
  } catch (e) {
    console.error('finish chair', e)
    return fail(500)
  }
}
