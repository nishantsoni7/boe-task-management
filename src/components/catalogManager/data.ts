'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import { fetchAllRows } from '@/lib/supabasePaging'
import { fitWithin, toJpeg } from '@/lib/inventory/images'
import {
  CATALOG_BUCKET, FRAMES, PAGE_COLOUR, PRINT_EDGE, SMALL_EDGE, byPosition, photoOf, placeIn, positionFor, settingsOf, smallPath,
  type Book, type Crop, type FrameKey, type Group, type Kind, type Photo, type Product, type Section, type Settings,
} from '@/lib/catalogManager/catalog'
import type { UserProfile } from '@/lib/types'

const KEY = 'catalogManager'
export type Supabase = ReturnType<typeof createClient>

// A signed link is kept for 50 of its 60 minutes: a new link for the same photo would make the browser load it again
// after every save.
const links = new Map<string, { url: string; at: number }>()
async function signedUrls(supabase: Supabase, paths: string[]): Promise<Record<string, string>> {
  const fresh = Date.now() - 50 * 60_000
  const missing = [...new Set(paths)].filter(p => (links.get(p)?.at ?? 0) < fresh)
  if (missing.length) {
    const { data, error } = await supabase.storage.from(CATALOG_BUCKET).createSignedUrls(missing, 3600)
    if (error) throw new Error(error.message)
    for (const d of data as { path: string | null; signedUrl: string }[]) if (d.path && d.signedUrl) links.set(d.path, { url: d.signedUrl, at: Date.now() })
  }
  return Object.fromEntries(paths.flatMap(p => (links.has(p) ? [[p, links.get(p)!.url]] : [])))
}

export type Loaded = {
  book: Book
  settings: Settings
  sections: Section[]
  groups: Group[]
  /** every product of the catalogue, removed ones included */
  products: Product[]
  /** A link for a stored photo; `big` asks for the print file, else the small one. */
  url: (path: string, big?: boolean) => string | undefined
}

const PRODUCT = 'id,group_id,position,code,name,hero,visible,width_in,depth_in,height_in,seat_height_in,weight_kg,stackable,frame,material,description,extra_spec,sizes,removed_at,catalog_photos(id,role,path,width,height,crop)'

/** The signed-in person, which buttons to show, the catalogues and the open one with everything in it. The database re-checks every write. */
export function useCatalog() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()
  const wanted = useSearchParams().get('c')
  const [profile, setProfile] = useState<UserProfile | null>(null)

  useEffect(() => {
    let active = true
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const p = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id))
      if (active) setProfile(p as UserProfile)
    })()
    return () => { active = false }
  }, [supabase, queryClient])

  const access = useQuery({
    queryKey: [KEY, 'access'],
    queryFn: async () => {
      const [create, edit] = await Promise.all(['create', 'edit'].map(p_action => supabase.rpc('catalog_manager_can', { p_action })))
      return { canCreate: create.data === true, canEdit: edit.data === true }
    },
  })

  const books = useQuery({
    queryKey: [KEY, 'books'],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('catalog_books').select('id,name,settings').order('created_at')
      if (error) throw new Error(error.message)
      return data as Book[]
    },
  })
  const book = books.data?.find(b => b.id === wanted) ?? books.data?.[0]

  const loaded = useQuery({
    queryKey: [KEY, 'book', book?.id],
    enabled: !!book,
    staleTime: 60_000,
    queryFn: async () => {
      const [sections, products] = await Promise.all([
        supabase.from('catalog_sections').select('id,name,intro,options,photo_path,position,catalog_groups(id,section_id,name,position)').eq('book_id', book!.id),
        fetchAllRows<Product>((from, to) => supabase.from('catalog_products').select(PRODUCT).eq('book_id', book!.id).order('code').order('id').range(from, to)),
      ])
      if (sections.error) throw new Error(sections.error.message)
      if (!products.ok) throw new Error(products.error)
      const rows = sections.data as (Section & { catalog_groups: Group[] })[]
      return { sections: [...rows].sort(byPosition), groups: rows.flatMap(s => s.catalog_groups), products: products.rows }
    },
  })

  // The links are a query of their own, so saving a product does not wait for them and never changes a link that is still good.
  const aboutPhoto = book && settingsOf(book).about.photo
  const swatches = book?.settings.finishes
  const paths = useMemo(() => loaded.data ? [
    ...loaded.data.products.flatMap(p => p.catalog_photos.flatMap(x => [x.path, smallPath(x.path)])),
    ...loaded.data.sections.flatMap(s => (s.photo_path ? [s.photo_path] : [])),
    ...(aboutPhoto ? [aboutPhoto] : []),
    ...(swatches ?? []).flatMap(f => f.items.map(([, path]) => path)).filter(Boolean),
  ] : [], [loaded.data, aboutPhoto, swatches])
  const urls = useQuery({
    queryKey: [KEY, 'links', paths],
    enabled: paths.length > 0,
    placeholderData: previous => previous,
    queryFn: () => signedUrls(supabase, paths),
  })

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }, [supabase, router])

  const data: Loaded | null = book && loaded.data ? {
    book, settings: settingsOf(book), ...loaded.data,
    url: (path, big) => urls.data?.[big ? path : smallPath(path)] ?? urls.data?.[path],
  } : null

  return {
    supabase, profile, signOut, canCreate: false, canEdit: false, ...access.data,
    books: books.data, data,
    loading: books.isPending || (!!book && loaded.isPending),
    error: books.error ?? loaded.error ?? urls.error,
  }
}
export type Catalog = ReturnType<typeof useCatalog>

export const useRefresh = () => {
  const queryClient = useQueryClient()
  return useCallback(() => queryClient.invalidateQueries({ queryKey: [KEY] }), [queryClient])
}

/** Throws the database's own words, in plain form for the two mistakes a person can make. */
function check({ error }: { error: { message: string; code?: string } | null }) {
  if (!error) return
  if (error.code === '23505') throw new Error('Another product of this catalogue already has that code.')
  if (error.code === '42501') throw new Error('You do not have access to change this.')
  throw new Error(error.message)
}

// ── catalogues ──

export async function createBook(supabase: Supabase, name: string, kind: Kind): Promise<string> {
  const res = await supabase.from('catalog_books').insert({ name, settings: { kind } }).select('id').single()
  check(res)
  return res.data!.id
}
export const saveBook = async (supabase: Supabase, id: string, patch: { name?: string; settings?: Partial<Settings> }) =>
  check(await supabase.from('catalog_books').update(patch).eq('id', id))

// ── sections and families ──

export const addSection = async (supabase: Supabase, bookId: string, name: string, position: number) =>
  check(await supabase.from('catalog_sections').insert({ book_id: bookId, name, position }))
export const saveSection = async (supabase: Supabase, id: string, patch: Partial<Omit<Section, 'id'>>) =>
  check(await supabase.from('catalog_sections').update(patch).eq('id', id))
export const addGroup = async (supabase: Supabase, sectionId: string, name: string, position: number) =>
  check(await supabase.from('catalog_groups').insert({ section_id: sectionId, name, position }))
export const saveGroup = async (supabase: Supabase, id: string, patch: Partial<Omit<Group, 'id'>>) =>
  check(await supabase.from('catalog_groups').update(patch).eq('id', id))
/** Its products stay in the catalogue as "not placed" (the database does that). */
export const removeStructure = async (supabase: Supabase, table: 'catalog_sections' | 'catalog_groups', id: string) =>
  check(await supabase.from(table).delete().eq('id', id))

// ── products ──

export type ProductRow = Partial<Omit<Product, 'id' | 'catalog_photos'>>

export async function addProduct(supabase: Supabase, bookId: string, row: ProductRow, all: Product[]): Promise<string> {
  const res = await supabase.from('catalog_products')
    .insert({ ...row, book_id: bookId, position: positionFor(all, '', row.group_id ?? null) }).select('id').single()
  check(res)
  return res.data!.id
}

/** The same change on many products. Row-level security decides whether it is allowed. */
export async function updateProducts(supabase: Supabase, ids: string[], patch: ProductRow) {
  // 100 at a time: the ids travel in the address of the request.
  for (let i = 0; i < ids.length; i += 100) check(await supabase.from('catalog_products').update(patch).in('id', ids.slice(i, i + 100)))
}

/** Put a product in a family (null: not placed) just before another product, or last. */
export async function moveProduct(supabase: Supabase, all: Product[], id: string, groupId: string | null, beforeId?: string) {
  for (const { id: row, ...patch } of placeIn(all, id, groupId, beforeId)) await updateProducts(supabase, [row], patch)
}

// ── photos ──

const bucket = (supabase: Supabase) => supabase.storage.from(CATALOG_BUCKET)

async function upload(supabase: Supabase, path: string, file: Blob, quality: number, edge: number) {
  const jpeg = await toJpeg(file, quality, edge)
  const { error } = await bucket(supabase).upload(path, jpeg, { contentType: 'image/jpeg', cacheControl: '31536000' })
  if (error) throw new Error(error.message)
}

/**
 * A photo on the page colour, in the wide frame's shape. A cut-out with a clear background then stands on the page with
 * no box around it, and the whole photo fits its frame whatever shape it was taken in.
 * shortcut: the stored file is a JPEG, so a cut-out cannot sit on a dark page; store PNG or WebP when one must.
 */
async function onPage(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const ratio = FRAMES.wide.w / FRAMES.wide.h
    const fit = fitWithin(bitmap.width, bitmap.height, PRINT_EDGE)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(Math.max(fit.width, fit.height * ratio))
    canvas.height = Math.round(Math.max(fit.height, fit.width / ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot prepare the picture')
    ctx.fillStyle = PAGE_COLOUR
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, (canvas.width - fit.width) / 2, (canvas.height - fit.height) / 2, fit.width, fit.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('The picture could not be prepared')
    return blob
  } finally {
    bitmap.close()
  }
}

/**
 * A product photo: a print file and a small file, then its row. Replacing keeps the row and drops the old files.
 * `wide`: a table's photo, stored on the page colour in the wide frame's shape.
 */
export async function setPhoto(supabase: Supabase, product: Product, role: Photo['role'], picked: File, wide = false) {
  const unreadable = () => { throw new Error(`${picked.name} could not be read. Use a JPG or PNG photo.`) }
  const file = wide ? await onPage(picked).catch(unreadable) : picked
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(unreadable)
  const { width, height } = fitWithin(bitmap.width, bitmap.height, PRINT_EDGE)
  bitmap.close()
  const path = `${product.id}/${crypto.randomUUID()}.jpg`
  await upload(supabase, path, file, 0.9, PRINT_EDGE)
  await upload(supabase, smallPath(path), file, 0.82, SMALL_EDGE)
  const old = photoOf(product, role)
  const row = { path, width, height, crop: {} }
  const res = old
    ? await supabase.from('catalog_photos').update(row).eq('id', old.id)
    : await supabase.from('catalog_photos').insert({ ...row, product_id: product.id, role })
  if (res.error) {
    await bucket(supabase).remove([path, smallPath(path)])
    check(res)
  }
  if (old) await bucket(supabase).remove([old.path, smallPath(old.path)])
}

export async function saveCrop(supabase: Supabase, photo: Photo, frame: FrameKey, crop: Crop) {
  check(await supabase.from('catalog_photos').update({ crop: { ...photo.crop, [frame]: crop } }).eq('id', photo.id))
}

export async function removePhoto(supabase: Supabase, photo: Photo) {
  // The row first: a leftover file is invisible, a row without its file is a broken picture.
  check(await supabase.from('catalog_photos').delete().eq('id', photo.id))
  await bucket(supabase).remove([photo.path, smallPath(photo.path)])
}

/** A photo that fills its box (a section's opener, the workshop, a swatch). Returns its path: save it, then drop the old file. */
export async function addPagePhoto(supabase: Supabase, bookId: string, file: File, edge = PRINT_EDGE): Promise<string> {
  const path = `book/${bookId}/${crypto.randomUUID()}.jpg`
  await upload(supabase, path, file, 0.9, edge)
  return path
}
export const dropFiles = (supabase: Supabase, paths: (string | null | undefined)[]) =>
  bucket(supabase).remove(paths.filter((p): p is string => !!p))
