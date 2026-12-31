import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { adminClient, type AdminSupabaseClient } from '@/lib/supabase/admin'
import { parseBoePiWorkbook } from '@/lib/pi/masterSheetParser'
import { parseUsdRate, piInRupees } from '@/lib/pi/usdMoney'
import { matchFabricFinishSheets } from '@/lib/pi/fabricFinishSheets'
import { PI_MAX_WORKBOOK_BYTES } from '@/lib/pi/workbookReader'
import { sniffImageFormat } from '@/lib/xlsxMediaOptimizer'
import { isCanonicalPiImageKey } from '@/lib/orders/piImageKey'
import { saveFabricFinishSheets, sheetLinesFor } from '@/lib/orders/fabricFinishServer'
import {
  buildSubmissionPlan,
  cityFromBillingAddress,
  isUuid,
  isWorkbookPathFor,
  savedOnDate,
  sha256Hex,
  verifyStoredImageBytes,
  MAX_IMAGE_OBJECT_BYTES,
  type PlannedImage,
} from '@/lib/orders/submissionPayload'

// The trusted half of "Save Draft".
//
// THE BROWSER'S PARSE IS NOT AN INPUT. This endpoint takes a submission id and
// a storage path and nothing else. It downloads the workbook from the private
// bucket, runs the SAME parser again here, and persists only what THIS parse
// produced. A client that lied about a price, a quantity or an image mapping
// changes nothing, because none of those words ever cross the wire.
//
// WHY THE FILE IS NOT POSTED HERE. A PI is up to 10 MiB and a serverless
// request body limit is smaller than that on most plans. The browser therefore
// uploads straight to Storage under its own draft — which the order-files
// policies already authorize for the owner of a draft holding orders.create —
// and this endpoint is handed the key. That also means the bytes are never
// base64-inflated and never sit in a function's memory twice.
//
// THE ORDER OF OPERATIONS, and why it is this order:
//
//   1-5   authorize, from the session and the database only
//   6     validate the path SHAPE and that it names THIS submission
//   7     ACQUIRE THE PROCESSING LEASE — everything below belongs to one run
//   8-10  download, re-check size and type, hash
//   11    parse, server-side
//   12-13 refuse to persist a failed or blocking parse
//   14    derive item ids deterministically, so image keys are known in advance
//         and a retry converges instead of accumulating orphans
//   15    create images that do not exist; VERIFY BY BYTES any that do
//   17    replace the database snapshot atomically, presenting the lease token
//   18    on failure, remove only what THIS attempt created — never the workbook
//   19    clean obsolete objects, still under the lease
//   20    return counts, never content
//   —     release the lease in `finally`, with the token that holds it
//
// Storage and Postgres cannot share a transaction, so images are written first
// and the database last: a failed database step leaves recoverable files, while
// a failed upload leaves the previous snapshot intact. The lease is what stops
// two attempts interleaving across those steps, which a reference re-check
// alone can only narrow and not close.
//
// PRIVACY. Nothing here logs or returns a client name, an address, a GST
// number, a phone number, a price, a product description, a filename or a byte
// of an image. Errors are stable codes plus counts. The only free text that
// leaves this route is a fixed message written in this file.

export const runtime = 'nodejs'

type ProcessRequest = {
  submissionId?: unknown
  sourceWorkbookPath?: unknown
  /**
   * WHY THIS PI IS BEING REPLACED. Required once the PI has left draft, ignored
   * before that — a draft is its owner's to shape, and a mandatory reason on
   * every re-upload of ordinary work is a ritual rather than an audit trail.
   * The database re-derives both the requirement and the authority; this is
   * checked here as well so an employee is told before a 10 MB download.
   */
  changeReason?: unknown
  /** Rupees per dollar, typed for an EXPORT sheet (20271095000000). Ignored for a rupee PI. */
  usdRate?: unknown
}

/** Matches assert_order_submission_workbook_editor. Kept in one place. */
export const CHANGE_REASON_MAX = 500

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Product pictures stored at once (step 16). Small, so a 40-line PI never opens 40 uploads together. */
const IMAGE_UPLOADS_AT_ONCE = 4

// THE PRIVILEGED CLIENT COMES FROM ONE PLACE, and it is checked.
//
// This route used to build it inline with two non-null assertions. When either
// variable was absent, `createClient(url, undefined)` threw `supabaseKey is
// required.` at module scope of the handler — before any try/catch — and the
// employee saw a bare 500 with no `message` for the browser to render. The
// helper answers whether it is configured instead of asserting that it is.
type ServiceClient = AdminSupabaseClient

/**
 * Did the lease acquisition fail because somebody else holds it?
 *
 * 55P03 (lock_not_available) plus the named marker. A busy submission is
 * retryable and must never be reported as a save failure — nothing went wrong,
 * another attempt simply got there first.
 */
function isProcessingBusy(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown }
  if (String(e?.code ?? '') === '55P03') return true
  return String(e?.message ?? '').includes('ORDER_SUBMISSION_PROCESSING_BUSY')
}

/** A stable, non-sensitive failure. `code` is safe to show and to log. */
const fail = (status: number, code: string, message: string, extra?: Record<string, unknown>) =>
  NextResponse.json({ error: code, message, ...extra }, { status })

export async function POST(req: NextRequest) {
  // ── 1. Authenticate from the session, never from the body ──
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return fail(401, 'UNAUTHORIZED', 'Please sign in again.')

  let body: ProcessRequest
  try {
    body = (await req.json()) as ProcessRequest
  } catch {
    return fail(400, 'BAD_REQUEST', 'A submission id and workbook path are required.')
  }

  return processDraftFor(user.id, body)
}

/**
 * Steps 2 to 20 for a signed-in employee. EXPORTED for /api/quotations/make-pi (2026-12-09), which builds a quotation's
 * workbook on the server, stores it under the draft as the browser would, and hands it here: the same checks, lease,
 * parse and save as every uploaded PI, without the workbook crossing the office line twice.
 */
export async function processDraftFor(userId: string, body: ProcessRequest): Promise<NextResponse> {
  const user = { id: userId }
  const submissionId = typeof body.submissionId === 'string' ? body.submissionId : ''
  const workbookPath = typeof body.sourceWorkbookPath === 'string' ? body.sourceWorkbookPath : ''
  const changeReason = typeof body.changeReason === 'string' ? body.changeReason.trim() : ''

  if (!isUuid(submissionId)) {
    return fail(400, 'BAD_REQUEST', 'A valid submission id is required.')
  }

  // ── THE SERVER IS CONFIGURED, or it says so plainly ──
  //
  // Named variables and a message a person can act on, rather than a bare 500.
  // The names are safe to print: they are the names, never the values.
  //
  // NEITHER LOGGED NOR RETURNED, and both halves are deliberate.
  //
  // Not returned, because /orders/[id]/documents already settled that question
  // for this codebase: a caller learns the deployment is misconfigured, not
  // which of its settings is absent. Not logged, because this handler is the
  // one place a PI's bytes are held in memory and it has a standing rule —
  // enforced by processDraftRoute.test.ts — that it writes to no console sink
  // at all, so no future edit can start logging beside a client name or a price.
  //
  // The operator is not left blind: the same absent variable breaks the
  // confirmed-document route, which DOES log the names, and the message below
  // tells the employee this is a server setting to report rather than a refusal
  // to work around.
  const admin = adminClient()
  if (!admin.ok) {
    return fail(500, 'SERVER_NOT_CONFIGURED',
      'Saving a PI is not configured on this deployment. This is a server setting, not something you can fix — please report it.')
  }
  const service = admin.client

  // ── 2-3. The actor is real, active and not soft-deleted ──
  const { data: me, error: meErr } = await service
    .from('users').select('id, role, is_active, is_deleted').eq('id', user.id).maybeSingle()
  if (meErr) return fail(500, 'AUTH_CHECK_FAILED', 'Could not verify your account.')
  if (!me || me.is_active !== true || me.is_deleted === true) {
    return fail(403, 'ACCOUNT_INACTIVE', 'This account cannot save order drafts.')
  }

  // ── 4. orders.create, resolved by the permission engine ──
  let mayCreate = me.role === 'admin'
  if (!mayCreate) {
    const { data: allowed, error: permErr } = await service.rpc('resolve_permission', {
      p_user_id: user.id,
      p_module_key: 'orders',
      p_action_key: 'create',
    })
    if (permErr) return fail(500, 'AUTH_CHECK_FAILED', 'Could not verify your permissions.')
    mayCreate = allowed === true
  }
  if (!mayCreate) {
    return fail(403, 'FORBIDDEN', 'You do not have permission to create an order.')
  }

  // ── 5. The submission exists, is editable, and is THIS employee's ──
  //
  // The RPC re-derives all of this under a row lock and is the real boundary.
  // Checking here as well means an unauthorized caller is refused before a
  // single byte is downloaded, and gets an accurate reason.
  const { data: submission, error: subErr } = await service
    .from('order_submissions')
    .select('id, status, created_by, submitted_by, order_id, source_workbook_path')
    .eq('id', submissionId)
    .maybeSingle()
  if (subErr) return fail(500, 'LOOKUP_FAILED', 'Could not load this draft.')
  if (!submission) return fail(404, 'NOT_FOUND', 'This draft no longer exists.')

  // WHICH OF THE TWO CASES IS THIS. The same boundary the database draws:
  // everything the owner rule does not cover is an amendment.
  const afterSubmission =
    !['draft', 'needs_changes'].includes(submission.status) || Boolean(submission.order_id)

  if (!afterSubmission) {
    const owns = submission.created_by === user.id || submission.submitted_by === user.id
    if (!owns && me.role !== 'admin') {
      return fail(403, 'NOT_OWNED', 'This draft belongs to someone else.')
    }
  } else {
    // ── PAST DRAFT: ACTIVE ADMIN ONLY, WITH A REASON ──
    //
    // Owning the PI is not enough and never becomes enough; neither is holding
    // orders.approve_order. assert_order_submission_workbook_editor re-derives
    // all of this under a row lock and is the real boundary — this exists so
    // the refusal arrives before a 10 MB download and says which rule it is.
    if (me.role !== 'admin') {
      return fail(409, 'NOT_EDITABLE', 'This submission can no longer be changed.')
    }
    if (changeReason === '') {
      return fail(400, 'CHANGE_REASON_REQUIRED',
        'Replacing the PI of a submitted record needs a reason.')
    }
    if (changeReason.length > CHANGE_REASON_MAX) {
      return fail(400, 'CHANGE_REASON_TOO_LONG',
        `The reason may be at most ${CHANGE_REASON_MAX} characters.`)
    }
  }

  // ── 6. The path must be THIS submission's workbook key ──
  //
  // Shape and ownership together. A well-formed key naming another draft is the
  // IDOR case and is refused here as well as by the storage policies.
  if (!isWorkbookPathFor(workbookPath, submissionId)) {
    return fail(400, 'BAD_WORKBOOK_PATH', 'The uploaded file could not be located for this draft.')
  }

  // ── 7. TAKE THE SUBMISSION ──
  //
  // Everything after this point — download, parse, upload, replace, clean — is
  // one processor's work on one draft. Without the lease those steps can
  // interleave between two attempts, and the reference re-check before a delete
  // is itself two statements, so it narrows the race rather than closing it.
  //
  // The token is generated here, stays on the server, is never logged and is
  // never returned. It is what lets the replacement and the release prove they
  // are this run and not a late arrival from an abandoned one.
  const processingToken = crypto.randomUUID()
  const lease = await service.rpc('begin_order_submission_processing', {
    p_submission_id: submissionId,
    p_actor_id: user.id,
    p_token: processingToken,
  })
  if (lease.error) {
    if (isProcessingBusy(lease.error)) {
      return fail(409, 'PROCESSING_BUSY', 'This draft is already being processed. Please try again shortly.')
    }
    return fail(500, 'LEASE_FAILED', 'This draft could not be prepared for saving. Please try again.')
  }

  try {
    return await processUnderLease({
      service, submissionId, workbookPath, actorId: user.id, processingToken,
      afterSubmission,
      usdRate: parseUsdRate(body.usdRate),
      changeReason: afterSubmission ? changeReason : null,
      submissionStatus: String(submission.status),
      priorWorkbookPath: typeof submission.source_workbook_path === 'string'
        ? submission.source_workbook_path
        : null,
    })
  } finally {
    // ── RELEASE, ALWAYS, AND ONLY WITH THE TOKEN THAT HOLDS IT ──
    //
    // In `finally` so a thrown error still frees the draft, and after the body
    // so cleanup has already finished under the lease. The function returns a
    // result instead of raising, so a release problem can never replace the
    // real error with itself.
    await service.rpc('finish_order_submission_processing', {
      p_submission_id: submissionId,
      p_token: processingToken,
    })
  }
}

/**
 * THE SALESPERSON'S CONTACT NUMBER, when the workbook did not print one.
 *
 * The number on a BOE PI is BOE's — cell G22, beside the BOE GST at B22 — and
 * it is how the client reaches the person running their order. It is required
 * before the PI can be submitted, so a blank cell would otherwise mean somebody
 * typing a colleague's number that the system already holds.
 *
 * TWO FALLBACKS, IN THIS ORDER, AND NEITHER OVERRIDES THE DOCUMENT:
 *
 *   1. THE NUMBER THIS PI ALREADY CARRIES. A person may have supplied or
 *      corrected it by hand; re-uploading a corrected workbook must not throw
 *      that away. This is what makes the prefill survive a re-import.
 *   2. THE SALESPERSON'S OWN PROFILE, matched by the name the workbook printed
 *      at G21 against active, non-deleted employees.
 *
 * EXACTLY ONE MATCH, OR NOTHING. Two people called "Rahul" is not a tie this
 * may break: printing the wrong person's number on a commercial document is
 * worse than printing none and being asked for it. Likewise a name the
 * directory does not know resolves to null, and the screen asks.
 *
 * Matching is by trimmed, case-insensitive full name. Deliberately not fuzzy:
 * a near-match is a guess, and this is a phone number on a client's PI.
 */
export async function resolveSalespersonContact(
  service: ServiceClient,
  submissionId: string,
  salespersonName: string | null,
): Promise<string | null> {
  const { data: current } = await service
    .from('order_submissions')
    .select('contact_number')
    .eq('id', submissionId)
    .maybeSingle()
  const held = ((current as { contact_number?: string | null } | null)?.contact_number ?? '').trim()
  if (held !== '') return held

  const name = (salespersonName ?? '').trim()
  if (name === '' || name === '—' || name === '-') return null

  // Two safe columns, named explicitly. `select('*')` on public.users would
  // pull HR data this route has no business holding.
  //
  // NOT `.neq('is_deleted', true)`. In PostgREST that comparison is NULL for
  // a NULL column and the row is filtered OUT — and is_deleted is NULL on
  // every user who has never been deleted, which is nearly all of them. The
  // prefill would have silently found nobody. The two-sided form below is the
  // idiom every other route in this repository uses, for this exact reason.
  const { data: people, error } = await service
    .from('users')
    .select('full_name, phone')
    .eq('is_active', true)
    .or('is_deleted.eq.false,is_deleted.is.null')
    .ilike('full_name', name)
    .limit(3)
  if (error || !people) return null

  const matches = (people as { full_name: string | null; phone: string | null }[])
    .filter(p => (p.full_name ?? '').trim().toLowerCase() === name.toLowerCase())
    .map(p => (p.phone ?? '').trim())
    .filter(phone => phone !== '')

  // One unambiguous answer, or none. `matches` holds only people WITH a number,
  // so two namesakes of whom one has a phone still resolves — the ambiguity
  // that matters is two numbers, not two rows.
  const unique = [...new Set(matches)]
  return unique.length === 1 ? unique[0] : null
}

/**
 * Everything that happens while this request owns the submission.
 *
 * EXPORTED for one other caller: /api/orders/pi-revisions/approve, which
 * APPROVES a REVISED PI on an approved Order (20261119000000; in force at
 * approval again since 20270116000000). It runs the very same download, parse
 * and image upload — there is one parser path in this product — and differs
 * where `revisionVersionId` is set: step 17 sends the payload to
 * approve_order_pi_revision(), which applies it, amends the Order and seeds
 * the terms in ONE transaction, so step 18b is skipped; step 19 is skipped
 * because the replaced version's pictures stay readable in its history.
 */
export async function processUnderLease(ctx: {
  service: ServiceClient
  submissionId: string
  workbookPath: string
  actorId: string
  processingToken: string
  afterSubmission: boolean
  changeReason: string | null
  submissionStatus: string
  priorWorkbookPath: string | null
  /** The pending order_pi_versions row this parse approves, if any. */
  revisionVersionId?: string | null
  /** The rate typed for an export sheet, if any. */
  usdRate?: number | null
  /**
   * The admin's matching of a revised workbook's ambiguous lines to the lines
   * in force ({new item id: old item id | 'new'}), when the database asked for
   * it (ORDER_PI_REVISION_LINES_NEED_REVIEW, 20270116000000).
   */
  lineMap?: Record<string, string> | null
}): Promise<NextResponse> {
  const { service, submissionId, workbookPath, actorId, processingToken,
          afterSubmission, changeReason } = ctx

  // ── 8. Download it privately ──
  const download = await service.storage.from('order-files').download(workbookPath)
  if (download.error || !download.data) {
    return fail(404, 'WORKBOOK_NOT_STORED', 'The uploaded PI could not be found. Please upload it again.')
  }

  const bytes = new Uint8Array(await download.data.arrayBuffer())

  // ── 9. Size and type, re-checked against the bytes we actually hold ──
  if (bytes.byteLength === 0) {
    return fail(400, 'WORKBOOK_EMPTY', 'The uploaded PI is empty. Please upload it again.')
  }
  if (bytes.byteLength > PI_MAX_WORKBOOK_BYTES) {
    return fail(413, 'WORKBOOK_TOO_LARGE', 'The uploaded PI is larger than 10 MB.')
  }
  if (download.data.type && download.data.type !== XLSX_MIME) {
    return fail(400, 'WORKBOOK_NOT_XLSX', 'The uploaded file is not an .xlsx workbook.')
  }

  // ── 10. Provenance ──
  const workbookSha256 = sha256Hex(bytes)

  // ── 11. THE TRUSTED PARSE ──
  let parsed
  try {
    parsed = await parseBoePiWorkbook(bytes, { exportSheet: true })
  } catch {
    // The thrown value is not read: it can quote cell contents.
    return fail(422, 'PARSE_FAILED', 'The PI could not be read on the server. Please check the file and try again.')
  }

  // ── 12. A failed parse replaces nothing ──
  //
  // The workbook is deliberately LEFT IN STORAGE. The employee can retry, or
  // upload a corrected file over a fresh attempt; deleting their upload because
  // the server could not read it would lose the only copy they had here.
  if (!parsed.ok) {
    return fail(422, 'PARSE_FAILED', 'The PI could not be read on the server.', {
      codes: parsed.errors.map(e => e.code),
    })
  }

  // ── 13. Blocking issues are refused SERVER-SIDE, whatever the browser said ──
  if (parsed.blockingIssues.length > 0) {
    return fail(422, 'BLOCKING_ISSUES', 'The PI has issues that must be fixed before it can be saved.', {
      // Codes, rows and cells only. The parser's messages quote product names.
      issues: parsed.blockingIssues.map(i => ({ code: i.code, row: i.row, cell: i.cell ?? null })),
    })
  }

  // ── 13a. An export sheet is in dollars: valued at the rate typed for it, or at the one this PI already has ──
  let usdRate: number | null = null
  if (parsed.data.currency === 'USD') {
    usdRate = ctx.usdRate ?? null
    if (usdRate === null) {
      const { data: held } = await service.from('order_submissions').select('usd_rate').eq('id', submissionId).maybeSingle()
      usdRate = parseUsdRate((held as { usd_rate?: unknown } | null)?.usd_rate)
    }
    if (usdRate === null) {
      return fail(422, 'USD_RATE_REQUIRED', ctx.revisionVersionId
        ? 'This sheet is in dollars, but the PI on this Order is in rupees, so it has no conversion rate. Nothing was changed.'
        : 'This is an export sheet in dollars. Type the rupees per dollar and save again.')
    }
  }

  // ── 13b. What the workbook did not say, and the system already knows ──
  //
  // Resolved AFTER the parse, because both answers depend on what the document
  // turned out to carry, and BEFORE the plan, because the plan is where they
  // are written. Neither replaces a value the workbook printed.
  const salespersonContactFallback = await resolveSalespersonContact(
    service, submissionId, parsed.data.header.createdBy)

  // ── 14. Deterministic ids, so image keys are known before the rows exist ──
  const plan = buildSubmissionPlan({
    submissionId,
    workbook: usdRate ? piInRupees(parsed.data, usdRate) : parsed.data,
    usdRate,
    warnings: parsed.warnings,
    blockingIssues: parsed.blockingIssues,
    source: {
      workbookPath,
      // The original filename is NOT taken from the request body. A PI is named
      // after its client, and a body-supplied name is unverified text; the
      // stored name is derived from the key, which is an opaque uuid.
      workbookName: null,
      workbookSizeBytes: bytes.byteLength,
      workbookSha256,
      templateVersion: parsed.data.template.sheetName,
      // The fallback for a workbook that stated no date of creation. A PI
      // cannot be submitted without one and the system knows what today is;
      // the stored value is correctable through the PI terms editor.
      savedOn: savedOnDate(),
      salespersonContactFallback,
    },
  })

  // ── 15. NOTHING IS SKIPPED SILENTLY ──
  //
  // The server-side parse above already refuses an unstorable representative
  // image with a blocking issue and drops an unstorable customization image
  // with a warning, so this count is zero for every workbook that reaches here.
  // It is checked anyway: a plan that quietly lost a picture must never become
  // a draft that looks saved and complete. Nothing has been uploaded yet at
  // this point, so refusing costs nothing and leaves no cleanup.
  if (plan.counts.skippedImages > 0) {
    return fail(422, 'IMAGE_FORMAT_UNSUPPORTED',
      'This PI contains a product image in a format that cannot be saved. Replace it with a PNG, JPG/JPEG or WebP image and upload the PI again.')
  }

  // THE LEASE TOKEN, attached AFTER the fingerprint was computed.
  //
  // Order matters: the fingerprint exists to recognise a replay, and the token
  // is new on every attempt. Including it would make every retry look like a
  // change and defeat the replay suppression entirely. It also never reaches a
  // browser — the payload is built and consumed entirely on this server.
  plan.payload.processing_token = processingToken

  // THE REASON, alongside the token and for the same reason: `create or replace`
  // cannot change a signature, so both travel in the payload built entirely on
  // this server. Attached AFTER the fingerprint, like the token — a reason is
  // not part of what makes two uploads the same file, and including it would
  // make an otherwise identical retry look like a change.
  if (changeReason) plan.payload.change_reason = changeReason
  if (ctx.revisionVersionId && ctx.lineMap) (plan.payload as Record<string, unknown>).line_map = ctx.lineMap

  // A REVISION'S TERMS TRAVEL WITH ITS PAYLOAD (20270113000000): the database
  // seeds them inside the approval's own transaction (20270116000000), so a
  // failure after commit can never leave the new version without them.
  if (ctx.revisionVersionId) {
    (plan.payload as Record<string, unknown>).seed_terms = {
      fabric_responsibility: parsed.data.piTerms.fabricResponsibility,
      commercial_terms_note: parsed.data.piTerms.commercialTermsNote,
      client_city: cityFromBillingAddress(parsed.data.header.billingAddress),
    }
  }

  // The image paths this draft points at TODAY. Needed twice: to know which
  // uploads are new (so a failed attempt cleans up only its own), and to know
  // which old objects are obsolete once the replacement succeeds.
  const { data: priorImages } = await service
    .from('order_submission_item_images')
    .select('storage_path')
    .eq('submission_id', submissionId)
  const priorPaths = new Set(((priorImages ?? []) as { storage_path: string }[]).map(r => r.storage_path))

  // ── 15. Upload every image, WITHOUT EVER OVERWRITING A LIVE OBJECT ──
  //
  // upsert is false, deliberately. The keys are content-addressed, so:
  //
  //   * a key that does not exist holds bytes nobody references — creating it
  //     is safe, and this attempt records that IT created it;
  //   * a key that already exists holds, by construction, exactly these bytes.
  //     It is reused rather than rewritten, and is NOT recorded as
  //     attempt-created, so a later rollback cannot delete an object the
  //     surviving rows still point at.
  //
  // An upsert here would be the bug this correction exists to remove: it would
  // let a changed picture overwrite the object the current rows describe, and a
  // failed database step would then leave those rows pointing at bytes that are
  // not what they claim.
  const created: string[] = []

  /**
   * Undo this attempt's uploads — but only the ones nothing references.
   *
   * THE RACE THIS CLOSES. Two concurrent attempts on the same draft (a
   * double-click, two tabs) plan identical content-addressed keys. One creates
   * key K; the other gets a 409, verifies it and reuses it. If the SECOND then
   * commits its rows and the FIRST fails, a naive rollback would delete K while
   * committed rows point at it — turning a recoverable failure into a broken
   * record, which is exactly what this correction exists to prevent. It also
   * covers the quieter case where an object went missing out-of-band, this
   * attempt recreated it, and a surviving row still names it.
   *
   * A failed lookup deletes NOTHING. Leaving an unreferenced private object is
   * a housekeeping cost; deleting a referenced one is data loss.
   */
  const rollbackCreated = async () => {
    if (created.length === 0) return
    const { data, error } = await service
      .from('order_submission_item_images')
      .select('storage_path')
      .eq('submission_id', submissionId)
      .in('storage_path', created)
    if (error) return
    const referenced = new Set(((data ?? []) as { storage_path: string }[]).map(r => r.storage_path))
    await removeObjects(service, created.filter(p => !referenced.has(p)))
  }

  // FOUR AT A TIME (2026-12-09, phase 3): each picture is its own content-
  // addressed object, so the uploads do not depend on each other. One at a time
  // took about 0.12 s a picture. The outcomes are then read IN ORDER, as the
  // one-at-a-time loop read them, so the first failure still decides the answer;
  // every object this attempt created is recorded first, so a failure rolls
  // back the ones uploaded after it too.
  const uploadOne = (image: (typeof plan.images)[number]) => service.storage
    .from('order-files')
    .upload(image.storagePath, image.bytes, {
      contentType: image.mimeType,
      upsert: false,
    })
  const uploads: Awaited<ReturnType<typeof uploadOne>>[] = []
  for (let at = 0; at < plan.images.length; at += IMAGE_UPLOADS_AT_ONCE) {
    uploads.push(...await Promise.all(plan.images.slice(at, at + IMAGE_UPLOADS_AT_ONCE).map(uploadOne)))
  }
  plan.images.forEach((image, i) => { if (!uploads[i].error) created.push(image.storagePath) })

  for (const [i, image] of plan.images.entries()) {
    const { error } = uploads[i]
    if (!error) continue

    // The key is taken. That is the ordinary retry case — but it is verified
    // rather than assumed, because "the path looks right" is not evidence about
    // the object behind it.
    if (isAlreadyExists(error)) {
      const reusable = await verifyStoredImage(service, image, submissionId)
      if (reusable) continue
      // The key is taken by something that is NOT this picture. Never
      // overwritten, never reused, and reported as its own stable code — the
      // path, the bytes and everything commercial stay out of the response.
      await rollbackCreated()
      return fail(409, 'IMAGE_INTEGRITY',
        'A stored product image could not be verified. Please try again, or upload the PI again.')
    }

    await rollbackCreated()
    return fail(502, 'IMAGE_UPLOAD_FAILED', 'The product images could not be saved. Please try again.')
  }

  // ── 17. Replace the snapshot atomically, as the service role ──
  //
  // A REVISION goes through approve_order_pi_revision(), which calls the same
  // parser inside its own transaction and then decides the version rows; the
  // draft path calls the parser directly. Either way one RPC, one transaction.
  const { data: replaced, error: rpcErr } = ctx.revisionVersionId
    ? await service.rpc('approve_order_pi_revision', {
        p_version_id: ctx.revisionVersionId,
        p_actor_id: actorId,
        p_payload: plan.payload,
      })
    : await service.rpc('replace_order_submission_parse', {
        p_submission_id: submissionId,
        p_actor_id: actorId,
        p_payload: plan.payload,
      })

  if (rpcErr) {
    // A revision refusal is a RULE, not a save failure, and it names itself:
    // the version is no longer pending, an older revision cannot replace a
    // newer one, the file is not this revision's. Those markers reach the
    // screen as fixed sentences; nothing else about the error does.
    if (ctx.revisionVersionId) {
      const marker = String((rpcErr as { message?: unknown })?.message ?? '')
        .match(/ORDER_PI_REVISION_[A-Z_]+|ORDER_SUBMISSION_REVISED_PI_[A-Z_]+|ORDER_CLOSED/)?.[0]
      if (marker) {
        await rollbackCreated()
        // The lines the admin must match — item ids, numbers, names and
        // quantities of THIS workbook and of the lines in force. Nothing else.
        if (marker === 'ORDER_PI_REVISION_LINES_NEED_REVIEW') {
          let review: unknown = null
          try { review = JSON.parse(String((rpcErr as { details?: unknown }).details ?? '')) } catch { review = null }
          return fail(409, marker, 'Some product lines of the revised PI must first be matched to the products in force.', { review })
        }
        return fail(409, marker, 'The revised PI was not applied.')
      }
    }
    // ── 18. Remove only what THIS attempt created ──
    //
    // Everything else is untouched: an object that already existed was reused,
    // not rewritten, so the surviving rows still describe exactly the bytes
    // they always did. The workbook itself is never touched on any path.
    await rollbackCreated()
    return fail(500, 'SAVE_FAILED', 'The draft could not be saved. Please try again.')
  }

  // ── 18a. The two sheets beside the Master (20270431000000) ──
  //
  // AFTER the parse committed, and keyed by the item numbers IT stored: the
  // rows are re-read by source row, so a revision whose lines were matched to
  // the products in force still lands its fabric and finish values on the
  // right numbers. The workbook's values replace the sheet's earlier values
  // for this PI; anything a person typed in the app is kept (the RPC's rule).
  //
  // A FAILURE HERE IS NOT A SAVE FAILURE, for the same reason as 18b below:
  // the PI is saved and correct, and the cost sheet says it was not read.
  if (parsed.data.fabricFinish) {
    const match = matchFabricFinishSheets(parsed.data.fabricFinish, parsed.data.products)
    const { data: storedItems } = await service.from('order_submission_items')
      .select('id, item_sequence, source_row').eq('submission_id', submissionId)
    const keyByRow = new Map<number, string>()
    for (const i of (storedItems ?? []) as { id: string; item_sequence: string | null; source_row: number }[]) {
      keyByRow.set(i.source_row, (i.item_sequence ?? '').trim() || i.id)
    }
    await saveFabricFinishSheets(service, submissionId, workbookSha256,
      sheetLinesFor(match, p => keyByRow.get(p.productRow)))
  }

  // ── 18b. What the workbook said about its own terms ──
  //
  // AFTER the parse committed, because it seeds columns on the row that
  // parse just wrote, and under the same processing lease, so two attempts
  // on one draft cannot interleave here.
  //
  // FILL A HOLE, NEVER OVERWRITE AN ANSWER — the whole rule lives in the RPC
  // (20261225000000 §3b): the fabric answer is written only while nobody has
  // answered, the terms only while they are still the standard wording. That
  // is what lets a re-upload restate the products and the figures without
  // undoing a fabric decision taken on a call or terms negotiated afterwards.
  //
  // A FAILURE HERE IS NOT A SAVE FAILURE. The draft is saved and correct;
  // what is lost is a convenience, and the two fields are asked for on screen
  // anyway before the PI can be submitted. Reporting it as a failed save
  // would send somebody to re-upload a workbook that imported perfectly.
  // The city is read out of the billing address and only when that address
  // cannot be anything but a city — see cityFromBillingAddress. It joins the
  // other two here rather than the parse payload for the same reason they are
  // here: the parse REPLACES what it writes, and a corrected city must survive
  // a re-import.
  const seededCity = cityFromBillingAddress(parsed.data.header.billingAddress)

  // NOT for a revision: its terms travel in the payload (above) and were
  // seeded by approve_order_pi_revision() in the same transaction.
  if (!ctx.revisionVersionId
      && (parsed.data.piTerms.fabricResponsibility !== null
      || parsed.data.piTerms.commercialTermsNote !== null
      || seededCity !== null)) {
    await service.rpc('seed_order_submission_pi_terms', {
      p_submission_id: submissionId,
      p_fabric_responsibility: parsed.data.piTerms.fabricResponsibility,
      p_commercial_terms_note: parsed.data.piTerms.commercialTermsNote,
      p_client_city: seededCity,
    })
  }

  // ── 19. Obsolete objects, and ONLY now ──
  //
  // The rows that referenced them are gone, so these keys are orphans. Anything
  // still referenced is content-addressed and therefore still in currentPaths,
  // so it is never selected here. Cleanup runs strictly AFTER the replacement
  // committed, and a failure in it is not reported as a save failure: the draft
  // is saved and correct, and a leftover object inside a private bucket is a
  // housekeeping matter, not a reason to alarm an employee.
  const currentPaths = new Set(plan.images.map(i => i.storagePath))
  const obsoleteImages = [...priorPaths].filter(p => !currentPaths.has(p))

  // The superseded original, when the employee replaced the workbook. The
  // CURRENT original is never in this list — it is the path just recorded —
  // and only a key inside THIS submission's own original/ folder qualifies, so
  // a corrupt or foreign stored value cannot direct a delete anywhere else.
  //
  // AND NOT AT ALL FOR AN AMENDMENT. Once a PI has been submitted, its workbook
  // is the file other people made decisions against: what finance verified,
  // what management approved, what the confirmed documents were generated from.
  // Deleting it because an admin corrected a rate would destroy the record of
  // what was approved, and no amount of Activity text substitutes for the file
  // itself. A draft re-upload still tidies up after itself, because nobody has
  // yet relied on the file it is replacing.
  const priorWorkbook = ctx.priorWorkbookPath
  const obsoleteWorkbook =
    !afterSubmission
    && priorWorkbook
    && priorWorkbook !== workbookPath
    && isWorkbookPathFor(priorWorkbook, submissionId)
      ? [priorWorkbook]
      : []

  // NOT for a revision: the replaced version's pictures are what its captured
  // content (order_pi_version_contents) still reads, so they stay.
  if (!ctx.revisionVersionId) {
    await removeObjects(service, [...obsoleteImages, ...obsoleteWorkbook])
  }

  // ── 20. Counts and consequences, never content ──
  //
  // An amendment reports WHAT IT COST, because the person who confirmed it is
  // entitled to know: whether a finance verification was cleared and how many
  // ready document versions stopped being current. Counts and booleans only —
  // no name, no figure, no path.
  // A revision approval returns the version decision with the parse nested
  // under `parse`; the counts below are read from whichever shape came back.
  const outer = (replaced ?? {}) as Record<string, unknown>
  const result = (ctx.revisionVersionId && outer.parse && typeof outer.parse === 'object'
    ? outer.parse
    : outer) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' ? v : 0)
  // The version decision, identifiers only, on the revision path alone.
  const revision = ctx.revisionVersionId
    ? {
        versionId: ctx.revisionVersionId,
        versionNumber: typeof outer.version_number === 'number' ? outer.version_number : null,
        versionStatus: typeof outer.status === 'string' ? outer.status : null,
      }
    : {}
  return NextResponse.json({
    ...revision,
    submissionId,
    // The real status, not an assumption. This route is no longer only a draft
    // path, and a caller that read 'draft' for an approved PI would be lied to.
    status: ctx.submissionStatus,
    itemCount: plan.counts.items,
    representativeImageCount: plan.counts.representativeImages,
    customizationImageCount: plan.counts.customizationImages,
    // Codes only. A parser message can quote a product name or a cell value.
    warningCodes: [...new Set(parsed.warnings.map(w => w.code))],
    savedItemCount: typeof result.item_count === 'number' ? result.item_count : plan.counts.items,
    // Stated explicitly so no caller can read a saved draft as a placed order.
    orderNumberAssigned: false,
    // ── What replacing this PI actually did ──
    afterSubmission: result.after_submission === true,
    financeVerificationCleared: result.finance_verification_cleared === true,
    supersededDocuments: num(result.superseded_documents),
    unchanged: result.unchanged === true,
  })
}

/**
 * Undo this attempt's uploads — but only the ones nothing references.
 *
 * THE RACE THIS CLOSES. Two concurrent attempts on the same draft (a
 * double-click, two tabs) plan identical content-addressed keys. One creates
 * key K; the other gets a 409, verifies it and reuses it. If the SECOND then
 * commits its database rows and the FIRST fails, a naive rollback would delete
 * K while committed rows point at it — turning a recoverable failure into a
 * broken record, which is precisely what this whole correction exists to
 * prevent.
 *
 * So the rollback asks the database what is currently referenced and skips
 * those keys. It also covers the quieter case where an object was missing
 * out-of-band, this attempt recreated it, and a surviving row still names it.
 *
 * A failed lookup deletes NOTHING. Leaving an unreferenced private object is a
 * housekeeping cost; deleting a referenced one is data loss.
 */
/**
 * Did this upload fail because the key is already taken?
 *
 * Supabase reports it as a 409 with a "Duplicate"/"already exists" message.
 * Both are checked because the shape has changed across versions, and reading
 * this wrong in the permissive direction would mean treating a real failure as
 * a reusable object.
 */
function isAlreadyExists(error: unknown): boolean {
  const e = error as { statusCode?: unknown; status?: unknown; message?: unknown; error?: unknown }
  const status = String(e?.statusCode ?? e?.status ?? '')
  if (status === '409') return true
  const text = `${String(e?.message ?? '')} ${String(e?.error ?? '')}`.toLowerCase()
  return text.includes('already exists') || text.includes('duplicate')
}

/**
 * Is the object already at this content-addressed key genuinely reusable?
 *
 * THE BYTES ARE DOWNLOADED AND RE-HASHED. Storage's recorded size and content
 * type are not evidence about content: both are what the uploader DECLARED, not
 * anything derived from the object. Two different pictures of the same length,
 * both uploaded as image/png, are indistinguishable by metadata — and a
 * truncated or substituted object can carry a perfectly plausible one. Reusing
 * on that basis would point a commercial record at bytes nobody checked, which
 * is exactly the guarantee content-addressing is supposed to provide.
 *
 * So the object is fetched through the service-role client and its digest must
 * equal BOTH the hash of the freshly parsed picture and the hash written into
 * the key, with the format sniffed from the magic bytes and agreeing with the
 * type and extension. Anything else is a refusal — never an overwrite.
 */
async function verifyStoredImage(
  service: { storage: { from: (b: string) => { download: (p: string) => Promise<{ data: Blob | null; error: unknown }> } } },
  image: PlannedImage,
  submissionId: string,
): Promise<boolean> {
  try {
    // Built on the server by buildImagePath, and still checked whole before a
    // service-role read (review R3): the same rule as every other image read.
    if (!isCanonicalPiImageKey(image.storagePath, {
      submissionId, itemId: image.itemId, role: image.role, position: image.position, sha256: image.sha256,
    })) return false
    const { data, error } = await service.storage.from('order-files').download(image.storagePath)
    if (error || !data) return false
    if (data.size > MAX_IMAGE_OBJECT_BYTES) return false

    const stored = new Uint8Array(await data.arrayBuffer())
    const verdict = verifyStoredImageBytes({
      bytes: stored,
      expectedSha256: image.sha256,
      expectedMimeType: image.mimeType,
      expectedLength: image.bytes.byteLength,
      storagePath: image.storagePath,
      sniff: sniffImageFormat,
    })
    return verdict.ok
  } catch {
    return false
  }
}

/** Just the storage surface this helper needs, so it does not have to name the
 *  supabase-js client's generic parameters. */
type ObjectRemover = {
  storage: { from: (bucket: string) => { remove: (paths: string[]) => Promise<unknown> } }
}

/** Best-effort removal. Never throws: it runs on failure paths where the real
 *  error is the one that must reach the caller. */
async function removeObjects(
  service: ObjectRemover,
  paths: readonly string[],
): Promise<void> {
  if (paths.length === 0) return
  try {
    await service.storage.from('order-files').remove([...paths])
  } catch {
    // Deliberately silent. A leftover object inside a private bucket is not
    // worth converting a recoverable error into an unrecoverable one.
  }
}
