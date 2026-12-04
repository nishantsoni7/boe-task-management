// POST /api/image-editor/catalog/collections/[id]/pdf  { title, finish, code? }   the catalog PDF (needs "Use")
//
// Hotel Catalog, step 4. Made from the LOCKED pictures only: the room pictures in ROOMS order (the locked bed
// hero is the cover), then the pieces in PIECES order; a piece or room that is not locked is left out. Each
// picture's 4K version is used when it exists.
// Makes no provider call and takes no picture credits. The PDF is answered directly (it is built to stay under
// Vercel's response limit, see catalogPdf.ts) and is not stored.

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { BED_PIECE, MAX_NAME, UUID } from '@/lib/hotelCatalog/catalog'
import { buildCatalogPdf, CODE, MAX_FINISH } from '@/lib/hotelCatalog/catalogPdf'
import { finalIds, finalPath } from '@/lib/hotelCatalog/finals'
import { PIECES } from '@/lib/hotelCatalog/pieces'
import { ROOMS } from '@/lib/hotelCatalog/rooms'
import { completeSizes } from '@/lib/hotelCatalog/sizes'
import { authorizeCatalogCaller, fail, readCollection, readPicture } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Context = { params: Promise<{ id: string }> }

export async function POST(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { svc } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, 'That collection no longer exists.')

  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  const title = typeof body.title === 'string' ? body.title.replace(/\s+/g, ' ').trim() : ''
  const finish = typeof body.finish === 'string' ? body.finish : ''
  if (!title || title.length > MAX_NAME) return fail(400, `Give the catalog a title of up to ${MAX_NAME} characters.`)
  if (finish.length > MAX_FINISH) return fail(400, `Keep the finish to ${MAX_FINISH} characters.`)
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : ''
  if (code && !CODE.test(code)) return fail(400, 'Use up to 10 letters, numbers or hyphens for the code.')

  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, 'That collection no longer exists.')
  if (!collection.locked_picture_id) return fail(409, 'Lock the king bed first. The catalog is made from the locked pictures.')

  const [{ data, error }, finals] = await Promise.all([
    svc.from('hotel_catalog_pictures').select('id, piece, storage_path, sizes')
      .eq('collection_id', id).eq('kind', 'generated')
      .or(`locked_at.not.is.null,id.eq.${collection.locked_picture_id}`),
    finalIds(svc, id),
  ])
  if (error) {
    console.error('[hotel-catalog] pdf read failed:', error.message)
    return fail(500, 'The catalog could not be made. Please try again.')
  }
  // The king bed's lock is on the collection; every other lock is on its picture. One locked picture per key.
  const byKey = new Map<string, { id: string; storage_path: string; sizes: unknown }>()
  for (const row of (data ?? []) as Array<{ id: string; piece: string; storage_path: string; sizes: unknown }>) {
    if (row.piece === BED_PIECE && row.id !== collection.locked_picture_id) continue
    byKey.set(row.piece, row)
  }
  const read = (key: string) => {
    const row = byKey.get(key)!
    return finals.has(row.id) ? readPicture(svc, finalPath(id, row.id)) : readPicture(svc, row.storage_path)
  }

  const roomKeys = ROOMS.filter(r => byKey.has(r.key))
  const pieceKeys = PIECES.filter(p => byKey.has(p.key)).map(p => p.key)
  const [rooms, pieces, logo] = await Promise.all([
    Promise.all(roomKeys.map(async r => ({ label: r.label, image: await read(r.key) }))),
    Promise.all(pieceKeys.map(async key => ({ key, image: await read(key) }))),
    readFile(path.join(process.cwd(), 'public', 'branding', 'boe-one-logo-horizontal.png')).catch(() => null),
  ])
  if ([...rooms, ...pieces].some(p => !p.image)) return fail(500, 'A locked picture could not be read. Please try again.')

  const pdf = await buildCatalogPdf({
    title,
    finish,
    code,
    logo,
    // The locked bed hero, else the first room picture, else a piece.
    cover: (rooms[roomKeys.findIndex(r => r.view === 'hero')] ?? rooms[0] ?? pieces[0]).image!,
    rooms: rooms.map(r => ({ label: r.label, image: r.image! })),
    // Each piece's page gives the sizes its picture was made at (null = the owner's sizes).
    pieces: pieces.map(p => ({ key: p.key, image: p.image!, sizes: completeSizes(byKey.get(p.key)!.sizes) })),
  })
  if (!pdf) return fail(500, 'The catalog came out too large to send. Please tell your administrator.')

  const fileName = `${title.replace(/[^\w .()-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Hotel catalog'}.pdf`
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    },
  })
}
