'use client'

// ── The bottom of the window for a pending HDFC payment ─────────────────────
//
// The match above answers "which bank credit is this payment?". This bar holds what is
// about the whole payment: send it back, reject it, or look at the details. It only
// draws; DetailsModal holds the state and sends through its one decision door.
//
// THE MATCH DRAWS INTO THIS BAR (2026-12-01). The choice of credit lives in the match, so
// its button (Match and verify) and its question (the confirm step) are its own; they are
// drawn here, in the pinned bar, so one row holds every action and the answer is never
// scrolled out of sight.

import { createContext, type ReactNode } from 'react'

export type BankWindowAction = 'needs_clarification' | 'reject'

/**
 * How the match reaches the bar. Null where no window is around the match (the Bank check
 * pending list): the match then draws its button and its question itself.
 */
export type BankWindowFoot = {
  /** Where the match's button sits, at the end of the bar. Null while the bar shows something else. */
  actions: HTMLElement | null
  /** Where a question that takes the bar's place is drawn. */
  ask: HTMLElement | null
  /** The bar's own buttons step aside while the match asks its question. */
  setAsking: (asking: boolean) => void
  /** What the send-back button says and starts with, when the match has a ready question for Sales. */
  setClarify: (clarify: BankWindowClarify | null) => void
}
export type BankWindowClarify = { label: string; note: string }
export const BankWindowFootContext = createContext<BankWindowFoot | null>(null)

const ASK: Record<BankWindowAction, { label: string; send: string; placeholder: string }> = {
  needs_clarification: { label: 'What do you need to know? Sales will see this.', send: 'Send to Sales', placeholder: 'Your question (required)' },
  reject: { label: 'Why reject this payment? Sales will see this.', send: 'Reject payment', placeholder: 'Rejection reason (required)' },
}

export function BankWindowBar({ details, action, note, sending, error, manage, asking = false, clarify = null, actionsRef, askRef, onToggleDetails, onAsk, onNote, onCancel, onSend }: {
  /** The Details view is open. */
  details: boolean
  /** The decision being written, if any. */
  action: BankWindowAction | null
  note: string
  sending: boolean
  error: string | null
  /** Edit and Delete, as this person may use them. */
  manage: ReactNode
  /** The match is asking its own question: this bar's buttons step aside for it. */
  asking?: boolean
  /** A ready question for Sales from the match (two credits fit: which one?). */
  clarify?: BankWindowClarify | null
  /** The two places the match draws into. */
  actionsRef?: (el: HTMLElement | null) => void
  askRef?: (el: HTMLElement | null) => void
  onToggleDetails: () => void
  /** `note` starts the reason box with a ready question. */
  onAsk: (action: BankWindowAction, note?: string) => void
  onNote: (note: string) => void
  onCancel: () => void
  onSend: () => void
}) {
  if (action) {
    const ask = ASK[action]
    return (
      <div className="bank-window-ask">
        <label className="bank-field"><span>{ask.label}</span>
          <textarea className="boe-input" rows={2} autoFocus value={note} placeholder={ask.placeholder} onChange={e => onNote(e.target.value)} />
        </label>
        {error && <div role="alert" className="bank-error">{error}</div>}
        <div className="bank-window-bar">
          <span className="bank-window-gap" />
          <button className="boe-btn boe-btn-ghost" disabled={sending} onClick={onCancel}>Cancel</button>
          <button className={action === 'reject' ? 'boe-btn bank-window-reject' : 'boe-btn boe-btn-primary'} disabled={sending || note.trim() === ''} onClick={onSend}>
            {sending ? 'Saving…' : ask.send}
          </button>
        </div>
      </div>
    )
  }
  return (
    <>
      <div ref={askRef} className="bank-window-question" />
      {!(asking && !details) && (
        <div className="bank-window-bar">
          <button className="boe-btn boe-btn-ghost" onClick={onToggleDetails}>{details ? 'Back to the match' : 'Details'}</button>
          <span className="bank-window-gap" />
          {details ? manage : (
            <>
              <button className="boe-btn boe-btn-ghost bank-window-reject-soft" onClick={() => onAsk('reject')}>Reject payment</button>
              <button className="boe-btn boe-btn-ghost" onClick={() => onAsk('needs_clarification', clarify?.note)}>{clarify?.label ?? 'Needs clarification'}</button>
              <span ref={actionsRef} className="bank-window-actions" />
            </>
          )}
        </div>
      )}
    </>
  )
}
