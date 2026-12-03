// GET   /api/image-editor/catalog/collections/[id]                       the collection and all its pictures
// PATCH /api/image-editor/catalog/collections/[id]  { lockedPictureId }         lock that picture for its piece
//                                                   { lockedPictureId: null, piece? }  unlock that piece (the king
//                                                                        bed when no piece is named)
//                                                                        (needs "Lock catalog designs")
//
// Hotel Catalog. Makes no provider call.

import { NextResponse } from 'next/server'
import { BED_PIECE, UUID } from '@/lib/hotelCatalog/catalog'
import { pieceOf } from '@/lib/hotelCatalog/pieces'
import { roomOf } from '@/lib/hotelCatalog/rooms'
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

  // Which piece is being locked or unlocked. To lock, the piece is the picture's own; to unlock, the caller names it.
  let piece = body.piece === undefined ? BED_PIECE : body.piece
  if (pictureId) {
    // Only a generated picture OF THIS COLLECTION can be locked: the id comes from the browser.
    const { data: picture } = await svc
      .from('hotel_catalog_pictures').select('id, piece')
      .eq('id', pictureId).eq('collection_id', id).eq('kind', 'generated').maybeSingle()
    if (!picture) return fail(404, 'That picture no longer exists.')
    piece = picture.piece
  }
  // A room picture is locked the same way as a room piece: on its own picture, one per room.
  if (!pieceOf(piece) && !roomOf(piece)) return fail(400, 'Choose the piece to unlock.')
  const now = new Date().toISOString()

  // The king bed's lock is on the collection: the room pieces are made from it.
  if (piece === BED_PIECE) {
    const { error } = await svc.from('hotel_catalog_collections').update(
      pictureId
        ? { locked_picture_id: pictureId, locked_by: auth.userId, locked_at: now }
        : { locked_picture_id: null, locked_by: null, locked_at: null },
    ).eq('id', id)
    if (error) {
      console.error('[hotel-catalog] lock failed:', error.message)
      return fail(500, 'That could not be saved. Please try again.')
    }
    return NextResponse.json({ ok: true })
  }

  // A room piece's lock is on its picture, one per piece (a unique index holds that): the old one is released first.
  const released = await svc.from('hotel_catalog_pictures').update({ locked_at: null, locked_by: null })
    .eq('collection_id', id).eq('piece', piece as string).not('locked_at', 'is', null)
  const locked = pictureId && !released.error
    ? await svc.from('hotel_catalog_pictures').update({ locked_at: now, locked_by: auth.userId }).eq('id', pictureId).eq('collection_id', id)
    : null
  const error = released.error ?? locked?.error
  if (error) {
    console.error('[hotel-catalog] piece lock failed:', error.message)
    return fail(500, 'That could not be saved. Please try again.')
  }
  return NextResponse.json({ ok: true })
}
