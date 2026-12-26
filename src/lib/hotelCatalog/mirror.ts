// Hotel Catalog: a picture turned to face the other way. SERVER ONLY.
//
// Owner, 26 Dec 2026: every bed in the catalog faces one way (its foot towards the left). A mirrored picture is the
// approved picture itself, so nothing in the design can drift, no picture is made and no credits are taken.

import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CATALOG_BUCKET, MIRROR_INSTRUCTION, picturePath } from './catalog'
import { finalIds, finalPath } from './finals'
import { PICTURE_COLUMNS, readPicture, type PictureRow } from './server'

export const flop = (jpeg: Uint8Array) => sharp(jpeg).flop().jpeg({ quality: 95 }).toBuffer()

export type MirrorSource = { id: string; piece: string; storage_path: string; sizes: unknown }

/** Saves the mirrored picture as a new version, with its 4K picture when the first has one. Null when it failed. */
export async function mirrorPicture(svc: SupabaseClient, collectionId: string, source: MirrorSource, userId: string): Promise<PictureRow | null> {
  const current = await readPicture(svc, source.storage_path)
  if (!current) return null
  const id = crypto.randomUUID()
  const path = picturePath(collectionId, id)
  const files = svc.storage.from(CATALOG_BUCKET)
  const stored = await files.upload(path, await flop(current), { contentType: 'image/jpeg', upsert: false })
  if (stored.error) {
    console.error('[hotel-catalog] mirror upload failed:', stored.error.message)
    return null
  }
  const { data, error } = await svc.from('hotel_catalog_pictures').insert({
    id, collection_id: collectionId, piece: source.piece, kind: 'generated', storage_path: path,
    parent_id: source.id, instruction: MIRROR_INSTRUCTION, created_by: userId, sizes: source.sizes,
  }).select(PICTURE_COLUMNS).single()
  if (error || !data) {
    await files.remove([path])
    console.error('[hotel-catalog] mirror row failed:', error?.message)
    return null
  }
  // Best effort: without it, locking makes the 4K picture as it does for any other version.
  if ((await finalIds(svc, collectionId)).has(source.id)) {
    const large = await readPicture(svc, finalPath(collectionId, source.id))
    if (large) await files.upload(finalPath(collectionId, id), await flop(large), { contentType: 'image/jpeg', upsert: true })
  }
  return data as PictureRow
}
