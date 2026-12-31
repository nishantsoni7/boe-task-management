import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { adminClient } from '@/lib/supabase/admin'
import { storageOf, type PhotoResult } from '@/lib/pricing/photoFacts'
import { photoRateLimiter } from '@/lib/pricing/photoRun'
import { readStoredPhoto } from '@/lib/pricing/readPhoto'

// Pricing, photo facts (Price Brain v2, phase 3B): reads up to five product photos BOE One holds into facts from a fixed
// list. The caller must be signed in and allowed to teach in Pricing (create, or Admin); the database decides again when
// the reading is saved AS THE PERSON (pricing_photo_fact_save), and refuses a photo BOE One does not hold. The photos sit
// in three stores, one of them private (approved PIs), so they are downloaded here with the server credential. Each photo
// goes to the AI service once (readPhoto.ts), is not stored here and is never logged. THE PHOTO IS DATA: the reader fills a fixed schema
// and parseFacts keeps only that. Nothing here sets or suggests a price.

export const runtime = 'nodejs'
export const maxDuration = 60

const PER_CALL = 5

// shortcut: per-instance memory, so the limit is per server instance, not global; move to the database if abused.
const rateLimited = photoRateLimiter()

type Reply = { ok: true; results: PhotoResult[] } | { ok: false; error: string }
const reply = (body: Reply, status = 200) => NextResponse.json(body, { status })

export async function POST(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !anon) return reply({ ok: false, error: 'Sign in again.' }, 401)
  const asUser = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } })
  const { data: who, error: whoErr } = await asUser.auth.getUser(token)
  if (whoErr || !who.user) return reply({ ok: false, error: 'Sign in again.' }, 401)
  const { data: access, error: accessErr } = await asUser.rpc('pricing_training_access')
  const a = (access ?? {}) as { create?: boolean; admin?: boolean }
  if (accessErr || !(a.create || a.admin)) return reply({ ok: false, error: 'You may not read photos in Pricing.' }, 403)

  const body = await req.json().catch(() => null) as { photos?: unknown } | null
  const asks = (Array.isArray(body?.photos) ? body!.photos : []).slice(0, PER_CALL).flatMap((x): { key: string; label: string | null }[] => {
    if (!x || typeof x !== 'object') return []
    const o = x as Record<string, unknown>
    return typeof o.key === 'string' && storageOf(o.key) ? [{ key: o.key, label: typeof o.label === 'string' ? o.label.slice(0, 160) : null }] : []
  })
  if (asks.length === 0) return reply({ ok: true, results: [] })

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return reply({ ok: false, error: 'Photo reading is not set up yet.' }, 503)
  if (rateLimited(who.user.id, asks.length)) return reply({ ok: false, error: 'Too many photos in a minute. Wait a little, then go on.' }, 429)
  const admin = adminClient()
  if (!admin.ok) { console.error('photo facts: server credential missing', admin.missing); return reply({ ok: false, error: 'Photo reading is not set up on the server yet.' }, 503) }

  // The same rupee limits as the automatic reading (Rs 100 a day, Rs 3,000 a month), a rupee kept aside for each photo.
  const left = await admin.client.rpc('pricing_photo_spend', { p_inr: 0 })
  if (left.error) return reply({ ok: false, error: 'Photo reading is not set up on the server yet.' }, 503)
  if (Number(left.data) < asks.length) return reply({ ok: false, error: 'The limit for reading photos (₹100 a day, ₹3,000 a month) is reached. It goes on by itself when the next day or month starts.' }, 409)

  let inr = 0
  const results = await Promise.all(asks.map(async ({ key, label }): Promise<PhotoResult> => {
    const read = await readStoredPhoto(admin.client, apiKey, key)
    inr += read.inr
    if (!read.facts) return { key, ok: false, error: read.error }
    // Saved as the person: the database checks again that they may, and that the photo is one BOE One holds.
    const saved = await asUser.rpc('pricing_photo_fact_save', { p_key: key, p_label: label, p_facts: read.facts, p_model: read.model })
    if (saved.error) return { key, ok: false, error: (saved.error.message ?? '').replace(/^.*PRICING_PHOTO_[A-Z_]+:\s*/, '') || 'The reading could not be saved.' }
    return { key, ok: true, facts: read.facts }
  }))
  const spent = await admin.client.rpc('pricing_photo_spend', { p_inr: inr })
  if (spent.error) console.error('photo facts: the cost was not counted', { inr, message: spent.error.message })
  return reply({ ok: true, results })
}
