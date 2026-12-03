// POST   /api/image-editor/catalog/collections/[id]/references               body = one JPEG (already shrunk in the browser)
// DELETE /api/image-editor/catalog/collections/[id]/references?picture=<id>  remove a photograph added by mistake
//
// The photographs of the REAL bed that a collection is built from (up to MAX_REFERENCES). Needs Use. Refused while
// the bed is locked. Makes no provider call and spends nothing.

import { NextResponse } from 'next/server'
import { sniffImageFormat } from '@/lib/xlsxMediaOptimizer'
import {
  BED_PIECE, CATALOG_BUCKET, MAX_REFERENCE_BYTES, MAX_REFERENCES, picturePath, UUID,
} from '@/lib/hotelCatalog/catalog'
import {
  authorizeCatalogCaller, fail, LOCKED, PICTURE_COLUMNS, readCollection, signPaths, toPicture, type PictureRow,
} from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ id: string }> }
const MISSING = 'That collection no longer exists.'

export async function POST(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)

  // The declared length is checked before the body is read, so an oversized upload is not pulled into memory.
  if (Number(req.headers.get('content-length') ?? 0) > MAX_REFERENCE_BYTES) return fail(413, 'That photograph is too large.')
  const bytes = new Uint8Array(await req.arrayBuffer())
  if (bytes.length === 0 || bytes.length > MAX_REFERENCE_BYTES) return fail(413, 'That photograph is too large.')
  if (sniffImageFormat(bytes) !== 'jpeg') return fail(422, 'That photograph could not be read. Try another one.')

  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, MISSING)
  if (collection.locked_picture_id) return fail(409, LOCKED)

  const { count } = await svc
    .from('hotel_catalog_pictures').select('id', { count: 'exact', head: true }).eq('collection_id', id).eq('kind', 'reference')
  if ((count ?? 0) >= MAX_REFERENCES) return fail(409, `A collection takes up to ${MAX_REFERENCES} photographs. Remove one first.`)

  const pictureId = crypto.randomUUID()
  const path = picturePath(id, pictureId)
  const stored = await svc.storage.from(CATALOG_BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: false })
  if (stored.error) {
    console.error('[hotel-catalog] reference upload failed:', stored.error.message)
    return fail(500, 'The photograph could not be stored. Please try again.')
  }
  const { data, error } = await svc
    .from('hotel_catalog_pictures')
    .insert({ id: pictureId, collection_id: id, piece: BED_PIECE, kind: 'reference', storage_path: path, created_by: auth.userId })
    .select(PICTURE_COLUMNS).single()
  if (error || !data) {
    // The row is the only record of the object, so an object without one is removed again.
    await svc.storage.from(CATALOG_BUCKET).remove([path])
    console.error('[hotel-catalog] reference row failed:', error?.message)
    return fail(500, 'The photograph could not be stored. Please try again.')
  }
  const urls = await signPaths(svc, [path])
  return NextResponse.json({ picture: toPicture(data as PictureRow, urls.get(path) ?? null) })
}

export async function DELETE(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const { id } = await ctx.params
  const pictureId = new URL(req.url).searchParams.get('picture') ?? ''
  if (!UUID.test(id) || !UUID.test(pictureId)) return fail(404, 'That photograph no longer exists.')

  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, MISSING)
  if (collection.locked_picture_id) return fail(409, LOCKED)

  // Photographs only: a generated picture is part of the design's history and is not removed here.
  const { data: picture } = await svc
    .from('hotel_catalog_pictures').select('id, storage_path')
    .eq('id', pictureId).eq('collection_id', id).eq('kind', 'reference').maybeSingle()
  if (!picture) return fail(404, 'That photograph no longer exists.')

  // Object first, then row: a row without its object is harmless, an object without its row is lost for good.
  const removed = await svc.storage.from(CATALOG_BUCKET).remove([picture.storage_path as string])
  if (removed.error) return fail(500, 'The photograph could not be removed. Please try again.')
  const { error } = await svc.from('hotel_catalog_pictures').delete().eq('id', pictureId)
  if (error) return fail(500, 'The photograph could not be removed. Please try again.')
  return NextResponse.json({ ok: true })
}
