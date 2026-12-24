// POST /api/image-editor/catalog/collections/[id]/theme                 AI writes the range brief from the photographs
//                                                                       of the real bed, saves it and returns it
// PUT  /api/image-editor/catalog/collections/[id]/theme  { theme }      save a typed brief ('' clears it)
//
// Hotel Catalog. Needs Use. The brief is what the bed set's bedside tables and every room piece are designed from:
// one shared look and one design line per piece (owner, 4 Dec 2026: every collection needs its own range, no more
// than 20% shared with earlier ones). The writer sees every other collection's brief and may give each seating piece
// only a library family no other collection took (library.ts); an answer that repeats one is refused, not saved.
// It changes only pictures made after it; locked pictures stay as they are.
//
// Owner, 18 Dec 2026: the writer first searches the web for what hotels put with a bed of this style (Anthropic's
// web search tool, at most 4 searches, run on their side). If the API account refuses the tool, it writes without it.
//
// COST: one request to the Anthropic API (ANTHROPIC_API_KEY, server-side only) plus its web searches, billed as API
// credit, no picture credits. The photographs are read from the bucket, sent, and dropped; nothing is logged but the provider's status.

import { NextResponse } from 'next/server'
import { MAX_THEME, themeProblem, UUID } from '@/lib/hotelCatalog/catalog'
import { BRIEF_LABELS, briefFabric, briefKeys, briefProblems, FAMILY_PIECES, familiesFree, withFabric, type Family, type FamilyKey } from '@/lib/hotelCatalog/library'
import { readFabric } from '@/lib/hotelCatalog/fabricReader'
import { briefInstruction, businessBriefInstruction, briefText, cleanBrief, THEME_SYSTEM } from '@/lib/hotelCatalog/theme'
import { authorizeCatalogCaller, fail, readCollection, readPicture } from '@/lib/hotelCatalog/server'

export const runtime = 'nodejs'
export const maxDuration = 300
export const dynamic = 'force-dynamic'

// Tried in order: a model name this account does not have (404) falls through to the next, as in exhibition-leads/scan.
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5']
// A whole range brief is about 1,200 words of answer after up to 4 web searches: give it time, inside maxDuration.
const ROUTE_BUDGET_MS = 285_000
const SEARCH_TOOL = { type: 'web_search_20260318', name: 'web_search', max_uses: 4 }
// The search runs on the provider's side; a long turn comes back paused and is sent again as it is to go on.
const MAX_RESUMES = 3
const MISSING = 'That collection no longer exists.'

const recent = new Map<string, number[]>()
function rateLimited(userId: string): boolean {
  const now = Date.now()
  const hits = (recent.get(userId) ?? []).filter(t => now - t < 60_000)
  hits.push(now)
  recent.set(userId, hits)
  return hits.length > 4
}

type Context = { params: Promise<{ id: string }> }

async function save(svc: Parameters<typeof readCollection>[0], id: string, theme: string | null) {
  const { error } = await svc.from('hotel_catalog_collections').update({ design_theme: theme }).eq('id', id)
  if (error) console.error('[hotel-catalog] theme save failed:', error.message)
  return !error
}

export async function PUT(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)
  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { return fail(400, 'The request could not be read.') }
  const problem = themeProblem(body.theme)
  if (problem) return fail(400, problem)
  if (!(await readCollection(auth.svc, id))) return fail(404, MISSING)
  const theme = cleanBrief(body.theme as string) || null
  if (!(await save(auth.svc, id, theme))) return fail(500, 'The theme could not be saved. Please try again.')
  return NextResponse.json({ theme })
}

export async function POST(req: Request, ctx: Context) {
  const auth = await authorizeCatalogCaller(req, 'create')
  if (!auth.ok) return auth.response
  const { svc, userId } = auth
  const { id } = await ctx.params
  if (!UUID.test(id)) return fail(404, MISSING)

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return fail(503, 'Writing the theme is not set up yet. Type the theme instead.', { noRetry: true })
  if (rateLimited(userId)) return fail(429, 'Too many tries in a minute. Wait a moment and try again.')

  const collection = await readCollection(svc, id)
  if (!collection) return fail(404, MISSING)
  const edition = collection.edition
  const { data: refs } = await svc.from('hotel_catalog_pictures').select('storage_path')
    .eq('collection_id', id).eq('kind', 'reference').order('created_at', { ascending: true })
  if (!refs?.length) return fail(400, 'Add a photograph of the real bed first.', { noRetry: true })
  const photos = await Promise.all(refs.map(r => readPicture(svc, r.storage_path as string)))
  if (photos.some(p => !p)) return fail(500, 'A photograph of the bed could not be read. Remove it and add it again.')
  // Owner, 19 Dec 2026: a locked piece is approved as it is, so the writer sees it and writes its line (and the fabric)
  // to match. The bed is not sent: its bedside tables follow the brief (generate route, mode 'bedsides').
  const { data: lockedRows, error: lockedError } = await svc.from('hotel_catalog_pictures').select('piece, storage_path')
    .eq('collection_id', id).eq('kind', 'generated').not('locked_at', 'is', null)
  if (lockedError) return fail(500, 'The locked pictures could not be read. Please try again.')
  const lined = new Set<string>(briefKeys(edition))
  const lockedPieces = (lockedRows ?? []).filter(r => lined.has(r.piece as string))
  const lockedBytes = await Promise.all(lockedPieces.map(r => readPicture(svc, r.storage_path as string)))
  if (lockedBytes.some(b => !b)) return fail(500, 'A locked picture could not be read. Please try again.')
  const approved = lockedPieces.map((r, i) => ({ label: BRIEF_LABELS[r.piece as string], bytes: lockedBytes[i]! }))
  const approvedNames = approved.map(a => a.label)

  // Every other collection of the same edition, newest first: the writer must not repeat them (owner, 5 Dec 2026: each
  // edition has its own catalog and pieces). A Business edition also reads its Resort edition's brief, for the shared thread.
  const { data: otherRows, error: othersError } = await svc.from('hotel_catalog_collections').select('name, design_theme')
    .neq('id', id).eq('edition', edition).order('created_at', { ascending: false })
  if (othersError) return fail(500, 'The other collections could not be read. Please try again.')
  const others = (otherRows ?? []).map(r => ({ name: r.name as string, brief: (r.design_theme as string | null) ?? null }))
  const partner = edition === 'business' && collection.pair_of ? (await readCollection(svc, collection.pair_of))?.design_theme ?? null : null
  const free = Object.fromEntries(FAMILY_PIECES.map(k => [k, familiesFree(k, others.map(o => o.brief))])) as Record<FamilyKey, readonly Family[]>

  type Answer = { stop_reason?: string; content?: { type: string; text?: string }[]; container?: { id?: string } | null }
  const deadline = Date.now() + ROUTE_BUDGET_MS
  /** One brief from one model, with or without web search. The answer, or the status the provider refused with. */
  const ask = async (model: string, research: boolean): Promise<{ answer: Answer | null; status: number }> => {
    const messages: unknown[] = [{
      role: 'user',
      content: [
        ...photos.map(p => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p!.toString('base64') } })),
        ...approved.flatMap(a => [
          { type: 'text', text: `APPROVED AND LOCKED, stays as it is: ${a.label}` },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: a.bytes.toString('base64') } },
        ]),
        { type: 'text', text: edition === 'business' ? businessBriefInstruction(others, free, partner, research, approvedNames) : briefInstruction(others, free, research, approvedNames) },
      ],
    }]
    let container: string | undefined
    for (let turn = 0; ; turn++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.timeout(Math.max(1_000, deadline - Date.now())),
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: 16000, system: THEME_SYSTEM, messages, ...(research ? { tools: [SEARCH_TOOL] } : {}), ...(container ? { container } : {}) }),
      })
      if (!res.ok) {
        const detail = await res.json().catch(() => null) as { error?: { type?: string } } | null
        console.error('[hotel-catalog] theme: provider refused', { model, research, status: res.status, type: detail?.error?.type })
        return { answer: null, status: res.status }
      }
      const answer = await res.json().catch(() => null) as Answer | null
      if (answer?.stop_reason !== 'pause_turn' || turn >= MAX_RESUMES) return { answer, status: res.status }
      container = answer.container?.id ?? container
      messages.push({ role: 'assistant', content: answer.content })
    }
  }

  let answer: Answer | null = null
  let lastStatus = 0
  try {
    for (const model of MODELS) {
      let got = await ask(model, true)
      // 400 with the tool: web search may be switched off for this API account. The brief is still written, without it.
      if (got.status === 400) got = await ask(model, false)
      lastStatus = got.status
      answer = got.answer
      if (answer || got.status !== 404) break
    }
  } catch {
    return fail(504, 'Writing the theme took too long. Try again, or type it.')
  }

  if (!answer) {
    if (lastStatus === 401 || lastStatus === 403) return fail(503, 'The AI key was refused. Ask the admin to check ANTHROPIC_API_KEY. Type the theme for now.', { noRetry: true })
    if (lastStatus === 400) return fail(503, 'The AI service refused the request (often: its credit has run out). Type the theme for now.', { noRetry: true })
    if (lastStatus === 429 || lastStatus === 529) return fail(503, 'The AI service is busy. Wait a few seconds and try again.')
    return fail(502, 'The theme could not be written right now. Try again, or type it.')
  }
  const written = answer.stop_reason === 'refusal' ? '' : briefText(answer.content ?? [])
  let theme = cleanBrief(written)
  const problems = briefProblems(theme, free, edition)
  // Lines past the limit used to be dropped without a word (IN SHORT and RESEARCH come last).
  if (!problems.length && cleanBrief(written, Infinity).length > theme.length) problems.push(`it is longer than ${MAX_THEME} characters`)
  if (problems.length) {
    console.error('[hotel-catalog] theme: unusable brief', { problems })
    return fail(502, `The brief that came back was not usable (${problems[0]}). Press it again.`)
  }
  // Owner, 24 Dec 2026: once the bed is locked its fabric is decided, so a new brief keeps the line it had. The brief as it
  // is now, not as it was minutes ago: the bed may have been locked while this was being written.
  const now = await readCollection(svc, id)
  if (now?.locked_picture_id) {
    let fabric = briefFabric(now.design_theme) ?? briefFabric(partner)
    if (!fabric && Date.now() < deadline - 26_000) {
      const { data: bed } = await svc.from('hotel_catalog_pictures').select('storage_path').eq('id', now.locked_picture_id).maybeSingle()
      const picture = bed && await readPicture(svc, bed.storage_path as string)
      fabric = picture ? await readFabric(picture) : null
    }
    // A line that no longer fits keeps the brief as written: the limit is the database's.
    const kept = fabric ? withFabric(theme, fabric) : theme
    if (kept.length <= MAX_THEME) theme = kept
  }
  if (!(await save(svc, id, theme))) return fail(500, 'The theme was written but could not be saved. Please try again.')
  return NextResponse.json({ theme })
}
