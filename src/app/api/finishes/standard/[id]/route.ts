// A BOE standard shade's picture, for signed-in staff. Who may see the shade is the table's own rule (read as the caller); the clean photo is
// then read with the service role and never sent: every answer is small and carries the caller's name.

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { adminClient } from '@/lib/supabase/admin'
import { isUuid } from '@/lib/orders/submissionPayload'
import { STANDARD_BUCKET } from '@/lib/orders/finishApprovalsApi'
import { hasChair } from '@/lib/orders/finishApprovals'
import { VIEWS, chairPicture, jpegResponse, shadePicture, type Mark } from '@/lib/finishes/picture'
import { istToday } from '@/lib/istDate'

export const runtime = 'nodejs'

const fail = (status: number) => NextResponse.json({ message: 'The picture could not be shown.' }, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail(401)
  const view = req.nextUrl.searchParams.get('view') ?? ''
  if (!isUuid(id) || (view !== 'chair' && !(view in VIEWS))) return fail(400)
  const [shade, me] = await Promise.all([
    supabase.from('finish_standards').select('material, name, image_path, finish_type').eq('id', id).maybeSingle(),
    supabase.from('users').select('full_name').eq('id', user.id).maybeSingle(),
  ])
  if (!shade.data || (view === 'chair' && !hasChair(shade.data.material))) return fail(404)
  const admin = adminClient()
  if (!admin.ok) return fail(500)
  const file = await admin.client.storage.from(STANDARD_BUCKET).download(shade.data.image_path)
  if (!file.data) return fail(404)
  const original = Buffer.from(await file.data.arrayBuffer())
  // A copy kept on an Order is what the client sees, so it carries BOE only.
  const day = new Date(`${istToday()}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const mark: Mark = view === 'copy' ? 'client' : { staff: `BOE · ${(me.data?.full_name as string | undefined) ?? 'Staff'} · ${day}` }
  try {
    return jpegResponse(view === 'chair'
      ? await chairPicture(original, shade.data.name, shade.data.material, shade.data.finish_type, mark)
      : await shadePicture(original, view as keyof typeof VIEWS, shade.data.material, mark))
  } catch (e) {
    console.error('finish picture', e)
    return fail(500)
  }
}
