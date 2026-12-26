// POST /api/image-editor/catalog/collections/[id]/generate
//   { mode: 'bed', headboard: 'wide' | 'bed' }          the first picture of the bed, from the photographs of the real one
//   { mode: 'piece', piece, headboard? }                a room piece (pieces.ts), made from the LOCKED bed
//   { mode: 'room', room, bed?: 'king' | 'twin' }       a room picture (rooms.ts), built from the LOCKED pieces
//   { mode: 'change', pictureId, instruction }          the same picture with one change, typed in plain words
//   { mode: 'mirror', pictureId }                       the same piece facing the other way: no picture model, no credits
//   { mode: 'hung_bed' }                                Business hotel edition: its bed with the locked wall-hung bedside
//
// Hotel Catalog. Needs Use. A fresh bed and a bed change are refused while the bed is locked; a room piece and a
// room picture need the bed locked, and each is refused once it has a locked version of its own.
//
// NOBODY WRITES A PROMPT: the words sent to the picture model are fixed in src/lib/hotelCatalog/catalog.ts. A new
// bed is asked for with the photographs of the real bed and a size guide drawn from its true inches; a change is
// asked for with the current picture and the person's one sentence.
//
// COST: one press = ONE provider request, never retried (src/lib/imageEditor/falRequest.ts), and 2 picture credits
// taken just before it (owner decision, 2026-12-03). FAL_KEY stays here.

import { NextResponse } from 'next/server'
import sharp from 'sharp'
import { callFal, NO_RETRY_FAILURES, toDataUrl } from '@/lib/imageEditor/falRequest'
import { PI_IMAGE_EDIT_MODEL } from '@/lib/orders/customizationImage'
import { sniffImageFormat } from '@/lib/xlsxMediaOptimizer'
import { spendCredits } from '@/lib/imageCredits/spend'
import {
  BED_PIECE, bedPrompt, BEDSIDES_INSTRUCTION, bedsidesPrompt, CATALOG_BUCKET, changePrompt, HUNG_BED_INSTRUCTION, hungBedPrompt, instructionProblem, picturePath, plainBedId, UUID,
} from '@/lib/hotelCatalog/catalog'
import { briefFabric, briefLine, isBrief, SEATING } from '@/lib/hotelCatalog/library'
import { mirrorPicture, type MirrorSource } from '@/lib/hotelCatalog/mirror'
import { cameraOf, pieceOf, piecePrompt, piecesFor, ROOM_PIECES, takesPhoto, twinHeadboard } from '@/lib/hotelCatalog/pieces'
import { roomChangePrompt, roomOf, roomPieces, roomProblem, roomPrompt, roomsFor, type RoomBed } from '@/lib/hotelCatalog/rooms'
import { bedCamera, bedKingBoxes, guideSvg, HEADBOARDS, type Headboard } from '@/lib/hotelCatalog/sizeGuide'
import { completeSizes, type Sizes } from '@/lib/hotelCatalog/sizes'
import {
  authorizeCatalogCaller, BED_NOT_LOCKED, fail, LOCKED, NO_BRIEF, PICTURE_COLUMNS, PIECE_LOCKED, pieceIsLocked, readCollection,
  readPicture, readSizes, ROOM_LOCKED, signPaths, toPicture, type PictureRow,
} from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const maxDuration = 60
export const dynamic = 'force-dynamic'

const ROUTE_BUDGET_MS = 57_000
const PROVIDER_TIMEOUT_MS = 50_000

const recent = new Map<string, number[]>()
function rateLimited(userId: string): boolean {
  const now = Date.now()
  const hits = (recent.get(userId) ?? []).filter(t => now - t < 60_000)
  hits.push(now)
  recent.set(userId, hits)
  return hits.length > 6
}

type Context = { params: Promise<{ id: string }> }

export async function POST(req: Request, ctx: Context) {
  const startedAt = Date.now()
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { svc, userId } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, 'That collection no longer exists.')

  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  const mode = body.mode
  if (mode !== 'bed' && mode !== 'piece' && mode !== 'room' && mode !== 'change' && mode !== 'hung_bed' && mode !== 'bedsides' && mode !== 'mirror') return fail(400, 'The request could not be read.')
  // The room key comes from the browser too: only a key from the list is ever used.
  const room = mode === 'room' ? roomOf(body.room) : undefined
  if (mode === 'room' && !room) return fail(400, 'Choose the room to make.')
  const roomBed: RoomBed = body.bed === 'twin' ? 'twin' : 'king'
  // The piece key comes from the browser: only a key from the list is ever used.
  const piece = mode === 'piece' ? ROOM_PIECES.find(p => p.key === body.piece) : undefined
  if (mode === 'piece' && !piece) return fail(400, 'Choose the piece to make.')
  if ((mode === 'bed' || piece?.bedSet) && !HEADBOARDS.includes(body.headboard as Headboard)) return fail(400, 'Choose how wide the headboard is.')
  if (mode === 'change' || mode === 'bedsides' || mode === 'mirror') {
    const problem = mode === 'change' ? instructionProblem(body.instruction) : null
    if (problem) return fail(400, problem)
    if (typeof body.pictureId !== 'string' || !UUID.test(body.pictureId)) return fail(400, 'Choose the picture to change.')
  }

  if (mode === 'mirror') {
    const [collection, { data: source }, { sizes: today }] = await Promise.all([
      readCollection(svc, id),
      svc.from('hotel_catalog_pictures').select('id, piece, storage_path, sizes')
        .eq('id', body.pictureId as string).eq('collection_id', id).eq('kind', 'generated').maybeSingle(),
      readSizes(svc),
    ])
    if (!collection) return fail(404, 'That collection no longer exists.')
    if (!source) return fail(404, 'That picture no longer exists.')
    // The room's layout is fixed: its door and window sides are not a matter of taste.
    if (roomOf(source.piece)) return fail(400, 'A room picture cannot be mirrored.')
    const isBed = source.piece === BED_PIECE
    if (isBed ? collection.locked_picture_id : await pieceIsLocked(svc, id, source.piece as string)) return fail(409, isBed ? LOCKED : PIECE_LOCKED)
    const row = await mirrorPicture(svc, id, source as MirrorSource, userId)
    if (!row) return fail(500, 'The picture could not be mirrored. Please try again.')
    const urls = await signPaths(svc, [row.storage_path])
    return NextResponse.json({ picture: toPicture(row, urls.get(row.storage_path) ?? null, null, today) })
  }

  const apiKey = process.env.FAL_KEY
  if (!apiKey) return fail(503, 'The image service is not set up yet. Ask your administrator to configure it.', { noRetry: true })
  if (rateLimited(userId)) return fail(429, 'Too many pictures in a minute. Wait a moment and try again.')

  // Everything refusable is refused BEFORE the paying call.
  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, 'That collection no longer exists.')
  // A fresh king bed is refused while the bed is locked. A room piece is the other way round: it is made FROM the
  // locked bed, and refused once that piece has a locked version of its own.
  if (mode === 'bed' && collection.locked_picture_id) return fail(409, LOCKED, { noRetry: true })
  if (piece && !collection.locked_picture_id) return fail(409, BED_NOT_LOCKED, { noRetry: true })
  // No plain standard range any more: a bed (its bedside tables) and every piece are designed from the range brief.
  if ((mode === 'bed' || piece) && !isBrief(collection.design_theme)) return fail(409, NO_BRIEF, { noRetry: true })
  if (piece && !piecesFor(collection.edition).includes(piece)) return fail(400, 'This piece is not part of this edition.', { noRetry: true })
  if (room && !roomsFor(collection.edition).includes(room)) return fail(400, 'This room picture is not part of this edition.', { noRetry: true })
  if (piece && await pieceIsLocked(svc, id, piece.key)) return fail(409, PIECE_LOCKED, { noRetry: true })
  if (room && await pieceIsLocked(svc, id, room.key)) return fail(409, ROOM_LOCKED, { noRetry: true })
  if (mode === 'hung_bed' && collection.edition !== 'business') return fail(400, 'This is for the Business hotel edition.', { noRetry: true })
  // Owner, 19 Dec 2026: the bed picture gets the bedside tables of the brief (the Business bed takes the wall-hung one above).
  const bedsideLine = mode === 'bedsides' ? briefLine(collection.design_theme, 'bedside') : null
  if (mode === 'bedsides' && collection.edition === 'business') return fail(400, 'This is for the Resort edition.', { noRetry: true })
  if (mode === 'bedsides' && !bedsideLine) return fail(409, NO_BRIEF, { noRetry: true })

  // Owner, 5 Dec 2026: a Business bed locked with the wall-hung bedsides is for its catalog page only. Its pieces and rooms
  // are still made from the bed as it was before them (the copy of the Resort bed, or its own), so the room words, which
  // leave IMAGE 1's bedside tables out of the room, stay true.
  let workBedId = collection.locked_picture_id
  if (collection.edition === 'business' && workBedId) {
    const { data: beds, error } = await svc.from('hotel_catalog_pictures').select('id, parent_id, instruction')
      .eq('collection_id', id).eq('piece', BED_PIECE).eq('kind', 'generated')
    if (error) return fail(500, 'The locked bed picture could not be read. Please try again.')
    workBedId = plainBedId(beds ?? [], workBedId)
  }

  /** The bed picture's bytes the pieces are made from, or null when the bed is not locked or cannot be read. */
  const lockedBed = async () => {
    if (!workBedId) return null
    const { data: bed } = await svc
      .from('hotel_catalog_pictures').select('storage_path')
      .eq('id', workBedId).eq('collection_id', id).maybeSingle()
    return bed ? readPicture(svc, bed.storage_path as string) : null
  }

  const [{ data: referenceData }, standard] = await Promise.all([
    svc.from('hotel_catalog_pictures').select('id, storage_path')
      .eq('collection_id', id).eq('kind', 'reference').order('created_at', { ascending: true }),
    readSizes(svc),
  ])
  const references = (referenceData ?? []) as Array<{ id: string; storage_path: string }>
  // Every new piece follows today's standard sizes and remembers them; a change keeps its parent's. A room picture
  // stores none: its pieces keep their own.
  let sizes: Sizes | null = room ? null : standard.sizes

  let prompt: string
  let images: string[]
  let parentId: string | null = null
  let instruction: string | null = null
  let pieceKey: string = BED_PIECE
  let aspect = '4:3'

  if (room) {
    // A room is built ONLY from locked pictures: the king bed's is on the collection, every other on its own row.
    const { data: lockedData } = await svc
      .from('hotel_catalog_pictures').select('id, piece, storage_path, sizes')
      .eq('collection_id', id).eq('kind', 'generated')
      .or(`locked_at.not.is.null${workBedId ? `,id.eq.${workBedId}` : ''}`)
    type Locked = { id: string; piece: string; storage_path: string; sizes: unknown }
    // The king bed's lock is on the collection; its other versions are not locked.
    const rows = ((lockedData ?? []) as Locked[]).filter(r => r.piece !== BED_PIECE || r.id === workBedId)
    const byKey = new Map(rows.map(r => [r.piece, r]))
    const locked = new Set(byKey.keys())
    const problem = roomProblem(room, roomBed, locked, collection.edition)
    if (problem) return fail(409, problem, { noRetry: true })
    const placed = roomPieces(room, roomBed, locked, collection.edition)
    const pictures = await Promise.all(placed.map(key => readPicture(svc, byKey.get(key)!.storage_path)))
    if (pictures.some(p => !p)) return fail(500, 'A locked picture could not be read. Please try again.')
    // Each piece is described at the sizes its locked picture was made at, so the words match the pictures sent.
    prompt = roomPrompt(room, placed, key => completeSizes(byKey.get(key)!.sizes), collection.edition)
    images = pictures.map(p => toDataUrl(p!, 'image/jpeg'))
    pieceKey = room.key
    aspect = '3:2'
  } else if (piece) {
    // IMAGE 1 is the locked bed, then a photograph of the real bed (true colour, not with a seat or
    // the twin beds), then the piece's size guide LAST.
    const [bed, photo] = await Promise.all([
      lockedBed(),
      references[0] && takesPhoto(piece) ? readPicture(svc, references[0].storage_path) : null,
    ])
    if (!bed) return fail(500, 'The locked bed picture could not be read. Please try again.')
    const headboard = piece.bedSet ? twinHeadboard(body.headboard as Headboard, collection.design_theme) : 'wide'
    const boxes = piece.boxes(headboard, standard.sizes)
    const guide = await sharp(Buffer.from(guideSvg(boxes, cameraOf(piece, boxes)))).png().toBuffer()
    prompt = piecePrompt(piece, headboard, !!photo, standard.sizes, collection.design_theme)
    images = [toDataUrl(bed, 'image/jpeg'), ...(photo ? [toDataUrl(photo, 'image/jpeg')] : []), toDataUrl(guide, 'image/png')]
    pieceKey = piece.key
  } else if (mode === 'hung_bed') {
    if (!workBedId) return fail(409, BED_NOT_LOCKED, { noRetry: true })
    const { data: hung } = await svc.from('hotel_catalog_pictures').select('storage_path')
      .eq('collection_id', id).eq('piece', 'bedside_wall').not('locked_at', 'is', null).maybeSingle()
    if (!hung) return fail(409, 'Lock the wall-hung bedside first. The bed is shown with it.', { noRetry: true })
    const [bed, side] = await Promise.all([lockedBed(), readPicture(svc, hung.storage_path as string)])
    if (!bed || !side) return fail(500, 'A locked picture could not be read. Please try again.')
    prompt = hungBedPrompt(standard.sizes)
    images = [toDataUrl(bed, 'image/jpeg'), toDataUrl(side, 'image/jpeg')]
    parentId = workBedId
    instruction = HUNG_BED_INSTRUCTION
  } else if (mode === 'bed') {
    if (references.length === 0) return fail(400, 'Add a photograph of the real bed first.', { noRetry: true })
    const photos = await Promise.all(references.map(r => readPicture(svc, r.storage_path)))
    if (photos.some(p => !p)) return fail(500, 'A photograph of the bed could not be read. Remove it and add it again.')
    const headboard = body.headboard as Headboard
    const guide = await sharp(Buffer.from(guideSvg(bedKingBoxes(headboard, standard.sizes), bedCamera(standard.sizes)))).png().toBuffer()
    prompt = bedPrompt(references.length, headboard, standard.sizes, collection.design_theme)
    images = [...photos.map(p => toDataUrl(p!, 'image/jpeg')), toDataUrl(guide, 'image/png')]
  } else {
    // The picture must be a generated picture OF THIS COLLECTION: the id comes from the browser.
    const { data: parent } = await svc
      .from('hotel_catalog_pictures').select('id, piece, storage_path, sizes')
      .eq('id', body.pictureId as string).eq('collection_id', id).eq('kind', 'generated').maybeSingle()
    if (!parent) return fail(404, 'That picture no longer exists.')
    pieceKey = parent.piece as string
    const isBed = pieceKey === BED_PIECE
    const isRoom = !!roomOf(pieceKey)
    if (bedsideLine && !isBed) return fail(400, 'Choose the bed picture.', { noRetry: true })
    if (isBed ? collection.locked_picture_id : await pieceIsLocked(svc, id, pieceKey)) {
      return fail(409, isBed ? LOCKED : isRoom ? ROOM_LOCKED : PIECE_LOCKED, { noRetry: true })
    }
    // IMAGE 2 is for the true colour only: a photograph of the real bed for the king bed, the locked bed for a
    // piece. A room picture, and new bedside tables, are made from the picture itself alone.
    const [current, colour] = await Promise.all([
      readPicture(svc, parent.storage_path as string),
      isRoom || bedsideLine ? null : isBed ? (references[0] ? readPicture(svc, references[0].storage_path) : null) : lockedBed(),
    ])
    if (!current) return fail(500, 'That picture could not be read. Please try again.')
    parentId = parent.id as string
    // A changed picture is the same piece at the same sizes as the one it was changed from.
    sizes = isRoom ? null : completeSizes(parent.sizes)
    instruction = bedsideLine ? BEDSIDES_INSTRUCTION : (body.instruction as string).trim()
    prompt = isRoom
      ? roomChangePrompt(instruction)
      : bedsideLine ? bedsidesPrompt(sizes ?? standard.sizes, bedsideLine)
      : changePrompt(instruction, !!colour, isBed ? undefined : (pieceOf(pieceKey)?.label.toLowerCase() ?? 'furniture piece'),
        (SEATING as readonly string[]).includes(pieceKey) ? briefFabric(collection.design_theme) : null)
    images = [toDataUrl(current, 'image/jpeg'), ...(colour ? [toDataUrl(colour, 'image/jpeg')] : [])]
    if (isRoom) aspect = '3:2'
  }

  // Picture credits, taken just before the paying call (see src/lib/imageCredits/spend.ts).
  const spend = await spendCredits(userId, 'hotel_catalog', svc, { action: parentId ? 'edit' : 'new', subject: `hotel:${id}:${pieceKey}` })
  if (!spend.ok) return fail(spend.status, spend.message, { code: spend.code, noRetry: true })

  const result = await callFal({
    modelId: PI_IMAGE_EDIT_MODEL,
    apiKey,
    timeoutMs: PROVIDER_TIMEOUT_MS,
    deadlineAt: startedAt + ROUTE_BUDGET_MS,
    expect: 1,
    body: {
      prompt,
      image_urls: images,
      num_images: 1,
      aspect_ratio: aspect, // 4:3 for furniture, 3:2 for a room
      resolution: '1K', // the working size; the 4K finals belong to the catalog output step
      output_format: 'jpeg', // the bucket takes JPEG only
      limit_generations: true,
    },
  })
  if (!result.ok) {
    await spend.refundIfNotBilled(result.reason)
    console.error('[hotel-catalog] generate failed', { reason: result.reason, status: result.status, requestId: result.requestId, phase: result.phase })
    const status = result.reason === 'rate_limited' ? 429
      : result.reason === 'unsupported_image' || result.reason === 'moderation' || result.reason === 'empty_result' ? 422
        : result.reason === 'invalid_key' || result.reason === 'insufficient_credit' || result.reason === 'not_configured' ? 503 : 502
    return fail(status, result.message, { code: result.reason, noRetry: NO_RETRY_FAILURES.has(result.reason) })
  }

  const out = new Uint8Array(result.images[0].bytes)
  if (sniffImageFormat(out) !== 'jpeg') return fail(422, 'The image service did not return a usable picture. Please try again.')

  const pictureId = crypto.randomUUID()
  const path = picturePath(id, pictureId)
  const stored = await svc.storage.from(CATALOG_BUCKET).upload(path, out, { contentType: 'image/jpeg', upsert: false })
  if (stored.error) {
    console.error('[hotel-catalog] result upload failed:', stored.error.message)
    return fail(500, 'The picture was made but could not be stored. Please try again.')
  }
  const { data, error } = await svc
    .from('hotel_catalog_pictures')
    .insert({
      id: pictureId, collection_id: id, piece: pieceKey, kind: 'generated', storage_path: path,
      parent_id: parentId, instruction, prompt, created_by: userId, sizes,
    })
    .select(PICTURE_COLUMNS).single()
  if (error || !data) {
    await svc.storage.from(CATALOG_BUCKET).remove([path])
    console.error('[hotel-catalog] result row failed:', error?.message)
    return fail(500, 'The picture was made but could not be stored. Please try again.')
  }
  const urls = await signPaths(svc, [path])
  return NextResponse.json({ picture: toPicture(data as PictureRow, urls.get(path) ?? null, null, standard.sizes) })
}
