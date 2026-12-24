// Hotel Catalog: deleting a collection for good. SERVER ONLY.
//
// FILES FIRST, THEN ROWS (the order the pictures table was designed for, migration 20270907000000): a failure half way
// leaves the collection in the list, and pressing Delete again finishes it. The folders are listed instead of reading
// the paths from the rows, so the 4K pictures, which have no rows, and any stray file go too.
//
// The picture credit ledger is not touched: credits already spent stay counted.

import type { SupabaseClient } from '@supabase/supabase-js'
import { CATALOG_BUCKET, HAS_BUSINESS } from './catalog'
import { finalFolder } from './finals'

const FAILED = 'The collection could not be fully deleted. Please press Delete again.'
const PAGE = 1000

async function emptyFolder(svc: SupabaseClient, folder: string): Promise<string | null> {
  const store = svc.storage.from(CATALOG_BUCKET)
  for (;;) {
    const { data, error } = await store.list(folder, { limit: PAGE })
    if (error) return error.message
    // A folder inside this one is listed too, without an id.
    const files = (data ?? []).filter(f => f.id).map(f => `${folder}/${f.name}`)
    if (files.length === 0) return null
    const removed = await store.remove(files)
    if (removed.error) return removed.error.message
    // Nothing removed and no error: stop, or this would ask for the same files for ever.
    if (!removed.data?.length) return 'the files were not removed'
    if ((data ?? []).length < PAGE) return null
  }
}

/** Null when the collection is gone; otherwise the status and the sentence to show. */
export async function deleteCollection(svc: SupabaseClient, id: string): Promise<{ status: number; error: string } | null> {
  const failed = (step: string, reason: string) => {
    console.error(`[hotel-catalog] delete failed at the ${step}:`, reason)
    return { status: 500, error: FAILED }
  }
  const { data: business, error: pairError } = await svc
    .from('hotel_catalog_collections').select('id').eq('pair_of', id).limit(1)
  if (pairError) return failed('edition check', pairError.message)
  if (business?.length) return { status: 409, error: HAS_BUSINESS }

  for (const folder of [finalFolder(id), id]) {
    const problem = await emptyFolder(svc, folder)
    if (problem) return failed('files', problem)
  }
  const pictures = await svc.from('hotel_catalog_pictures').delete().eq('collection_id', id)
  if (pictures.error) return failed('pictures', pictures.error.message)
  // The database refuses this while a picture or a Business hotel edition still points here (one made this moment).
  const collection = await svc.from('hotel_catalog_collections').delete().eq('id', id)
  if (collection.error) return failed('collection', collection.error.message)
  return null
}
