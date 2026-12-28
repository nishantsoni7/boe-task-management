import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'

import { createClient } from '@/lib/supabase/server'
import { adminClient } from '@/lib/supabase/admin'
import { parseBoePiWorkbook } from '@/lib/pi/masterSheetParser'
import { PI_MAX_WORKBOOK_BYTES } from '@/lib/pi/workbookReader'
import { ORDER_FILES_BUCKET } from '@/lib/orders/draftsView'
import { bdpiFromWorkbook, bdpiUploadFolder, describeBdpiError, isBdpiUploadPath } from '@/lib/orders/bdpiImport'
import { createBdpi } from '@/lib/orders/bdpiStore'
import { bdpiFromPdfReading } from '@/lib/orders/bdpiPdf'
import { readBdpiPdf } from '@/lib/orders/bdpiPdfRead'

// ── UPLOAD AN OLD ORDER'S PI AS A BDPI (20270503000000) ──────────────────────
//
// POST /api/orders/bdpi/import   JSON, in TWO STEPS, because a PI is up to
// 10 MiB and a serverless request body is only 4.5 MB (a 6 MiB PI came back as
// a bare 413 and the page could only say "try again", 2026-11-02):
//
//   { }                                        → { path, token }
//   { path, file_name, old_order_no?, client_name? } → { id, bdpiNo, notes }
//
// 1. The browser asks for somewhere to put the file, and is answered only if
//    the database would let this person create a BDPI. It sends the workbook
//    straight to private storage with the signed key.
// 2. The workbook is read HERE, with the same parser the PI upload uses; the
//    browser's parse is never an input. The temporary file is always removed.
// 3. create_bdpi() is called AS THE PERSON: the database checks the Orders
//    entry gate and edit_bdpi, and every figure it is given.
// 4. Only after that does the service role store the workbook and the pictures
//    under order-files/bdpi/<id>/, and bdpi_attach_files() (as the person)
//    records their paths. A failed file step leaves the BDPI usable without
//    pictures; the answer says so.
//
// A PDF (2026-12-28) has one more step. It is read by the AI (lib/orders/bdpiPdf*),
// and nothing is created: the answer is { reading, preview } for the person to check.
// { path, …, reading } then creates it, with the same sums checked again. The file
// stays until the BDPI is saved or the person cancels ({ path, discard: true }).

export const runtime = 'nodejs'
export const maxDuration = 120

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: code, message }, { status })

export async function POST(req: NextRequest) {
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return fail(401, 'UNAUTHORIZED', 'Please sign in again.')

  let body: { path?: unknown; file_name?: unknown; old_order_no?: unknown; client_name?: unknown; kind?: unknown; reading?: unknown; discard?: unknown }
  try { body = await req.json() as typeof body } catch { return fail(400, 'BAD_REQUEST', 'Choose the PI file to upload.') }

  // The same two questions create_bdpi asks, asked first so a person who cannot
  // create a BDPI is not handed an upload key.
  const [entry, may] = await Promise.all([
    authClient.rpc('module_entry_open', { p_module_key: 'orders' }),
    authClient.rpc('actor_has_module_permission', { p_module_key: 'orders', p_action_key: 'edit_bdpi' }),
  ])
  if (entry.error || may.error || entry.data !== true || may.data !== true) {
    return fail(403, 'BDPI_REFUSED', describeBdpiError('PAYMENT_PLAN_FORBIDDEN'))
  }

  const admin = adminClient()
  if (!admin.ok) return fail(500, 'SERVER_NOT_CONFIGURED', 'Uploading a PI is not configured on this deployment.')
  const storage = admin.client.storage.from(ORDER_FILES_BUCKET)

  // ── Step one: somewhere to put the file ──
  if (body.path === undefined) {
    const signed = await storage.createSignedUploadUrl(`${bdpiUploadFolder(user.id)}${randomUUID()}.${body.kind === 'pdf' ? 'pdf' : 'xlsx'}`)
    if (signed.error || !signed.data) return fail(500, 'UPLOAD_NOT_PREPARED', 'The PI could not be received. Please try again.')
    return NextResponse.json({ path: signed.data.path, token: signed.data.token })
  }

  // ── Step two: read it; a workbook is always removed, a PDF once saved or cancelled ──
  const uploadedPath = typeof body.path === 'string' ? body.path : ''
  if (!isBdpiUploadPath(user.id, uploadedPath)) return fail(400, 'BAD_PATH', 'The uploaded file could not be located.')
  const isPdf = uploadedPath.endsWith('.pdf')
  const fileName = (typeof body.file_name === 'string' ? body.file_name : '').slice(0, 300) || (isPdf ? 'PI.pdf' : 'PI.xlsx')
  // shortcut: a PDF checked and then abandoned (page closed) stays in bdpi-uploads; sweep the folder if it grows.
  let keep = false
  try {
    if (body.discard === true) return NextResponse.json({ discarded: true })
    const download = await storage.download(uploadedPath)
    if (download.error || !download.data) return fail(404, 'WORKBOOK_NOT_STORED', 'The uploaded PI could not be found. Please choose it again.')
    const bytes = new Uint8Array(await download.data.arrayBuffer())
    if (bytes.byteLength === 0) return fail(400, 'WORKBOOK_EMPTY', 'The file is empty.')
    if (bytes.byteLength > PI_MAX_WORKBOOK_BYTES) return fail(413, 'WORKBOOK_TOO_LARGE', 'The file is larger than 10 MB.')

    const typed = {
      oldOrderNo: String(body.old_order_no ?? ''),
      clientName: String(body.client_name ?? ''),
      workbookName: fileName,
    }
    let built
    if (isPdf) {
      let reading = body.reading
      if (reading === undefined) {
        const read = await readBdpiPdf(bytes)
        if (!read.ok) return fail(read.status, 'PDF_NOT_READ', read.message)
        reading = read.reading
      }
      built = bdpiFromPdfReading(reading, typed)
      if (!built.ok) return fail(400, 'PI_NOT_ACCEPTED', built.reason)
      if (body.reading === undefined) {
        keep = true
        return NextResponse.json({ reading, preview: built.payload })
      }
    } else {
      let parsed
      try {
        parsed = await parseBoePiWorkbook(bytes)
      } catch {
        return fail(400, 'WORKBOOK_UNREADABLE', 'This file could not be read as a BOE PI.')
      }
      built = bdpiFromWorkbook(parsed, typed)
      if (!built.ok) return fail(400, 'PI_NOT_ACCEPTED', built.reason)
    }

    const saved = await createBdpi(authClient, storage, built, { bytes, name: fileName })
    if (!saved.ok) {
      keep = isPdf // so Confirm can be pressed again without paying for a second reading
      return fail(saved.status, 'BDPI_REFUSED', saved.message)
    }
    return NextResponse.json({ id: saved.id, bdpiNo: saved.bdpiNo, notes: saved.notes })
  } finally {
    if (!keep) await storage.remove([uploadedPath]).catch(() => undefined)
  }
}
