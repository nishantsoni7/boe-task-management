// POST /api/image-editor/catalog/master/pdf  { ids, quality, title }   make the client's catalogue from these rows
//                                                                       (needs "Make and change pictures")
//
// One collection, several, or all: always in the master catalogue's order, from the LOCKED pictures of PUBLISHED
// collections only. The PDF is kept in the private bucket for KEEP_DAYS and answered as signed links, because a combined
// catalogue is larger than a direct answer may be. Makes no provider call and takes no picture credits.

import { NextResponse } from 'next/server'
import { CATALOG_BUCKET, MAX_NAME } from '@/lib/hotelCatalog/catalog'
import { bookFileName, PDF_FOLDER, QUALITIES, type Quality } from '@/lib/hotelCatalog/master'
import { CatalogueError, deleteOldCatalogues, KEEP_DAYS, makeCatalogue, readMaster } from '@/lib/hotelCatalog/masterServer'
import { authorizeCatalogCaller, fail } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300
/** The bucket's own limit (migration 20271066000000). */
const MAX_BYTES = 52_428_800
const FAILED = 'The catalogue could not be made. Please try again.'

export async function POST(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { svc } = auth
  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  const ids = new Set(Array.isArray(body.ids) ? body.ids : [])
  const quality = body.quality as Quality
  if (typeof body.quality !== 'string' || !Object.hasOwn(QUALITIES, body.quality)) return fail(400, 'Choose the kind of file.')
  const title = typeof body.title === 'string' ? body.title.replace(/\s+/g, ' ').trim() : ''
  if (!title || title.length > MAX_NAME) return fail(400, `Give the catalogue a name of up to ${MAX_NAME} characters.`)

  try {
    const { entries, published } = await readMaster(svc)
    const chosen = entries.filter(e => ids.has(e.id))
    if (chosen.length !== ids.size) return fail(409, 'The master catalogue has changed. Load the page again and choose once more.')
    if (!chosen.some(e => e.type === 'collection')) return fail(400, 'Choose at least one collection.')
    const waiting = published.find(c => ids.has(c.id) && !c.locked_picture_id)
    if (waiting) return fail(409, `The king bed of ${waiting.catalogue.title} is not locked. Lock it, or leave the collection out.`)

    const pdf = await makeCatalogue(svc, chosen, published, quality, title)
    if (pdf.byteLength > MAX_BYTES) return fail(413, `The catalogue came out at ${Math.round(pdf.byteLength / 1_048_576)} MB; the limit is 50 MB. Choose a smaller kind of file or fewer collections.`)
    const path = `${PDF_FOLDER}/${crypto.randomUUID()}.pdf`
    const store = svc.storage.from(CATALOG_BUCKET)
    const { error } = await store.upload(path, pdf, { contentType: 'application/pdf', upsert: false })
    if (error) throw new Error(`upload: ${error.message}`)
    const fileName = bookFileName(title, new Date())
    const seconds = KEEP_DAYS * 86_400
    const [view, download] = await Promise.all([store.createSignedUrl(path, seconds), store.createSignedUrl(path, seconds, { download: fileName })])
    if (!view.data || !download.data) throw new Error(`links: ${(view.error ?? download.error)?.message}`)
    await deleteOldCatalogues(svc, Date.now()).catch(e => console.warn('[hotel-catalog] old catalogues not cleared:', (e as Error).message))
    return NextResponse.json({ url: view.data.signedUrl, downloadUrl: download.data.signedUrl, fileName, bytes: pdf.byteLength, days: KEEP_DAYS })
  } catch (e) {
    console.error('[hotel-catalog] catalogue failed:', (e as Error).message)
    return fail(500, e instanceof CatalogueError ? e.message : FAILED)
  }
}
