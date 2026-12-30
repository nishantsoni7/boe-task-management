// The client's finish approval page (20271067000000): no login, the link's token is the key. The three order_finish_public* functions are
// open to the service role only, so this route is their one door; they return and change only what the client was sent.
import { NextRequest, NextResponse } from 'next/server'
import { adminClient } from '@/lib/supabase/admin'
import { isUuid } from '@/lib/orders/submissionPayload'
import { finishError, picturePaths, withOrderCodes, type ClientSheet } from '@/lib/orders/finishApprovals'
import { productFacts } from '@/lib/orders/finishApprovalsApi'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TOKEN = /^[0-9a-f]{64}$/
const answer = (status: number, body: unknown) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const off = () => answer(404, { message: finishError('FINISH_LINK_OFF') })

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!TOKEN.test(token)) return off()
  const admin = adminClient()
  if (!admin.ok) return answer(500, { message: 'This page is not ready. Please ask your salesperson.' })
  const { data, error } = await admin.client.rpc('order_finish_public', { p_token: token, p_opened: req.nextUrl.searchParams.get('staff') !== '1' })
  if (error) return /FINISH_LINK_OFF/.test(error.message) ? off() : answer(500, { message: 'The page could not be read. Please try again.' })
  const { submission_id, ...sheet } = data as ClientSheet
  const { pictures: products, boe } = await productFacts(admin.client as never, submission_id)
  const paths = [...new Set([...picturePaths(sheet.items), ...Object.values(products)])]
  const signed = paths.length ? await admin.client.storage.from('order-files').createSignedUrls(paths, 6 * 3600) : null
  const urls: Record<string, string> = Object.fromEntries((signed?.data ?? []).flatMap(x => (x.path && x.signedUrl ? [[x.path, x.signedUrl]] : [])))
  return answer(200, { sheet: withOrderCodes(sheet, boe), urls, productUrls: Object.fromEntries(Object.entries(products).flatMap(([seq, p]) => (urls[p] ? [[seq, urls[p]]] : []))) })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!TOKEN.test(token)) return off()
  const b = (await req.json().catch(() => null)) as { action?: string; items?: unknown; pick?: unknown; note?: unknown; photo?: unknown; name?: unknown } | null
  const items = Array.isArray(b?.items) ? b.items : []
  if (!b || !items.length || items.length > 500 || !items.every(i => typeof i === 'string' && isUuid(i))) return answer(400, { message: 'That could not be read. Please reload the page.' })
  const admin = adminClient()
  if (!admin.ok) return answer(500, { message: 'This page is not ready. Please ask your salesperson.' })
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
  const { error } = b.action === 'sign'
    ? await admin.client.rpc('order_finish_public_sign', { p_token: token, p_items: items, p_name: text(b.name) ?? '' })
    : await admin.client.rpc('order_finish_public_answer', { p_token: token, p_items: items, p_action: String(b.action), p_pick: Number.isInteger(b.pick) ? b.pick : null, p_note: text(b.note), p_photo: text(b.photo) })
  if (error) return answer(/FINISH_LINK_OFF/.test(error.message) ? 404 : /FINISH_STALE/.test(error.message) ? 409 : /FINISH_/.test(error.message) ? 400 : 500, { message: finishError(error.message) })
  return answer(200, { ok: true })
}
