// PUT /api/image-editor/catalog/collections/[id]/publish  { sheet, published }   what the client reads about this collection,
//                                                          and whether it is in the client's catalogue (needs "Lock designs")

import { NextResponse } from 'next/server'
import { UUID } from '@/lib/hotelCatalog/catalog'
import { cleanSheet } from '@/lib/hotelCatalog/master'
import { authorizeCatalogCaller, COLLECTION_COLUMNS, fail, readCollection, toCollection, type CollectionRow } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ id: string }> }
const MISSING = 'That collection no longer exists.'

export async function PUT(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'approve')
  if (!auth.ok) return auth.response
  const { svc, userId } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)
  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  if (typeof body.published !== 'boolean') return fail(400, 'The request could not be read.')
  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, MISSING)
  const sheet = cleanSheet(body.sheet, collection.edition)
  if (typeof sheet === 'string') return fail(400, sheet)
  if (body.published && !collection.locked_picture_id) return fail(409, 'Lock the king bed first. The catalogue is made from the locked pictures.')

  const { data, error } = await svc.from('hotel_catalog_collections').update({
    catalogue: sheet,
    // Saving a change to a published collection keeps the day it was published, and so its place in the list.
    published_at: body.published ? collection.published_at ?? new Date().toISOString() : null,
    published_by: body.published ? (collection.published_at ? collection.published_by : userId) : null,
  }).eq('id', id).select(COLLECTION_COLUMNS).single()
  if (error || !data) {
    console.error('[hotel-catalog] publish failed:', error?.message)
    return fail(500, 'That could not be saved. Please try again.')
  }
  return NextResponse.json({ collection: toCollection(data as CollectionRow) })
}
