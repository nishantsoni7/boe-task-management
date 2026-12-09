import { NextRequest, NextResponse } from 'next/server'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { createClient } from '@/lib/supabase/server'
import { adminClient, type AdminSupabaseClient } from '@/lib/supabase/admin'
import {
  ORDER_DOCUMENTS_GENERIC_FAILURE,
  ORDER_DOCUMENT_FAILURES,
  ORDER_DOCUMENT_UNKNOWN_FAILURE,
  orderDocumentAttemptPath,
  sanitizeOrderDocumentFailure,
} from '@/lib/orders/orderDocuments'
import {
  CONFIRMED_WORKBOOK_MAX_BYTES,
  CONFIRMED_WORKBOOK_MIME,
  buildConfirmedWorkbook,
} from '@/lib/orders/confirmedWorkbook'
import {
  WORKBOOK_COLUMNS,
  loadApprovedWorkbook,
  sha256Hex,
  type ObjectReader,
} from '@/lib/orders/confirmedExcel'
import { buildConfirmedPdfModel, pictureNotesByItem } from '@/lib/orders/confirmedPdf'
import { customizationGallery } from '@/lib/orders/confirmedPdfGallery'
import { renderConfirmedPdf } from '@/lib/orders/confirmedPdfRender'
import { ORDER_FILES_BUCKET, PI_DRAFT_ITEM_COLUMNS, type PersistedItem } from '@/lib/orders/draftsView'
import { ORDER_PI_HANDOFF_COLUMNS, type OrderPiRow } from '@/lib/orders/orderPiHandoff'
import { isCanonicalPiImageKey } from '@/lib/orders/piImageKey'
import {
  orderProductCodesByItemId,
  type OrderProductCodeRecord,
} from '@/lib/orders/orderProductCodes'

// GENERATING A CONFIRMED ORDER'S DOCUMENTS.
//
// WHERE THIS SITS
// ---------------
// Approval is atomic and stays small: it allocates the Order number and moves
// the money, and nothing slow may live inside it. Document generation therefore
// happens AFTER approval, through the claim protocol in migration
// 20260925000000, and this route is the worker that protocol describes.
//
//   request   as the CALLER, so the two RLS policies decide. A SECURITY DEFINER
//             function could not ask "may this person see this Order" honestly —
//             inside one, the current user is the table owner, who bypasses row
//             security. See §5 of the migration.
//   claim     as the SERVER, atomically. The token that comes back is what
//             authorizes everything after it, and it never leaves this function.
//   generate  the workbook copy, then the PDF, then both uploads.
//   complete  only when BOTH objects exist. The database refuses `ready` any
//             other way, so this is belt and braces over a CHECK constraint.
//
// NOTHING THE CLIENT SENDS IS TRUSTED. The route takes an Order id from the URL
// and nothing else — no body at all. The PI, its workbook path, the version, the
// attempt and both destination keys are every one of them resolved server-side
// from the database. A caller cannot name a file to read, a file to write, or a
// version to publish.
//
// PRIVACY. Nothing here logs or returns a client name, an address, a price, a
// filename or a byte of a document. What is stored on a failure is a code and a
// PREWRITTEN sentence — sanitizeOrderDocumentFailure is an allow-list, so an
// error nobody anticipated contributes no text of its own and cannot leak a
// credential, a hostname or a stack frame.
//
// THE ORIGINAL WORKBOOK IS NEVER TOUCHED. It is read; the confirmed copy goes to
// a different key entirely. Every upload uses upsert:false against a key nothing
// has ever occupied, so immutability is never bent — order-files has no UPDATE
// policy and this route does not want one.

export const runtime = 'nodejs'

/**
 * How long this route may take.
 *
 * Reading a 10 MiB workbook, rewriting its ZIP, rendering a multi-page PDF with
 * embedded photographs and uploading both is seconds, not minutes — but a large
 * PI with forty images is the slow case and it must not be cut off halfway, with
 * one object uploaded and the version left claimed until its lease goes stale.
 *
 * 60 is the ceiling every Vercel plan allows, including Hobby, so this is
 * portable rather than tuned to a plan this repository cannot see. There is no
 * vercel.json; if one is ever added, this value is the one to keep in step.
 */
export const maxDuration = 60

/**
 * The privileged client, from the ONE shared helper.
 *
 * This route used to build its own, with `process.env.SUPABASE_SERVICE_ROLE_KEY!`
 * — a non-null assertion the type system cannot vouch for. supabase-js throws
 * `supabaseKey is required.` when that value is absent, the construction sat
 * OUTSIDE this route's try/catch, and the escaped throw became a bare 500 with
 * no message. A missing environment variable was reported to the reader as a
 * refusal.
 *
 * SUPABASE_SERVICE_ROLE_KEY is and always was BOE's canonical server credential
 * — 104 uses across src/, documented in .env.example, with no other variant
 * anywhere. Nothing here needs a new secret; what was missing was a checked way
 * to read the existing one. `adminClient()` returns a result instead of
 * throwing, so a configuration fault is a value this route must handle rather
 * than an exception it might not.
 */
type ServiceClient = AdminSupabaseClient

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: code, message }, { status })

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

/** The BOE mark, read from the repository's own public directory. A missing file
 *  is not a failure: the renderer falls back to the wordmark. */
async function readLogo(): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(join(process.cwd(), 'public', 'branding', 'boe-one-logo-horizontal.png')))
  } catch {
    return null
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // THE OUTERMOST NET. Every deliberate exit below carries a code and a
  // message; this exists for the exits nobody wrote. An escaped throw becomes a
  // bare 500 whose body has no `message`, and the client then falls back to its
  // own generic sentence — which is precisely how a missing environment
  // variable came to be reported to a user as though it were a refusal.
  //
  // It says nothing about what happened. sanitizeOrderDocumentFailure is not
  // even consulted here: at this depth the failure has no established meaning,
  // and inventing one would be worse than admitting there isn't one.
  try {
    return await handle(req, { params })
  } catch {
    return fail(500, ORDER_DOCUMENT_UNKNOWN_FAILURE, ORDER_DOCUMENTS_GENERIC_FAILURE)
  }
}

async function handle(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // ── 1. Authenticate from the session, never from the body ──
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return fail(401, 'UNAUTHORIZED', 'Please sign in again.')

  const { id: orderId } = await params
  if (!UUID.test(orderId)) return fail(400, 'BAD_REQUEST', 'A valid Order id is required.')

  // ── 2. Ask for documents, AS THE CALLER ──
  //
  // request_order_document_generation is SECURITY INVOKER and the two write
  // policies decide. Running it through the caller's own session is therefore
  // not a convenience — it is the enforcement. Doing it with the service client
  // would bypass RLS and authorize anybody who could reach this URL.
  const { data: requested, error: requestError } = await authClient
    .rpc('request_order_document_generation', { p_order_id: orderId })

  if (requestError) {
    const message = String(requestError.message ?? '')
    if (message.includes('ORDER_DOCUMENT_FORBIDDEN')) {
      return fail(403, 'FORBIDDEN', 'Generating Order documents needs the management approval authority.')
    }
    if (message.includes('ORDER_DOCUMENT_NO_SUCH_ORDER')) {
      return fail(404, 'NOT_FOUND', 'That Order is not available to you.')
    }
    if (message.includes('ORDER_DOCUMENT_NO_SOURCE_PI')) {
      return fail(409, 'NO_SOURCE_PI', 'This Order was not created from a PI, so it has no documents to generate.')
    }
    // Anything else is refused without repeating the database's own words, which
    // can name a constraint, a column or a function.
    return fail(403, 'FORBIDDEN', 'That request was refused.')
  }

  const asked = (requested ?? {}) as { version?: number; status?: string }

  // ── 3. Claim, as the server ──
  //
  // THE CONFIGURATION IS CHECKED BEFORE THE CLIENT IS USED. A deployment
  // missing SUPABASE_SERVICE_ROLE_KEY cannot generate anything, and it must say
  // that in its own words: this is the one failure here that no retry, no
  // permission and no different Order will resolve.
  const admin = adminClient()
  if (!admin.ok) {
    // The NAMES of the missing variables go to the server log, where an
    // operator needs them. They do not go in the response: a caller learns that
    // the deployment is misconfigured, not which of its settings is absent.
    console.error('[orders/documents] not configured; missing:', admin.missing.join(', '))
    return fail(503, 'SERVER_NOT_CONFIGURED',
      'Document generation is not configured on this deployment. This is a server setting, not something you can fix — please report it.')
  }
  const service = admin.client

  const { data: claimed, error: claimError } = await service
    .rpc('claim_order_document_generation', { p_order_id: orderId })

  const claim = (claimed ?? {}) as {
    claimed?: boolean
    version_id?: string
    version?: number
    attempt?: number
    claim_token?: string
    excel_path?: string
    pdf_path?: string
  }

  if (claimError || !claim.claimed) {
    // Somebody else is already generating this Order, or the version was picked
    // up between the request and here. Not an error — the work is happening.
    //
    // EVERY RESPONSE FROM HERE ON CARRIES A `message`. The client falls back to
    // its own generic sentence whenever one is absent, which is exactly how a
    // configuration crash came to be reported as a refusal. A response without
    // a message is now a bug in this file.
    return NextResponse.json({
      status: 'in_progress',
      code: 'CLAIM_ACTIVE',
      version: claim.version ?? asked.version ?? null,
      message: 'These documents are already being generated. This page will show them when they are ready.',
    }, { status: 202 })
  }

  const token = String(claim.claim_token ?? '')
  const versionId = String(claim.version_id ?? '')
  const version = Number(claim.version ?? 0)
  const attempt = Number(claim.attempt ?? 0)

  // THE DESTINATION KEYS ARE THE DATABASE'S, not this route's. They are rebuilt
  // here only to compare, so a disagreement between the two implementations of
  // the path convention is a refusal rather than a file written where the policy
  // will not authorize it.
  const excelPath = String(claim.excel_path ?? '')
  const pdfPath = String(claim.pdf_path ?? '')
  const expectedExcel = orderDocumentAttemptPath(orderId, version, attempt, 'xlsx')
  const expectedPdf = orderDocumentAttemptPath(orderId, version, attempt, 'pdf')

  const release = async (code: unknown) => {
    const { code: safeCode, message } = sanitizeOrderDocumentFailure(code)
    // RELEASING MUST NOT BE ABLE TO REPLACE THE FAILURE IT IS RECORDING. If the
    // release itself throws — the network drops, the claim was taken over — the
    // caller still needs the answer about the ORIGINAL failure, and the lease
    // will fall to the TTL takeover it was designed for. Swallowing here is
    // therefore correct; swallowing anywhere else in this file would not be.
    try {
      await service.rpc('fail_order_document_generation', {
        p_version_id: versionId,
        p_claim_token: token,
        p_error_code: safeCode,
        p_error_message: message,
      })
    } catch {
      // deliberately ignored — see above
    }
    return { safeCode, message }
  }

  try {
    if (excelPath === '' || pdfPath === ''
        || excelPath !== expectedExcel || pdfPath !== expectedPdf) {
      const { safeCode, message } = await release(ORDER_DOCUMENT_UNKNOWN_FAILURE)
      return NextResponse.json({ status: 'failed', code: safeCode, message }, { status: 500 })
    }

    const outcome = await generate({
      service,
      orderId,
      version,
      excelPath,
      pdfPath,
    })

    if (!outcome.ok) {
      const { safeCode, message } = await release(outcome.code)
      return NextResponse.json({ status: 'failed', code: safeCode, message }, { status: 422 })
    }

    // ── 4. Publish — and ONLY with both files present ──
    const { data: completed, error: completeError } = await service
      .rpc('complete_order_document_generation', {
        p_version_id: versionId,
        p_claim_token: token,
        p_excel_path: excelPath,
        p_pdf_path: pdfPath,
        p_excel_sha256: outcome.excelSha,
        p_pdf_sha256: outcome.pdfSha,
        p_excel_bytes: outcome.excelBytes,
        p_pdf_bytes: outcome.pdfBytes,
      })

    if (completeError || !(completed as { completed?: boolean } | null)?.completed) {
      // The claim was taken over while this run was working, so its output is
      // stale and must not be published. Nothing is released: the live claim
      // belongs to somebody else and this run has no right to fail it.
      return NextResponse.json({
        status: 'superseded',
        code: 'CLAIM_LOST',
        version,
        message: ORDER_DOCUMENT_FAILURES.CLAIM_LOST,
      }, { status: 409 })
    }

    return NextResponse.json({ status: 'ready', version }, { status: 200 })
  } catch (err) {
    // The thrown value's own text is DISCARDED. sanitizeOrderDocumentFailure is
    // an allow-list: an unrecognised failure contributes no words of its own.
    const { safeCode, message } = await release(err)
    return NextResponse.json({ status: 'failed', code: safeCode, message }, { status: 500 })
  }
}

// ── The generation itself ─────────────────────────────────────────────────────

type GenerateOk = {
  ok: true
  excelSha: string
  pdfSha: string
  excelBytes: number
  pdfBytes: number
}
type GenerateFailed = { ok: false; code: string }

async function generate(input: {
  service: ServiceClient
  orderId: string
  version: number
  excelPath: string
  pdfPath: string
}): Promise<GenerateOk | GenerateFailed> {
  const { service, orderId } = input

  // ── The Order, and the PI it came from ──
  //
  // Read with the service client because this half runs as the system — but
  // every id used below comes from the database, never from the request.
  const { data: orderRow } = await service
    .from('orders')
    .select('id, display_number, confirm_date, source_order_submission_id')
    .eq('id', orderId)
    .maybeSingle()

  const order = orderRow as {
    display_number?: string
    confirm_date?: string | null
    source_order_submission_id?: string | null
  } | null

  if (!order?.source_order_submission_id) return { ok: false, code: 'NO_SOURCE_PI' }
  const submissionId = order.source_order_submission_id
  // THE ORDER REFERENCE IS THE STORED FOUR-DIGIT NUMBER (0526), as on every
  // Orders screen (2026-09-27). Product codes keep 526-BE001. Each generation
  // writes new, never-occupied keys (upsert:false), so documents already issued
  // under the earlier 526 form are never rewritten.
  const orderNumber = String(order.display_number ?? '').trim()
  if (orderNumber === '') return { ok: false, code: 'NO_SOURCE_PI' }

  const [{ data: piRow }, { data: workbookRow }, { data: itemRows }, { data: imageRows }, { data: codeRows }] =
    await Promise.all([
      service.from('order_submissions').select(ORDER_PI_HANDOFF_COLUMNS).eq('id', submissionId).maybeSingle(),
      service.from('order_submissions').select(WORKBOOK_COLUMNS).eq('id', submissionId).maybeSingle(),
      service.from('order_submission_items').select(PI_DRAFT_ITEM_COLUMNS)
        .eq('submission_id', submissionId).order('sort_order', { ascending: true }),
      service.from('order_submission_item_images').select('item_id, role, position, storage_path, note')
        .eq('submission_id', submissionId).order('position', { ascending: true }),
      service.from('order_product_codes')
        .select('submission_item_id, boe_sequence, source_product_code, source_item_sequence')
        .eq('order_id', orderId),
    ])
  const productCodesByItemId = orderProductCodesByItemId(
    String(order.display_number ?? '').trim(),
    (codeRows ?? []) as unknown as OrderProductCodeRecord[],
  )

  const pi = piRow as unknown as OrderPiRow | null
  if (!pi) return { ok: false, code: 'PI_UNREADABLE' }

  const workbook = workbookRow as unknown as {
    id: string
    source_workbook_path: string | null
    source_workbook_size_bytes: number | string | null
    source_workbook_sha256: string | null
  } | null
  if (!workbook) return { ok: false, code: 'PI_UNREADABLE' }

  // ── The original workbook, PROVED ──
  const read: ObjectReader = async (path) => {
    const { data, error } = await service.storage.from(ORDER_FILES_BUCKET).download(path)
    if (error || !data) return null
    return new Uint8Array(await data.arrayBuffer())
  }

  const loaded = await loadApprovedWorkbook({
    submissionId: workbook.id,
    path: workbook.source_workbook_path,
    sizeBytes: workbook.source_workbook_size_bytes,
    sha256: workbook.source_workbook_sha256,
  }, read)
  if (!loaded.ok) return { ok: false, code: loaded.reason }

  // ── The confirmed workbook ──
  //
  // THE RECORD'S CURRENT VALUES, not the workbook's. `Edit PI Details` can
  // correct a phone number or an address without replacing the file, and a
  // confirmed Excel still carrying the old one would contradict the record it
  // came from — with nothing on either to say which is right.
  //
  // Only the fields CONFIRMED_EDITABLE_CELLS establishes travel: each is a cell
  // masterSheetParser already READS, so the reference a correction writes to is
  // the reference the import read from and the two cannot disagree about where
  // a value lives. Nothing commercial is here, and nothing derived — the
  // workbook's formulas stay formulas, and the module refuses a formula cell in
  // any case.
  const corrections = {
    contact_number:      pi.contact_number,
    bill_to_name:        pi.bill_to_name,
    bill_to_phone:       pi.bill_to_phone,
    bill_to_gst:         pi.bill_to_gst ?? null,
    billing_address:     pi.billing_address,
    ship_to_name:        pi.ship_to_name,
    ship_to_phone:       pi.ship_to_phone,
    ship_to_gst:         pi.ship_to_gst ?? null,
    shipping_address:    pi.shipping_address,
    dispatch_commitment: pi.dispatch_commitment,
  }

  const rewritten = await buildConfirmedWorkbook({
    bytes: loaded.bytes, orderNumber, corrections,
  })
  if (!rewritten.ok) return { ok: false, code: rewritten.reason }
  if (rewritten.bytes.length > CONFIRMED_WORKBOOK_MAX_BYTES) return { ok: false, code: 'WORKBOOK_TOO_LARGE' }

  // ── The confirmed PDF ──
  const items = (itemRows ?? []) as unknown as PersistedItem[]

  // WHICH ROWS HAVE A PHOTOGRAPH, resolved from the stored image rows rather
  // than assumed. `representative` is the one a table cell shows.
  const images = (imageRows ?? []) as unknown as
    { item_id: string; role: string; position: number; storage_path: string }[]
  const pathByRow = new Map<number, string>()
  const rowByItem = new Map(items.map(i => [i.id, i.source_row]))
  for (const image of images) {
    if (image.role !== 'representative') continue
    const row = rowByItem.get(image.item_id)
    if (row === undefined || pathByRow.has(row)) continue
    // The WHOLE canonical key of this PI's own picture for this line, role and
    // slot (review R3) — the check every privileged image read makes, and the
    // SQL twin (order_pi_image_key_is_canonical) makes before a key is stored.
    if (isCanonicalPiImageKey(image.storage_path, {
      submissionId, itemId: image.item_id, role: image.role, position: image.position,
    })) {
      pathByRow.set(row, image.storage_path)
    }
  }

  const model = buildConfirmedPdfModel({
    orderNumber,
    submission: pi,
    items,
    imageRows: new Set(pathByRow.keys()),
    productCodes: productCodesByItemId,
    pictureNotes: pictureNotesByItem(images),
  })

  let pdf: Buffer
  try {
    pdf = await renderConfirmedPdf({
      model,
      logo: await readLogo(),
      // The renderer pins both metadata dates to the Unix epoch (CLIENT_PDF_DATE):
      // two regenerations produce identical bytes, and the Order's internal
      // confirm date is not in the file (20270122000000).
      metadata: {
        title: `Confirmed Order ${orderNumber}`,
      },
      gallery: customizationGallery({ items, products: model.products, rows: images, submissionId }),
      loadGalleryImage: async (path) => {
        if (!isCanonicalPiImageKey(path, { submissionId })) return null
        return read(path)
      },
      loadImage: async (row) => {
        const path = pathByRow.get(row)
        // The last check before the service-role read, on the exact key read.
        if (!path || !isCanonicalPiImageKey(path, { submissionId })) return null
        return read(path)
      },
    })
  } catch {
    return { ok: false, code: 'PDF_RENDER_FAILED' }
  }

  if (pdf.length > CONFIRMED_WORKBOOK_MAX_BYTES) return { ok: false, code: 'PDF_TOO_LARGE' }

  // ── Both objects, to keys nothing has ever occupied ──
  //
  // upsert:false, deliberately. order-files has no UPDATE policy and the service
  // role is not exempt from a bucket that has none; a colliding key is a defect
  // in the attempt counter and must be a loud failure rather than a silent
  // overwrite of an earlier attempt's output.
  const excelUpload = await service.storage.from(ORDER_FILES_BUCKET).upload(
    input.excelPath, rewritten.bytes, { contentType: CONFIRMED_WORKBOOK_MIME, upsert: false })
  if (excelUpload.error) return { ok: false, code: 'UPLOAD_FAILED' }

  const pdfUpload = await service.storage.from(ORDER_FILES_BUCKET).upload(
    input.pdfPath, pdf, { contentType: 'application/pdf', upsert: false })
  if (pdfUpload.error) return { ok: false, code: 'UPLOAD_FAILED' }

  return {
    ok: true,
    excelSha: await sha256Hex(rewritten.bytes),
    pdfSha: await sha256Hex(new Uint8Array(pdf)),
    excelBytes: rewritten.bytes.length,
    pdfBytes: pdf.length,
  }
}
