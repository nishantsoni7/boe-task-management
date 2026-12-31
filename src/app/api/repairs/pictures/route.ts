import { NextRequest, NextResponse } from 'next/server'
import { adminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { isUuid } from '@/lib/orders/submissionPayload'
import { PICTURE_BUCKETS } from '@/lib/repairs/repairs'

// POST /api/repairs/pictures → { urls: { id: link } }, one-hour links to product pictures.
//   { issues: [id] }        the pictures of those issues
//   { kind, order: id }     the pictures of an order's products, on the report form
//
// WHO SEES WHAT is decided by the database as the signed-in person: the rows are read through their own access, and only the
// path the database gave is signed. The service key is needed because the pictures of old ClickUp orders are in a closed bucket,
// and a person who handles repairs may have no access to Orders.

export const runtime = 'nodejs'

type Row = { id: string; image_bucket: string | null; image_path: string | null }

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })

  const body = await req.json().catch(() => null) as { issues?: unknown; kind?: unknown; order?: unknown } | null
  const issues = Array.isArray(body?.issues) ? body.issues.filter((x): x is string => typeof x === 'string' && isUuid(x)).slice(0, 100) : null
  const forOrder = typeof body?.order === 'string' && isUuid(body.order) && (body.kind === 'boe' || body.kind === 'old')
  if (!issues && !forOrder) return NextResponse.json({ error: 'Bad request.' }, { status: 400 })

  const { data, error } = issues
    ? await supabase.from('repair_issues').select('id, image_bucket, image_path').in('id', issues)
    : await supabase.rpc('repair_products', { p_kind: body!.kind, p_order: body!.order })
  if (error) return NextResponse.json({ error: 'The pictures could not be read.' }, { status: 500 })

  const admin = adminClient()
  if (!admin.ok) return NextResponse.json({ error: 'This is not configured on this deployment.' }, { status: 500 })

  const urls: Record<string, string> = {}
  await Promise.all(PICTURE_BUCKETS.map(async bucket => {
    const rows = ((data ?? []) as Row[]).filter(r => r.image_bucket === bucket && r.image_path)
    if (!rows.length) return
    const signed = await admin.client.storage.from(bucket).createSignedUrls(rows.map(r => r.image_path!), 3600)
    signed.data?.forEach((s, n) => { if (s.signedUrl) urls[rows[n].id] = s.signedUrl })
  }))
  return NextResponse.json({ urls }, { headers: { 'Cache-Control': 'private, no-store' } })
}
