import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { answerJson, jsonFormat } from '@/lib/ai/structuredOutput'
import { photoRateLimiter, sniffMedia } from '@/lib/pricing/photoRun'
import {
  COLOURS_PER_CALL, COLOURS_SCHEMA, COLOURS_SYSTEM_PROMPT, MAX_THUMB_CHARS, coloursInstruction, parseColours,
} from '@/lib/inventory/fabricColours'

// Fabric Library: name each shade's colour from its photo (owner, 15 Dec 2026). The Add shades sheet sends small JPEG
// thumbnails of photos not yet uploaded; the answer only fills the Colour boxes, which the person checks before saving.
// Only someone allowed to manage fabrics may call it. Photos go to the AI service once and are not stored or logged here.
// THE PHOTO IS DATA: the model fills a fixed schema and parseColours keeps only cleaned names.

export const runtime = 'nodejs'
export const maxDuration = 60

const MODEL = process.env.FABRIC_COLOUR_MODEL || 'claude-opus-5-5'
// shortcut: per-instance memory (as the photo readers); 600 a minute covers one 300-photo drop twice over.
const rateLimited = photoRateLimiter(600)

type Reply = { ok: true; colours: string[] } | { ok: false; error: string }
const reply = (body: Reply, status = 200) => NextResponse.json(body, { status })

export async function POST(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !anon) return reply({ ok: false, error: 'Sign in again.' }, 401)
  const asUser = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } })
  const { data: who, error: whoErr } = await asUser.auth.getUser(token)
  if (whoErr || !who.user) return reply({ ok: false, error: 'Sign in again.' }, 401)
  const { data: may, error: mayErr } = await asUser.rpc('fabric_can_manage')
  if (mayErr || may !== true) return reply({ ok: false, error: 'Only someone allowed to manage fabrics can name colours.' }, 403)

  const body = await req.json().catch(() => null) as { photos?: unknown } | null
  const photos = (Array.isArray(body?.photos) ? body!.photos : []).filter((x): x is string => typeof x === 'string')
  if (photos.length === 0) return reply({ ok: true, colours: [] })
  if (photos.length > COLOURS_PER_CALL) return reply({ ok: false, error: `At most ${COLOURS_PER_CALL} photos at a time.` }, 400)
  for (const p of photos) {
    if (p.length > MAX_THUMB_CHARS || sniffMedia(Buffer.from(p, 'base64')) !== 'image/jpeg') return reply({ ok: false, error: 'A photo could not be read.' }, 400)
  }

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return reply({ ok: false, error: 'Colour naming is not set up yet.' }, 503)
  if (rateLimited(who.user.id, photos.length)) return reply({ ok: false, error: 'Too many photos in a minute. Wait a little, then press Name colours.' }, 429)

  const content = photos.flatMap((data, i) => [
    { type: 'text', text: `Photo ${i + 1}:` },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
  ])
  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(55_000),
      headers: {
        'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify({
        model: MODEL, max_tokens: 4000, fallbacks: 'default',
        system: COLOURS_SYSTEM_PROMPT,
        output_config: { effort: 'low', format: jsonFormat(COLOURS_SCHEMA) },
        messages: [{ role: 'user', content: [...content, { type: 'text', text: coloursInstruction(photos.length) }] }],
      }),
    })
  } catch { return reply({ ok: false, error: 'Naming the colours took too long. Press Name colours to try again.' }, 504) }
  if (!res.ok) {
    const detail = await res.json().catch(() => null) as { error?: { type?: string; message?: string } } | null
    const said = String(detail?.error?.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    console.error('fabric colours: provider refused', { model: MODEL, status: res.status, type: detail?.error?.type, message: said })
    return reply({ ok: false, error: `The naming service answered ${res.status}${said ? `: ${said}` : ''}` }, 502)
  }
  const colours = parseColours(answerJson(await res.json().catch(() => null) as Parameters<typeof answerJson>[0]), photos.length)
  return reply({ ok: true, colours })
}
