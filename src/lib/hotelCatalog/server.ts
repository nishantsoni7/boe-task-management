// Hotel Catalog: who may call the routes, and the few reads they share.
//
// SERVER ONLY. The routes act with the service role, which bypasses row level security; the two tables and the
// bucket have no policies at all, so the checks in this file are the only door.
//
// WHO MAY DO WHAT (owner decision, 2026-12-03: a catalog is company work, shared with the team)
//   view     read every collection and its pictures (the Hotel Catalog section, use_hotel_catalog)
//   create   start a collection, add photographs, generate and change pictures (this spends picture credits;
//            the stored action is make_catalog_pictures)
//   approve  lock and unlock a design, delete a collection
// Module entry and the section are the parent gate: create and approve are dormant without them. Since 30 Dec 2026
// the module is the Catalog Manager (src/lib/permissions/catalogManager.ts); authorizeHistoryCaller checks both first
// for every caller.

import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CATALOG_MANAGER_MODULE_KEY, HOTEL_CATALOG_NEEDS } from '@/lib/permissions/catalogManager'
import { authorizeHistoryCaller, holdsImageEditor, type Authorized, type Unauthorized } from '@/lib/imageEditor/historyServer'
import { CATALOG_BUCKET, type CatalogCollection, type CatalogPicture, type Edition } from './catalog'
import type { CatalogueSheet } from './master'
import { completeSizes, madeAtOldSize, type Sizes } from './sizes'

export const fail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status })

const NO_SECTION = 'You do not have access to the Hotel Catalog. Ask an administrator for "Hotel Catalog" in the Catalog Manager.'
const REFUSED = {
  create: 'Your access can look at the Hotel Catalog but not make pictures. Ask an administrator for "Make and change pictures".',
  approve: 'Your access cannot lock or unlock a design, or delete a collection. Ask an administrator for "Lock designs and delete a collection".',
}

export async function authorizeCatalogCaller(
  req: Request,
  need: 'view' | 'create' | 'approve',
): Promise<Authorized | Unauthorized> {
  const auth = await authorizeHistoryCaller(req, HOTEL_CATALOG_NEEDS.open, CATALOG_MANAGER_MODULE_KEY)
  // The shared refusal names the Image Editor; say where the Hotel Catalog is now.
  if (!auth.ok && auth.response.status === 403) return { ok: false, response: fail(403, NO_SECTION) }
  if (!auth.ok || need === 'view' || auth.isAdmin) return auth
  const needs = need === 'create' ? HOTEL_CATALOG_NEEDS.make : HOTEL_CATALOG_NEEDS.approve
  if (await holdsImageEditor(auth.svc, auth.userId, needs, CATALOG_MANAGER_MODULE_KEY)) return auth
  return { ok: false, response: fail(403, REFUSED[need]) }
}

export const LOCKED = 'This bed is locked. Unlock it before changing anything.'
export const PIECE_LOCKED = 'This piece is locked. Unlock it before changing anything.'
export const ROOM_LOCKED = 'This room picture is locked. Unlock it before changing anything.'
export const BUSINESS_BED = 'The Business hotel edition keeps the bed of its Resort edition. Change the bed there.'
// Owner, 18 Dec 2026: seven collections were pictured with no brief, so all of them got the one plain range.
export const NO_BRIEF = 'This collection has no design brief yet. Press "Write it from the photos" first: the bed and every piece are designed from it, so the collection gets a range of its own.'
export const BED_NOT_LOCKED ='Lock the king bed first. The room pieces are made from the locked bed.'

/** True when a room piece of this collection has a locked version. (The king bed's lock is on the collection.) */
export async function pieceIsLocked(svc: SupabaseClient, collectionId: string, piece: string): Promise<boolean> {
  const { data } = await svc
    .from('hotel_catalog_pictures').select('id')
    .eq('collection_id', collectionId).eq('piece', piece).not('locked_at', 'is', null).limit(1)
  return (data ?? []).length > 0
}

export const COLLECTION_COLUMNS = 'id, name, created_at, locked_picture_id, locked_by, locked_at, design_theme, edition, pair_of, catalogue'
export type CollectionRow = {
  id: string
  name: string
  created_at: string
  locked_picture_id: string | null
  locked_by: string | null
  locked_at: string | null
  design_theme: string | null
  edition: Edition
  pair_of: string | null
  catalogue: CatalogueSheet | null
}

export const PICTURE_COLUMNS = 'id, collection_id, piece, kind, storage_path, parent_id, instruction, created_at, locked_at, sizes'
export type PictureRow = {
  id: string
  collection_id: string
  piece: string
  kind: 'reference' | 'generated'
  storage_path: string
  parent_id: string | null
  instruction: string | null
  created_at: string
  locked_at: string | null
  /** The standard sizes the picture was made at; null = DEFAULT_SIZES (every picture made before 3 Dec 2026). */
  sizes: unknown
}

/** The standard sizes new pictures are made at: the one saved row, made whole; the owner's sizes when none is saved. */
export async function readSizes(svc: SupabaseClient): Promise<{ sizes: Sizes; updatedAt: string | null; updatedBy: string | null }> {
  const { data, error } = await svc.from('hotel_catalog_sizes').select('sizes, updated_at, updated_by').eq('id', true).maybeSingle()
  // Never fall back to the owner's sizes on a failed read: a picture would be made at sizes nobody chose.
  if (error) throw new Error(`hotel catalog sizes could not be read: ${error.message}`)
  return {
    sizes: completeSizes(data?.sizes),
    updatedAt: (data?.updated_at as string | undefined) ?? null,
    updatedBy: (data?.updated_by as string | undefined) ?? null,
  }
}

export const toCollection = (row: CollectionRow, lockedByName: string | null = null): CatalogCollection => ({
  id: row.id,
  name: row.name,
  createdAt: row.created_at,
  lockedPictureId: row.locked_picture_id,
  lockedAt: row.locked_at,
  lockedByName,
  designTheme: row.design_theme,
  edition: row.edition,
  pairOf: row.pair_of,
  catalogue: row.catalogue,
})

/** `current` = today's standard sizes; a generated picture made at other sizes is marked oldSize. */
export const toPicture = (
  row: PictureRow, url: string | null, finalUrl: string | null = null, current: Sizes | null = null,
): CatalogPicture => ({
  id: row.id,
  oldSize: !!current && row.kind === 'generated' && madeAtOldSize(row.piece, completeSizes(row.sizes), current),
  piece: row.piece,
  locked: !!row.locked_at,
  kind: row.kind,
  parentId: row.parent_id,
  instruction: row.instruction,
  createdAt: row.created_at,
  url,
  finalUrl,
})

/** One collection, or null when the id is not one. */
export async function readCollection(svc: SupabaseClient, id: string): Promise<CollectionRow | null> {
  const { data } = await svc.from('hotel_catalog_collections').select(COLLECTION_COLUMNS).eq('id', id).maybeSingle()
  return (data as CollectionRow | null) ?? null
}

/** Short-lived links for private pictures, by storage path. A path that could not be signed is simply absent. */
export async function signPaths(svc: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>()
  if (paths.length === 0) return urls
  const { data, error } = await svc.storage.from(CATALOG_BUCKET).createSignedUrls(paths, 3600)
  if (error) console.warn('[hotel-catalog] signing failed:', error.message)
  for (const entry of data ?? []) if (entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl)
  return urls
}

/** A stored picture's bytes, or null when it cannot be read. */
export async function readPicture(svc: SupabaseClient, path: string): Promise<Buffer | null> {
  const { data, error } = await svc.storage.from(CATALOG_BUCKET).download(path)
  return error || !data ? null : Buffer.from(await data.arrayBuffer())
}
