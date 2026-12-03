// POST /api/image-editor/catalog/collections/[id]/generate
//   { mode: 'bed', headboard: 'wide' | 'bed' }          the first picture of the bed, from the photographs of the real one
//   { mode: 'change', pictureId, instruction }          the same picture with one change, typed in plain words
//
// Hotel Catalog, step 1. Needs Use. Refused while the bed is locked.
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
  BED_PIECE, bedPrompt, CATALOG_BUCKET, changePrompt, instructionProblem, picturePath, UUID,
} from '@/lib/hotelCatalog/catalog'
import { bedKingBoxes, guideSvg, HEADBOARDS, type Headboard } from '@/lib/hotelCatalog/sizeGuide'
import {
  authorizeCatalogCaller, fail, LOCKED, PICTURE_COLUMNS, readCollection, readPicture, signPaths, toPicture,
  type PictureRow,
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
  if (mode !== 'bed' && mode !== 'change') return fail(400, 'The request could not be read.')
  if (mode === 'bed' && !HEADBOARDS.includes(body.headboard as Headboard)) return fail(400, 'Choose how wide the headboard is.')
  if (mode === 'change') {
    const problem = instructionProblem(body.instruction)
    if (problem) return fail(400, problem)
    if (typeof body.pictureId !== 'string' || !UUID.test(body.pictureId)) return fail(400, 'Choose the picture to change.')
  }

  const apiKey = process.env.FAL_KEY
  if (!apiKey) return fail(503, 'The image service is not set up yet. Ask your administrator to configure it.', { noRetry: true })
  if (rateLimited(userId)) return fail(429, 'Too many pictures in a minute. Wait a moment and try again.')

  // Everything refusable is refused BEFORE the paying call.
  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, 'That collection no longer exists.')
  if (collection.locked_picture_id) return fail(409, LOCKED, { noRetry: true })

  const { data: referenceData } = await svc
    .from('hotel_catalog_pictures').select('id, storage_path')
    .eq('collection_id', id).eq('kind', 'reference').order('created_at', { ascending: true })
  const references = (referenceData ?? []) as Array<{ id: string; storage_path: string }>

  let prompt: string
  let images: string[]
  let parentId: string | null = null
  let instruction: string | null = null

  if (mode === 'bed') {
    if (references.length === 0) return fail(400, 'Add a photograph of the real bed first.', { noRetry: true })
    const photos = await Promise.all(references.map(r => readPicture(svc, r.storage_path)))
    if (photos.some(p => !p)) return fail(500, 'A photograph of the bed could not be read. Remove it and add it again.')
    const headboard = body.headboard as Headboard
    const guide = await sharp(Buffer.from(guideSvg(bedKingBoxes(headboard)))).png().toBuffer()
    prompt = bedPrompt(references.length, headboard)
    images = [...photos.map(p => toDataUrl(p!, 'image/jpeg')), toDataUrl(guide, 'image/png')]
  } else {
    // The picture must be a generated picture OF THIS COLLECTION: the id comes from the browser.
    const { data: parent } = await svc
      .from('hotel_catalog_pictures').select('id, storage_path')
      .eq('id', body.pictureId as string).eq('collection_id', id).eq('kind', 'generated').maybeSingle()
    if (!parent) return fail(404, 'That picture no longer exists.')
    const [current, photo] = await Promise.all([
      readPicture(svc, parent.storage_path as string),
      references[0] ? readPicture(svc, references[0].storage_path) : null,
    ])
    if (!current) return fail(500, 'That picture could not be read. Please try again.')
    parentId = parent.id as string
    instruction = (body.instruction as string).trim()
    prompt = changePrompt(instruction, !!photo)
    images = [toDataUrl(current, 'image/jpeg'), ...(photo ? [toDataUrl(photo, 'image/jpeg')] : [])]
  }

  // Picture credits, taken just before the paying call (see src/lib/imageCredits/spend.ts).
  const spend = await spendCredits(userId, 'hotel_catalog', svc)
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
      aspect_ratio: '4:3',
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
      id: pictureId, collection_id: id, piece: BED_PIECE, kind: 'generated', storage_path: path,
      parent_id: parentId, instruction, created_by: userId,
    })
    .select(PICTURE_COLUMNS).single()
  if (error || !data) {
    await svc.storage.from(CATALOG_BUCKET).remove([path])
    console.error('[hotel-catalog] result row failed:', error?.message)
    return fail(500, 'The picture was made but could not be stored. Please try again.')
  }
  const urls = await signPaths(svc, [path])
  return NextResponse.json({ picture: toPicture(data as PictureRow, urls.get(path) ?? null) })
}
