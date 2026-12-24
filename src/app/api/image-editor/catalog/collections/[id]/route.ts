// GET   /api/image-editor/catalog/collections/[id]                       the collection and all its pictures
// GET   /api/image-editor/catalog/collections/[id]?prompt=<picture id>   the words one picture was made or changed with
// PATCH /api/image-editor/catalog/collections/[id]  { lockedPictureId }         lock that picture for its piece
//                                                   { lockedPictureId: null, piece? }  unlock that piece (the king
//                                                                        bed when no piece is named)
//                                                                        (needs "Lock catalog designs")
// DELETE /api/image-editor/catalog/collections/[id]                      delete it for good, with every picture
//                                                                        (needs "Lock catalog designs")
//
// Hotel Catalog. Locking a picture also makes its 4K picture (finals.ts): one paid request to the enlarger, no
// picture credits, skipped when the 4K picture is already there. Locking the same picture again makes a 4K picture
// that failed the first time. The lock is saved first and stands even when the 4K picture fails.
// Locking the king bed also reads its fabric into the FABRIC line of the brief: every seat is pictured in it.

import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BED_PIECE, UUID } from '@/lib/hotelCatalog/catalog'
import { deleteCollection } from '@/lib/hotelCatalog/deleteCollection'
import { readFabric } from '@/lib/hotelCatalog/fabricReader'
import { makeFinal, signFinals } from '@/lib/hotelCatalog/finals'
import { isBrief, withFabric } from '@/lib/hotelCatalog/library'
import { pieceOf } from '@/lib/hotelCatalog/pieces'
import { roomOf } from '@/lib/hotelCatalog/rooms'
import {
  authorizeCatalogCaller, BUSINESS_BED, fail, PICTURE_COLUMNS, readCollection, readPicture, readSizes, signPaths, toCollection, toPicture,
  type PictureRow,
} from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// The enlarger took 15-18 s and its download 7-10 s in the tests.
export const maxDuration = 60
const ROUTE_BUDGET_MS = 55_000

type Context = { params: Promise<{ id: string }> }
const MISSING = 'That collection no longer exists.'

export async function GET(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'view')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)

  const promptOf = new URL(req.url).searchParams.get('prompt')
  if (promptOf !== null) {
    if (!UUID.test(promptOf)) return fail(404, 'That picture no longer exists.')
    const { data, error } = await svc.from('hotel_catalog_pictures').select('prompt').eq('id', promptOf).eq('collection_id', id).maybeSingle()
    if (error) {
      console.error('[hotel-catalog] prompt read failed:', error.message)
      return fail(500, 'The prompt could not be loaded.')
    }
    if (!data) return fail(404, 'That picture no longer exists.')
    return NextResponse.json({ prompt: data.prompt as string | null })
  }

  // Two reads at once, then two more at once: four round trips cost the time of two.
  const [row, { data, error }, { sizes }, { data: business }] = await Promise.all([
    readCollection(svc, id),
    svc.from('hotel_catalog_pictures').select(PICTURE_COLUMNS).eq('collection_id', id).order('created_at', { ascending: true }),
    readSizes(svc),
    svc.from('hotel_catalog_collections').select('id').eq('pair_of', id).maybeSingle(),
  ])
  if (!row) return fail(404, MISSING)
  if (error) {
    console.error('[hotel-catalog] pictures read failed:', error.message)
    return fail(500, 'The pictures could not be loaded.')
  }
  const rows = (data ?? []) as PictureRow[]
  // The 4K downloads: only for the locked version of each piece and room.
  const locked = rows.filter(r => r.id === row.locked_picture_id || r.locked_at)
  const [urls, who, finals] = await Promise.all([
    signPaths(svc, rows.map(r => r.storage_path)),
    row.locked_by ? svc.from('users').select('full_name').eq('id', row.locked_by).maybeSingle() : null,
    signFinals(svc, row.id, row.name, locked.map(r => ({ id: r.id, label: pieceOf(r.piece)?.label ?? roomOf(r.piece)?.label ?? r.piece }))),
  ])
  const lockedByName = (who?.data?.full_name as string | undefined) ?? null

  return NextResponse.json({
    collection: toCollection(row, lockedByName),
    /** The other edition of this bed: the Resort collection, or the Business hotel edition once it is made. */
    partnerId: row.pair_of ?? (business?.id as string | undefined) ?? null,
    pictures: rows.map(r => toPicture(r, urls.get(r.storage_path) ?? null, finals.get(r.id) ?? null, sizes)),
    sizes,
  })
}

const FABRIC_FAILED = 'The bed is locked, but its fabric could not be read. Check the FABRIC line of the design brief: every seat is made in it.'

/** Writes the fabric of the bed just locked into its brief. Null when done (or there is no brief yet), or the message to show. */
async function saveFabric(svc: SupabaseClient, id: string, storagePath: string): Promise<{ fabric: string | null; error: string | null }> {
  const picture = await readPicture(svc, storagePath)
  const fabric = picture && await readFabric(picture)
  // Read again after the wait: the brief may have been saved meanwhile.
  const brief = (await readCollection(svc, id))?.design_theme ?? null
  if (!isBrief(brief)) return { fabric: null, error: null } // the brief written later reads it (theme route)
  if (!fabric) return { fabric: null, error: FABRIC_FAILED }
  const { error } = await svc.from('hotel_catalog_collections').update({ design_theme: withFabric(brief!, fabric) }).eq('id', id)
  if (error) console.error('[hotel-catalog] fabric save failed:', error.message)
  return error ? { fabric: null, error: FABRIC_FAILED } : { fabric, error: null }
}

export async function DELETE(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'approve')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)
  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, MISSING)

  const problem = await deleteCollection(svc, id)
  if (problem) return fail(problem.status, problem.error)
  // The only record of who deleted it: the row is gone.
  console.info('[hotel-catalog] collection deleted:', id, 'by', auth.userId)
  return NextResponse.json({ ok: true })
}

export async function PATCH(req: Request, ctx: Context) {
  const startedAt = Date.now()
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

  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, MISSING)

  // Which piece is being locked or unlocked. To lock, the piece is the picture's own; to unlock, the caller names it.
  let piece = body.piece === undefined ? BED_PIECE : body.piece
  let storagePath = ''
  if (pictureId) {
    // Only a generated picture OF THIS COLLECTION can be locked: the id comes from the browser.
    const { data: picture } = await svc
      .from('hotel_catalog_pictures').select('id, piece, storage_path')
      .eq('id', pictureId).eq('collection_id', id).eq('kind', 'generated').maybeSingle()
    if (!picture) return fail(404, 'That picture no longer exists.')
    piece = picture.piece
    storagePath = picture.storage_path
  }
  /** After a lock is saved: its 4K picture, made now unless it is already there. */
  const answer = async (newBed = false) => {
    const [finalError, read] = await Promise.all([
      pictureId ? makeFinal(svc, id, pictureId, storagePath, startedAt + ROUTE_BUDGET_MS) : null,
      newBed ? saveFabric(svc, id, storagePath) : null,
    ])
    return NextResponse.json({ ok: true, finalError, fabric: read?.fabric ?? null, fabricError: read?.error ?? null })
  }
  // A room picture is locked the same way as a room piece: on its own picture, one per room.
  if (!pieceOf(piece) && !roomOf(piece)) return fail(400, 'Choose the piece to unlock.')
  const now = new Date().toISOString()

  // The king bed's lock is on the collection: the room pieces are made from it.
  if (piece === BED_PIECE) {
    // A Business bed is never unlocked. It is locked on its copy of the Resort bed or on that copy shown with the wall-hung
    // bedsides (the only bed pictures it can have); locking the same picture again makes a 4K picture that is missing.
    if (collection.edition === 'business' && !pictureId) return fail(409, BUSINESS_BED)
    const { error } = await svc.from('hotel_catalog_collections').update(
      pictureId
        ? { locked_picture_id: pictureId, locked_by: auth.userId, locked_at: now }
        : { locked_picture_id: null, locked_by: null, locked_at: null },
    ).eq('id', id)
    if (error) {
      console.error('[hotel-catalog] lock failed:', error.message)
      return fail(500, 'That could not be saved. Please try again.')
    }
    // Not when the same bed is locked again for its 4K picture: a line corrected by hand stays. A Business bed is a copy,
    // and its brief takes the line of its Resort edition.
    return answer(!!pictureId && pictureId !== collection.locked_picture_id && collection.edition === 'resort')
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
  return answer()
}
