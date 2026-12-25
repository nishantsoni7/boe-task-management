// Hotel Catalog: reading the master catalogue and turning it into the PDF's entries. SERVER ONLY (service role).
//
// Only what a client may read leaves here: the published name, the locked pictures, sizes and finish names. The brief, the
// prompts, who made what and the credits are never read for it.

import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MATERIALS } from './catalogPdf'
import { BED_PIECE, CATALOG_BUCKET, type Edition } from './catalog'
import { finalIds, finalPath } from './finals'
import { buildBook, isLargePicture, type BookEntry } from './masterPdf'
import {
  catalogueSize, cleanEntries, EDITION_LINE, extraPagePath, PDF_FOLDER, QUALITIES, withPublished,
  type CatalogueSheet, type MasterEntry, type Quality,
} from './master'
import { piecesFor } from './pieces'
import { ROOMS } from './rooms'
import { completeSizes } from './sizes'
import { readPicture } from './server'

export type PublishedRow = { id: string; edition: Edition; locked_picture_id: string | null; catalogue: CatalogueSheet }
export type LockedRow = { id: string; collection_id: string; piece: string; storage_path: string; sizes: unknown }

/** The saved order with today's published collections in it. Throws when the database cannot be read. */
export async function readMaster(svc: SupabaseClient) {
  const [saved, collections] = await Promise.all([
    svc.from('hotel_catalog_master').select('entries, updated_at').eq('id', true).maybeSingle(),
    svc.from('hotel_catalog_collections').select('id, edition, locked_picture_id, catalogue')
      .not('published_at', 'is', null).order('published_at', { ascending: true }),
  ])
  const error = saved.error ?? collections.error
  if (error) throw new Error(`master catalogue could not be read: ${error.message}`)
  const published = (collections.data ?? []) as PublishedRow[]
  const stored = cleanEntries(saved.data?.entries)
  return { stored, entries: withPublished(stored, published.map(c => c.id)), published, updatedAt: (saved.data?.updated_at as string | undefined) ?? null }
}

/** The locked pictures of these collections: the king bed's lock is on the collection, every other on its picture. */
export async function readLocked(svc: SupabaseClient, collections: readonly PublishedRow[]): Promise<LockedRow[]> {
  if (collections.length === 0) return []
  const beds = collections.flatMap(c => c.locked_picture_id ? [c.locked_picture_id] : [])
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

const ROOM_CAPTIONS: Record<string, string> = { room_hero: 'Guest room view', room_entrance: 'Entrance view' }

/** A message made for the person, not for the log. */
export class CatalogueError extends Error {}

/** The PDF of these rows, in the master catalogue's order. */
export async function makeCatalogue(svc: SupabaseClient, chosen: readonly MasterEntry[], published: readonly PublishedRow[], quality: Quality, title: string): Promise<Buffer> {
  const q = QUALITIES[quality]
  const shrink = (image: Buffer, longSide: number) =>
    sharp(image).rotate().resize(longSide, longSide, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: q.jpeg, mozjpeg: true }).toBuffer()
  const read = async (path: string, what: string) => {
    const bytes = await readPicture(svc, path)
    if (!bytes) throw new CatalogueError(`${what} could not be read. Please try again.`)
    return bytes
  }
  const byId = new Map(published.map(c => [c.id, c]))
  const rows = await readLocked(svc, chosen.flatMap(e => byId.get(e.id) ?? []))

  const entries = chosen.map((e): BookEntry => {
    if (e.type === 'page') return { kind: 'page', image: async () => shrink(await read(extraPagePath(e.id), `The page "${e.label}"`), Math.max(q.large, 1800)) }
    const c = byId.get(e.id)!, sheet = c.catalogue
    const mine = new Map(rows.filter(r => r.collection_id === c.id).map(r => [r.piece, r]))
    return {
      kind: 'collection', title: sheet.title, edition: EDITION_LINE[c.edition], construction: MATERIALS,
      pieces: piecesFor(c.edition).filter(p => mine.has(p.key)).map(p => ({ key: p.key, name: p.label, size: catalogueSize(p.key, completeSizes(mine.get(p.key)!.sizes)), code: sheet.codes?.[p.key] })),
      rooms: ROOMS.filter(r => mine.has(r.key)).map(r => ({ key: r.key, caption: ROOM_CAPTIONS[r.key] })),
      finishes: [sheet.wood, sheet.fabric],
      pictures: async () => {
        const finals = quality === 'share' ? new Set<string>() : await finalIds(svc, c.id)
        const wanted = [...mine.values()].filter(r => piecesFor(c.edition).some(p => p.key === r.piece) || ROOMS.some(x => x.key === r.piece))
        return new Map(await Promise.all(wanted.map(async r => {
          const bytes = await read(finals.has(r.id) ? finalPath(c.id, r.id) : r.storage_path, `A locked picture of ${sheet.title}`)
          // A close-up enlarges its picture about three times, so its source is kept large too.
          const large = isLargePicture(r.piece) || r.piece === sheet.wood.piece || r.piece === sheet.fabric.piece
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
