// ── EDIT PI (20270115000000) ──────────────────────────────────────────────────
//
// One door for the whole-PI editor. The browser sends WHAT was changed; this
// route re-reads the PI in force, re-applies the change, prices it
// (src/lib/orders/piEdit.ts) and hands the result to the database, which
// re-checks who may do it.
//
//   mode 'propose'  the PI is approved and in force on an Order. Nothing
//                   current changes: a PENDING version is recorded
//                   (propose_order_pi_edit_revision); an Admin's approval puts
//                   it in force and amends the Order (20270116000000).
//                   With replacesVersionId, the edit was opened on a revision
//                   that still waits: that version closes and this one, which
//                   carries its changes, waits instead (20271088000000).
//   mode 'apply'    the PI has not become an Order (draft, returned, or — for
//                   an admin, with a reason — under review). The edit is
//                   written through the same parse writer a workbook upload
//                   uses, under the processing lease, and its terms with it.

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { adminClient } from '@/lib/supabase/admin'
import { isUuid, sha256Hex } from '@/lib/orders/submissionPayload'
import {
  buildEditProposal,
  diffPi,
  editChangesSomething,
  isDatesOnlyEdit,
  normalizePi,
  normalizeProposal,
  priceEdit,
  retiredSequenceProblems,
  validateEdit,
  type PiEditState,
  type StoredProposal,
} from '@/lib/orders/piEdit'
import { describePiEditFailure, loadPiContent } from '@/lib/orders/piEditServer'
import { loadSheetCostsForEdit } from '@/lib/orders/fabricFinishServer'
import { isCanonicalPiImageKey, proposalImagesAreCanonical } from '@/lib/orders/piImageKey'
import { tellRevisionApproved } from '@/app/api/orders/submissions/notify/tellRevisionApproved'

export const runtime = 'nodejs'

const PHOTO_NOT_THIS_PI = 'A product photo does not belong to this PI.'

const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error: code, message, ...extra }, { status })

type Body = { mode?: unknown; submissionId?: unknown; edit?: unknown; reason?: unknown; replacesVersionId?: unknown }

function looksLikeEdit(v: unknown): v is PiEditState {
  const e = v as PiEditState
  return !!e && typeof e === 'object' && !!e.header && !!e.terms && !!e.commercial && Array.isArray(e.items)
    && e.items.length <= 200
}

// A crash anywhere below is logged and answered as JSON with a code the person
// can read out, instead of a bare platform 500 nobody can explain. The message
// does NOT say "nothing was changed": a throw after the write would be a lie.
export async function POST(req: NextRequest) {
  try {
    return await save(req)
  } catch (error) {
    console.error('[orders/pi-edits] unexpected error', error)
    return fail(500, 'UNEXPECTED', 'The PI could not be saved just now. Reload the page to see whether it was saved, then try again.')
  }
}

// SAVE TIMING (owner, 2026-12-15: "Edit PI save takes very long"). The database
// steps take well under a second in total, so each step is timed here and the
// result logged and sent back as a Server-Timing header. cold = the first save
// this server copy has handled since it started.
let warm = false

async function save(req: NextRequest) {
  const cold = !warm
  warm = true
  const start = performance.now()
  let last = start
  const steps: Record<string, number> = {}
  const mark = (step: string) => {
    const now = performance.now()
    steps[step] = Math.round(now - last)
    last = now
  }
  const res = await saveSteps(req, mark)
  steps.total = Math.round(performance.now() - start)
  console.info('[orders/pi-edits] timing', JSON.stringify({ cold, status: res.status, ...steps }))
  res.headers.set('Server-Timing', Object.entries(steps).map(([step, ms]) => `${step};dur=${ms}`).join(', '))
  return res
}

async function saveSteps(req: NextRequest, mark: (step: string) => void) {
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  mark('sign_in')
  if (!user) return fail(401, 'UNAUTHORIZED', 'Please sign in again.')

  let body: Body
  try { body = (await req.json()) as Body } catch { return fail(400, 'BAD_REQUEST', 'The edit could not be read.') }
  mark('read_request')
  const mode = body.mode === 'propose' || body.mode === 'apply' ? body.mode : null
  const submissionId = typeof body.submissionId === 'string' ? body.submissionId : ''
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (!mode || !isUuid(submissionId) || !looksLikeEdit(body.edit)) {
    return fail(400, 'BAD_REQUEST', 'The edit could not be read.')
  }
  const edit = body.edit
  const replacesVersionId = body.replacesVersionId ?? null
  if (replacesVersionId !== null && (mode !== 'propose' || typeof replacesVersionId !== 'string' || !isUuid(replacesVersionId))) {
    return fail(400, 'BAD_REQUEST', 'The edit could not be read.')
  }

  const problems = validateEdit(edit)
  if (problems.length > 0) return fail(400, 'EDIT_INVALID', problems[0].message, { problems })

  const admin = adminClient()
  if (!admin.ok) {
    console.error('[orders/pi-edits] not configured; missing:', admin.missing.join(', '))
    return fail(500, 'SERVER_NOT_CONFIGURED', 'Editing a PI is not configured on this deployment. Please report it.')
  }
  const service = admin.client

  const loaded = await loadPiContent(service, submissionId)
  if (!loaded.ok) return fail(loaded.status, loaded.code, loaded.message)
  const { content, row } = loaded
  mark('read_pi')

  // Photos may only name this PI's own canonical image keys — the whole key,
  // not a prefix (src/lib/orders/piImageKey.ts), for the picture's own bytes.
  for (const item of edit.items) {
    const photo = item.photo
    if (photo?.kind === 'new' && !isCanonicalPiImageKey(photo.storage_path, {
      submissionId, role: 'representative', position: 0,
      sha256: typeof photo.sha256 === 'string' ? photo.sha256 : '',
    })) {
      return fail(400, 'EDIT_INVALID', PHOTO_NOT_THIS_PI)
    }
  }

  // Customization pictures: the same whole-key rule, for this line and this
  // role, each for its own slot and bytes.
  for (const item of edit.items) {
    for (const picture of item.pictures ?? []) {
      if (!picture || !isCanonicalPiImageKey(picture.storage_path, {
        submissionId, itemId: item.id ?? item.key, role: 'customization',
        position: typeof picture.position === 'number' ? picture.position : -1,
        sha256: typeof picture.sha256 === 'string' ? picture.sha256 : '',
      })) {
        return fail(400, 'EDIT_INVALID', PHOTO_NOT_THIS_PI)
      }
    }
  }

  // The PI's Fabric & Finish sheet (20270431000000): when it carries figures,
  // the Fabric cost and Packing cost lines are ITS totals for the quantities
  // this edit proposes — the owner's rule that the two must match (2026-10-29).
  const priced = priceEdit(content, edit, await loadSheetCostsForEdit(service, submissionId, edit, content))
  mark('costs')
  const orderId = typeof row.order_id === 'string' ? row.order_id : null

  if (mode === 'propose') {
    if (!orderId || row.status !== 'approved') {
      return fail(409, 'NOT_APPROVED', 'This PI is not in force on an Order; edit it directly instead.')
    }
    // Asked as the person, of the database: the same rule the drafts table uses.
    const may = await authClient.rpc('can_propose_order_pi_edit', { p_order_id: orderId })
    if (may.error || may.data !== true) {
      return fail(403, 'FORBIDDEN', 'Only the person who owns this PI, or an administrator, may revise it.')
    }
    const { data: current } = await service.from('order_pi_versions')
      .select('id').eq('order_id', orderId).eq('status', 'approved').maybeSingle()
    // Every item number this Order has ever used (20270116000000): an added
    // line never takes a removed product's number.
    const everUsed = await service.rpc('order_item_sequences_ever_used', { p_order_id: orderId })
    if (everUsed.error) {
      console.error('[orders/pi-edits] order_item_sequences_ever_used failed', { code: everUsed.error.code, message: everUsed.error.message })
      return fail(500, 'LOOKUP_FAILED', 'This PI could not be read. Please try again.')
    }
    const retiredSequences = (everUsed.data ?? []) as string[]
    const retired = retiredSequenceProblems(edit, content, retiredSequences)
    if (retired.length > 0) return fail(400, 'SEQUENCE_RETIRED', retired[0].message)
    const proposal = buildEditProposal({
      current: content, state: edit, priced, retiredSequences,
      baseVersionId: (current as { id?: string } | null)?.id ?? null,
      newId: () => crypto.randomUUID(),
      fingerprint: json => sha256Hex(new TextEncoder().encode(json)),
    })
    const diff = diffPi(normalizePi(content), normalizeProposal(proposal))
    if (!editChangesSomething(diff)) {
      return fail(400, 'NO_CHANGES', replacesVersionId
        ? 'With these changes the PI is the same as the one in force, so there is nothing to approve.'
        : 'Nothing has been changed yet.')
    }

    // ADDING TO A WAITING REVISION: something must differ from it too. The
    // database decides again, under the Order's lock, whether it still waits.
    if (replacesVersionId) {
      const waiting = await service.from('order_pi_versions')
        .select('proposal').eq('id', replacesVersionId).eq('order_id', orderId).eq('status', 'pending').eq('source_kind', 'edit').maybeSingle()
      if (waiting.error) {
        console.error('[orders/pi-edits] waiting revision read failed', { code: waiting.error.code, message: waiting.error.message })
        return fail(500, 'LOOKUP_FAILED', 'This PI could not be read. Please try again.')
      }
      const before = (waiting.data as { proposal: StoredProposal | null } | null)?.proposal
      if (!before?.payload) {
        const f = describePiEditFailure({ message: 'ORDER_PI_MERGE_NOT_WAITING' }, 'merge_order_pi_edit_revision')
        return fail(f.status, f.code, f.message)
      }
      if (!editChangesSomething(diffPi(normalizeProposal(before), normalizeProposal(proposal)))) {
        return fail(400, 'NO_CHANGES', 'Nothing has been added yet.')
      }
    }

    // ONLY THE TWO DATES CHANGED (20270122000000). No client document prints
    // them, so this is not a new PI version: amend them in place, AS THE
    // PERSON, through the schedule editor — which re-derives the authority
    // (an active admin, with a reason), moves the Order's dates, records both
    // histories, and supersedes nothing. A new version would have reset
    // production alignment and asked Operations to accept the PI again.
    // Never while adding to a waiting revision: that one would be left open.
    if (!replacesVersionId && isDatesOnlyEdit(diff)) {
      const header = (proposal.payload as { header?: Record<string, unknown> }).header ?? {}
      const fields: Record<string, string | null> = {}
      for (const f of diff.fields) {
        const v = header[f.key]
        fields[f.key] = typeof v === 'string' && v.trim() !== '' ? v : null
      }
      const { error } = await authClient.rpc('update_order_submission_schedule_terms', {
        p_submission_id: submissionId, p_fields: fields, p_expected_version: null, p_reason: reason || null,
      })
      mark('dates')
      if (error) {
        const m = error.message ?? ''
        if (/ORDER_SUBMISSION_NOT_EDITABLE/.test(m)) {
          return fail(403, 'DATES_ADMIN_ONLY',
            'Only an administrator can change the dates of a confirmed Order. No new PI version is needed — ask an administrator to change them.')
        }
        if (/ORDER_SUBMISSION_REASON_REQUIRED/.test(m)) return fail(400, 'REASON_REQUIRED', 'Say why the dates are changing.')
        if (/ORDER_SUBMISSION_DUE_BEFORE_CONFIRMATION/.test(m)) {
          return fail(400, 'DUE_BEFORE_CONFIRMATION', 'The due date cannot be before the order confirmation date.')
        }
        const f = describePiEditFailure(error, 'update_order_submission_schedule_terms')
        return fail(f.status, f.code, f.message)
      }
      return NextResponse.json({ ok: true, mode, dates_amended: true, change_summary: proposal.change_summary })
    }

    // Every picture the version will name: this PI's key, for that very line.
    if (!proposalImagesAreCanonical(proposal.payload, submissionId)) {
      return fail(400, 'EDIT_INVALID', PHOTO_NOT_THIS_PI)
    }

    const args = { p_order_id: orderId, p_actor_id: user.id, p_proposal: proposal, p_reason: reason }
    const { data, error } = replacesVersionId
      ? await service.rpc('merge_order_pi_edit_revision', { ...args, p_replaces_version_id: replacesVersionId })
      : await service.rpc('propose_order_pi_edit_revision', args)
    mark('propose')
    if (error) {
      const f = describePiEditFailure(error, replacesVersionId ? 'merge_order_pi_edit_revision' : 'propose_order_pi_edit_revision')
      return fail(f.status, f.code, f.message)
    }

    // AN APPROVER'S OWN REVISION IS NOT SENT BACK TO THE APPROVERS (owner,
    // 2026-10-27). Someone who holds orders.approve_order has just made the
    // change; asking them to approve their own proposal is a second click with
    // no second opinion. The approval is recorded as theirs, through the same
    // RPC and the same transaction an Approve click uses, so the version is in
    // force at once and Operations is handed it for production. If anything
    // refuses, the version stays pending exactly as before.
    const versionId = (data as { version_id?: string } | null)?.version_id
    if (versionId) {
      const { data: mayApprove } = await service.rpc('user_holds_permission', {
        p_user_id: user.id, p_module_key: 'orders', p_action_key: 'approve_order',
      })
      if (mayApprove === true) {
        const approved = await service.rpc('approve_order_pi_revision', {
          p_version_id: versionId, p_actor_id: user.id, p_payload: proposal.payload,
        })
        if (!approved.error) {
          await tellRevisionApproved(req, submissionId)
          return NextResponse.json({ ok: true, mode, ...(data as object), status: 'approved', auto_approved: true, change_summary: proposal.change_summary })
        }
      }
    }
    return NextResponse.json({ ok: true, mode, ...(data as object), change_summary: proposal.change_summary })
  }

  // ── mode 'apply': a PI that is not yet an Order ──
  if (orderId || row.status === 'approved' || row.status === 'rejected') {
    return fail(409, 'REQUIRES_REVISION', 'This PI is approved and in force. Propose a new version instead.')
  }
  const proposal = buildEditProposal({
    current: content, state: edit, priced, baseVersionId: null, renumber: true,
    newId: () => crypto.randomUUID(),
    fingerprint: json => sha256Hex(new TextEncoder().encode(json)),
  })
  const diff = diffPi(normalizePi(content), normalizeProposal(proposal))
  if (!editChangesSomething(diff)) return fail(400, 'NO_CHANGES', 'Nothing has been changed yet.')

  const token = crypto.randomUUID()
  const lease = await service.rpc('begin_order_submission_processing', {
    p_submission_id: submissionId, p_actor_id: user.id, p_token: token,
  })
  mark('lock')
  if (lease.error) {
    const f = describePiEditFailure(lease.error, 'begin_order_submission_processing')
    return fail(f.status, f.code, f.message)
  }
  try {
    // The parse writer re-derives who the actor is and whether they may edit
    // this PI at this stage (the owner in draft or returned; an active admin
    // with a reason once it is under review) — the rule every workbook
    // replacement already obeys.
    const { error } = await service.rpc('replace_order_submission_parse', {
      p_submission_id: submissionId,
      p_actor_id: user.id,
      p_payload: { ...proposal.payload, processing_token: token, change_reason: reason || null },
    })
    mark('products')
    if (error) {
      const f = describePiEditFailure(error, 'replace_order_submission_parse')
      return fail(f.status, f.code, f.message)
    }
    // The terms the parse writer does not own: same lease, same editor check,
    // through the database (the table itself is never written directly).
    const { error: termsErr } = await service.rpc('apply_order_submission_pi_edit_terms', {
      p_submission_id: submissionId,
      p_actor_id: user.id,
      p_terms: proposal.terms,
      p_processing_token: token,
      p_reason: reason || null,
    })
    mark('terms')
    if (termsErr) {
      console.error('[orders/pi-edits] apply_order_submission_pi_edit_terms failed', { code: termsErr.code, message: termsErr.message })
      return fail(500, 'TERMS_NOT_SAVED',
        'The products and details were saved, but the terms could not be. Open Edit PI again and save the terms.')
    }
  } finally {
    await service.rpc('finish_order_submission_processing', { p_submission_id: submissionId, p_token: token })
    mark('unlock')
  }
  return NextResponse.json({ ok: true, mode, change_summary: proposal.change_summary })
}
