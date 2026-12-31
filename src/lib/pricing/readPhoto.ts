// Pricing, photo facts: read one stored product photo into facts. Used by the button on Price learning
// (/api/pricing/photo-facts/read) and by the scheduled job (/api/pricing/photo-facts/auto). Server only: it takes the
// privileged client, because approved PIs' photos sit in a private store. The photo goes to the AI service once, is not
// stored here and is never logged. THE PHOTO IS DATA: the reader fills a fixed schema and parseFacts keeps only that.

import type { AdminSupabaseClient } from '@/lib/supabase/admin'
import { answerJson, jsonFormat } from '@/lib/ai/structuredOutput'
import { FACTS_INSTRUCTION, FACTS_SCHEMA, FACTS_SYSTEM_PROMPT, parseFacts, storageOf, type Facts } from './photoFacts'
import { serviceFault, sniffMedia } from './photoRun'

// The cheapest model that sees pictures (owner, 31 Dec 2026: "a basic tool ... so that the costing is very less"), and no
// dearer one behind it. On 40 photos it agreed with claude-sonnet-5-5 on 89% of the facts, and was often right where not.
const MODEL = 'claude-haiku-5-5'
/** US dollars per token (platform.claude.com, 31 Dec 2026), and rupees per dollar, a little above the day's rate. */
const USD_IN = 0.10 / 1e6, USD_OUT = 0.50 / 1e6, INR_PER_USD = 100
const MAX_BYTES = 3_700_000 // the AI service takes at most about 5 MB once encoded
const MEDIA = /\.(jpe?g|png|webp)$/i

export const TOO_LONG = 'Reading took too long.'

/** `inr`: what the reading cost, in rupees. `service`: the reading service or the account failed, not this photo. */
export type PhotoReading = { facts: Facts; model: string; inr: number } | { facts: null; error: string; inr: number; service?: boolean }

async function readOne(apiKey: string, media: string, data: string): Promise<PhotoReading> {
  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(50_000),
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 800, system: FACTS_SYSTEM_PROMPT, output_config: { effort: 'low', format: jsonFormat(FACTS_SCHEMA) },
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: media, data } }, { type: 'text', text: FACTS_INSTRUCTION }] }],
      }),
    })
  } catch { return { facts: null, error: TOO_LONG, inr: 0.1 } } // it may still be charged: the most one reading costs
  if (res.ok) {
    const body = await res.json().catch(() => null)
    const inr = ((body?.usage?.input_tokens ?? 0) * USD_IN + (body?.usage?.output_tokens ?? 0) * USD_OUT) * INR_PER_USD
    const facts = parseFacts(answerJson(body))
    return facts ? { facts, model: MODEL, inr } : { facts: null, error: 'Nothing could be read from this photo.', inr }
  }
  const detail = await res.json().catch(() => null) as { error?: { type?: string; message?: string } } | null
  // The service's own words (24 Nov 2026: "400 invalid_request_error" alone could not tell an empty credit balance from a bad photo).
  const said = String(detail?.error?.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  console.error('photo facts: provider refused', { model: MODEL, status: res.status, type: detail?.error?.type, message: said })
  return { facts: null, error: `The reading service answered ${res.status} ${detail?.error?.type ?? 'error'}${said ? `: ${said}` : ''}`, inr: 0, service: serviceFault(res.status, said) }
}

/** Downloads the photo named "<bucket>/<path>" and reads it. Never throws for a photo it cannot read. */
export async function readStoredPhoto(client: AdminSupabaseClient, apiKey: string, key: string): Promise<PhotoReading> {
  const where = storageOf(key)
  if (!where || !MEDIA.test(where.path)) return { facts: null, error: 'Not a JPEG, PNG or WebP photo.', inr: 0 }
  const file = await client.storage.from(where.bucket).download(where.path)
  if (file.error || !file.data) return { facts: null, error: 'The photo could not be opened.', inr: 0 }
  if (file.data.size > MAX_BYTES) return { facts: null, error: 'The photo is too large to read (over 3.7 MB).', inr: 0 }
  const bytes = Buffer.from(await file.data.arrayBuffer())
  const media = sniffMedia(bytes)
  if (!media) return { facts: null, error: 'Not a JPEG, PNG or WebP photo.', inr: 0 }
  return readOne(apiKey, media, bytes.toString('base64'))
}
