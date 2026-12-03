// GET   /api/image-editor/catalog/collections/[id]                       the collection and all its pictures
// PATCH /api/image-editor/catalog/collections/[id]  { lockedPictureId }  lock that bed picture, or null to unlock
//                                                                        (needs "Lock catalog designs")
//
// Hotel Catalog, step 1. Makes no provider call.

import { NextResponse } from 'next/server'
import { BED_PIECE, UUID } from '@/lib/hotelCatalog/catalog'
import {
  authorizeCatalogCaller, fail, PICTURE_COLUMNS, readCollection, signPaths, toCollection, toPicture,
  type PictureRow,
} from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ id: string }> }
const MISSING = 'That collection no longer exists.'

export async function GET(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'view')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)

  // Two reads at once, then two more at once: four round trips cost the time of two.
  const [row, { data, error }] = await Promise.all([
    readCollection(svc, id),
    svc.from('hotel_catalog_pictures').select(PICTURE_COLUMNS).eq('collection_id', id).order('created_at', { ascending: true }),
  ])
  if (!row) return fail(404, MISSING)
  if (error) {
    console.error('[hotel-catalog] pictures read failed:', error.message)
    return fail(500, 'The pictures could not be loaded.')
  }
  const rows = (data ?? []) as PictureRow[]
  const [urls, who] = await Promise.all([
    signPaths(svc, rows.map(r => r.storage_path)),
    row.locked_by ? svc.from('users').select('full_name').eq('id', row.locked_by).maybeSingle() : null,
  ])
  const lockedByName = (who?.data?.full_name as string | undefined) ?? null

  return NextResponse.json({
    collection: toCollection(row, lockedByName),
    pictures: rows.map(r => toPicture(r, urls.get(r.storage_path) ?? null)),
  })
}

export async function PATCH(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'approve')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)

  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  const pictureId = body.lockedPictureId
  if (pictureId !== null && (typeof pictureId !== 'string' || !UUID.test(pictureId))) {
    return fail(400, 'Choose the picture to lock.')
  }

  if (!(await readCollection(svc, id))) return fail(404, MISSING)

  if (pictureId) {
    // Only a generated bed picture OF THIS COLLECTION can be locked: the id comes from the browser.
    const { data: picture } = await svc
      .from('hotel_catalog_pictures').select('id')
      .eq('id', pictureId).eq('collection_id', id).eq('kind', 'generated').eq('piece', BED_PIECE).maybeSingle()
    if (!picture) return fail(404, 'That picture no longer exists.')
  }

  const { error } = await svc.from('hotel_catalog_collections').update(
    pictureId
      ? { locked_picture_id: pictureId, locked_by: auth.userId, locked_at: new Date().toISOString() }
      : { locked_picture_id: null, locked_by: null, locked_at: null },
  ).eq('id', id)
  if (error) {
    console.error('[hotel-catalog] lock failed:', error.message)
    return fail(500, 'That could not be saved. Please try again.')
  }
  return NextResponse.json({ ok: true })
}
