// GET /api/image-editor/catalog/master                        the team's own pages, and every collection that can go in a catalogue
// PUT /api/image-editor/catalog/master  { pages, updatedAt }   save the pages (needs "Make and change pictures"); one left out
//                                                              of the list is deleted. The order of a catalogue is not saved.
//
// Hotel Catalog, the client's catalogue (owner, 24 and 25 Dec 2026). Makes no provider call and takes no picture credits.

import { NextResponse } from 'next/server'
import { CATALOG_BUCKET, BED_PIECE } from '@/lib/hotelCatalog/catalog'
import { BOE_PHOTOS, originalPath, replacedPath, type BoePhotoNow } from '@/lib/hotelCatalog/boePages'
import { cleanPages, extraPagePath, MAX_EXTRA_PAGES, type MasterCollection, type MasterPage } from '@/lib/hotelCatalog/master'
import { planSheets } from '@/lib/hotelCatalog/masterPdf'
import { readLocked, readMaster, readReplaced } from '@/lib/hotelCatalog/masterServer'
import { pendingPieces, piecesFor } from '@/lib/hotelCatalog/pieces'
import { authorizeCatalogCaller, fail, signPaths } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
// Never cached: the answer carries signed links to private pictures.
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'view')
  if (!auth.ok) return auth.response
  const { svc } = auth
  try {
    const [{ pages, collections, updatedAt }, replaced] = await Promise.all([readMaster(svc), readReplaced(svc)])
    const photoPath = (key: string) => replaced.has(key) ? replacedPath(key) : originalPath(key)
    const locked = await readLocked(svc, collections)
    const beds = new Map(locked.filter(r => r.piece === BED_PIECE).map(r => [r.collection_id, r.storage_path]))
    const urls = await signPaths(svc, [...pages.map(p => extraPagePath(p.id)), ...beds.values(), ...BOE_PHOTOS.map(p => photoPath(p.key))])
    const answer: { pages: MasterPage[]; collections: MasterCollection[]; photos: BoePhotoNow[]; updatedAt: string | null } = {
      updatedAt,
      photos: BOE_PHOTOS.map(p => ({ key: p.key, url: urls.get(photoPath(p.key)) ?? null, replaced: replaced.has(p.key) })),
      pages: pages.map(p => ({ ...p, pictureUrl: urls.get(extraPagePath(p.id)) ?? null })),
      collections: collections.map(c => {
        const keys = new Set(locked.filter(r => r.collection_id === c.id).map(r => r.piece))
        const pieces = piecesFor(c.edition).filter(p => keys.has(p.key))
        return {
          id: c.id, title: c.catalogue?.title ?? c.name, detailed: !!c.catalogue, edition: c.edition,
          pictureUrl: urls.get(beds.get(c.id) ?? '') ?? null, pieces: pieces.length, pending: pendingPieces(c.edition, keys),
          sheets: 1 + planSheets(pieces.map(p => ({ key: p.key, name: p.label, size: '' }))).length,
        }
      }),
    }
    return NextResponse.json(answer)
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
  if (!Array.isArray(body.pages)) return fail(400, 'The request could not be read.')
  const pages = cleanPages(body.pages)
  if (pages.length > MAX_EXTRA_PAGES) return fail(400, `You can keep up to ${MAX_EXTRA_PAGES} pages of your own. Delete one first.`)

  try {
    const { pages: stored, updatedAt } = await readMaster(svc)
    const CHANGED = 'Someone else changed the saved pages. They have been loaded again: please make your change once more.'
    // An old copy must not undo another person's change, or delete the page they just added.
    if ((body.updatedAt ?? null) !== updatedAt) return fail(409, CHANGED)
    const now = new Date().toISOString()
    const row = { entries: pages, updated_at: now, updated_by: userId }
    const saved = updatedAt
      ? await svc.from('hotel_catalog_master').update(row).eq('id', true).eq('updated_at', updatedAt).select('updated_at')
      : await svc.from('hotel_catalog_master').insert({ id: true, ...row }).select('updated_at')
    if (saved.error && saved.error.code !== '23505') throw new Error(saved.error.message)
    if (saved.error || !saved.data?.length) return fail(409, CHANGED)
    // The pages are saved first: a file left behind is harmless, a listed page without its file is not.
    const gone = stored.filter(p => !pages.some(x => x.id === p.id)).map(p => extraPagePath(p.id))
    if (gone.length) {
      const removed = await svc.storage.from(CATALOG_BUCKET).remove(gone)
      if (removed.error) console.error('[hotel-catalog] page files left behind:', removed.error.message)
    }
    return NextResponse.json({ updatedAt: saved.data[0].updated_at as string })
  } catch (e) {
    console.error('[hotel-catalog] master save failed:', (e as Error).message)
    return fail(500, 'The pages could not be saved. Please try again.')
  }
}
