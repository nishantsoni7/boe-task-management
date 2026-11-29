/**
 * What every Incentives route shares: who is signed in (the cookie session client, NEVER the service role: every
 * database door reads auth.uid()), and an answer that is never cached (pay information).
 */
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import type { Failure } from './api'

export const NO_STORE = { 'Cache-Control': 'no-store' }
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function signedIn() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return { supabase, user }
}

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE })
export const unauthenticated = () => json({ error: 'UNAUTHENTICATED', message: 'Please sign in again.' }, 401)
export const failed = (f: Failure) => json({ error: f.code, message: f.message }, f.status)
export const refused = (code: string, message: string, status = 400) => json({ error: code, message }, status)
