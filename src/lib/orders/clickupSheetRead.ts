// SERVER ONLY. A Draft Order's SAVED products, as the order page shows them. Apart from clickupSheetStore.ts so that
// opening an order loads no Excel reader's picture library (sharp).

import type { SupabaseClient } from '@supabase/supabase-js'
import { CLICKUP_DRAFT_BUCKET, type DraftFile } from './clickupDrafts'
import { piSheetCandidates, type PiSheetLine, type PiSheetReply, type PiSheetView } from './clickupPiSheet'

const URL_TTL_SECONDS = 3600

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

/** What the order page shows: the saved sheet with its pictures signed for an hour. */
export async function readSavedSheet(service: SupabaseClient, draftId: string, files: readonly DraftFile[]): Promise<PiSheetReply> {
  const [sheetR, itemsR] = await Promise.all([
    service.from('clickup_order_sheets').select('state, reason, file_id, header, attempts, last_error').eq('draft_id', draftId).maybeSingle(),
    service.from('clickup_order_items').select('sheet_row, code, name, quantity, size, material, customization, rate, total, image_path').eq('draft_id', draftId).order('sheet_row'),
  ])
  const error = sheetR.error ?? itemsR.error
  if (error) throw new Error(`The saved sheet could not be read (${error.code})`)
  const row = sheetR.data
  const reply: PiSheetReply = {
    state: (row?.state ?? 'waiting') as PiSheetReply['state'],
    files: piSheetCandidates(files).map(f => ({ id: f.id, name: f.name, uploaded_at: f.uploaded_at })),
    current: row?.file_id ?? null,
    sheet: null,
    reason: row?.reason ?? null,
  }
  if (reply.state === 'waiting' && (row?.attempts ?? 0) >= 5 && row?.last_error) {
    return { ...reply, state: 'not_read', reason: 'The products could not be saved after five tries.' }
  }
  if (reply.state !== 'saved') return reply

  const items = itemsR.data ?? []
  const paths = items.flatMap(i => (i.image_path ? [i.image_path as string] : []))
  const signed = paths.length > 0 ? await service.storage.from(CLICKUP_DRAFT_BUCKET).createSignedUrls(paths, URL_TTL_SECONDS) : null
  const urls = new Map((signed?.data ?? []).flatMap(s => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])))
  const lines: PiSheetLine[] = items.map(i => ({
    row: i.sheet_row, code: i.code, name: i.name, quantity: num(i.quantity), size: i.size, material: i.material,
    customization: i.customization, rate: num(i.rate), total: num(i.total), picture: urls.get(i.image_path) ?? null,
  }))
  return {
    ...reply,
    sheet: { ...(row!.header as Omit<PiSheetView, 'lines' | 'missingPictures'>), lines, missingPictures: items.filter(i => !i.image_path).length },
  }
}
