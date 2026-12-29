'use client'

// THE THREE DIALOGS 20261119000000 ADDS TO THE CONFIRMED ORDER.
//
//   ProposeRevisionModal      a revised PI workbook and the reason for it
//   RejectRevisionModal       an admin's reason for refusing one
//   ProductionAlignmentModal  the Head of Manufacturing aligning the Order
//
// EVERY ONE OF THEM IS A FUNCTION OF ITS PROPS. Nothing here uploads, calls an
// RPC or decides authority: the page owns the writes, and the database decides
// again under a row lock whatever the page sent. These draw the question, hold
// the typed answer through a failed attempt, and hand it up validated.
//
// Built on the same OrderModal primitives the amendment dialogs use, so the
// four dialogs on this screen cannot look like four products.

import { useRef, useState } from 'react'
import { colors } from '@/lib/tokens'
import {
  OrderModal, OrderField, OrderModalActions, OrderModalError, OrderModalNotice,
} from '@/components/orders/OrderModal'
import {
  WITHDRAW_COMMENT_LABEL, WITHDRAW_COMMENT_MAX_LENGTH, WITHDRAW_REQUEST_LABEL, WITHDRAW_TO_SALES_LABEL,
  withdrawDialogTitle, withdrawNote, type WithdrawMode,
} from '@/lib/orders/piRevisionWithdraw'
import {
  APPROVE_REVISION_NOTE,
  REJECT_REVISION_DIALOG_TITLE,
  REVISION_DECISION_REASON_LABEL,
  REVISION_DECISION_REASON_MAX_LENGTH,
  REVISION_FILE_LABEL,
  REVISION_REASON_LABEL,
  REVISION_REASON_MAX_LENGTH,
  REVISION_REASON_PLACEHOLDER,
  UPLOAD_REVISION_CONFIRM_LABEL,
  UPLOAD_REVISION_DIALOG_TITLE,
  UPLOAD_REVISION_NOTE,
  REJECT_REVISION_BUTTON_LABEL,
  APPROVE_REVISION_BUTTON_LABEL,
  piVersionLabel,
  validateRevisionDecisionReason,
  validateRevisionFile,
  validateRevisionReason,
} from '@/lib/orders/orderPiVersions'
import {
  ALIGN_PRODUCTION_BUTTON_LABEL,
  ALIGN_PRODUCTION_CONFIRM,
  ALIGN_PRODUCTION_DIALOG_TITLE,
  ALIGN_PRODUCTION_NOTE_LABEL,
  ALIGN_PRODUCTION_NOTE_MAX_LENGTH,
  ALIGN_PRODUCTION_NOTE_PLACEHOLDER,
  UNALIGN_PRODUCTION_BUTTON_LABEL,
  UNALIGN_PRODUCTION_DIALOG_TITLE,
  validateAlignmentNote,
} from '@/lib/orders/productionAlignment'
import {
  ACCEPT_CONFIRM,
  ACCEPT_DIALOG_TITLE,
  ACCEPT_FOR_PRODUCTION_LABEL,
  ACCEPT_NOTE_LABEL,
  CANNOT_ACCEPT_CONFIRM,
  CANNOT_ACCEPT_DIALOG_TITLE,
  CANNOT_ACCEPT_LABEL,
  CANNOT_ACCEPT_REASON_LABEL,
  CANNOT_ACCEPT_REASON_PLACEHOLDER,
  OPERATIONS_HANDOFF_REASON_MAX_LENGTH,
  REALIGN_CHECK_LABEL,
  REALIGN_CHECK_REQUIRED,
  REALIGN_CONFIRM,
  REALIGN_DIALOG_TITLE,
  RECOVER_CONFIRM,
  RECOVER_DIALOG_TITLE,
  RECOVER_REASON_LABEL,
  RECOVER_SAVE_LABEL,
  validateRecoveryReason,
  WITHDRAW_ACCEPTANCE_LABEL,
  WITHDRAW_CONFIRM,
  WITHDRAW_DIALOG_TITLE,
  validateHandoffDecision,
  validateHandoffResponse,
  SEND_BACK_COMMENT_LABEL,
  SEND_BACK_COMMENT_PLACEHOLDER,
  SEND_BACK_CONFIRM_LABEL,
  SEND_BACK_DIALOG_TITLE,
  SEND_BACK_NOTE,
  validateSendBackComment,
  RESPOND_CONFIRM_LABEL,
  RESPOND_DIALOG_TITLE,
  RESPOND_NOTE,
  RESPOND_REMARKS_LABEL,
  RESPOND_REMARKS_PLACEHOLDER,
  FORWARD_CONFIRM_LABEL,
  FORWARD_DIALOG_TITLE,
  FORWARD_NOTE,
  FORWARD_NOTE_LABEL,
  FORWARD_NOTE_OPTIONAL_LABEL,
  FORWARD_NOTE_PLACEHOLDER,
  FORWARD_REPLY_DIALOG_TITLE,
  FORWARD_REPLY_NOTE,
  validateForwardNote,
  type OperationsHandoffStatus,
} from '@/lib/orders/operationsHandoff'
import { composeLineRemarks, RESPOND_GENERAL_LABEL, RESPOND_LINE_PLACEHOLDER } from '@/lib/orders/lineFlags'

const TEXTAREA: React.CSSProperties = {
  padding: '8px 10px', borderRadius: '8px',
  border: `1px solid ${colors.border}`, background: colors.base, color: colors.primary,
  fontSize: '13px', width: '100%', boxSizing: 'border-box', outline: 'none',
  minHeight: '64px', resize: 'vertical', fontFamily: 'inherit',
}

// ── Upload revised PI ─────────────────────────────────────────────────────────

export function ProposeRevisionModal({
  orderNumber, nextVersion, saving, failure, onClose, onConfirm,
}: {
  orderNumber: string
  /** The number the revision will take, for the heading — informative only. */
  nextVersion: number
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (file: File, reason: string) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const fileError = validateRevisionFile(file)
  const reasonCheck = validateRevisionReason(reason)
  const ready = fileError === null && reasonCheck.ok

  return (
    <OrderModal
      title={UPLOAD_REVISION_DIALOG_TITLE}
      subtitle={`Order ${orderNumber} · ${piVersionLabel(nextVersion)}`}
      onClose={onClose}
    >
      <OrderModalNotice>{UPLOAD_REVISION_NOTE}</OrderModalNotice>

      <OrderField label={REVISION_FILE_LABEL} error={touched && fileError ? fileError : undefined}>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={saving}
          onChange={e => { setFile(e.target.files?.[0] ?? null); setTouched(true) }}
          style={{ fontSize: '13px' }}
        />
      </OrderField>

      <OrderField
        label={REVISION_REASON_LABEL}
        error={touched && !reasonCheck.ok ? reasonCheck.message : undefined}
        hint={`${REVISION_REASON_MAX_LENGTH - reason.trim().length} characters left`}
      >
        <textarea
          value={reason}
          onChange={e => { setReason(e.target.value); setTouched(true) }}
          placeholder={REVISION_REASON_PLACEHOLDER}
          maxLength={REVISION_REASON_MAX_LENGTH}
          disabled={saving}
          rows={3}
          style={TEXTAREA}
        />
      </OrderField>

      {failure && <OrderModalError message={failure} />}

      <OrderModalActions
        onClose={onClose}
        onSave={() => {
          setTouched(true)
          if (!ready || !file || !reasonCheck.ok || saving) return
          onConfirm(file, reasonCheck.reason)
        }}
        saving={saving}
        disabled={!ready}
        saveLabel={UPLOAD_REVISION_CONFIRM_LABEL}
      />
    </OrderModal>
  )
}

// ── Approve revised PI ────────────────────────────────────────────────────────

export function ApproveRevisionModal({
  orderNumber, versionNumber, saving, failure, onClose, onConfirm,
}: {
  orderNumber: string
  versionNumber: number
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <OrderModal
      title={APPROVE_REVISION_BUTTON_LABEL}
      subtitle={`Order ${orderNumber} · ${piVersionLabel(versionNumber)}`}
      onClose={onClose}
    >
      <OrderModalNotice tone="warning">{APPROVE_REVISION_NOTE}</OrderModalNotice>
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => { if (!saving) onConfirm() }}
        saving={saving}
        saveLabel={APPROVE_REVISION_BUTTON_LABEL}
      />
    </OrderModal>
  )
}

// ── Reject revised PI ─────────────────────────────────────────────────────────

export function RejectRevisionModal({
  orderNumber, versionNumber, saving, failure, onClose, onConfirm,
}: {
  orderNumber: string
  versionNumber: number
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const check = validateRevisionDecisionReason(reason)

  return (
    <OrderModal
      title={REJECT_REVISION_DIALOG_TITLE}
      subtitle={`Order ${orderNumber} · ${piVersionLabel(versionNumber)}`}
      onClose={onClose}
    >
      <OrderModalNotice>
        The current approved PI stays in force. The rejected revision is kept, with this reason, and the person who proposed it is told.
      </OrderModalNotice>
      <OrderField
        label={REVISION_DECISION_REASON_LABEL}
        error={touched && !check.ok ? check.message : undefined}
      >
        <textarea
          value={reason}
          onChange={e => { setReason(e.target.value); setTouched(true) }}
          maxLength={REVISION_DECISION_REASON_MAX_LENGTH}
          disabled={saving}
          rows={3}
          style={TEXTAREA}
        />
      </OrderField>
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => {
          setTouched(true)
          if (!check.ok || saving) return
          onConfirm(check.reason)
        }}
        saving={saving}
        disabled={!check.ok}
        destructive
        saveLabel={REJECT_REVISION_BUTTON_LABEL}
      />
    </OrderModal>
  )
}

// ── Production alignment ──────────────────────────────────────────────────────

export function ProductionAlignmentModal({
  orderNumber, aligning, saving, failure, onClose, onConfirm,
}: {
  orderNumber: string
  /** True to align, false to take the alignment back. */
  aligning: boolean
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (note: string | null) => void
}) {
  const [note, setNote] = useState('')
  const check = validateAlignmentNote(note)

  return (
    <OrderModal
      title={aligning ? ALIGN_PRODUCTION_DIALOG_TITLE : UNALIGN_PRODUCTION_DIALOG_TITLE}
      subtitle={`Order ${orderNumber}`}
      onClose={onClose}
    >
      <OrderModalNotice tone={aligning ? 'info' : 'warning'}>
        {aligning
          ? ALIGN_PRODUCTION_CONFIRM
          : 'This takes the Order back to Not Aligned. It changes nothing else about the Order and is recorded on its history.'}
      </OrderModalNotice>
      <OrderField
        label={ALIGN_PRODUCTION_NOTE_LABEL}
        error={!check.ok ? check.message : undefined}
      >
        <textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          placeholder={ALIGN_PRODUCTION_NOTE_PLACEHOLDER}
          maxLength={ALIGN_PRODUCTION_NOTE_MAX_LENGTH}
          disabled={saving}
          rows={3}
          style={TEXTAREA}
        />
      </OrderField>
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => { if (check.ok && !saving) onConfirm(check.note) }}
        saving={saving}
        disabled={!check.ok}
        destructive={!aligning}
        saveLabel={aligning ? ALIGN_PRODUCTION_BUTTON_LABEL : UNALIGN_PRODUCTION_BUTTON_LABEL}
      />
    </OrderModal>
  )
}

// ── The operations handoff decision (20261229000000) ─────────────────────────

/**
 * ONE DIALOG, TWO ANSWERS. "Accept for production" takes an optional note;
 * "Cannot accept" requires the reason, because a flag with no reason tells the
 * approver nothing they can act on. Both say what they record and what they do
 * NOT claim: no manufacturing work is done, and production alignment is not
 * moved. decide_order_operations_handoff() re-derives the authority and the
 * version's currency under a row lock; this dialog only collects the words.
 */
export function OperationsHandoffDecisionModal({
  orderNumber, versionLabel, decision, withdrawing = false, realigning = false, saving, failure, onClose, onConfirm, alsoAccepts = null,
}: {
  /**
   * An "accepted" decision on an ACCEPTED version whose Order is on a
   * production hold: aligning it again (review R1). The reviewer confirms
   * they checked the Order; the note stays optional.
   */
  realigning?: boolean
  /**
   * The Design Files / Client PO sent with this PI (20270112000000 §11e):
   * accepting the version accepts them too. Said in the dialog so nobody
   * accepts files they were not shown.
   */
  alsoAccepts?: string | null
  orderNumber: string
  versionLabel: string
  decision: OperationsHandoffStatus
  /** A "clarification_needed" decision on an ACCEPTED version: a withdrawal. */
  withdrawing?: boolean
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (reason: string | null) => void
}) {
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [checked, setChecked] = useState(false)
  const accepting = decision === 'accepted'
  const realign = accepting && realigning
  const check = validateHandoffDecision(decision, reason)
  const ready = check.ok && (!realign || checked)

  return (
    <OrderModal
      title={realign ? REALIGN_DIALOG_TITLE : accepting ? ACCEPT_DIALOG_TITLE : withdrawing ? WITHDRAW_DIALOG_TITLE : CANNOT_ACCEPT_DIALOG_TITLE}
      subtitle={`Order ${orderNumber} · ${versionLabel}`}
      onClose={onClose}
    >
      <OrderModalNotice tone={accepting ? 'info' : 'warning'}>
        {realign ? REALIGN_CONFIRM : accepting ? ACCEPT_CONFIRM : withdrawing ? WITHDRAW_CONFIRM : CANNOT_ACCEPT_CONFIRM}
      </OrderModalNotice>
      {realign && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
            <input type="checkbox" checked={checked} disabled={saving}
              onChange={e => setChecked(e.target.checked)} />
            <span>{REALIGN_CHECK_LABEL}</span>
          </label>
          {touched && !checked && <div style={{ fontSize: '12px', color: '#B42332' }}>{REALIGN_CHECK_REQUIRED}</div>}
        </div>
      )}
      {alsoAccepts && !withdrawing && !realign && (
        <OrderModalNotice tone="info">
          {accepting
            ? `Accepting also makes the documents sent with this PI current: ${alsoAccepts}.`
            : `The documents sent with this PI stay awaiting until this version is accepted: ${alsoAccepts}.`}
        </OrderModalNotice>
      )}
      <OrderField
        label={accepting ? ACCEPT_NOTE_LABEL : CANNOT_ACCEPT_REASON_LABEL}
        error={touched && !check.ok ? check.message : undefined}
      >
        <textarea
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder={accepting ? '' : CANNOT_ACCEPT_REASON_PLACEHOLDER}
          maxLength={OPERATIONS_HANDOFF_REASON_MAX_LENGTH}
          disabled={saving}
          rows={3}
          style={TEXTAREA}
        />
      </OrderField>
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => {
          setTouched(true)
          if (!ready || !check.ok || saving) return
          onConfirm(check.reason)
        }}
        saving={saving}
        disabled={touched && !ready}
        destructive={!accepting}
        saveLabel={realign ? REALIGN_DIALOG_TITLE : accepting ? ACCEPT_FOR_PRODUCTION_LABEL : withdrawing ? WITHDRAW_ACCEPTANCE_LABEL : CANNOT_ACCEPT_LABEL}
      />
    </OrderModal>
  )
}

/**
 * THE PI OWNER'S (OR AN ADMINISTRATOR'S) ANSWER TO OPERATIONS' OBJECTION
 * (20270422000000): remarks only, the same PI version goes back to the
 * operations reviewer. respond_order_handoff_clarification() re-derives who may
 * and whether the version is still flagged; this dialog only collects the words.
 */
export function RespondToOperationsModal({
  orderNumber, versionLabel, objection, lines = [], saving, failure, onClose, onConfirm,
}: {
  orderNumber: string
  versionLabel: string
  /** Operations' own words, shown above the box so the answer is written to them. */
  objection: string | null
  /**
   * The lines Operations flagged (20270616000000): one box each, so a line kept as quoted is answered
   * line by line. The boxes are joined into the one remark the door takes ("700-BE0002 Dining Chair: …").
   */
  lines?: readonly { key: string; label: string; flagged: string }[]
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (remark: string) => void
}) {
  const [text, setText] = useState('')
  const [perLine, setPerLine] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState(false)
  const check = validateHandoffResponse(lines.length > 0
    ? composeLineRemarks(lines.map(l => ({ label: l.label, text: perLine[l.key] ?? '' })), text)
    : text)
  return (
    <OrderModal title={RESPOND_DIALOG_TITLE} subtitle={`Order ${orderNumber} · ${versionLabel}`} onClose={onClose} width={lines.length > 0 ? 560 : undefined}>
      <OrderModalNotice tone="info">{RESPOND_NOTE}</OrderModalNotice>
      {objection && lines.length === 0 && <OrderModalNotice tone="warning">Operations said: “{objection}”</OrderModalNotice>}
      {lines.map(l => (
        <OrderField key={l.key} label={l.label} hint={l.flagged}>
          <textarea
            value={perLine[l.key] ?? ''}
            onChange={e => setPerLine(prev => ({ ...prev, [l.key]: e.target.value }))}
            placeholder={RESPOND_LINE_PLACEHOLDER}
            disabled={saving}
            rows={2}
            style={TEXTAREA}
          />
        </OrderField>
      ))}
      <OrderField label={lines.length > 0 ? RESPOND_GENERAL_LABEL : RESPOND_REMARKS_LABEL} error={touched && !check.ok ? check.message : undefined}>
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={RESPOND_REMARKS_PLACEHOLDER}
          maxLength={OPERATIONS_HANDOFF_REASON_MAX_LENGTH}
          disabled={saving}
          rows={4}
          style={TEXTAREA}
        />
      </OrderField>
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => {
          setTouched(true)
          if (!check.ok || saving) return
          onConfirm(check.remark)
        }}
        saving={saving}
        disabled={touched && !check.ok}
        saveLabel={RESPOND_CONFIRM_LABEL}
      />
    </OrderModal>
  )
}

/**
 * THE APPROVER'S (OR AN ADMINISTRATOR'S) COMMENT TO THE SALESPERSON
 * (20270619000000): the PI version goes back to Sales with these words and
 * nothing in the PI changes. send_order_handoff_to_sales() re-derives who may
 * and whether the version can still be sent back; this dialog only collects
 * the words, with Operations' own objection shown above the box when there is one.
 */
export function SendBackToSalesModal({
  orderNumber, versionLabel, objection, saving, failure, onClose, onConfirm,
}: {
  orderNumber: string
  versionLabel: string
  /** What Operations said, when the version is flagged. */
  objection: string | null
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (comment: string) => void
}) {
  const [text, setText] = useState('')
  const [touched, setTouched] = useState(false)
  const check = validateSendBackComment(text)
  return (
    <OrderModal title={SEND_BACK_DIALOG_TITLE} subtitle={`Order ${orderNumber} · ${versionLabel}`} onClose={onClose}>
      <OrderModalNotice tone="info">{SEND_BACK_NOTE}</OrderModalNotice>
      {objection && <OrderModalNotice tone="warning">Operations said: “{objection}”</OrderModalNotice>}
      <OrderField label={SEND_BACK_COMMENT_LABEL} error={touched && !check.ok ? check.message : undefined}>
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={SEND_BACK_COMMENT_PLACEHOLDER}
          maxLength={OPERATIONS_HANDOFF_REASON_MAX_LENGTH}
          disabled={saving}
          rows={4}
          style={TEXTAREA}
        />
      </OrderField>
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => {
          setTouched(true)
          if (!check.ok || saving) return
          onConfirm(check.comment)
        }}
        saving={saving}
        disabled={touched && !check.ok}
        saveLabel={SEND_BACK_CONFIRM_LABEL}
      />
    </OrderModal>
  )
}

/**
 * THE APPROVER PASSES THE PI ON TO OPERATIONS (20270718000000): the version goes back to the operations
 * reviewer, with the salesperson's reply when there is one (the note is then optional) or with the approver's
 * own note (then required). forward_order_handoff_to_operations() re-derives who may and that the version can
 * still be passed on; this dialog only collects the words.
 */
export function ForwardToOperationsModal({
  orderNumber, versionLabel, reply, replyBy, saving, failure, onClose, onConfirm,
}: {
  orderNumber: string
  versionLabel: string
  /** The salesperson's reply being passed on; null when the approver is returning it on their own. */
  reply: string | null
  replyBy: string | null
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (note: string | null) => void
}) {
  const [text, setText] = useState('')
  const [touched, setTouched] = useState(false)
  const replyForwarded = reply !== null
  const check = validateForwardNote(text, replyForwarded)
  return (
    <OrderModal title={replyForwarded ? FORWARD_REPLY_DIALOG_TITLE : FORWARD_DIALOG_TITLE} subtitle={`Order ${orderNumber} · ${versionLabel}`} onClose={onClose}>
      <OrderModalNotice tone="info">{replyForwarded ? FORWARD_REPLY_NOTE : FORWARD_NOTE}</OrderModalNotice>
      {reply && <OrderModalNotice tone="warning">{replyBy ?? 'The salesperson'} replied: “{reply}”</OrderModalNotice>}
      <OrderField label={replyForwarded ? FORWARD_NOTE_OPTIONAL_LABEL : FORWARD_NOTE_LABEL} error={touched && !check.ok ? check.message : undefined}>
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={FORWARD_NOTE_PLACEHOLDER}
          maxLength={OPERATIONS_HANDOFF_REASON_MAX_LENGTH}
          disabled={saving}
          rows={4}
          style={TEXTAREA}
        />
      </OrderField>
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => {
          setTouched(true)
          if (!check.ok || saving) return
          onConfirm(check.note)
        }}
        saving={saving}
        disabled={touched && !check.ok}
        saveLabel={FORWARD_CONFIRM_LABEL}
      />
    </OrderModal>
  )
}

/**
 * ADMINISTRATOR RECOVERY OF A HELD ORDER (review R1). Offered only when no
 * operations reviewer can align it again. A reason is required;
 * recover_order_production_alignment() re-checks all of it under lock, the 40%
 * gate included, and records the recovery as its own event.
 */
export function ProductionRecoveryModal({ orderNumber, versionLabel, saving, failure, onClose, onConfirm }: {
  orderNumber: string
  versionLabel: string
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const check = validateRecoveryReason(reason)
  return (
    <OrderModal title={RECOVER_DIALOG_TITLE} subtitle={`Order ${orderNumber} · ${versionLabel}`} onClose={onClose}>
      <OrderModalNotice tone="warning">{RECOVER_CONFIRM}</OrderModalNotice>
      <OrderField label={RECOVER_REASON_LABEL} error={touched && !check.ok ? check.message : undefined}>
        <textarea
          value={reason}
          onChange={e => setReason(e.target.value)}
          maxLength={OPERATIONS_HANDOFF_REASON_MAX_LENGTH}
          disabled={saving}
          rows={3}
          style={TEXTAREA}
        />
      </OrderField>
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => {
          setTouched(true)
          if (!check.ok || saving) return
          onConfirm(check.reason)
        }}
        saving={saving}
        disabled={touched && !check.ok}
        saveLabel={RECOVER_SAVE_LABEL}
      />
    </OrderModal>
  )
}

/**
 * WITHDRAW A REVISED PI (owner, 14 Dec 2026; 20271017000000): the version it
 * replaced is in force again and Operations' request goes. "Withdraw request"
 * asks for nothing more; "Withdraw and send to sales" needs a comment for the
 * salesperson. withdraw_order_pi_revision() re-derives every rule.
 */
export function WithdrawRevisionModal({
  mode, orderNumber, versionNumber, previousNumber, waitingNumber = null, saving, failure, onClose, onConfirm,
}: {
  mode: WithdrawMode
  orderNumber: string
  versionNumber: number
  previousNumber: number
  /** A later revision that waits and carries this one's changes. */
  waitingNumber?: number | null
  saving: boolean
  failure: string | null
  onClose: () => void
  onConfirm: (comment: string | null) => void
}) {
  const [text, setText] = useState('')
  const [touched, setTouched] = useState(false)
  const comment = text.trim()
  const missing = mode === 'to_sales' && comment === ''
  return (
    <OrderModal title={withdrawDialogTitle(mode, versionNumber)} subtitle={`Order ${orderNumber}`} onClose={onClose}>
      <OrderModalNotice tone="warning">{withdrawNote(mode, versionNumber, previousNumber, waitingNumber)}</OrderModalNotice>
      {mode === 'to_sales' && (
        <OrderField label={WITHDRAW_COMMENT_LABEL} error={touched && missing ? 'Say what Sales should change.' : undefined}>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            maxLength={WITHDRAW_COMMENT_MAX_LENGTH}
            disabled={saving}
            rows={4}
            style={TEXTAREA}
          />
        </OrderField>
      )}
      {failure && <OrderModalError message={failure} />}
      <OrderModalActions
        onClose={onClose}
        onSave={() => {
          setTouched(true)
          if (missing || saving) return
          onConfirm(comment === '' ? null : comment)
        }}
        saving={saving}
        disabled={touched && missing}
        destructive
        saveLabel={mode === 'withdraw' ? WITHDRAW_REQUEST_LABEL : WITHDRAW_TO_SALES_LABEL}
      />
    </OrderModal>
  )
}
