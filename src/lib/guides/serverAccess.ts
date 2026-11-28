import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { adminClient } from '@/lib/supabase/admin'
import { ORDER_FILES_BUCKET } from '@/lib/orders/draftsView'
import { GUIDES, isGuideKey } from './guides'

// The one gate in front of a guide's pictures and PDF (both routes under /api/guides/[guide]).
//
// WHO: the person is signed in, active, and may ENTER the guide's module — module_entry_open('sales' | 'orders'): an admin,
// or effective <module>:view. That is the same rule as the module's own page guard and RLS gate, so the guide is open to
// exactly the people who can open the module it explains, and to nobody else. Nothing here reads or writes a lead or an order.
//
// WHAT: the files are in the private order-files bucket under guides/<key>/, a prefix no client policy reaches
// (order_file_submission_id() is null for it), so only the service role signs links, and only after this check.

export const guideFail = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

export async function authorizeGuide(guideParam: string) {
  if (!isGuideKey(guideParam)) return { ok: false as const, response: guideFail(404, 'There is no such guide.') }
  const guide = GUIDES[guideParam]

  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return { ok: false as const, response: guideFail(401, 'Please sign in to open the guide.') }

  const admin = adminClient()
  if (!admin.ok) {
    // Variable NAMES go to the server log only, never to the response.
    console.error('[guides] not configured; missing:', admin.missing.join(', '))
    return { ok: false as const, response: guideFail(503, 'The guides are not configured on this deployment.') }
  }

  const [me, entry] = await Promise.all([
    admin.client.from('users').select('id, is_active, is_deleted').eq('id', user.id).maybeSingle(),
    authClient.rpc('module_entry_open', { p_module_key: guide.module }),
  ])
  const active = !!me.data && me.data.is_active === true && me.data.is_deleted !== true
  if (!active || entry.error || entry.data !== true) {
    return { ok: false as const, response: guideFail(403, 'You do not have access to this guide.') }
  }

  return { ok: true as const, guide, storage: admin.client.storage.from(ORDER_FILES_BUCKET) }
}
