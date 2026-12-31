import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { adminClient } from '@/lib/supabase/admin'
import { isUuid, isWorkbookPathFor, sha256Hex } from '@/lib/orders/submissionPayload'
import { processUnderLease } from '@/app/api/orders/import/process-draft/route'
import { tellRevisionApproved } from '@/app/api/orders/submissions/notify/tellRevisionApproved'
import { diffPi, normalizePi, normalizeProposal, PI_PRICES_CHANGED_EVENT, repriceProposal, summarizeChanges, type PiPricesChanged, type StoredProposal } from '@/lib/orders/piEdit'
import { loadPiContent } from '@/lib/orders/piEditServer'

// Approving a REVISED PI on a Confirmed Order (20261119000000).
//
// WHY A ROUTE. The revised workbook has to be parsed on the server — the same
// rule every PI save follows: a browser can ask for stored bytes to be read, it
// cannot state what they say. This route owns nothing of its own: it checks the
// actor, finds the pending version, takes the processing lease on the PI, and
// hands the version id to the ONE parser pipeline (process-draft's
// processUnderLease), which downloads, parses, uploads the pictures and calls
// approve_order_pi_revision(). Since 20270116000000 that RPC puts the revision
// IN FORCE: in one transaction it applies the parse, amends the Order's value
// and dates through the audited amendment door (old → new, this admin, now),
// supersedes the previous version, approves this one and records its
// operations handoff — Operations reviews it for production; its decision
// does not hold the version back.
//
// ACTIVE ADMIN ONLY, re-derived here before a byte is downloaded and again by
// the RPC under a row lock. The body carries ONE id, and — for an edit revision
// only — the approver's own product rates ({item id: rate}); every total that
// follows from them is worked out here, never sent.

export const runtime = 'nodejs'

type ApproveRequest = { versionId?: unknown; lineMap?: unknown; prices?: unknown }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** {new item id: old item id | 'new'} — ids only; the database re-checks every one. */
function readLineMap(v: unknown): Record<string, string> | null | 'invalid' {
  if (v === undefined || v === null) return null
  if (typeof v !== 'object' || Array.isArray(v)) return 'invalid'
  const out: Record<string, string> = {}
  const entries = Object.entries(v as Record<string, unknown>)
  if (entries.length > 400) return 'invalid'
  for (const [k, val] of entries) {
    if (!UUID_RE.test(k) || typeof val !== 'string' || !(val === 'new' || UUID_RE.test(val))) return 'invalid'
    out[k] = val
  }
  return out
}

/** {item id: rate}, or null when no price was changed. */
function readPrices(v: unknown): Record<string, number> | null | 'invalid' {
  if (v === undefined || v === null) return null
  if (typeof v !== 'object' || Array.isArray(v)) return 'invalid'
  const entries = Object.entries(v as Record<string, unknown>)
  if (entries.length > 200) return 'invalid'
  if (entries.some(([k, n]) => !UUID_RE.test(k) || typeof n !== 'number' || !Number.isFinite(n) || n <= 0)) return 'invalid'
  return entries.length > 0 ? Object.fromEntries(entries) as Record<string, number> : null
}

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: code, message }, { status })

function isProcessingBusy(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown }
  if (String(e?.code ?? '') === '55P03') return true
  return String(e?.message ?? '').includes('ORDER_SUBMISSION_PROCESSING_BUSY')
}

export async function POST(req: NextRequest) {
  // ── 1. Authenticate from the session, never from the body ──
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return fail(401, 'UNAUTHORIZED', 'Please sign in again.')

  let body: ApproveRequest
  try {
    body = (await req.json()) as ApproveRequest
  } catch {
    return fail(400, 'BAD_REQUEST', 'A version id is required.')
  }
  const versionId = typeof body.versionId === 'string' ? body.versionId : ''
  if (!isUuid(versionId)) return fail(400, 'BAD_REQUEST', 'A valid version id is required.')
  const lineMap = readLineMap(body.lineMap)
  if (lineMap === 'invalid') return fail(400, 'BAD_REQUEST', 'The product matching could not be read.')
  const prices = readPrices(body.prices)
  if (prices === 'invalid') return fail(400, 'PRICES_INVALID', 'Every price must be a number more than 0. Nothing was changed.')

  const admin = adminClient()
  if (!admin.ok) {
    return fail(500, 'SERVER_NOT_CONFIGURED',
      'Approving a revised PI is not configured on this deployment. This is a server setting, not something you can fix — please report it.')
  }
  const service = admin.client

  // ── 2. The actor is real, active, not soft-deleted, and an admin ──
  const { data: me, error: meErr } = await service
    .from('users').select('id, role, is_active, is_deleted').eq('id', user.id).maybeSingle()
  if (meErr) return fail(500, 'AUTH_CHECK_FAILED', 'Could not verify your account.')
  if (!me || me.is_active !== true || me.is_deleted === true) {
    return fail(403, 'ACCOUNT_INACTIVE', 'This account cannot approve a revised PI.')
  }
  // The approval authority is orders.approve_order, granted in Control Center
  // (20270120000000) — the same test approve_order_pi_revision() makes again
  // under its locks with this actor's id. users.role is no longer asked.
  const { data: mayApprove, error: permErr } = await service.rpc('user_holds_permission', {
    p_user_id: me.id, p_module_key: 'orders', p_action_key: 'approve_order',
  })
  if (permErr) return fail(500, 'AUTH_CHECK_FAILED', 'Could not verify your account.')
  if (mayApprove !== true) {
    return fail(403, 'FORBIDDEN', 'Only someone who may approve PIs can approve a revised PI.')
  }

  // ── 3. The version is pending, and names a PI this pipeline can work on ──
  const { data: version, error: verErr } = await service
    .from('order_pi_versions')
    .select('id, order_id, submission_id, version_number, status, workbook_path, revision_reason, source_kind, proposal')
    .eq('id', versionId)
    .maybeSingle()
  if (verErr) return fail(500, 'LOOKUP_FAILED', 'Could not load this revision.')
  if (!version) return fail(404, 'NOT_FOUND', 'This revision no longer exists.')
  if (version.status !== 'pending') {
    return fail(409, 'ORDER_PI_REVISION_NOT_PENDING', 'This revision has already been decided.')
  }

  const submissionId = String(version.submission_id)
  const workbookPath = typeof version.workbook_path === 'string' ? version.workbook_path : ''
  if (!isWorkbookPathFor(workbookPath, submissionId)) {
    return fail(409, 'BAD_WORKBOOK_PATH', 'The revised PI could not be located for this Order.')
  }

  const { data: submission, error: subErr } = await service
    .from('order_submissions')
    .select('id, status, order_id, source_workbook_path')
    .eq('id', submissionId)
    .maybeSingle()
  if (subErr) return fail(500, 'LOOKUP_FAILED', 'Could not load this PI.')
  if (!submission || submission.status !== 'approved' || submission.order_id !== version.order_id) {
    return fail(409, 'ORDER_PI_REVISION_INVALID', 'The PI behind this Order is not in an approvable state.')
  }

  // The reason is mandatory on the version row (a CHECK enforces it), and it is
  // what the parser records as the amendment reason.
  const reason = typeof version.revision_reason === 'string' ? version.revision_reason.trim() : ''
  if (reason === '') return fail(409, 'ORDER_PI_REVISION_REASON_REQUIRED', 'This revision carries no reason.')

  // AN EDIT REVISION (20270115000000) has no new workbook to parse: its
  // complete proposed PI was built and priced by the server when it was
  // proposed, and is applied exactly as a parsed workbook would be — the same
  // RPC, the same transaction, the same amendment and handoff.
  if (version.source_kind === 'edit') {
    const proposal = version.proposal as StoredProposal | null
    if (!proposal?.payload) return fail(409, 'ORDER_PI_REVISION_INVALID', 'This revision carries no proposed PI.')
    let payload = proposal.payload
    let pricesChanged: PiPricesChanged | null = null

    // THE APPROVER'S OWN PRICES (owner, 2026-12-25). What Sales proposed is
    // permanent and stays as it was; the approval applies these rates instead.
    if (prices) {
      let repriced: ReturnType<typeof repriceProposal<StoredProposal>>
      try { repriced = repriceProposal(proposal, prices) } catch (e) {
        if (!(e instanceof RangeError)) throw e
        return fail(400, 'PRICES_INVALID', `${e.message} Nothing was changed.`)
      }
      if (repriced.changes.length > 0) {
        const inForce = await loadPiContent(service, submissionId)
        if (!inForce.ok) return fail(inForce.status, inForce.code, inForce.message)
        const { fingerprint: _sent, ...content } = repriced.proposal.payload
        void _sent
        payload = { ...content, fingerprint: sha256Hex(new TextEncoder().encode(JSON.stringify(content))) }
        const after = normalizeProposal(repriced.proposal)
        pricesChanged = {
          version_id: versionId, version_number: Number(version.version_number),
          price_changes: repriced.changes, grand_total: after.grandTotal as number, ...(after.usdRate ? { usd_rate: after.usdRate } : {}),
          change_summary: summarizeChanges(diffPi(normalizePi(inForce.content), after)),
        }
      }
    }

    const { data, error } = await service.rpc('approve_order_pi_revision', {
      p_version_id: versionId, p_actor_id: user.id, p_payload: payload,
    })
    if (error) {
      const m = error.message ?? ''
      if (/ORDER_PI_REVISION_NOT_PENDING/.test(m)) return fail(409, 'ORDER_PI_REVISION_NOT_PENDING', 'This revision has already been decided.')
      if (/ORDER_PI_REVISION_STALE/.test(m)) return fail(409, 'ORDER_PI_REVISION_STALE', 'A newer PI version is already in force.')
      if (/ORDER_PI_REVISION_ORDER_CLOSED/.test(m)) return fail(409, 'ORDER_PI_REVISION_ORDER_CLOSED', 'This Order is cancelled.')
      if (/ORDER_CLOSED/.test(m)) return fail(409, 'ORDER_CLOSED', 'This Order is dispatched; its value and dates can no longer be amended, so this revision cannot be approved.')
      if (/ORDER_PI_REVISION_NO_GRAND_TOTAL/.test(m)) return fail(409, 'ORDER_PI_REVISION_NO_GRAND_TOTAL', 'This revision has no Grand Total, so the Order value cannot be amended to it. Nothing was changed.')
      if (/ORDER_PI_EDIT_SEQUENCE_RETIRED/.test(m)) return fail(409, 'ORDER_PI_EDIT_SEQUENCE_RETIRED', 'This revision gives a product an item number that belonged to another product on this Order. Nothing was changed.')
      if (/ORDER_SUBMISSION_PROCESSING_BUSY|55P03/.test(m)) return fail(409, 'PROCESSING_BUSY', 'This PI is already being processed. Please try again shortly.')
      return fail(500, 'APPROVE_FAILED', 'This revision could not be approved just now. Nothing was changed.')
    }
    if (pricesChanged) {
      // Already in force: a failed record is logged, never told as a failed approval.
      const { error: logErr } = await service.from('order_activity_log')
        .insert({ order_id: version.order_id, actor_id: user.id, event_type: PI_PRICES_CHANGED_EVENT, payload: pricesChanged })
      if (logErr) console.error('[orders/pi-revisions/approve] price change not recorded', { code: logErr.code, message: logErr.message, pricesChanged })
    }
    await tellRevisionApproved(req, submissionId)
    return NextResponse.json({ ok: true, ...(data as object) })
  }

  if (prices) return fail(400, 'PRICES_NEED_EDIT_REVISION', 'Prices of a revised Excel PI cannot be changed here. Send it back to Sales.')

  // ── 4. TAKE THE SUBMISSION, exactly as a save does ──
  const processingToken = crypto.randomUUID()
  const lease = await service.rpc('begin_order_submission_processing', {
    p_submission_id: submissionId,
    p_actor_id: user.id,
    p_token: processingToken,
  })
  if (lease.error) {
    if (isProcessingBusy(lease.error)) {
      return fail(409, 'PROCESSING_BUSY', 'This PI is already being processed. Please try again shortly.')
    }
    return fail(500, 'LEASE_FAILED', 'This PI could not be prepared. Please try again.')
  }

  try {
    const res = await processUnderLease({
      service, submissionId, workbookPath, actorId: user.id, processingToken,
      afterSubmission: true,
      changeReason: reason.slice(0, 500),
      submissionStatus: String(submission.status),
      priorWorkbookPath: typeof submission.source_workbook_path === 'string'
        ? submission.source_workbook_path
        : null,
      revisionVersionId: versionId,
      lineMap,
    })
    if (res.ok) await tellRevisionApproved(req, submissionId)
    return res
  } finally {
    await service.rpc('finish_order_submission_processing', {
      p_submission_id: submissionId,
      p_token: processingToken,
    })
  }
}
