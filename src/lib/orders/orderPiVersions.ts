// The PI versions of one Confirmed Order, as something a person can read.
//
// WHAT THIS MODULE IS ABOUT
// -------------------------
// A Confirmed Order may receive another PI later. The rows come from
// public.order_pi_versions (20261119000000): V1 is the document the Order was
// approved from; every later row is a REVISION that never overwrites the current
// one. This module turns those rows into the three things the Order screen
// draws — the current version, the pending revision if there is one, and the
// history — and owns the words, the validation and the failure sentences of the
// propose / approve / reject controls.
//
// WHAT IT IS NOT. Not authorization and not a parser. propose_order_pi_revision,
// reject_order_pi_revision and the approve route re-derive who may do what under
// row locks; the revised workbook is parsed on the server by the same route that
// saves a draft. Nothing here decides which version is current — the database's
// partial unique index does — this only draws what it finds.

import { workbookObjectPath } from './saveDraftFlow'

// ── The persisted row ─────────────────────────────────────────────────────────

// 'admin_approved' (20270113000000): an admin approved the revision and its parse
// is staged; it is NOT in force until the operations reviewer accepts it.
export type PiVersionStatus = 'pending' | 'admin_approved' | 'approved' | 'rejected' | 'superseded'

export type PersistedPiVersion = {
  id: string
  order_id: string
  submission_id: string
  version_number: number
  status: string
  workbook_path: string | null
  workbook_name: string | null
  uploaded_by: string | null
  uploaded_at: string
  revision_reason: string | null
  decided_by: string | null
  decided_at: string | null
  decision_reason: string | null
  superseded_at: string | null
  operations_reviewer?: string | null
  operations_decided_by?: string | null
  operations_decided_at?: string | null
  operations_reason?: string | null
  /** 'workbook' | 'edit' (20270115000000). Optional: older reads omit it. */
  source_kind?: string | null
}

/** Named, never `*`. The hash and the successor link are not read: the screen
 *  shows a file, a reason and a decision, and nothing that is only a key. */
export const ORDER_PI_VERSION_COLUMNS = [
  'id', 'order_id', 'submission_id', 'version_number', 'status',
  'workbook_path', 'workbook_name',
  'uploaded_by', 'uploaded_at', 'revision_reason',
  'decided_by', 'decided_at', 'decision_reason', 'superseded_at',
  'operations_reviewer', 'operations_decided_by', 'operations_decided_at', 'operations_reason',
  // How the version was proposed (20270115000000): an edit carries no file of
  // its own, and must never be offered the original workbook as if it were.
  'source_kind',
].join(', ')

// ── Words ─────────────────────────────────────────────────────────────────────

export const PI_HISTORY_TITLE = 'PI History'
export const PI_HISTORY_CURRENT_HEADING = 'Current'
export const PI_HISTORY_PENDING_HEADING = 'Pending revision'
export const PI_HISTORY_PAST_HEADING = 'History'
export const PI_HISTORY_EMPTY = 'No PI versions are recorded for this Order.'

export const PI_VERSION_STATUS_LABEL: Record<PiVersionStatus, string> = {
  pending:    'Pending approval',
  admin_approved: 'Approved by Admin — awaiting Operations',
  approved:   'Approved',
  rejected:   'Rejected',
  superseded: 'Superseded',
}

/**
 * The version a waiting revision's changes went into, when Sales added to it
 * instead of having it decided. merge_order_pi_edit_revision() (20271088000000)
 * and withdraw_order_pi_revision() (20271089000000) write exactly this decision
 * reason on the version they close.
 */
export function mergedIntoVersion(v: { status: string; decision_reason: string | null }): number | null {
  const m = v.status === 'rejected' ? /^Merged into PI V(\d+)$/.exec(v.decision_reason ?? '') : null
  return m ? Number(m[1]) : null
}
export const MERGED_LABEL = (into: number) => `Merged into V${into}`

export type PiVersionTone = 'green' | 'amber' | 'red' | 'neutral'

export const PI_VERSION_STATUS_TONE: Record<PiVersionStatus, PiVersionTone> = {
  pending:    'amber',
  admin_approved: 'amber',
  approved:   'green',
  rejected:   'red',
  superseded: 'neutral',
}

export const UPLOAD_REVISION_BUTTON_LABEL = 'Upload revised PI'
export const UPLOAD_REVISION_DIALOG_TITLE = 'Upload revised PI'
export const UPLOAD_REVISION_CONFIRM_LABEL = 'Propose revision'
/** The one door to a revision decision: it opens the current PI beside the revised one. */
export const REVIEW_PI_CHANGES_LABEL = 'Review changes'
export const APPROVE_REVISION_BUTTON_LABEL = 'Approve revision'
export const REJECT_REVISION_BUTTON_LABEL = 'Reject revision'
export const REJECT_REVISION_DIALOG_TITLE = 'Reject revised PI'
export const REVISION_REASON_LABEL = 'Why is a revised PI needed? *'
export const REVISION_REASON_PLACEHOLDER = 'e.g. client changed the quantity on line 3'
export const REVISION_DECISION_REASON_LABEL = 'Why the revised PI is refused *'
export const REVISION_FILE_LABEL = 'Revised PI workbook (.xlsx) *'
export const OPEN_VERSION_LABEL = 'Open'

/**
 * What the upload dialog says the revision will and will not do.
 *
 * The second sentence is the whole reason the dialog exists rather than a bare
 * file picker: the current PI is what the Order runs on, and a person uploading
 * a new one must know nothing changes until an administrator approves it.
 */
export const UPLOAD_REVISION_NOTE =
  'The current approved PI stays in force. The revised PI is recorded as a pending version and changes nothing on this Order until an administrator approves it.'
export const APPROVE_REVISION_NOTE =
  'Approving puts the revised PI in force now. If its client, dates or values differ from the Order, the Order is amended to them in the same step, recorded with the old and new values. The operations reviewer is then sent it for review; their decision aligns the Order for production and does not hold the revision back.'

export const REVISION_REASON_MAX_LENGTH = 500
export const REVISION_DECISION_REASON_MAX_LENGTH = 1000

export const REVISION_REASON_REQUIRED = 'Say why a revised PI is being proposed.'
export const REVISION_REASON_TOO_LONG =
  `A reason may be at most ${REVISION_REASON_MAX_LENGTH} characters.`
export const REVISION_DECISION_REASON_REQUIRED = 'A reason is required to reject the revised PI.'
export const REVISION_DECISION_REASON_TOO_LONG =
  `A reason may be at most ${REVISION_DECISION_REASON_MAX_LENGTH} characters.`
export const REVISION_FILE_REQUIRED = 'Choose the revised PI workbook.'
export const REVISION_FILE_NOT_XLSX = 'The revised PI must be an .xlsx workbook.'

/** `PI V3`, said once so every surface numbers a version the same way. */
export function piVersionLabel(versionNumber: number): string {
  return `PI V${versionNumber}`
}

// ── The view ──────────────────────────────────────────────────────────────────

export type PiVersionView = {
  id: string
  versionNumber: number
  label: string
  status: PiVersionStatus
  statusLabel: string
  tone: PiVersionTone
  /** The storage key, for the signer. Null when the file is not recorded, and
   *  for a version EDITED IN THE APP — its workbook_path names the original
   *  upload, which is not this version and is never shown as if it were. */
  workbookPath: string | null
  workbookName: string | null
  /** Proposed in the app with Edit PI rather than as a new workbook. */
  editedInApp: boolean
  uploadedBy: string
  uploadedAt: string
  revisionReason: string | null
  /**
   * WHEN THE DECISION WAS TAKEN, on its own and already formatted.
   *
   * decisionLine below says who AND when in one sentence, which reads well in a
   * list and is useless to a card that wants the date in its own field. This is
   * the same `decided_at`, through the same formatter, so the two can never
   * print different moments. Null while a version is still pending.
   */
  decidedAt: string | null
  /** "Approved by X · date" / "Rejected by X · date", or null while pending. */
  decisionLine: string | null
  decisionReason: string | null
  /** Who took the admin decision, by id (null while pending). */
  decidedById: string | null
  /** The operations reviewer a revision awaits (admin_approved), by id. */
  operationsReviewerId: string | null
  /** Their name, or null when nobody is assigned. */
  operationsReviewer: string | null
  /** "Accepted by Operations — X · date" / "Rejected by Operations — X · date". */
  operationsLine: string | null
  operationsReason: string | null
}

export type PiVersionHistory = {
  /** The one approved version, or null for an Order with no recorded PI. */
  current: PiVersionView | null
  /** The one open revision, or null. */
  pending: PiVersionView | null
  /** Everything else, newest first: superseded and rejected versions. */
  history: PiVersionView[]
}

export const UNKNOWN_ACTOR = 'Unknown user'

function asStatus(value: string): PiVersionStatus | null {
  return value === 'pending' || value === 'admin_approved' || value === 'approved' || value === 'rejected' || value === 'superseded'
    ? value
    : null
}

/**
 * The history, from the rows.
 *
 * ONE CURRENT AND ONE PENDING AT MOST, by the database's own indexes; if a read
 * ever returned two of either, the newest by version number wins here and the
 * other is listed — never silently dropped — so a defect would be visible rather
 * than hidden. A row whose status this build does not know is dropped, for the
 * same reason the activity trail drops an unknown action.
 */
export function describePiVersionHistory(
  rows: readonly PersistedPiVersion[],
  namesById: ReadonlyMap<string, string>,
  formatWhen: (iso: string | null) => string,
): PiVersionHistory {
  const name = (id: string | null): string => {
    const n = id ? namesById.get(id) : undefined
    return n && n.trim() !== '' ? n.trim() : UNKNOWN_ACTOR
  }

  const views = rows
    .map(row => {
      const status = asStatus(row.status)
      if (status === null) return null
      const merged = mergedIntoVersion(row)
      const decisionVerb =
        merged !== null ? MERGED_LABEL(merged)
        : status === 'admin_approved' ? 'Admin-approved'
        : status === 'approved' || status === 'superseded' ? 'Approved'
        : status === 'rejected' ? 'Rejected'
        : null
      const view: PiVersionView = {
        id: row.id,
        versionNumber: row.version_number,
        label: piVersionLabel(row.version_number),
        status,
        statusLabel: merged !== null ? MERGED_LABEL(merged) : PI_VERSION_STATUS_LABEL[status],
        tone: merged !== null ? 'neutral' : PI_VERSION_STATUS_TONE[status],
        workbookPath: row.source_kind === 'edit' ? null
          : row.workbook_path && row.workbook_path.trim() !== '' ? row.workbook_path : null,
        workbookName: row.source_kind === 'edit' ? null
          : row.workbook_name && row.workbook_name.trim() !== '' ? row.workbook_name : null,
        editedInApp: row.source_kind === 'edit',
        uploadedBy: name(row.uploaded_by),
        uploadedAt: formatWhen(row.uploaded_at),
        revisionReason: row.revision_reason && row.revision_reason.trim() !== '' ? row.revision_reason.trim() : null,
        decidedAt: row.decided_at ? formatWhen(row.decided_at) : null,
        decisionLine: decisionVerb && row.decided_at
          ? `${decisionVerb} by ${name(row.decided_by)} · ${formatWhen(row.decided_at)}`
          : null,
        decisionReason: row.decision_reason && row.decision_reason.trim() !== '' ? row.decision_reason.trim() : null,
        decidedById: row.decided_by ?? null,
        operationsReviewerId: row.operations_reviewer ?? null,
        operationsReviewer: row.operations_reviewer ? name(row.operations_reviewer) : null,
        operationsLine: row.operations_decided_at
          ? `${status === 'rejected' ? 'Rejected' : 'Accepted'} by Operations — ${name(row.operations_decided_by ?? null)} · ${formatWhen(row.operations_decided_at)}`
          : null,
        operationsReason: row.operations_reason && row.operations_reason.trim() !== '' ? row.operations_reason.trim() : null,
      }
      return view
    })
    .filter((v): v is PiVersionView => v !== null)
    .sort((a, b) => b.versionNumber - a.versionNumber)

  const current = views.find(v => v.status === 'approved') ?? null
  // THE OPEN REVISION: pending an admin, or approved by one and awaiting
  // operations. Either way it is a PROPOSAL — never the current PI.
  const pending = views.find(v => v.status === 'pending' || v.status === 'admin_approved') ?? null
  const history = views.filter(v => v !== current && v !== pending)

  return { current, pending, history }
}

/** Every user id a set of version rows refers to — one users read, not one per row. */
export function versionActorIds(rows: readonly PersistedPiVersion[]): string[] {
  const ids = new Set<string>()
  for (const row of rows) {
    if (row.uploaded_by) ids.add(row.uploaded_by)
    if (row.decided_by) ids.add(row.decided_by)
    if (row.operations_reviewer) ids.add(row.operations_reviewer)
    if (row.operations_decided_by) ids.add(row.operations_decided_by)
  }
  return [...ids]
}

// ── Who is offered what ───────────────────────────────────────────────────────
//
// THE BROWSER-SIDE HALF. propose_order_pi_revision() and the approve/reject
// doors re-derive all of it under row locks; this decides only whether a control
// is drawn. A hidden control is a courtesy.

export type PiRevisionActor = {
  /** The SIGNED-IN user, never a View As target. */
  viewerId: string | null
  isAdmin: boolean
  /** orders.create, as deriveOrdersCapabilities resolved it. */
  canCreate: boolean
}

export type PiRevisionTarget = {
  orderStatus: string
  /** The source PI's owners. */
  createdBy: string | null
  submittedBy: string | null
  /** Whether the Order has a recorded PI at all. */
  hasCurrentVersion: boolean
  hasPendingRevision: boolean
}

/** Upload revised PI: the PI's owner or an admin, with orders.create, on a live
 *  Order with a PI and no open revision. */
export function canProposePiRevision(actor: PiRevisionActor, target: PiRevisionTarget): boolean {
  if (!target.hasCurrentVersion || target.hasPendingRevision) return false
  if (target.orderStatus === 'cancelled') return false
  if (!actor.viewerId) return false
  const owns = target.createdBy === actor.viewerId || target.submittedBy === actor.viewerId
  if (!(actor.isAdmin || owns)) return false
  return actor.isAdmin || actor.canCreate
}

/** Approve / reject a revision: an ACTIVE ADMIN, matching the deployed rule for
 *  moving a submitted PI's figures (20261003000000 §1). */
export function canDecidePiRevision(actor: Pick<PiRevisionActor, 'isAdmin'>): boolean {
  return actor.isAdmin
}

// ── Validation ────────────────────────────────────────────────────────────────

export type ReasonValidation =
  | { ok: true; reason: string }
  | { ok: false; message: string }

export function validateRevisionReason(value: string | null | undefined): ReasonValidation {
  const reason = (value ?? '').trim()
  if (reason === '') return { ok: false, message: REVISION_REASON_REQUIRED }
  if (reason.length > REVISION_REASON_MAX_LENGTH) return { ok: false, message: REVISION_REASON_TOO_LONG }
  return { ok: true, reason }
}

export function validateRevisionDecisionReason(value: string | null | undefined): ReasonValidation {
  const reason = (value ?? '').trim()
  if (reason === '') return { ok: false, message: REVISION_DECISION_REASON_REQUIRED }
  if (reason.length > REVISION_DECISION_REASON_MAX_LENGTH) {
    return { ok: false, message: REVISION_DECISION_REASON_TOO_LONG }
  }
  return { ok: true, reason }
}

/** The file, checked by name only: the server re-checks the bytes it holds. */
export function validateRevisionFile(file: { name: string; size: number } | null): string | null {
  if (!file) return REVISION_FILE_REQUIRED
  if (!/\.xlsx$/i.test(file.name)) return REVISION_FILE_NOT_XLSX
  return null
}

/**
 * Where a revised workbook is stored: THIS submission's own original/ folder,
 * under an opaque id, exactly where every workbook goes — so every parser path,
 * the storage policy and the approval RPC recognise it as a workbook of this PI.
 */
export function revisionWorkbookPath(submissionId: string, objectId: string): string {
  return workbookObjectPath(submissionId, objectId)
}

// ── Failures ──────────────────────────────────────────────────────────────────

const REVISION_FAILURES: readonly { marker: string; message: string }[] = [
  { marker: 'ORDER_PI_REVISION_PENDING',
    message: 'A revised PI is already waiting for a decision on this Order.' },
  { marker: 'ORDER_PI_REVISION_SAME_FILE',
    message: 'That workbook is already a version of this Order’s PI. Upload a different file.' },
  { marker: 'ORDER_PI_REVISION_ORDER_CLOSED',
    message: 'This Order is cancelled and cannot take a revised PI.' },
  { marker: 'ORDER_PI_REVISION_NOT_OWNER',
    message: 'Only the person who owns this PI, or an administrator, can propose a revision.' },
  { marker: 'ORDER_PI_REVISION_NOT_PENDING',
    message: 'This revision has already been decided. Refresh to see its current state.' },
  { marker: 'ORDER_PI_REVISION_STALE',
    message: 'A newer PI has been approved since this revision was proposed. Refresh to see its current state.' },
  { marker: 'ORDER_PI_REVISION_FILE_MISMATCH',
    message: 'The stored file does not match this revision. Upload it again.' },
  // Approval in force (20270116000000) and Edit PI (20270115000000).
  { marker: 'ORDER_PI_REVISION_NO_GRAND_TOTAL',
    message: 'This revised PI has no readable Grand Total, so the Order’s value cannot be set from it. Correct the PI and try again.' },
  { marker: 'ORDER_CLOSED',
    message: 'This Order is dispatched or cancelled; its value can no longer change, so this revision cannot be approved.' },
  { marker: 'SEQUENCE_RETIRED',
    message: 'An item number in this revision belonged to a removed product on this Order. Give that line a new number.' },
  { marker: 'ORDER_PI_REVISION_LINES_NEED_REVIEW',
    message: 'Some lines cannot be matched to the products in force by item number. Match each to the product it continues, or mark it new.' },
  { marker: 'ORDER_PI_REVISION_LINE_MAP_INVALID',
    message: 'The line matching is not valid: each line may continue one product that is in force. Review the matches and try again.' },
  { marker: 'ORDER_PI_REVISION_NO_REVIEWER',
    message: 'No operations reviewer is assigned. An administrator must assign one in Control Center first.' },
  { marker: 'ORDER_PI_REVISION_CLIENT_UPDATE_REQUIRED',
    message: 'This page is out of date. Reload it and approve the revision again.' },
  { marker: 'ORDER_PI_REVISION_INVALID',
    message: 'The PI behind this Order is not in a state that can be revised. Refresh to see its current state.' },
  { marker: 'ORDER_PI_EDIT_STALE',
    message: 'The PI changed while this edit was being made. Reload and edit again.' },
  { marker: 'ORDER_PI_EDIT_INVALID',
    message: 'This edit could not be recorded as it is. Reload the PI and make the change again.' },
  { marker: 'ORDER_PI_REVISION_REASON_REQUIRED', message: REVISION_REASON_REQUIRED },
  { marker: 'ORDER_PI_REVISION_DECISION_REASON_REQUIRED', message: REVISION_DECISION_REASON_REQUIRED },
  { marker: 'ORDER_PI_REVISION_REASON_TOO_LONG', message: REVISION_REASON_TOO_LONG },
  { marker: 'ORDER_SUBMISSION_WORKBOOK_NOT_STORED',
    message: 'The revised PI could not be found in storage. Upload it again.' },
  { marker: 'ORDER_SUBMISSION_BAD_WORKBOOK_PATH',
    message: 'The revised PI could not be located for this Order. Upload it again.' },
  { marker: 'BLOCKING_ISSUES',
    message: 'The revised PI has issues that must be fixed in the workbook before it can be approved.' },
  { marker: 'PARSE_FAILED',
    message: 'The revised PI could not be read. Check the file and try again.' },
  { marker: 'PROCESSING_BUSY',
    message: 'This PI is already being processed. Please try again shortly.' },
  { marker: 'ORDER_SUBMISSION_REVISED_PI',
    message: 'The revised PI does not carry this Order’s number. Correct the workbook and upload it again.' },
  { marker: 'do not have permission', message: 'You do not have permission to do this.' },
  { marker: 'Authentication required', message: 'Your session has expired. Sign in again and try once more.' },
]

export const REVISION_FALLBACK: Record<'propose' | 'approve' | 'reject', string> = {
  propose: 'The revised PI could not be recorded just now. Try again in a moment.',
  approve: 'The revised PI could not be approved just now. Nothing on this Order was changed.',
  reject: 'The revised PI could not be rejected just now. Try again in a moment.',
}

/** A failed revision action, in the words the screen shows. The raw message is
 *  never rendered; only which marker it contains is read. */
export function describePiRevisionFailure(
  error: unknown,
  action: 'propose' | 'approve' | 'reject',
): string {
  const raw = typeof error === 'string'
    ? error
    : String((error as { message?: unknown; error?: unknown } | null)?.message
        ?? (error as { error?: unknown } | null)?.error ?? '')
  const known = REVISION_FAILURES.find(entry => raw.includes(entry.marker))
  return known ? known.message : REVISION_FALLBACK[action]
}

// ── The operations decision on a revised PI (20270113000000) ─────────────────
//
// An admin's approval STAGES a revision ('admin_approved'); the assigned
// operations reviewer compares it with the PI in force and accepts or rejects
// it. Only acceptance puts it in force. These words and rules draw that; the
// database (decide_order_pi_revision_operations) re-derives all of it.

/** One commercial difference between a staged revision and the Order. */
export type RevisionBlockingDifference = {
  field: 'client_name' | 'confirm_date' | 'due_date' | 'total_value' | 'total_product_value'
  label: string
  order_value: string | number | null
  pi_value: string | number | null
}

type LineFigures = { name: string | null; qty: number | null; rate: number | null; total: number | null }

export type RevisionDifferences = {
  staged: boolean
  blocking: RevisionBlockingDifference[]
  lines: {
    added: (LineFigures & { seq: string })[]
    removed: (LineFigures & { seq: string })[]
    changed: { seq: string; name: string | null; from: LineFigures; to: LineFigures }[]
  }
  billing_percentage: { order: number | string | null; pi: number | string | null }
  applied: boolean
}

export const REVIEW_REVISION_LABEL = (versionNumber: number) => `Review ${piVersionLabel(versionNumber)} — Accept or Reject`
export const ACCEPT_REVISION_LABEL = (versionNumber: number) => `Accept ${piVersionLabel(versionNumber)}`
export const REJECT_REVISION_OPS_LABEL = 'Reject'
export const PROPOSED_REVISION_TITLE = (versionNumber: number) => `Proposed ${piVersionLabel(versionNumber)} — not in force yet`
export const ACCEPT_REVISION_NOTE =
  'Accepting puts the proposed PI in force: its product lines and pictures replace the current ones (which are kept in history), product codes are issued for new lines, the current confirmed documents are retired so the next ones are generated from it, and production is aligned against it.'
export const AMENDMENT_REQUIRED_NOTE =
  'The proposed PI changes this Order’s commercial data. It cannot be accepted until the Order is amended to these values: use Request a Change on this Order (an admin approves it), then accept.'
export const REJECT_REVISION_OPS_NOTE =
  'Rejecting keeps the current PI in force and changes nothing on this Order. Sales and the approving admin see your reason.'

export const REAPPROVE_REVISION_LABEL = (versionNumber: number) => `Re-approve ${piVersionLabel(versionNumber)}`
export const REAPPROVE_REVISION_CONFIRM = 'Confirm re-approval'
export const REAPPROVE_REVISION_NOTE = (versionNumber: number) =>
  `The administrator who approved ${piVersionLabel(versionNumber)} is no longer active, so Operations cannot accept it. Re-approving records your approval of the same file; nothing in force changes until Operations accepts it.`

/** Who holds a revision now, in words — for the Main PI section and queues. */
export function revisionStage(v: PiVersionView, approverInactive = false): { owner: string; next: string } | null {
  if (v.status === 'pending') return { owner: 'Admin', next: 'Admin to approve or reject' }
  if (v.status === 'admin_approved' && approverInactive) {
    return {
      owner: 'Admin — the approving administrator is no longer active',
      next: 'An active admin to re-approve it, or Operations to reject it',
    }
  }
  if (v.status === 'admin_approved') {
    return {
      owner: v.operationsReviewer ? `Operations — ${v.operationsReviewer}` : 'Operations — no reviewer assigned',
      next: 'Operations to accept or reject',
    }
  }
  return null
}

/** The reviewer's control: drawn for the ONE person the revision is addressed to. */
export function canDecideRevisionOperations(v: PiVersionView | null, viewerId: string | null, viewingAs: boolean): boolean {
  return !!v && !viewingAs && !!viewerId && v.status === 'admin_approved' && v.operationsReviewerId === viewerId
}

/**
 * The recovery control (20270113000000 §6b): an active admin, not under View
 * As, on a revision awaiting operations whose approving admin is no longer
 * active. reapprove_order_pi_revision() re-derives every part of it.
 */
export function canReapproveRevision(v: PiVersionView | null, input: {
  isAdmin: boolean
  viewingAs: boolean
  inactiveUserIds: ReadonlySet<string>
}): boolean {
  return !!v && input.isAdmin && !input.viewingAs && v.status === 'admin_approved'
    && !!v.decidedById && input.inactiveUserIds.has(v.decidedById)
}

/** A database refusal, as a sentence (the text after the marker when there is one). */
export function describeRevisionOperationsFailure(error: { message?: string | null } | null | undefined): string {
  const raw = error?.message ?? ''
  const coded = raw.match(/ORDER_PI_REVISION_[A-Z_]+: ([\s\S]*)$/)
  if (coded) return coded[1].charAt(0).toUpperCase() + coded[1].slice(1)
  if (raw.startsWith('Only ') || raw.startsWith('You do not')) return raw
  if (/order_pi_versions_one_pending_per_order/.test(raw)) {
    return 'A revised PI for this Order is already open (awaiting Admin or Operations). Wait for its decision first.'
  }
  return 'That did not go through. Refresh and try again.'
}

// ── Revised PIs in the "Needs your action" queue ────────────────────────────

export type RevisionQueueRow = {
  id: string
  orderId: string
  orderNumber: string
  versionNumber: number
  status: 'pending' | 'admin_approved'
  uploadedBy: string | null
  uploadedAt: string
  operationsReviewer: string | null
}

/**
 * Admin: revisions pending the admin decision. Operations: revisions an admin
 * approved that are addressed to THIS reviewer. Sales: their own open
 * revisions, separately, as awaiting somebody else. Nothing under View As.
 */
export function splitRevisionQueue(
  rows: readonly RevisionQueueRow[],
  viewer: { viewerId: string | null; isAdmin: boolean; viewingAs: boolean },
): { needsYou: RevisionQueueRow[]; waitingOnOthers: RevisionQueueRow[] } {
  const needsYou: RevisionQueueRow[] = []
  const waitingOnOthers: RevisionQueueRow[] = []
  if (!viewer.viewerId || viewer.viewingAs) return { needsYou, waitingOnOthers }
  for (const r of rows) {
    if (r.status === 'pending' && viewer.isAdmin) needsYou.push(r)
    else if (r.status === 'admin_approved' && r.operationsReviewer === viewer.viewerId) needsYou.push(r)
    else if (r.uploadedBy === viewer.viewerId) waitingOnOthers.push(r)
  }
  return { needsYou, waitingOnOthers }
}
