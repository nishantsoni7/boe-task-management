// Confirm → PI draft: the saved quotation goes through the SAME Upload PI path as every PI (src/app/orders/import),
// as the person pressing Confirm, so Orders' own checks decide what is saved:
//   create_order_submission → the workbook into order-files → process-draft's checks → quotation_link_pi.
// ON THE SERVER since 2026-12-09 (/api/quotations/make-pi): the pictures, the workbook and the checks run next to the
// database, with the caller's own session, instead of in the browser with the workbook sent over the office line.
// A failure before the server has saved the PI discards the empty draft (as the upload page does); after it, the
// PI draft is real and is kept.

import type { SupabaseClient } from '@supabase/supabase-js'
import { describeSaveFailure, discardUnsavedDraft, WORKBOOK_UPLOAD_MIME, workbookObjectPath } from '@/lib/orders/saveDraftFlow'
import { classifyError, type Quotation } from './api'
import { ORIGINALS_BUCKET } from './pictureStore'
import { buildPiWorkbook, extraPathsOf, fitExtras, piLines } from './piWorkbook'

type Supabase = SupabaseClient
export type PiDraftResult = { submissionId: string; draftReference: string | null; linkError: string | null; extrasLeftOut: number }

/** Extra pictures (swatch, drawing, reference) go on the PI at this size: enough to see a fabric or read a drawing. */
export const EXTRA_EDGE_PX = 800

/** Makes an extra picture a JPEG no larger than EXTRA_EDGE_PX on its long edge (sharp, on the server). */
export type ShrinkPicture = (picture: Blob) => Promise<Uint8Array>

/**
 * Every picture the PI needs, as bytes, clean, from the private originals bucket. Main pictures always (a line without one is
 * skipped; the PI then refuses it as before). Each line's other pictures are made smaller and added while the PI stays
 * under its upload limit; a missing or unreadable extra is simply left out, never a reason to fail the PI.
 */
export async function loadPictures(s: Supabase, q: Pick<Quotation, 'lines'>, shrink: ShrinkPicture): Promise<{ pictures: Map<string, Uint8Array>; extrasLeftOut: number }> {
  const lines = piLines(q.lines)
  const paths = [...new Set(lines.map(l => l.image_path).filter((p): p is string => !!p))]
  const out = new Map<string, Uint8Array>()
  const main = new Set(paths)
  const extraPaths = [...new Set(lines.flatMap(l => extraPathsOf(l)))].filter(p => !main.has(p))
  const extras: { path: string; data: Uint8Array }[] = []
  // One wave (2026-12-09, phase 3): the main pictures and the extras download together, not one set after the other.
  const [, loaded] = await Promise.all([
    Promise.all(paths.map(async p => {
      // The PI is a factory document: it gets the CLEAN original, not the logo-marked client copy (18 Nov 2026).
      const { data: blob } = await s.storage.from(ORIGINALS_BUCKET).download(p)
      if (!blob) throw new Error('A product picture could not be loaded. Check your connection and try again.')
      out.set(p, new Uint8Array(await blob.arrayBuffer()))
    })),
    Promise.all(extraPaths.map(async path => {
      try {
        const { data: blob } = await s.storage.from(ORIGINALS_BUCKET).download(path)
        return blob ? await shrink(blob) : null
      } catch { return null }
    })),
  ])
  loaded.forEach((data, i) => { if (data) extras.push({ path: extraPaths[i], data }) })
  const mainBytes = [...out.values()].reduce((n, b) => n + b.byteLength, 0)
  const { keep, leftOut } = fitExtras(mainBytes, extras.map(e => ({ path: e.path, bytes: e.data.byteLength })))
  for (const e of extras) if (keep.has(e.path)) out.set(e.path, e.data)
  return { pictures: out, extrasLeftOut: leftOut + (extraPaths.length - extras.length) }
}

/** The PI workbook, and how many extra pictures had to be left out of it (to say so). */
export async function piWorkbookFor(s: Supabase, q: Quotation, shrink: ShrinkPicture): Promise<{ bytes: Uint8Array; extrasLeftOut: number }> {
  const h = q.header
  const { pictures, extrasLeftOut } = await loadPictures(s, q, shrink)
  const bytes = await buildPiWorkbook({
    quoteNo: q.quote_no, clientName: h.client_name, projectName: h.project_name, contactPhone: h.contact_phone,
    supplyState: h.supply_state, createdByName: q.owner_name, transportNote: h.transport_note,
    money: h, dimensionUnit: h.dimension_unit, areas: q.areas, lines: q.lines, pictures,
  })
  return { bytes, extrasLeftOut }
}

// The wording lives with the PI draft page, which says it on arrival.
export { extrasLeftOutText } from '@/lib/orders/draftsView'

/**
 * `ready`: work the caller started alongside the pictures (moving a Draft quotation to Negotiating, 2026-12-09, phase 3).
 * It is waited for before anything is created, so if it fails nothing has been made, as when it ran first.
 */
export async function makePiDraft(s: Supabase, q: Quotation, how: {
  ready: Promise<unknown> | null
  shrink: ShrinkPicture
  /** process-draft's checks, lease, parse and save for this draft and workbook path (processDraftFor). */
  process: (submissionId: string, sourceWorkbookPath: string) => Promise<Response>
}): Promise<PiDraftResult> {
  const { bytes, extrasLeftOut } = await piWorkbookFor(s, q, how.shrink)
  await how.ready

  const created = await s.rpc('create_order_submission', { p_client_name: null, p_idempotency_key: crypto.randomUUID() })
  if (created.error) {
    throw new Error(created.error.code === '42501'
      ? 'Making a PI needs Order Management → Create. Ask an administrator for it.'
      : describeSaveFailure('CREATE_FAILED').message)
  }
  const submissionId = (created.data as { id: string }).id
  const discard = (paths: (string | null)[]) => discardUnsavedDraft(submissionId, paths, {
    readSavedWorkbookPath: async id => {
      const { data, error } = await s.from('order_submissions').select('source_workbook_path').eq('id', id).maybeSingle()
      return error ? undefined : ((data as { source_workbook_path?: string | null } | null)?.source_workbook_path ?? null)
    },
    removeWorkbook: async path => !(await s.storage.from('order-files').remove([path])).error,
    discard: async id => {
      const { data, error } = await s.rpc('discard_unsaved_order_submission', { p_submission_id: id })
      if (error) return 'failed'
      const outcome = data as { discarded?: boolean; reason?: string } | null
      return outcome?.discarded ? 'discarded' : outcome?.reason === 'absent' ? 'absent' : 'kept'
    },
  })

  const path = workbookObjectPath(submissionId, crypto.randomUUID())
  const up = await s.storage.from('order-files').upload(path, new Blob([bytes as BlobPart], { type: WORKBOOK_UPLOAD_MIME }), { contentType: WORKBOOK_UPLOAD_MIME })
  if (up.error) { await discard([path]); throw new Error(describeSaveFailure('UPLOAD_FAILED').message) }

  let res: Response
  try {
    res = await how.process(submissionId, path)
  } catch {
    // It stopped without an answer: it may have saved, so nothing is discarded.
    throw new Error('Orders could not finish checking the PI. Look in Orders → PI Drafts before trying again, so you do not make it twice.')
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: unknown }
    // A coded answer is a decision (nothing saved): discard. An uncoded one (a timeout) may still finish: keep.
    if (typeof body.error === 'string') await discard([])
    throw new Error(describeSaveFailure(typeof body.error === 'string' ? body.error : null).message)
  }

  const linked = await s.rpc('quotation_link_pi', { p_id: q.id, p_submission_id: submissionId })
  if (linked.error) return { submissionId, draftReference: null, linkError: classifyError(linked.error).message, extrasLeftOut }
  return { submissionId, draftReference: (linked.data as { draft_reference: string | null }).draft_reference, linkError: null, extrasLeftOut }
}
