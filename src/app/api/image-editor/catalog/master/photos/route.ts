// POST   /api/image-editor/catalog/master/photos?key=...   body = a JPEG cut to its frame in the browser: used on BOE's own page
//                                                          in every catalogue made from now on (needs "Lock designs")
// DELETE /api/image-editor/catalog/master/photos?key=...   back to the first photo, which is always kept
//
// Hotel Catalog, BOE's own pages (owner, 25 Dec 2026). Makes no provider call and takes no picture credits.

import { NextResponse } from 'next/server'
import { sniffImageFormat } from '@/lib/xlsxMediaOptimizer'
import { boePhotoOf, replacedPath } from '@/lib/hotelCatalog/boePages'
import { CATALOG_BUCKET, MAX_REFERENCE_BYTES } from '@/lib/hotelCatalog/catalog'
import { authorizeCatalogCaller, fail } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// The key becomes part of a file's path, so only a key of the fixed list is ever used.
const photoIn = (req: Request) => boePhotoOf(new URL(req.url).searchParams.get('key'))

export async function POST(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'approve')
  if (!auth.ok) return auth.response
  const photo = photoIn(req)
  if (!photo) return fail(404, 'That photo is not on a page.')
  // The declared length is checked before the body is read, so an oversized upload is not pulled into memory.
  if (Number(req.headers.get('content-length') ?? 0) > MAX_REFERENCE_BYTES) return fail(413, 'That photo is too large.')
  const bytes = new Uint8Array(await req.arrayBuffer())
  if (bytes.length === 0 || bytes.length > MAX_REFERENCE_BYTES) return fail(413, 'That photo is too large.')
  if (sniffImageFormat(bytes) !== 'jpeg') return fail(422, 'That photo could not be read. Try another file.')

  const { error } = await auth.svc.storage.from(CATALOG_BUCKET).upload(replacedPath(photo.key), bytes, { contentType: 'image/jpeg', upsert: true, cacheControl: '0' })
  if (error) {
    console.error('[hotel-catalog] photo upload failed:', error.message)
    return fail(500, 'The photo could not be stored. Please try again.')
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'approve')
  if (!auth.ok) return auth.response
  const photo = photoIn(req)
  if (!photo) return fail(404, 'That photo is not on a page.')
  const { error } = await auth.svc.storage.from(CATALOG_BUCKET).remove([replacedPath(photo.key)])
  if (error) {
    console.error('[hotel-catalog] photo removal failed:', error.message)
    return fail(500, 'The first photo could not be brought back. Please try again.')
  }
  return NextResponse.json({ ok: true })
}
