// GET  /api/image-editor/catalog/collections            every collection, newest first, each with a cover picture
// POST /api/image-editor/catalog/collections  { name }  start a collection (needs Use)
//
// Hotel Catalog, step 1. Shared with everyone who can open the Image Editor. Makes no provider call.

import { NextResponse } from 'next/server'
import { BED_PIECE, nameProblem, type CatalogCollectionCard } from '@/lib/hotelCatalog/catalog'
import { pieceOf } from '@/lib/hotelCatalog/pieces'
import {
  authorizeCatalogCaller, COLLECTION_COLUMNS, fail, signPaths, toCollection, type CollectionRow,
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
