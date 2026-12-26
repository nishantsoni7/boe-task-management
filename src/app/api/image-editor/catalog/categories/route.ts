// POST   /api/image-editor/catalog/categories  { name }                          add a category
// PATCH  /api/image-editor/catalog/categories  { id, name }                      rename it
// DELETE /api/image-editor/catalog/categories?id=<id>                            delete it; the collections in it stay
// PUT    /api/image-editor/catalog/categories  { collectionIds, add, remove }    put collections in and take them out
//
// Hotel Catalog, categories (owner, 26 Dec 2026). Every one needs "Make and change pictures". They are read with the
// collections list. Makes no provider call.

import { NextResponse } from 'next/server'
import { categoryNameProblem, cleanCategoryName, idList, MAX_CATEGORIES, UUID } from '@/lib/hotelCatalog/catalog'
import { authorizeCatalogCaller, fail } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const GONE = 'That category no longer exists. Reload the page.'
const FAILED = 'That could not be saved. Please try again.'
const taken = (name: string) => `There is already a category called ${name}.`

const readBody = async (req: Request) => (await req.json().catch(() => null)) as Record<string, unknown> | null

export async function POST(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const body = await readBody(req)
  const problem = categoryNameProblem(body?.name)
  if (problem) return fail(400, problem)
  const name = cleanCategoryName(body!.name as string)

  const { count, error: countError } = await auth.svc.from('hotel_catalog_categories').select('id', { count: 'exact', head: true })
  if (countError) return fail(500, FAILED)
  if ((count ?? 0) >= MAX_CATEGORIES) return fail(409, `There can be up to ${MAX_CATEGORIES} categories. Delete one first.`)
  const { data, error } = await auth.svc.from('hotel_catalog_categories').insert({ name, created_by: auth.userId }).select('id, name').single()
  if (error?.code === '23505') return fail(409, taken(name))
  if (error || !data) {
    console.error('[hotel-catalog] category create failed:', error?.message)
    return fail(500, FAILED)
  }
  return NextResponse.json({ category: data })
}

export async function PATCH(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const body = await readBody(req)
  if (typeof body?.id !== 'string' || !UUID.test(body.id)) return fail(404, GONE)
  const problem = categoryNameProblem(body.name)
  if (problem) return fail(400, problem)
  const name = cleanCategoryName(body.name as string)

  const { data, error } = await auth.svc.from('hotel_catalog_categories').update({ name }).eq('id', body.id).select('id, name').maybeSingle()
  if (error?.code === '23505') return fail(409, taken(name))
  if (error) {
    console.error('[hotel-catalog] category rename failed:', error.message)
    return fail(500, FAILED)
  }
  if (!data) return fail(404, GONE)
  return NextResponse.json({ category: data })
}

export async function DELETE(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!UUID.test(id)) return fail(404, GONE)
  // Its links to collections go with it (on delete cascade); no collection or picture is touched.
  const { error } = await auth.svc.from('hotel_catalog_categories').delete().eq('id', id)
  if (error) {
    console.error('[hotel-catalog] category delete failed:', error.message)
    return fail(500, 'The category could not be deleted. Please try again.')
  }
  return NextResponse.json({ ok: true })
}

export async function PUT(req: Request) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const body = await readBody(req)
  const collectionIds = idList(body?.collectionIds, 100), add = idList(body?.add, MAX_CATEGORIES), remove = idList(body?.remove, MAX_CATEGORIES)
  if (!collectionIds?.length || !add || !remove) return fail(400, 'The request could not be read.')

  // The two editions of one bed share its categories, so the row is kept on the Resort collection.
  const { data: rows, error: readError } = await svc.from('hotel_catalog_collections').select('id, pair_of').in('id', collectionIds)
  if (readError) return fail(500, FAILED)
  const beds = [...new Set((rows ?? []).map(r => (r.pair_of ?? r.id) as string))]
  if (!beds.length) return fail(404, 'That collection no longer exists.')

  // Put in first, then take out: a failure between the two leaves a bed in one category too many, never in none.
  if (add.length) {
    const { error } = await svc.from('hotel_catalog_collection_categories').upsert(
      beds.flatMap(collection_id => add.map(category_id => ({ collection_id, category_id }))),
      { onConflict: 'collection_id,category_id', ignoreDuplicates: true },
    )
    if (error?.code === '23503') return fail(409, 'A category or collection was deleted meanwhile. Reload the page.')
    if (error) {
      console.error('[hotel-catalog] categories save failed:', error.message)
      return fail(500, FAILED)
    }
  }
  if (remove.length) {
    const { error } = await svc.from('hotel_catalog_collection_categories').delete().in('collection_id', beds).in('category_id', remove)
    if (error) {
      console.error('[hotel-catalog] categories remove failed:', error.message)
      return fail(500, FAILED)
    }
  }
  return NextResponse.json({ ok: true })
}
