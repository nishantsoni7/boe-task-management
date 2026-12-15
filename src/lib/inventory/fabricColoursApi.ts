import type { createClient } from '@/lib/supabase/client'
import { toJpeg } from './images'
import { COLOUR_THUMB_EDGE } from './fabricColours'

type Supabase = ReturnType<typeof createClient>

async function base64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** One colour name per photo ('' where none was found), from a small thumbnail of each. At most COLOURS_PER_CALL. */
export async function nameColours(supabase: Supabase, photos: Blob[]): Promise<string[]> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Sign in again.')
  const thumbs = await Promise.all(photos.map(async p => base64(await toJpeg(p, 0.8, COLOUR_THUMB_EDGE))))
  let res: Response
  try {
    res = await fetch('/api/inventory/fabrics/colours', {
      method: 'POST', body: JSON.stringify({ photos: thumbs }),
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    })
  } catch { throw new Error('No connection. Check the network and try again.') }
  const body = await res.json().catch(() => null) as { ok?: boolean; colours?: string[]; error?: string } | null
  if (!body?.ok || !Array.isArray(body.colours)) throw new Error(body?.error ?? 'The colours could not be named.')
  return photos.map((_, i) => body.colours![i] ?? '')
}
