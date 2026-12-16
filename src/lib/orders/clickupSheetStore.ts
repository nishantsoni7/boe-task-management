// SERVER ONLY (imports sharp through the thumbnails). Draft Orders (ClickUp): an order's Excel is read ONCE and saved
// (owner, 16 Dec 2026; migration 20271026000000), and the pages read what was saved. The scheduled job
// (/api/orders/clickup-drafts/convert) works through every order by itself; picking another Excel on the order page
// saves that one. Reading rules: the PI parser in its old-order mode, then the Quotation tab reader.

import type { SupabaseClient } from '@supabase/supabase-js'
import { parseBoePiWorkbook } from '@/lib/pi/masterSheetParser'
import { readPriceTable } from '@/lib/pi/priceTableSheet'
import { readQuotationWorkbook } from '@/lib/pi/quotationSheet'
import { OLD_ORDER_MAX_WORKBOOK_BYTES } from '@/lib/pi/workbookReader'
import { CLICKUP_DRAFT_BUCKET, draftFilePath, type DraftFile } from './clickupDrafts'
import {
  piSheetCandidates, piSheetReason, piSheetViewOf, piSheetViewOfQuotation, piSheetViewOfTable, quotationSubtotal, tableSubtotal,
  type PiSheetLine, type PiSheetReply, type PiSheetView,
} from './clickupPiSheet'
import { thumbnailJpeg } from './clickupPiThumbnails'

/** Raise this when the readers learn a new layout: the job then reads every order again (a picked Excel stays picked). */
export const CLICKUP_READER_VERSION = 2

const UPLOADS_AT_ONCE = 6
const URL_TTL_SECONDS = 3600

type ReadSheet = { view: PiSheetView; subtotal: number | null; grandTotal: number | null; images: Map<number, Uint8Array> }

/** One workbook as a product list, or why it is not one. Never throws: a broken file is an answer, not an outage. */
export async function readDraftWorkbook(bytes: Uint8Array): Promise<{ ok: true; sheet: ReadSheet } | { ok: false; reason: string }> {
  try {
    const parsed = await parseBoePiWorkbook(bytes, { oldOrder: true })
    if (parsed.ok) {
      if (parsed.data.products.length === 0) return { ok: false, reason: piSheetReason([{ code: 'NO_PRODUCT_ROWS' }]) }
      const images = new Map(parsed.data.products.flatMap(p => (p.representativeImage ? [[p.row, p.representativeImage.bytes] as const] : [])))
      const { subtotalAfterDiscount, grandTotal } = parsed.data.commercial
      return { ok: true, sheet: { view: piSheetViewOf(parsed, new Map()), subtotal: subtotalAfterDiscount.amount, grandTotal: grandTotal.amount, images } }
    }
    // A quotation export has a Quotation tab and no Master tab: the same card shows it.
    if (parsed.errors.some(e => e.code === 'MASTER_SHEET_MISSING')) {
      const quotation = await readQuotationWorkbook(bytes).catch(() => null)
      if (quotation?.ok) {
        const images = new Map(quotation.data.lines.flatMap(l => (l.image ? [[l.row, l.image.bytes] as const] : [])))
        return { ok: true, sheet: { view: piSheetViewOfQuotation(quotation.data, new Map()), ...quotationSubtotal(quotation.data.totals), images } }
      }
    }
    return { ok: false, reason: piSheetReason(parsed.errors) }
  } catch {
    return { ok: false, reason: 'This Excel could not be opened.' }
  }
}

/** Any other price table (older, export or status sheet), or null. */
export async function readDraftTable(bytes: Uint8Array): Promise<(ReadSheet & { printsTotals: boolean }) | null> {
  const table = await readPriceTable(bytes).catch(() => null)
  if (!table) return null
  const images = new Map(table.lines.flatMap(l => (l.image ? [[l.row, l.image.bytes] as const] : [])))
  return { view: piSheetViewOfTable(table, new Map()), ...tableSubtotal(table), images, printsTotals: table.totals.length > 0 }
}

export type DraftToRead = { draft_id: string; clickup_id: string; files: DraftFile[]; picked_file_id: string | null; read_key: string | null }

/**
 * Read one order's Excel and save it. `pick` is an Administrator's own choice: that file or nothing, and what is saved
 * stays when it cannot be read. Otherwise the picked Excel if there is one, else the newest that reads. A PI or a
 * quotation in any of them wins over a newer price table in another layout.
 * Throws when storage or the database fails, so the job tries the order again.
 */
export async function convertDraft(
  service: SupabaseClient, draft: DraftToRead, pick?: { fileId: string; userId: string },
): Promise<{ state: 'saved' | 'not_read' | 'no_excel'; reason: string | null }> {
  const storage = service.storage.from(CLICKUP_DRAFT_BUCKET)
  const candidates = piSheetCandidates(draft.files)
  const only = pick?.fileId ?? draft.picked_file_id
  const chosen = only ? candidates.filter(f => f.id === only) : []
  const tryOrder = pick || chosen.length > 0 ? chosen : candidates

  let found: { file: DraftFile; sheet: ReadSheet } | null = null
  let reason = candidates.length === 0 ? 'No Excel file was attached to this order in ClickUp.' : 'This Excel could not be read as a PI.'
  const opened: { file: DraftFile; bytes: Uint8Array }[] = []
  for (const file of tryOrder) {
    if (file.size > OLD_ORDER_MAX_WORKBOOK_BYTES) { reason = 'This Excel is too large to read here. Download it instead.'; continue }
    const download = await storage.download(draftFilePath(draft.clickup_id, file.id))
    if (download.error || !download.data) throw new Error(`The file ${file.id} could not be downloaded`)
    const bytes = new Uint8Array(await download.data.arrayBuffer())
    const read = await readDraftWorkbook(bytes)
    if (read.ok) { found = { file, sheet: read.sheet }; break }
    reason = read.reason
    opened.push({ file, bytes })
  }
  // Among price tables the newest that prints totals wins: a list without them is not the PI (order 103).
  for (const { file, bytes } of found ? [] : opened) {
    const sheet = await readDraftTable(bytes)
    if (!sheet) continue
    if (sheet.printsTotals) { found = { file, sheet }; break }
    found ??= { file, sheet }
  }

  const state = found ? 'saved' : candidates.length === 0 ? 'no_excel' : 'not_read'
  if (pick && !found) return { state, reason }

  const paths = new Map<number, string>()
  if (found) {
    const { file, sheet } = found
    const rows = sheet.view.lines.map(l => l.row).filter(row => sheet.images.has(row))
    for (let i = 0; i < rows.length; i += UPLOADS_AT_ONCE) {
      await Promise.all(rows.slice(i, i + UPLOADS_AT_ONCE).map(async row => {
        const jpeg = await thumbnailJpeg(sheet.images.get(row)!)
        if (!jpeg) return
        const path = `${draft.clickup_id}/pi/${file.id}/${row}.jpg`
        const up = await storage.upload(path, jpeg, { contentType: 'image/jpeg', upsert: true })
        if (up.error) throw new Error('A picture could not be stored')
        paths.set(row, path)
      }))
    }
  }

  const { lines, missingPictures: _counted, ...header } = found?.sheet.view ?? { lines: [] as PiSheetLine[], missingPictures: 0 }
  const saved = await service.rpc('save_clickup_order_sheet', {
    p_draft_id: draft.draft_id,
    p_read_key: draft.read_key,
    p_sheet: { state, reason: found ? null : reason, file_id: found?.file.id ?? null, header, subtotal: found?.sheet.subtotal ?? null, grand_total: found?.sheet.grandTotal ?? null },
    p_items: lines.map(({ row, picture: _picture, ...line }) => ({ ...line, sheet_row: row, image_path: paths.get(row) ?? null })),
    p_picked_by: pick?.userId ?? null,
  })
  if (saved.error) throw new Error(`The sheet could not be saved (${saved.error.code})`)
  const unused = (saved.data ?? []) as string[]
  // A leftover picture is harmless: the order is already saved.
  if (unused.length > 0) await storage.remove(unused)
  return { state, reason: found ? null : reason }
}

export type ConvertRun = { read: number; saved: number; not_read: number; no_excel: number; failed: number; finished: boolean }

/** Read orders one after another until none is waiting or the time is up. One bad order is noted and never stops the rest. */
export async function convertWaiting(service: SupabaseClient, stopAt: number): Promise<ConvertRun> {
  const run: ConvertRun = { read: 0, saved: 0, not_read: 0, no_excel: 0, failed: 0, finished: false }
  while (Date.now() < stopAt) {
    const { data, error } = await service.rpc('claim_clickup_order_sheet', { p_version: CLICKUP_READER_VERSION })
    if (error) throw new Error(`The next order could not be taken (${error.code})`)
    const draft = (data as DraftToRead[] | null)?.[0]
    if (!draft) return { ...run, finished: true }
    run.read += 1
    try {
      run[(await convertDraft(service, draft)).state] += 1
    } catch (e) {
      run.failed += 1
      const message = e instanceof Error ? e.message : 'unknown error'
      console.error('[clickup-drafts/convert] an order failed', { draft: draft.draft_id, message })
      await service.from('clickup_order_sheets').update({ last_error: message.slice(0, 300) }).eq('draft_id', draft.draft_id)
    }
  }
  return run
}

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
