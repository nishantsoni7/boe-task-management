// PUT /api/image-editor/catalog/collections/[id]/details  { sheet }   what the client reads about this collection: its name,
//                                                          finishes and product codes (needs "Lock designs")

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
  const { svc } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)
  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, MISSING)
  const sheet = cleanSheet(body.sheet, collection.edition)
  if (typeof sheet === 'string') return fail(400, sheet)

  const { data, error } = await svc.from('hotel_catalog_collections')
    .update({ catalogue: sheet }).eq('id', id).select(COLLECTION_COLUMNS).single()
  if (error || !data) {
    console.error('[hotel-catalog] client details failed:', error?.message)
    return fail(500, 'That could not be saved. Please try again.')
  }
  return NextResponse.json({ collection: toCollection(data as CollectionRow) })
}
