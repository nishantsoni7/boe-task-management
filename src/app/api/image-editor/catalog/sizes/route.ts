// GET /api/image-editor/catalog/sizes              the standard sizes new pictures are made at (needs the Hotel Catalog)
// PUT /api/image-editor/catalog/sizes  { sizes }    save new standard sizes (needs "Lock designs")
//
// Hotel Catalog, standard sizes (owner, 3 Dec 2026). Every NEW picture follows the saved sizes; a picture made
// earlier keeps the sizes it was made at (src/lib/hotelCatalog/sizes.ts). Makes no provider call.

import { NextResponse } from 'next/server'
import { authorizeCatalogCaller, fail, readSizes } from '@/lib/hotelCatalog/server'
import { completeSizes, sizesProblem } from '@/lib/hotelCatalog/sizes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'view')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const { sizes, updatedAt, updatedBy } = await readSizes(svc)
  const { data: who } = updatedBy ? await svc.from('users').select('full_name').eq('id', updatedBy).maybeSingle() : { data: null }
  return NextResponse.json({ sizes, updatedAt, updatedByName: (who?.full_name as string | undefined) ?? null })
}

export async function PUT(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'approve')
  if (!auth.ok) return auth.response
  const { svc, userId } = auth

  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  const problem = sizesProblem(body.sizes)
  if (problem) return fail(400, problem)

  // Only the known pieces and numbers are kept (completeSizes drops anything else the browser sent).
  const sizes = completeSizes(body.sizes)
  const { error } = await svc.from('hotel_catalog_sizes')
    .upsert({ id: true, sizes, updated_at: new Date().toISOString(), updated_by: userId })
  if (error) {
    console.error('[hotel-catalog] sizes save failed:', error.message)
    return fail(500, 'The sizes could not be saved. Please try again.')
  }
  return NextResponse.json({ sizes })
}
