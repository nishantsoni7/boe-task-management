// Hotel Catalog: reading what can go in a catalogue and turning it into the PDF's entries. SERVER ONLY (service role).
//
// Only what a client may read leaves here: the client's name for it, the locked pictures, sizes and finish names. The brief, the
// prompts, who made what and the credits are never read for it.

import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BOE_PHOTOS, BOE_REPLACED, originalPath, replacedPath, type BoePage } from './boePages'
import { MATERIALS } from './catalogPdf'
import { BED_PIECE, CATALOG_BUCKET, type Edition } from './catalog'
import { finalIds, finalPath } from './finals'
import { buildBook, isLargePicture, type BookEntry } from './masterPdf'
import {
  catalogueSize, cleanPages, EDITION_LINE, extraPagePath, PDF_FOLDER, QUALITIES,
  type CatalogueSheet, type Quality, type SavedPage,
} from './master'
import { piecesFor } from './pieces'
import { ROOMS } from './rooms'
import { completeSizes } from './sizes'
import { readPicture } from './server'

export type BookRow = { id: string; name: string; edition: Edition; locked_picture_id: string; catalogue: CatalogueSheet | null }
export type LockedRow = { id: string; collection_id: string; piece: string; storage_path: string; sizes: unknown }

/** The team's saved pages, and every collection whose king bed is locked. Throws when the database cannot be read. */
export async function readMaster(svc: SupabaseClient) {
  const [saved, collections] = await Promise.all([
    svc.from('hotel_catalog_master').select('entries, updated_at').eq('id', true).maybeSingle(),
    svc.from('hotel_catalog_collections').select('id, name, edition, locked_picture_id, catalogue')
      .not('locked_picture_id', 'is', null).order('created_at', { ascending: false }),
  ])
  const error = saved.error ?? collections.error
  if (error) throw new Error(`master catalogue could not be read: ${error.message}`)
  return {
    pages: cleanPages(saved.data?.entries), collections: (collections.data ?? []) as BookRow[],
    updatedAt: (saved.data?.updated_at as string | undefined) ?? null,
  }
}

/** The locked pictures of these collections: the king bed's lock is on the collection, every other on its picture. */
export async function readLocked(svc: SupabaseClient, collections: readonly BookRow[]): Promise<LockedRow[]> {
  if (collections.length === 0) return []
  const beds = collections.map(c => c.locked_picture_id)
  const columns = 'id, collection_id, piece, storage_path, sizes'
  // Read a few collections at a time: one answer holds 1,000 rows, and a collection has under 20.
  const rows: LockedRow[] = []
  for (let i = 0; i < collections.length; i += 40) {
    const { data, error } = await svc.from('hotel_catalog_pictures').select(columns).eq('kind', 'generated')
      .in('collection_id', collections.slice(i, i + 40).map(c => c.id)).not('locked_at', 'is', null).neq('piece', BED_PIECE)
    if (error) throw new Error(`locked pictures could not be read: ${error.message}`)
    rows.push(...(data ?? []) as LockedRow[])
  }
  for (let i = 0; i < beds.length; i += 40) {
    const { data, error } = await svc.from('hotel_catalog_pictures').select(columns).in('id', beds.slice(i, i + 40))
    if (error) throw new Error(`locked beds could not be read: ${error.message}`)
    rows.push(...(data ?? []) as LockedRow[])
  }
  return rows
}

/** Which photos of BOE's own pages have been replaced. Throws when the store cannot be read: a new photo is never quietly left out. */
export async function readReplaced(svc: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await svc.storage.from(CATALOG_BUCKET).list(BOE_REPLACED, { limit: 1000 })
  if (error) throw new Error(`BOE page photos could not be read: ${error.message}`)
  return new Set((data ?? []).map(f => f.name.replace(/\.jpg$/, '')))
}

const ROOM_CAPTIONS: Record<string, string> = { room_hero: 'Guest room view', room_entrance: 'Entrance view' }

/** A message made for the person, not for the log. */
export class CatalogueError extends Error {}

/** The PDF of these pages and collections, in this order. */
export async function makeCatalogue(svc: SupabaseClient, chosen: readonly (BoePage | SavedPage | BookRow)[], quality: Quality, title: string): Promise<Buffer> {
  const q = QUALITIES[quality]
  const shrink = (image: Buffer, longSide: number) =>
    sharp(image).rotate().resize(longSide, longSide, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: q.jpeg, mozjpeg: true }).toBuffer()
  const read = async (path: string, what: string) => {
    const bytes = await readPicture(svc, path)
    if (!bytes) throw new CatalogueError(`${what} could not be read. Please try again.`)
    return bytes
  }
  const [rows, replaced] = await Promise.all([readLocked(svc, chosen.filter(e => 'edition' in e)), chosen.some(e => 'key' in e) ? readReplaced(svc) : new Set<string>()])

  const entries = chosen.map((e): BookEntry => {
    if ('key' in e) return {
      kind: 'boe', page: e.key, label: e.label,
      photos: async () => new Map(await Promise.all(BOE_PHOTOS.filter(p => p.page === e.key).map(async p => {
        const own = replaced.has(p.key), bytes = await read(own ? replacedPath(p.key) : originalPath(p.key), `The photo "${p.label}"`)
        // Of some first photos only a part is shown, so they are kept large.
        return [p.key, { bytes: await shrink(bytes, p.part && !own ? Math.max(q.large, 1800) : q.large), replaced: own }] as const
      }))),
    }
    if (!('edition' in e)) return { kind: 'page', image: async () => shrink(await read(extraPagePath(e.id), `The page "${e.label}"`), Math.max(q.large, 1800)) }
    // Nobody has typed what the client reads yet: its own name, and no finish.
    const c = e, title = c.catalogue?.title ?? c.name, finishes = c.catalogue ? [c.catalogue.wood, c.catalogue.fabric] : []
    const mine = new Map(rows.filter(r => r.collection_id === c.id).map(r => [r.piece, r]))
    return {
      kind: 'collection', title, edition: EDITION_LINE[c.edition], construction: MATERIALS,
      pieces: piecesFor(c.edition).filter(p => mine.has(p.key)).map(p => ({ key: p.key, name: p.label, size: catalogueSize(p.key, completeSizes(mine.get(p.key)!.sizes)), code: c.catalogue?.codes?.[p.key] })),
      rooms: ROOMS.filter(r => mine.has(r.key)).map(r => ({ key: r.key, caption: ROOM_CAPTIONS[r.key] })),
      finishes,
      pictures: async () => {
        const finals = quality === 'share' ? new Set<string>() : await finalIds(svc, c.id)
        const wanted = [...mine.values()].filter(r => piecesFor(c.edition).some(p => p.key === r.piece) || ROOMS.some(x => x.key === r.piece))
        return new Map(await Promise.all(wanted.map(async r => {
          const bytes = await read(finals.has(r.id) ? finalPath(c.id, r.id) : r.storage_path, `A locked picture of ${title}`)
          // A close-up enlarges its picture about three times, so its source is kept large too.
          const large = isLargePicture(r.piece) || finishes.some(f => f.piece === r.piece)
          return [r.piece, await shrink(bytes, large ? q.large : q.small)] as const
        })))
      },
    }
  })
  return buildBook(entries, title)
}

/** Catalogues older than this are deleted when a new one is made; a share link lasts exactly as long. */
export const KEEP_DAYS = 30
export async function deleteOldCatalogues(svc: SupabaseClient, now: number) {
  const store = svc.storage.from(CATALOG_BUCKET)
  // shortcut: the oldest 1,000 files each time, far more than are made between two presses.
  const { data } = await store.list(PDF_FOLDER, { limit: 1000, sortBy: { column: 'created_at', order: 'asc' } })
  const old = (data ?? []).filter(f => f.id && f.created_at && now - Date.parse(f.created_at) > KEEP_DAYS * 86_400_000).map(f => `${PDF_FOLDER}/${f.name}`)
  if (old.length) await store.remove(old)
}
