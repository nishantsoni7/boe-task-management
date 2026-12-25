// POST /api/image-editor/catalog/master/pages   body = one page as a JPEG (made in the browser from a picture or a PDF page)
//
// Stores the page's picture and answers its id; the screen then saves it in the list (PUT .../master), which is what puts it
// in the catalogue. Needs "Make and change pictures". Makes no provider call.
// shortcut: a page whose list save fails leaves one file behind in 'master/'; sweep that folder if it ever matters.

import { NextResponse } from 'next/server'
import { sniffImageFormat } from '@/lib/xlsxMediaOptimizer'
import { CATALOG_BUCKET, MAX_REFERENCE_BYTES } from '@/lib/hotelCatalog/catalog'
import { extraPagePath } from '@/lib/hotelCatalog/master'
import { authorizeCatalogCaller, fail } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  // The declared length is checked before the body is read, so an oversized upload is not pulled into memory.
  if (Number(req.headers.get('content-length') ?? 0) > MAX_REFERENCE_BYTES) return fail(413, 'That page is too large.')
  const bytes = new Uint8Array(await req.arrayBuffer())
  if (bytes.length === 0 || bytes.length > MAX_REFERENCE_BYTES) return fail(413, 'That page is too large.')
  if (sniffImageFormat(bytes) !== 'jpeg') return fail(422, 'That page could not be read. Try another file.')

  const id = crypto.randomUUID()
  const { error } = await auth.svc.storage.from(CATALOG_BUCKET).upload(extraPagePath(id), bytes, { contentType: 'image/jpeg', upsert: false })
  if (error) {
    console.error('[hotel-catalog] page upload failed:', error.message)
    return fail(500, 'The page could not be stored. Please try again.')
  }
  return NextResponse.json({ id })
}
