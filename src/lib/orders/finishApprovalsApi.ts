import type { createClient } from '@/lib/supabase/client'
import { ORDER_FILES_BUCKET } from './draftsView'
import { finishError, type FinishItem, type FinishOption, type FinishRead, type FinishType, type Material, type ProductDraft } from './finishApprovals'

type Supabase = ReturnType<typeof createClient>

export const STANDARD_BUCKET = 'finish-standards'
export type StandardFinish = { id: string; material: Exclude<Material, 'fabric'>; name: string; code: string; image_path: string; is_active: boolean; finish_type: FinishType | null }

const call = async <T,>(run: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> => {
  const { data, error } = await run
  if (error) throw new Error(finishError(error.message ?? ''))
  return data as T
}

export const finishKey = (submissionId: string) => ['order-finishes', submissionId] as const
export const standardsKey = ['finish-standards'] as const
export const finishWorkKey = ['order-finish-work'] as const

export const readFinishes = (s: Supabase, submissionId: string) => call<FinishRead>(s.rpc('order_finish_read', { p_submission: submissionId }))
export const saveFinishes = (s: Supabase, submissionId: string, products: ProductDraft[]) => call<void>(s.rpc('order_finish_save', { p_submission: submissionId, p_products: products }))
export const sendFinishes = (s: Supabase, submissionId: string, replyBy: string | null) => call<number>(s.rpc('order_finish_send', { p_submission: submissionId, p_reply_by: replyBy }))
export const linkAction = (s: Supabase, submissionId: string, action: 'reminded' | 'new_link' | 'link_off') => call<void>(s.rpc('order_finish_link', { p_submission: submissionId, p_action: action }))
export const salesAction = (s: Supabase, itemId: string, action: 'use_suggestion' | 'sample_sent' | 'answer' | 'ask_ops' | 'ask_change' | 'client_said' | 'reply' | 'terms' | 'wish_yes' | 'wish_no', note?: string) =>
  call<void>(s.rpc('order_finish_sales', { p_item: itemId, p_action: action, p_note: note ?? null }))
export type OpsAct = { action: 'can_make' | 'problem' | 'received' | 'allow_change' | 'refuse_change' | 'stock_ok'; note?: string; option?: FinishOption | null; metres?: number }
export const opsAction = (s: Supabase, itemId: string, a: OpsAct) =>
  call<void>(s.rpc('order_finish_ops', { p_item: itemId, p_action: a.action, p_note: a.note ?? null, p_option: a.option ?? null, p_metres: a.metres ?? null }))
export const supplyFinishes = (s: Supabase, ids: string[], on: boolean) => call<void>(s.rpc('order_finish_supply', { p_items: ids, p_on: on }))
export const acceptFinishes = (s: Supabase, submissionId: string) => call<void>(s.rpc('order_finish_accept', { p_submission: submissionId }))
export const recordApproval = (s: Supabase, submissionId: string, picks: Record<string, number>, name: string, proof: string) =>
  call<void>(s.rpc('order_finish_record', { p_submission: submissionId, p_picks: picks, p_name: name, p_proof: proof }))

export type OrderRef = { order_id: string; submission_id: string; number: string | null; client: string | null }
export type OpsWorkItem = FinishItem & { submission_id: string; order_id: string; display_number: string | null; client_name: string | null; product: string | null; qty: number | null }
export type FinishWork = { sales: (OrderRef & { n: number; since: string; changes: number; late?: number; asks?: number })[]; ops: OpsWorkItem[]; ready: OrderRef[] }
export const readFinishWork = (s: Supabase) => call<FinishWork>(s.rpc('order_finish_my_work'))

export const readStandards = (s: Supabase) => call<StandardFinish[]>(s.from('finish_standards').select('id, material, name, code, image_path, is_active, finish_type').order('code'))
export const saveStandard = (s: Supabase, id: string | null, data: Omit<StandardFinish, 'id'>) => call<string>(s.rpc('finish_standard_save', { p_id: id, p_data: data }))

/** Copies a picture (or, as proof, a PDF) under this PI, and returns its key. */
export async function storeFinishFile(submissionId: string, seq: string, file: Blob, proof = false): Promise<string> {
  const form = new FormData()
  form.set('submissionId', submissionId); form.set('itemSequence', seq); form.set('file', file)
  if (proof) form.set('proof', '1')
  const res = await fetch('/api/orders/fabric-finish/image', { method: 'POST', body: form }).catch(() => null)
  const body = (await res?.json().catch(() => null)) as { storage_path?: string; message?: string } | null
  if (!res?.ok || !body?.storage_path) throw new Error(body?.message ?? 'The file could not be stored. Please try again.')
  return body.storage_path
}

export async function signFinishPictures(s: Supabase, paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {}
  const { data } = await s.storage.from(ORDER_FILES_BUCKET).createSignedUrls(paths, 3600)
  return Object.fromEntries(((data ?? []) as { path: string | null; signedUrl: string }[]).flatMap(x => (x.path && x.signedUrl ? [[x.path, x.signedUrl]] : [])))
}

/** Each product's first picture and its Order code number, by its key on the sheet. No code before the Order is confirmed. */
export async function productFacts(s: Pick<Supabase, 'from'>, submissionId: string): Promise<{ pictures: Record<string, string>; boe: Record<string, number> }> {
  const [items, images] = await Promise.all([
    s.from('order_submission_items').select('id, item_sequence').eq('submission_id', submissionId),
    s.from('order_submission_item_images').select('item_id, position, storage_path').eq('submission_id', submissionId).eq('role', 'representative').order('position'),
  ])
  const rows = (items.data ?? []) as { id: string; item_sequence: string | null }[]
  const codes = await s.from('order_product_codes').select('submission_item_id, boe_sequence').in('submission_item_id', rows.map(i => i.id))
  const pictures: Record<string, string> = {}, boe: Record<string, number> = {}
  for (const i of rows) {
    const key = i.item_sequence?.trim() || i.id
    const pic = ((images.data ?? []) as { item_id: string; storage_path: string }[]).find(x => x.item_id === i.id)
    const code = ((codes.data ?? []) as { submission_item_id: string; boe_sequence: number }[]).find(x => x.submission_item_id === i.id)
    if (pic) pictures[key] = pic.storage_path
    if (code) boe[key] = code.boe_sequence
  }
  return { pictures, boe }
}
