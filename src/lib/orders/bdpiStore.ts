// SERVER ONLY. The one way a BDPI is created (20270503000000): by "New BDPI" (/api/orders/bdpi/import) and from a
// Draft Order's Excel (/api/orders/clickup-drafts/{id}/payment-plan).
//
// create_bdpi() is called AS THE PERSON: the database checks the Orders entry gate and edit_bdpi, and every
// figure. Only after that are the workbook and the pictures stored under order-files/bdpi/<id>/, and bdpi_attach_files()
// (as the person) records their paths. A failed file step leaves the BDPI usable without pictures; the notes say so.

import type { SupabaseClient } from '@supabase/supabase-js'
import { bdpiPicturePath, bdpiWorkbookPath, describeBdpiError, type BdpiFromWorkbook } from './bdpiImport'

export async function createBdpi(
  person: SupabaseClient,
  storage: ReturnType<SupabaseClient['storage']['from']>,
  built: Extract<BdpiFromWorkbook, { ok: true }>,
  workbook: { bytes: Uint8Array; name: string },
): Promise<{ ok: true; id: string; bdpiNo: string; notes: string[] } | { ok: false; status: number; message: string }> {
  const created = await person.rpc('create_bdpi', { p_payload: built.payload })
  if (created.error || !created.data) {
    return { ok: false, status: created.error?.code === '42501' ? 403 : 400, message: describeBdpiError(created.error?.message ?? '') }
  }
  const { id, bdpi_no: bdpiNo } = created.data as { id: string; bdpi_no: string }

  const notes = [...built.notes]
  const pdf = /\.pdf$/i.test(workbook.name)
  let workbookPath: string | null = bdpiWorkbookPath(id, pdf ? 'pdf' : 'xlsx')
  const wb = await storage.upload(workbookPath, workbook.bytes, {
    contentType: pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', upsert: true,
  })
  if (wb.error) { workbookPath = null; notes.push('The PI file itself could not be stored.') }

  const images: { item_sequence: string; path: string }[] = []
  let failedPictures = 0
  for (const pic of built.pictures) {
    const path = bdpiPicturePath(id, pic.itemSequence, pic.image)
    const up = await storage.upload(path, pic.image.bytes, { contentType: pic.image.mimeType ?? undefined, upsert: true })
    if (up.error) failedPictures += 1
    else images.push({ item_sequence: pic.itemSequence, path })
  }
  if (failedPictures > 0) notes.push(`${failedPictures} picture(s) could not be stored.`)

  const attached = await person.rpc('bdpi_attach_files', {
    p_bdpi_id: id, p_workbook_path: workbookPath, p_workbook_name: workbook.name, p_images: images,
  })
  if (attached.error) notes.push('The pictures were stored but could not be linked to the lines.')
  return { ok: true, id, bdpiNo, notes }
}
