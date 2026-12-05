// GET  /api/image-editor/catalog/collections            every collection, newest first, each with a cover picture
// POST /api/image-editor/catalog/collections  { name }  start a collection (needs Use)
// POST /api/image-editor/catalog/collections  { businessOf }  make the Business hotel edition of a Resort collection
//                                             with a locked bed (needs Use); answers the one already made if there is one
//
// Hotel Catalog, step 1. Shared with everyone who can open the Image Editor. Makes no provider call.

import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BED_PIECE, CATALOG_BUCKET, nameProblem, picturePath, UUID, type CatalogCollectionCard } from '@/lib/hotelCatalog/catalog'
import { finalPath } from '@/lib/hotelCatalog/finals'
import { pieceOf } from '@/lib/hotelCatalog/pieces'
import {
  authorizeCatalogCaller, COLLECTION_COLUMNS, fail, PICTURE_COLUMNS, readCollection, signPaths, toCollection,
  type CollectionRow, type PictureRow,
} from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
// Never cached: the answer carries signed links to private pictures.
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'view')
  if (!auth.ok) return auth.response
  const { svc } = auth

  // shortcut: the newest 100 collections and their newest 2000 pictures, add paging when a catalog outgrows that.
  const { data, error } = await svc
    .from('hotel_catalog_collections').select(COLLECTION_COLUMNS).order('created_at', { ascending: false }).limit(100)
  if (error) {
    console.error('[hotel-catalog] list failed:', error.message)
    return fail(500, 'The collections could not be loaded.')
  }
  const rows = (data ?? []) as CollectionRow[]
  if (rows.length === 0) return NextResponse.json({ collections: [] })

  const { data: pictureData } = await svc
    .from('hotel_catalog_pictures').select('id, collection_id, piece, storage_path, locked_at')
    .eq('kind', 'generated').in('collection_id', rows.map(r => r.id))
    .order('created_at', { ascending: false }).limit(2000)
  const pictures = (pictureData ?? []) as Array<{
    id: string; collection_id: string; piece: string; storage_path: string; locked_at: string | null
  }>

  // The cover is the locked bed when there is one, otherwise the newest bed picture.
  const cover = new Map<string, string>()
  const count = new Map<string, number>()
  const lockedPieces = new Map<string, number>()
  for (const row of rows) {
    const mine = pictures.filter(p => p.collection_id === row.id)
    const beds = mine.filter(p => p.piece === BED_PIECE)
    count.set(row.id, beds.length)
    // Room pictures (rooms.ts) are locked on their rows too; the card counts furniture only.
    lockedPieces.set(row.id, mine.filter(p => p.locked_at && pieceOf(p.piece)).length)
    const chosen = beds.find(p => p.id === row.locked_picture_id) ?? beds[0]
    if (chosen) cover.set(row.id, chosen.storage_path)
  }
  const urls = await signPaths(svc, [...cover.values()])

  const collections: CatalogCollectionCard[] = rows.map(row => ({
    ...toCollection(row),
    coverUrl: urls.get(cover.get(row.id) ?? '') ?? null,
    pictureCount: count.get(row.id) ?? 0,
    lockedPieces: lockedPieces.get(row.id) ?? 0,
  }))
  return NextResponse.json({ collections })
}

export async function POST(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response

  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  if (body.businessOf !== undefined) return businessEdition(auth.svc, auth.userId, body.businessOf)
  const problem = nameProblem(body.name)
  if (problem) return fail(400, problem)

  const { data, error } = await auth.svc
    .from('hotel_catalog_collections')
    .insert({ name: (body.name as string).trim(), created_by: auth.userId })
    .select(COLLECTION_COLUMNS).single()
  if (error || !data) {
    console.error('[hotel-catalog] create failed:', error?.message)
    return fail(500, 'The collection could not be created. Please try again.')
  }
  return NextResponse.json({ collection: toCollection(data as CollectionRow) })
}

const COPY_FAILED = 'The Business hotel edition could not be made. Please try again.'

/**
 * Owner, 5 Dec 2026: the Business hotel edition of a Resort collection, made once, with a copy of its locked bed and
 * the bed photographs (the brief is written from them). The copies are made first, so a failure leaves no half-made
 * collection; the lock is set last, and a second press finishes a lock that failed.
 */
async function businessEdition(svc: SupabaseClient, userId: string, sourceId: unknown) {
  if (typeof sourceId !== 'string' || !UUID.test(sourceId)) return fail(400, 'Choose the collection.')
  const source = await readCollection(svc, sourceId)
  if (!source) return fail(404, 'That collection no longer exists.')
  if (source.edition !== 'resort') return fail(400, 'Make the Business hotel edition from the Resort collection.')
  if (!source.locked_picture_id) return fail(409, 'Lock the king bed first. The Business hotel edition starts from the locked bed.')

  const { data: sourcePictures, error: readError } = await svc
    .from('hotel_catalog_pictures').select(PICTURE_COLUMNS)
    .eq('collection_id', sourceId).eq('piece', BED_PIECE).order('created_at', { ascending: true })
  if (readError) return fail(500, COPY_FAILED)
  const bed = ((sourcePictures ?? []) as PictureRow[]).filter(p => p.kind === 'reference' || p.id === source.locked_picture_id)
  const lockedBed = bed.find(p => p.id === source.locked_picture_id)
  if (!lockedBed) return fail(409, 'The locked bed picture could not be found.')

  const { data: existing } = await svc.from('hotel_catalog_collections').select(COLLECTION_COLUMNS).eq('pair_of', sourceId).maybeSingle()
  if (existing) return finishLock(svc, existing as CollectionRow, source)

  const id = crypto.randomUUID()
  const copies = bed.map(p => ({ from: p, id: crypto.randomUUID() }))
  const store = svc.storage.from(CATALOG_BUCKET)
  const made: string[] = []
  for (const c of copies) {
    const to = picturePath(id, c.id)
    const { error } = await store.copy(c.from.storage_path, to)
    if (error) {
      console.error('[hotel-catalog] business edition copy failed:', error.message)
      if (made.length) await store.remove(made)
      return fail(500, COPY_FAILED)
    }
    made.push(to)
  }
  // The 4K picture of the locked bed. Without it the download waits for "Lock" to be pressed again (one paid request).
  const lockedCopy = copies.find(c => c.from.id === lockedBed.id)!
  const final = await store.copy(finalPath(sourceId, lockedBed.id), finalPath(id, lockedCopy.id))
  if (!final.error) made.push(finalPath(id, lockedCopy.id))

  const { data: row, error: insertError } = await svc.from('hotel_catalog_collections')
    .insert({ id, name: source.name, created_by: userId, edition: 'business', pair_of: sourceId })
    .select(COLLECTION_COLUMNS).single()
  if (insertError || !row) {
    console.error('[hotel-catalog] business edition insert failed:', insertError?.message)
    await store.remove(made)
    // Two presses at once: the unique index let one through.
    if (insertError?.code === '23505') return fail(409, 'The Business hotel edition is being made. Open the collection list again.')
    return fail(500, COPY_FAILED)
  }
  const { error: picturesError } = await svc.from('hotel_catalog_pictures').insert(copies.map(c => ({
    id: c.id, collection_id: id, piece: BED_PIECE, kind: c.from.kind, storage_path: picturePath(id, c.id),
    created_by: userId, sizes: c.from.sizes,
  })))
  if (picturesError) {
    console.error('[hotel-catalog] business edition pictures failed:', picturesError.message)
    await svc.from('hotel_catalog_collections').delete().eq('id', id)
    await store.remove(made)
    return fail(500, COPY_FAILED)
  }
  return finishLock(svc, row as CollectionRow, source)
}

/** Locks the edition's copy of the bed, with the Resort lock's approver and time, unless it is locked already. */
async function finishLock(svc: SupabaseClient, edition: CollectionRow, source: CollectionRow) {
  if (edition.locked_picture_id) return NextResponse.json({ collection: toCollection(edition) })
  const { data: bed } = await svc.from('hotel_catalog_pictures').select('id')
    .eq('collection_id', edition.id).eq('piece', BED_PIECE).eq('kind', 'generated').limit(1).maybeSingle()
  if (!bed) return fail(500, COPY_FAILED)
  const { data, error } = await svc.from('hotel_catalog_collections')
    .update({ locked_picture_id: bed.id, locked_by: source.locked_by, locked_at: source.locked_at ?? new Date().toISOString() })
    .eq('id', edition.id).select(COLLECTION_COLUMNS).single()
  if (error || !data) {
    console.error('[hotel-catalog] business edition lock failed:', error?.message)
    return fail(500, COPY_FAILED)
  }
  return NextResponse.json({ collection: toCollection(data as CollectionRow) })
}
