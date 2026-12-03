// Hotel Catalog, step 4: the 4K picture of a LOCKED design. SERVER ONLY.
//
// WHY ENLARGE, NOT MAKE AGAIN (owner decision, 3 Dec 2026): a picture made again at 4K is a new picture, and the wood,
// the handles or the proportions can drift from the one a person approved. SeedVR enlarges the approved picture
// itself (about $0.01 a picture, so no picture credits are taken). Tested on 6 pictures: wood grain and fabric come
// back sharper than plain resizing, the design unchanged.
//
// WHY THE RESIZE AFTER: SeedVR rounds its output to its own sizes (1200 x 896 at x3.2 came back 3840 x 2880, not
// 3840 x 2867). Stretching it back to the exact shape matched the original best (tested), so a 4K picture always has
// the locked picture's proportions.
//
// WHERE IT IS KEPT: '<collection>/final/<picture id>.jpg' in the same private bucket, beside the picture it was made
// from, so no table changes: a picture has a 4K version when that file exists.

import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { callFal, toDataUrl } from '@/lib/imageEditor/falRequest'
import { MODEL_ID as SEEDVR_MODEL, NOISE_SCALE, MAX_UPSCALE_FACTOR } from '@/lib/imageEditor/seedvrUpscale'
import { CATALOG_BUCKET } from './catalog'
import { readPicture } from './server'

export const FINAL_LONG_SIDE = 3840
export const finalFolder = (collectionId: string) => `${collectionId}/final`
export const finalPath = (collectionId: string, pictureId: string) => `${finalFolder(collectionId)}/${pictureId}.jpg`

/** The 4K size of a picture: the long side 3840, the same shape. */
export function finalSize(width: number, height: number): { width: number; height: number } {
  const scale = FINAL_LONG_SIDE / Math.max(width, height)
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** The enlargement asked for: the smallest that reaches 4K, rounded up so it cannot land short. */
export const finalFactor = (width: number, height: number) =>
  Math.min(MAX_UPSCALE_FACTOR, Math.ceil((FINAL_LONG_SIDE / Math.max(width, height)) * 100) / 100)

/** The ids of the pictures of a collection that have a 4K version. */
export async function finalIds(svc: SupabaseClient, collectionId: string): Promise<Set<string>> {
  // shortcut: one listing of up to 1000 files; a collection has about 20 locked pictures.
  const { data } = await svc.storage.from(CATALOG_BUCKET).list(finalFolder(collectionId), { limit: 1000 })
  return new Set((data ?? []).map(f => f.name.replace(/\.jpg$/, '')))
}

/** "Trial 1 - King bed 4K.jpg": a name a person can file, with nothing a file system refuses. */
export const downloadName = (collection: string, label: string) =>
  `${collection} - ${label} 4K.jpg`.replace(/[^\w .()-]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Short-lived download links of the 4K pictures there are, by picture id, each with a file name. */
export async function signFinals(
  svc: SupabaseClient, collectionId: string, collectionName: string, pictures: { id: string; label: string }[],
): Promise<Map<string, string>> {
  const links = new Map<string, string>()
  if (pictures.length === 0) return links
  const have = await finalIds(svc, collectionId)
  await Promise.all(pictures.filter(p => have.has(p.id)).map(async p => {
    const { data } = await svc.storage.from(CATALOG_BUCKET)
      .createSignedUrl(finalPath(collectionId, p.id), 3600, { download: downloadName(collectionName, p.label) })
    if (data?.signedUrl) links.set(p.id, data.signedUrl)
  }))
  return links
}

export const FINAL_FAILED = 'The design is locked, but its 4K picture could not be made. Press "Make the 4K picture" to try again.'

/**
 * Make the 4K picture of one locked picture, unless it already has one. One paid request, never retried.
 * Returns null when the 4K picture is there, or the message to show.
 */
export async function makeFinal(
  svc: SupabaseClient, collectionId: string, pictureId: string, storagePath: string, deadlineAt: number,
): Promise<string | null> {
  if ((await finalIds(svc, collectionId)).has(pictureId)) return null
  const apiKey = process.env.FAL_KEY
  if (!apiKey) return FINAL_FAILED
  const picture = await readPicture(svc, storagePath)
  if (!picture) return FINAL_FAILED
  const { width = 0, height = 0 } = await sharp(picture).metadata()
  if (!width || !height) return FINAL_FAILED

  const result = await callFal({
    modelId: SEEDVR_MODEL,
    body: {
      image_url: toDataUrl(picture, 'image/jpeg'),
      upscale_mode: 'factor',
      upscale_factor: finalFactor(width, height),
      output_format: 'png',
      noise_scale: NOISE_SCALE,
    },
    apiKey,
    deadlineAt,
    // A 4K PNG is about 12-14 MB: its download took 7-10 s in the tests, past the usual 8 s budget.
    downloadMs: 20_000,
    expect: 1,
  })
  if (!result.ok) {
    console.error('[hotel-catalog] 4K failed', { reason: result.reason, status: result.status, requestId: result.requestId, phase: result.phase })
    return FINAL_FAILED
  }

  const size = finalSize(width, height)
  const jpeg = await sharp(result.images[0].bytes)
    .resize(size.width, size.height, { fit: 'fill', kernel: 'lanczos3' })
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer()
  const { error } = await svc.storage.from(CATALOG_BUCKET)
    .upload(finalPath(collectionId, pictureId), jpeg, { contentType: 'image/jpeg', upsert: true })
  if (error) {
    console.error('[hotel-catalog] 4K save failed:', error.message)
    return FINAL_FAILED
  }
  return null
}
