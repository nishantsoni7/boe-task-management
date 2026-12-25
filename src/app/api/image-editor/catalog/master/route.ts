// GET /api/image-editor/catalog/master                          the master catalogue, in order, each row with its picture
// PUT /api/image-editor/catalog/master  { entries, updatedAt }   save the order and the page names (needs "Make and change
//                                                                pictures"); a page left out of the list is deleted
//
// Hotel Catalog, the client's catalogue (owner, 24 Dec 2026). Makes no provider call and takes no picture credits.

import { NextResponse } from 'next/server'
import { CATALOG_BUCKET, BED_PIECE } from '@/lib/hotelCatalog/catalog'
import { cleanEntries, extraPagePath, MAX_EXTRA_PAGES, withPublished, type MasterRow } from '@/lib/hotelCatalog/master'
import { readLocked, readMaster } from '@/lib/hotelCatalog/masterServer'
import { pieceOf } from '@/lib/hotelCatalog/pieces'
import { authorizeCatalogCaller, fail, signPaths } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
// Never cached: the answer carries signed links to private pictures.
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'view')
  if (!auth.ok) return auth.response
  const { svc } = auth
  try {
    const { entries, published, updatedAt } = await readMaster(svc)
    const locked = await readLocked(svc, published)
    const beds = new Map(locked.filter(r => r.piece === BED_PIECE).map(r => [r.collection_id, r.storage_path]))
    const pictureOf = (e: { type: string; id: string }) => e.type === 'page' ? extraPagePath(e.id) : beds.get(e.id)
    const urls = await signPaths(svc, entries.flatMap(e => pictureOf(e) ?? []))
    const rows: MasterRow[] = entries.map(e => {
      const pictureUrl = urls.get(pictureOf(e) ?? '') ?? null
      if (e.type === 'page') return { ...e, title: e.label, pictureUrl }
      const c = published.find(p => p.id === e.id)!
      return {
        ...e, title: c.catalogue.title, pictureUrl, edition: c.edition, waiting: !c.locked_picture_id,
        pieces: locked.filter(r => r.collection_id === e.id && pieceOf(r.piece)).length,
      }
    })
    return NextResponse.json({ rows, updatedAt })
  } catch (e) {
    console.error('[hotel-catalog] master read failed:', (e as Error).message)
    return fail(500, 'The master catalogue could not be loaded.')
  }
}

export async function PUT(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { svc, userId } = auth
  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  if (!Array.isArray(body.entries)) return fail(400, 'The request could not be read.')
  const wanted = cleanEntries(body.entries)
  if (wanted.filter(e => e.type === 'page').length > MAX_EXTRA_PAGES) return fail(400, `The master catalogue takes up to ${MAX_EXTRA_PAGES} pages of your own. Remove one first.`)

  try {
    const { stored, published, updatedAt } = await readMaster(svc)
    const CHANGED = 'Someone else changed the master catalogue. It has been loaded again: please make your change once more.'
    // An old copy must not undo another person's change, or delete the page they just added.
    if ((body.updatedAt ?? null) !== updatedAt) return fail(409, CHANGED)
    const entries = withPublished(wanted, published.map(c => c.id))
    const now = new Date().toISOString()
    const row = { entries, updated_at: now, updated_by: userId }
    const saved = updatedAt
      ? await svc.from('hotel_catalog_master').update(row).eq('id', true).eq('updated_at', updatedAt).select('updated_at')
      : await svc.from('hotel_catalog_master').insert({ id: true, ...row }).select('updated_at')
    if (saved.error && saved.error.code !== '23505') throw new Error(saved.error.message)
    if (saved.error || !saved.data?.length) return fail(409, CHANGED)
    // The list is saved first: a file left behind is harmless, a listed page without its file is not.
    const gone = stored.filter(e => e.type === 'page' && !entries.some(x => x.id === e.id)).map(e => extraPagePath(e.id))
    if (gone.length) {
      const removed = await svc.storage.from(CATALOG_BUCKET).remove(gone)
      if (removed.error) console.error('[hotel-catalog] page files left behind:', removed.error.message)
    }
    return NextResponse.json({ updatedAt: saved.data[0].updated_at as string })
  } catch (e) {
    console.error('[hotel-catalog] master save failed:', (e as Error).message)
    return fail(500, 'The master catalogue could not be saved. Please try again.')
  }
}
