// POST /api/image-editor/catalog/master/pdf  { ids, quality, title }   make the client's catalogue from these rows
//                                                                       (needs "Make and change pictures")
//
// One collection, several, or all: in the order sent, from LOCKED pictures only. The PDF is kept in the private bucket for KEEP_DAYS and answered as signed links, because a combined
// catalogue is larger than a direct answer may be. Makes no provider call and takes no picture credits.

import { NextResponse } from 'next/server'
import { CATALOG_BUCKET, MAX_NAME } from '@/lib/hotelCatalog/catalog'
import { BOE_PAGES } from '@/lib/hotelCatalog/boePages'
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
  // In the order given: the order is the person's, chosen for this PDF.
  const ids = [...new Set<unknown>(Array.isArray(body.ids) ? body.ids : [])]
  const quality = body.quality as Quality
  if (typeof body.quality !== 'string' || !Object.hasOwn(QUALITIES, body.quality)) return fail(400, 'Choose the kind of file.')
  const title = typeof body.title === 'string' ? body.title.replace(/\s+/g, ' ').trim() : ''
  if (!title || title.length > MAX_NAME) return fail(400, `Give the catalogue a name of up to ${MAX_NAME} characters.`)

  try {
    const { pages, collections } = await readMaster(svc)
    const known = new Map<unknown, (typeof BOE_PAGES)[number] | (typeof pages)[number] | (typeof collections)[number]>([...BOE_PAGES, ...pages, ...collections].map(e => [e.id, e]))
    const chosen = ids.flatMap(id => known.get(id) ?? [])
    if (chosen.length !== ids.length) return fail(409, 'A page or collection you chose is no longer available. Load this page again.')
    if (!chosen.some(e => 'edition' in e)) return fail(400, 'Choose at least one collection.')

    const pdf = await makeCatalogue(svc, chosen, quality, title)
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
